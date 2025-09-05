use crate::{db::Db, redis::RedisPool};
use anyhow::Result;
use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, StatusCode},
};
use chrono::Utc;
use redis::AsyncCommands;
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::future::Future;
use uuid::Uuid;

#[derive(Clone, Debug)]
pub struct Session {
    pub id: Uuid,
    pub user_id: Uuid,
    pub mfa_passed: bool,
}

pub fn hash_session_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

/// Verify a session token against Redis cache then DB fallback.
pub async fn verify_session(db: &Db, cache: &RedisPool, token: &str) -> Result<Option<Session>> {
    let token_hash = hash_session_token(token);
    let cache_key = format!("session:{token_hash}");
    if let Ok(mut conn) = cache.get().await {
        if let Ok(Some(val)) = conn.get::<_, Option<String>>(&cache_key).await {
            let mut parts = val.splitn(3, ':');
            if let (Some(uid), Some(mfa), Some(sid)) = (parts.next(), parts.next(), parts.next()) {
                if let (Ok(user_id), Ok(session_id)) = (Uuid::parse_str(uid), Uuid::parse_str(sid))
                {
                    let mfa_passed = mfa == "1";
                    return Ok(Some(Session {
                        id: session_id,
                        user_id,
                        mfa_passed,
                    }));
                }
            }
        }
    }

    let row = sqlx::query(
        "SELECT id, user_id, expires_at, mfa_verified_at FROM sessions WHERE session_token = $1 AND expires_at > now()",
    )
    .bind(&token_hash)
    .fetch_optional(db)
    .await?;

    if let Some(row) = row {
        let session_id: Uuid = row.get("id");
        let user_id: Uuid = row.get("user_id");
        let expires_at: chrono::DateTime<chrono::Utc> = row.get("expires_at");
        let mfa_verified: Option<chrono::DateTime<chrono::Utc>> = row.get("mfa_verified_at");
        let mfa_passed = mfa_verified.is_some();
        let session = Session {
            id: session_id,
            user_id,
            mfa_passed,
        };
        if let Ok(mut conn) = cache.get().await {
            let val = format!(
                "{}:{}:{}",
                user_id,
                if mfa_passed { 1 } else { 0 },
                session_id
            );
            // Cache for the remaining lifetime only
            let now = Utc::now();
            let ttl = (expires_at - now).num_seconds().max(1) as u64;
            let _: Result<(), _> = conn.set_ex(&cache_key, val, ttl).await;
        }
        return Ok(Some(session));
    }

    Ok(None)
}

/// Extractor validating a `session` cookie and inserting `Session` into request extensions.
pub struct SessionAuth(pub Session);

impl FromRequestParts<crate::routes::AppState> for SessionAuth {
    type Rejection = (StatusCode, &'static str);

    fn from_request_parts(
        parts: &mut Parts,
        state: &crate::routes::AppState,
    ) -> impl Future<Output = Result<Self, Self::Rejection>> + Send {
        let app_state = state.clone();
        let cookie = parts
            .headers
            .get(header::COOKIE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let token = cookie
            .split(';')
            .find_map(|s| {
                let s = s.trim();
                s.strip_prefix("session=")
            })
            .unwrap_or("")
            .to_string();

        async move {
            if token.is_empty() {
                return Err((StatusCode::UNAUTHORIZED, "Missing session"));
            }
            match verify_session(&app_state.db, &app_state.redis, &token).await {
                Ok(Some(sess)) => {
                    parts.extensions.insert(sess.clone());
                    Ok(SessionAuth(sess))
                }
                _ => Err((StatusCode::UNAUTHORIZED, "Invalid session")),
            }
        }
    }
}

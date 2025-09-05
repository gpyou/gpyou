use crate::{db::Db, redis::RedisPool};
use anyhow::Result;
use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, StatusCode},
};
use redis::AsyncCommands;
use sqlx::Row;
use std::future::Future;
use uuid::Uuid;
use chrono::Utc;

#[derive(Clone, Debug)]
pub struct Session {
    pub user_id: Uuid,
    pub mfa_passed: bool,
}

/// Verify a session token against Redis cache then DB fallback.
pub async fn verify_session(db: &Db, cache: &RedisPool, token: &str) -> Result<Option<Session>> {
    let cache_key = format!("session:{token}");
    if let Ok(mut conn) = cache.get().await {
        if let Ok(Some(val)) = conn.get::<_, Option<String>>(&cache_key).await {
            let mut parts = val.splitn(2, ':');
            if let (Some(uid), Some(mfa)) = (parts.next(), parts.next()) {
                if let Ok(user_id) = Uuid::parse_str(uid) {
                    let mfa_passed = mfa == "1";
                    return Ok(Some(Session {
                        user_id,
                        mfa_passed,
                    }));
                }
            }
        }
    }

    let row = sqlx::query(
        "SELECT user_id, expires_at, mfa_verified_at FROM sessions WHERE session_token = $1 AND expires_at > now()",
    )
    .bind(token)
    .fetch_optional(db)
    .await?;

    if let Some(row) = row {
        let user_id: Uuid = row.get("user_id");
        let expires_at: chrono::DateTime<chrono::Utc> = row.get("expires_at");
        let mfa_verified: Option<chrono::DateTime<chrono::Utc>> = row.get("mfa_verified_at");
        let mfa_passed = mfa_verified.is_some();
        let session = Session {
            user_id,
            mfa_passed,
        };
        if let Ok(mut conn) = cache.get().await {
            let val = format!("{}:{}", user_id, if mfa_passed { 1 } else { 0 });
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

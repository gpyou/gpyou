use crate::{db::Db, redis::RedisPool};
use anyhow::Result;
use argon2::{Argon2, PasswordHash, PasswordVerifier};
use axum::{
    extract::{FromRequestParts, State},
    http::{header, request::Parts, StatusCode},
};
use redis::AsyncCommands;
use sqlx::Row;
use std::future::Future;
use uuid::Uuid;
use tracing::warn;

#[derive(Clone, Debug)]
pub struct ApiPrincipal {
    pub project_id: Uuid,
    pub api_key_id: Uuid,
    #[allow(dead_code)]
    pub prefix: String,
}

/// Verify against DB/Redis cache
pub async fn verify_api_key(db: &Db, cache: &RedisPool, presented: &str) -> Result<Option<ApiPrincipal>> {
    // 🔄 Prefix policy: first 8 chars (matches seed_dev)
    let prefix = presented.chars().take(8).collect::<String>();
    let cache_key = format!("api_key:{prefix}");

    if let Ok(mut conn) = cache.get().await {
        if let Ok(Some(val)) = conn.get::<_, Option<String>>(&cache_key).await {
            // cached as "project_id:api_key_id:argon2_phc"
            let parts: Vec<&str> = val.split(':').collect();
            if parts.len() == 3 {
                if let (Ok(project_id), Ok(id)) = (Uuid::parse_str(parts[0]), Uuid::parse_str(parts[1])) {
                    if let Ok(parsed) = PasswordHash::new(parts[2]) {
                        if Argon2::default().verify_password(presented.as_bytes(), &parsed).is_ok() {
                            return Ok(Some(ApiPrincipal { project_id, api_key_id: id, prefix }));
                        }
                    }
                }
            }
        }
    }

    let row = sqlx::query("SELECT id, project_id, hash FROM api_keys WHERE prefix = $1")
        .bind(&prefix)
        .fetch_optional(db)
        .await?;

    if let Some(row) = row {
        let id: Uuid = row.get("id");
        let project_id: Uuid = row.get("project_id");
        let hash_bytes: Vec<u8> = row.get("hash");
        let hash = String::from_utf8_lossy(&hash_bytes);
        if let Ok(parsed) = PasswordHash::new(&hash) {
            if Argon2::default().verify_password(presented.as_bytes(), &parsed).is_ok() {
                if let Ok(mut conn) = cache.get().await {
                    let val = format!("{}:{}:{}", project_id, id, hash);
                    let _: Result<(), _> = conn.set_ex(&cache_key, val, 300).await;
                }
                return Ok(Some(ApiPrincipal { project_id, api_key_id: id, prefix }));
            }
        }
    }
    Ok(None)
}

/// Extractor that enforces Authorization: Bearer <api_key>
/// NOTE: This now pulls `State<AppState>` and also inserts `ApiPrincipal` into request extensions on success.
pub struct ApiAuth(pub ApiPrincipal);

impl<S> FromRequestParts<S> for ApiAuth
where
    S: Send + Sync,
{
    type Rejection = (StatusCode, &'static str);

    fn from_request_parts(parts: &mut Parts, _state: &S) -> impl Future<Output = Result<Self, Self::Rejection>> + Send {
        // Access the router state directly (your AppState lives in routes::mod)
        let state = parts
            .extensions
            .get::<State<crate::routes::AppState>>()
            .cloned();

        let authz = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
            .unwrap_or_default();

        async move {
            let State(app_state) = state.ok_or((StatusCode::INTERNAL_SERVER_ERROR, "State missing"))?;
            let db = app_state.db.clone();
            let cfg = app_state.cfg.clone();
            let redis = app_state.redis.clone();

            let token = authz.strip_prefix("Bearer ").unwrap_or("").trim();

            // Dev override for local testing, gated behind debug or ENV != production
            let allow_dev_override = cfg!(debug_assertions)
                || std::env::var("ENV").map(|v| v != "production").unwrap_or(false);
            if allow_dev_override {
                if let Some(dev) = cfg.dev_override_api_key.as_deref() {
                    if !dev.is_empty() && token == dev {
                        if let Ok(Some((pid, kid, prefix))) = dev_lookup_first_key(&db).await {
                            warn!(prefix = %prefix, "DEV override API key matched; bypassing verification");
                            let principal = ApiPrincipal { project_id: pid, api_key_id: kid, prefix };
                            // Make available to downstream layers/handlers
                            parts.extensions.insert(principal.clone());
                            return Ok(ApiAuth(principal));
                        }
                    }
                }
            }

            match verify_api_key(&db, &redis, token).await {
                Ok(Some(p)) => {
                    parts.extensions.insert(p.clone());
                    Ok(ApiAuth(p))
                }
                _ => Err((StatusCode::UNAUTHORIZED, "Invalid API key")),
            }
        }
    }
}

async fn dev_lookup_first_key(db: &Db) -> Result<Option<(Uuid, Uuid, String)>> {
    let row = sqlx::query(
        "SELECT k.id, k.project_id, k.prefix FROM api_keys k ORDER BY created_at LIMIT 1",
    )
    .fetch_optional(db)
    .await?;
    Ok(row.map(|r| (r.get("project_id"), r.get("id"), r.get("prefix"))))
}


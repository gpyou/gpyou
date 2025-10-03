// crates/api-gateway/src/provider_auth.rs
use crate::{db::Db, redis::RedisPool};
use anyhow::Result;
use argon2::{Argon2, PasswordHash, PasswordVerifier};
use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, StatusCode},
};
use redis::AsyncCommands;
use sqlx::Row;
use std::future::Future;
use tracing::warn;
use uuid::Uuid;

#[derive(Clone, Debug)]
pub struct ProviderPrincipal {
    pub provider_id: Uuid,
    #[allow(dead_code)]
    pub prefix: String,
}

async fn verify_provider_key(
    db: &Db,
    cache: &RedisPool,
    presented: &str,
) -> Result<Option<ProviderPrincipal>> {
    let prefix = presented.chars().take(8).collect::<String>();
    let cache_key = format!("provider_key:{prefix}");

    if let Ok(mut conn) = cache.get().await {
        if let Ok(Some(val)) = conn.get::<_, Option<String>>(&cache_key).await {
            // cached as "provider_id:argon2_phc"
            let mut parts = val.splitn(2, ':');
            if let (Some(pid), Some(phc)) = (parts.next(), parts.next()) {
                if let (Ok(provider_id), Ok(parsed)) =
                    (Uuid::parse_str(pid), PasswordHash::new(phc))
                {
                    if Argon2::default()
                        .verify_password(presented.as_bytes(), &parsed)
                        .is_ok()
                    {
                        return Ok(Some(ProviderPrincipal {
                            provider_id,
                            prefix,
                        }));
                    }
                }
            }
        }
    }

    if let Some(row) = sqlx::query("SELECT provider_id, hash FROM provider_keys WHERE prefix = $1")
        .bind(&prefix)
        .fetch_optional(db)
        .await?
    {
        let provider_id: Uuid = row.get("provider_id");
        let hash_bytes: Vec<u8> = row.get("hash");
        let hash = String::from_utf8_lossy(&hash_bytes);
        if let Ok(parsed) = PasswordHash::new(&hash) {
            if Argon2::default()
                .verify_password(presented.as_bytes(), &parsed)
                .is_ok()
            {
                if let Ok(mut conn) = cache.get().await {
                    let val = format!("{}:{}", provider_id, hash);
                    let _: Result<(), _> = conn.set_ex(&cache_key, val, 300).await;
                }
                return Ok(Some(ProviderPrincipal {
                    provider_id,
                    prefix,
                }));
            }
        }
    }
    Ok(None)
}

/// Extractor enforcing X-Provider-Key or `Authorization: Provider <key>`
pub struct ProviderAuth(pub ProviderPrincipal);

impl FromRequestParts<crate::routes::AppState> for ProviderAuth {
    type Rejection = (StatusCode, &'static str);

    fn from_request_parts(
        parts: &mut Parts,
        state: &crate::routes::AppState,
    ) -> impl Future<Output = Result<Self, Self::Rejection>> + Send {
        let app_state = state.clone();

        // Prefer explicit header
        let key_header = parts
            .headers
            .get("X-Provider-Key")
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);

        // Fallback: Authorization: Provider sk_...
        let auth_fallback = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.strip_prefix("Provider "))
            .map(str::to_owned);

        async move {
            let cfg = app_state.cfg.clone();
            let db = app_state.db.clone();
            let redis = app_state.redis.clone();

            // Dev override, gated behind debug or ENV != production
            let allow_dev_override = cfg!(debug_assertions)
                || std::env::var("ENV")
                    .map(|v| v != "production")
                    .unwrap_or(false);
            if allow_dev_override {
                if let Some(dev) = cfg.dev_override_provider_key.as_deref() {
                    if !dev.is_empty() {
                        if let Some(k) = key_header.as_deref().or(auth_fallback.as_deref()) {
                            if k == dev {
                                // use first provider row
                                if let Some(row) = sqlx::query(
                                    "SELECT id FROM providers ORDER BY created_at LIMIT 1",
                                )
                                .fetch_optional(&db)
                                .await
                                .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "DB error"))?
                                {
                                    let pid: Uuid = row.get("id");
                                    let prefix = k.chars().take(8).collect::<String>();
                                    warn!(prefix = %prefix, "DEV override provider key matched; bypassing verification");
                                    return Ok(ProviderAuth(ProviderPrincipal {
                                        provider_id: pid,
                                        prefix,
                                    }));
                                }
                            }
                        }
                    }
                }
            }

            let presented = key_header
                .or(auth_fallback)
                .ok_or((StatusCode::UNAUTHORIZED, "Missing provider key"))?;
            match verify_provider_key(&db, &redis, &presented).await {
                Ok(Some(p)) => {
                    parts.extensions.insert(p.clone());
                    Ok(ProviderAuth(p))
                }
                _ => Err((StatusCode::UNAUTHORIZED, "Invalid provider key")),
            }
        }
    }
}

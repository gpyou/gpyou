use crate::{db::Db, redis::RedisPool};
use anyhow::Result;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, StatusCode},
};
use password_hash::{rand_core::OsRng, SaltString};
use redis::AsyncCommands;
use sqlx::Row;
use std::future::Future;
use tracing::warn;
use uuid::Uuid;

#[derive(Clone, Debug)]
pub struct ApiPrincipal {
    pub project_id: Uuid,
    pub api_key_id: Uuid,
    /// Per-key sustained tokens/sec
    pub rl_refill: u64,
    /// Per-key burst capacity
    pub rl_burst: u64,
    #[allow(dead_code)]
    pub prefix: String,
}

/// Verify against DB/Redis cache
pub async fn verify_api_key(
    db: &Db,
    cache: &RedisPool,
    presented: &str,
) -> Result<Option<ApiPrincipal>> {
    // 🔄 Prefix policy: first 8 chars (matches seed_dev)
    let prefix = presented.chars().take(8).collect::<String>();
    let cache_key = format!("api_key:{prefix}");

    if let Ok(mut conn) = cache.get().await {
        if let Ok(Some(val)) = conn.get::<_, Option<String>>(&cache_key).await {
            // Cache entry: project_id:api_key_id:refill:burst:argon2_phc (legacy: project_id:api_key_id:argon2_phc)
            let parts: Vec<&str> = val.split(':').collect();
            if parts.len() == 5 {
                if let (Ok(project_id), Ok(id), Ok(refill), Ok(burst)) = (
                    Uuid::parse_str(parts[0]),
                    Uuid::parse_str(parts[1]),
                    parts[2].parse::<u64>(),
                    parts[3].parse::<u64>(),
                ) {
                    if let Ok(parsed) = PasswordHash::new(parts[4]) {
                        if Argon2::default()
                            .verify_password(presented.as_bytes(), &parsed)
                            .is_ok()
                        {
                            return Ok(Some(ApiPrincipal {
                                project_id,
                                api_key_id: id,
                                rl_refill: refill,
                                rl_burst: burst,
                                prefix,
                            }));
                        }
                    }
                }
            } else if parts.len() == 3 {
                // Back-compat for old cache entries
                if let (Ok(project_id), Ok(id)) =
                    (Uuid::parse_str(parts[0]), Uuid::parse_str(parts[1]))
                {
                    if let Ok(parsed) = PasswordHash::new(parts[2]) {
                        if Argon2::default()
                            .verify_password(presented.as_bytes(), &parsed)
                            .is_ok()
                        {
                            return Ok(Some(ApiPrincipal {
                                project_id,
                                api_key_id: id,
                                rl_refill: 1,
                                rl_burst: 60,
                                prefix,
                            }));
                        }
                    }
                }
            }
        }
    }

    let row = sqlx::query("SELECT id, project_id, hash, rl_refill, rl_burst, disabled_at FROM api_keys WHERE prefix = $1")
        .bind(&prefix)
        .fetch_optional(db)
        .await?;

    if let Some(row) = row {
        // Disabled keys are rejected
        let disabled_at: Option<chrono::DateTime<chrono::Utc>> = row.get("disabled_at");
        if disabled_at.is_some() {
            return Ok(None);
        }

        let id: Uuid = row.get("id");
        let project_id: Uuid = row.get("project_id");
        let hash_bytes: Vec<u8> = row.get("hash");
        let rl_refill_db: i64 = row.get("rl_refill");
        let rl_burst_db: i64 = row.get("rl_burst");
        let hash = String::from_utf8_lossy(&hash_bytes);
        if let Ok(parsed) = PasswordHash::new(&hash) {
            if Argon2::default()
                .verify_password(presented.as_bytes(), &parsed)
                .is_ok()
            {
                let rl_refill = rl_refill_db.max(0) as u64;
                let rl_burst = rl_burst_db.max(0) as u64;
                if let Ok(mut conn) = cache.get().await {
                    let val = format!("{}:{}:{}:{}:{}", project_id, id, rl_refill, rl_burst, hash);
                    let _: Result<(), _> = conn.set_ex(&cache_key, val, 300).await;
                }
                return Ok(Some(ApiPrincipal {
                    project_id,
                    api_key_id: id,
                    rl_refill,
                    rl_burst,
                    prefix,
                }));
            }
        }
    }
    Ok(None)
}

/// Extractor that enforces Authorization: Bearer <api_key>
/// NOTE: This now pulls `State<AppState>` and also inserts `ApiPrincipal` into request extensions on success.
pub struct ApiAuth(pub ApiPrincipal);

impl FromRequestParts<crate::routes::AppState> for ApiAuth {
    type Rejection = (StatusCode, &'static str);

    fn from_request_parts(
        parts: &mut Parts,
        state: &crate::routes::AppState,
    ) -> impl Future<Output = Result<Self, Self::Rejection>> + Send {
        let app_state = state.clone();

        let authz = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
            .unwrap_or_default();

        async move {
            let db = app_state.db.clone();
            let cfg = app_state.cfg.clone();
            let redis = app_state.redis.clone();

            let token = authz.strip_prefix("Bearer ").unwrap_or("").trim();

            // Dev override for local testing, gated behind debug or ENV != production
            let allow_dev_override = cfg!(debug_assertions)
                || std::env::var("ENV")
                    .map(|v| v != "production")
                    .unwrap_or(false);
            if allow_dev_override {
                if let Some(dev) = cfg.dev_override_api_key.as_deref() {
                    if !dev.is_empty() && token == dev {
                        // If a key exists, use it; otherwise, seed one now to bootstrap dev flows.
                        let seeded = match dev_lookup_first_key(&db).await {
                            Ok(Some((pid, kid, prefix))) => Some((pid, kid, prefix)),
                            _ => dev_seed_first_key(&db, dev).await.ok(),
                        };
                        if let Some((pid, kid, prefix)) = seeded {
                            warn!(prefix = %prefix, "DEV override API key matched; bypassing verification (dev bootstrap)");
                            let principal = ApiPrincipal {
                                project_id: pid,
                                api_key_id: kid,
                                rl_refill: 1,
                                rl_burst: 60,
                                prefix,
                            };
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

async fn dev_seed_first_key(db: &Db, dev_key: &str) -> Result<(Uuid, Uuid, String)> {
    // 1) Insert a project (simple dev name)
    let project_id: Uuid =
        sqlx::query_scalar(r#"INSERT INTO projects (name) VALUES ($1) RETURNING id"#)
            .bind("Dev Project")
            .fetch_one(db)
            .await?;

    // 2) Hash the provided dev key and store as api_key with wide scope for dev
    let salt = SaltString::generate(&mut OsRng);
    let phc = Argon2::default()
        .hash_password(dev_key.as_bytes(), &salt)
        .map_err(|e| anyhow::anyhow!("argon2: {:?}", e))?
        .to_string();
    let prefix: String = dev_key.chars().take(8).collect();
    let scopes: Vec<String> = vec!["*".to_string()];

    let api_key_id: Uuid = sqlx::query_scalar(
        r#"INSERT INTO api_keys (project_id, prefix, hash, scopes)
           VALUES ($1, $2, $3, $4)
           RETURNING id"#,
    )
    .bind(project_id)
    .bind(&prefix)
    .bind(phc.as_bytes())
    .bind(&scopes[..])
    .fetch_one(db)
    .await?;

    Ok((project_id, api_key_id, prefix))
}

// crates/api-gateway/src/routes/admin.rs
use argon2::{Argon2, PasswordHasher};
use axum::{extract::State, Json};
use password_hash::{
    rand_core::{OsRng, RngCore},
    SaltString,
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::{auth::{Admin, ApiAuth}, errors::ApiError};

#[derive(Serialize)]
pub struct ApiKeyMeta {
    pub id: Uuid,
    pub prefix: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub last_used_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(Serialize)]
pub struct CreatedKey {
    pub id: Uuid,
    pub prefix: String,
    /// The full secret; returned only once on creation
    pub secret: String,
}

#[derive(Deserialize)]
pub struct PricingUpdate {
    pub model: String,
    pub usd_per_1k_prompt: f64,
    pub usd_per_1k_output: f64,
    pub wu_per_1k_prompt: f64,
    pub wu_per_1k_output: f64,
    pub effective_from: Option<chrono::DateTime<chrono::Utc>>,
}

pub async fn list_api_keys(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(p): ApiAuth,
) -> Result<Json<Vec<ApiKeyMeta>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT id, prefix, created_at, last_used_at
           FROM api_keys
           WHERE project_id = $1
           ORDER BY created_at DESC"#,
    )
    .bind(p.project_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let out = rows
        .into_iter()
        .map(|r| ApiKeyMeta {
            id: r.get("id"),
            prefix: r.get("prefix"),
            created_at: r.get("created_at"),
            last_used_at: r.get("last_used_at"),
        })
        .collect();

    Ok(Json(out))
}

pub async fn create_api_key(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(p): ApiAuth,
) -> Result<Json<CreatedKey>, ApiError> {
    // sk_live_ + 32 bytes base64url (26–43 chars), we’ll just hex-ish for simplicity
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let secret = format!("sk_live_{}", hex::encode(raw));
    let prefix = secret.chars().take(8).collect::<String>();

    let salt = SaltString::generate(&mut OsRng);
    let phc = Argon2::default()
        .hash_password(secret.as_bytes(), &salt)
        .map_err(|e| ApiError::Anyhow(anyhow::anyhow!("argon2: {:?}", e)))?
        .to_string();

    let id: Uuid = sqlx::query_scalar(
        r#"INSERT INTO api_keys (project_id, prefix, hash, scopes)
           VALUES ($1, $2, $3, ARRAY['api'])
           RETURNING id"#,
    )
    .bind(p.project_id)
    .bind(&prefix)
    .bind(phc.as_bytes()) // BYTEA
    .fetch_one(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(CreatedKey { id, prefix, secret }))
}

pub async fn upsert_pricing_model(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(_): ApiAuth,
    Json(payload): Json<PricingUpdate>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let model = payload.model.to_lowercase();
    let effective_from = payload.effective_from.unwrap_or_else(chrono::Utc::now);

    sqlx::query(
        r#"INSERT INTO pricing_models
            (model, usd_per_1k_prompt, usd_per_1k_output, wu_per_1k_prompt, wu_per_1k_output, effective_from)
            VALUES ($1,$2,$3,$4,$5,$6)
            ON CONFLICT (model, effective_from) DO UPDATE SET
              usd_per_1k_prompt = EXCLUDED.usd_per_1k_prompt,
              usd_per_1k_output = EXCLUDED.usd_per_1k_output,
              wu_per_1k_prompt = EXCLUDED.wu_per_1k_prompt,
              wu_per_1k_output = EXCLUDED.wu_per_1k_output"#,
    )
    .bind(&model)
    .bind(payload.usd_per_1k_prompt)
    .bind(payload.usd_per_1k_output)
    .bind(payload.wu_per_1k_prompt)
    .bind(payload.wu_per_1k_output)
    .bind(effective_from)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let cache_key = format!("pricing_model:{}", model);
    if let Ok(mut conn) = state.redis.get().await {
        let _: Result<(), _> = conn.del(cache_key).await;
    }

    Ok(Json(serde_json::json!({"status": "ok"})))
}

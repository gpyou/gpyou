use axum::{
    extract::{Path, State},
    Json,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use password_hash::rand_core::{OsRng, RngCore};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::{auth::SessionAuth, errors::ApiError};

#[derive(Serialize)]
pub struct RegisterOptionsResponse {
    pub challenge: String,
    pub user: UserInfo,
    pub rp: RelyingParty,
}

#[derive(Serialize)]
pub struct UserInfo {
    pub id: Uuid,
    pub name: String,
}

#[derive(Serialize)]
pub struct RelyingParty {
    pub name: String,
}

pub async fn passkeys_register_options(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<RegisterOptionsResponse>, ApiError> {
    let row = sqlx::query("SELECT email FROM users WHERE id=$1")
        .bind(sess.user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let email: String = row.get("email");

    let mut raw = [0u8; 32];
    OsRng.fill_bytes(&mut raw);
    let challenge = URL_SAFE_NO_PAD.encode(raw);

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("passkey:reg:{challenge}");
        let val = sess.user_id.to_string();
        let _: Result<(), _> = conn.set_ex(key, val, 300).await;
    }

    Ok(Json(RegisterOptionsResponse {
        challenge,
        user: UserInfo {
            id: sess.user_id,
            name: email,
        },
        rp: RelyingParty {
            name: "GPYou".to_string(),
        },
    }))
}

#[derive(Deserialize)]
pub struct RegisterVerifyRequest {
    pub credential_id: String,
    pub public_key: String,
    pub challenge: String,
    pub sign_count: i64,
}

pub async fn passkeys_register_verify(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Json(req): Json<RegisterVerifyRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("passkey:reg:{}", req.challenge);
        match conn.get::<_, Option<String>>(&key).await {
            Ok(Some(v)) if v == sess.user_id.to_string() => {
                let _: Result<(), _> = conn.del(&key).await;
            }
            _ => return Err(ApiError::Unauthorized),
        }
    } else {
        return Err(ApiError::Unauthorized);
    }

    sqlx::query(
        "INSERT INTO passkeys (user_id, credential_id, public_key, sign_counter) VALUES ($1,$2,$3,$4)",
    )
    .bind(sess.user_id)
    .bind(&req.credential_id)
    .bind(&req.public_key)
    .bind(req.sign_count)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(serde_json::json!({"status": "ok"})))
}

pub async fn delete_passkey(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
    sqlx::query("DELETE FROM passkeys WHERE id=$1 AND user_id=$2")
        .bind(id)
        .bind(sess.user_id)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(serde_json::json!({"status": "ok"})))
}

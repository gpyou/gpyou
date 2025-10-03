use axum::{
    extract::{Path, State},
    http::{header, HeaderMap},
    Json,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{DateTime, Utc};
use data_encoding::BASE32_NOPAD;
use hmac::{Hmac, Mac};
use password_hash::rand_core::{OsRng, RngCore};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sha1::Sha1;
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::{
    auth::{session::hash_session_token, Mfa, SessionAuth},
    errors::ApiError,
};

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

fn generate_backup_codes() -> Vec<String> {
    let mut codes = Vec::new();
    for _ in 0..10 {
        let mut raw = [0u8; 4];
        OsRng.fill_bytes(&mut raw);
        let code = format!("{:08}", u32::from_be_bytes(raw) % 100_000_000);
        codes.push(code);
    }
    codes
}

fn verify_totp(secret: &str, code: &str) -> bool {
    let secret_bytes = match BASE32_NOPAD.decode(secret.as_bytes()) {
        Ok(b) => b,
        Err(_) => return false,
    };
    let now = Utc::now().timestamp();
    for offset in -1..=1 {
        let counter = ((now / 30) + offset) as u64;
        let msg = counter.to_be_bytes();
        let mut mac =
            Hmac::<Sha1>::new_from_slice(&secret_bytes).expect("HMAC can take key of any size");
        mac.update(&msg);
        let hash = mac.finalize().into_bytes();
        let off = (hash[19] & 0xf) as usize;
        let val = ((u32::from(hash[off]) & 0x7f) << 24)
            | ((u32::from(hash[off + 1]) & 0xff) << 16)
            | ((u32::from(hash[off + 2]) & 0xff) << 8)
            | (u32::from(hash[off + 3]) & 0xff);
        let otp = val % 1_000_000;
        if format!("{:06}", otp) == code {
            return true;
        }
    }
    false
}

async fn mark_session_mfa(state: &AppState, token: &str, user_id: Uuid, session_id: Uuid) {
    let token_hash = hash_session_token(token);
    let _ = sqlx::query("UPDATE sessions SET mfa_verified_at=now() WHERE session_token=$1")
        .bind(&token_hash)
        .execute(&state.db)
        .await;
    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("session:{token_hash}");
        let is_admin: bool = sqlx::query_scalar("SELECT is_admin FROM users WHERE id=$1")
            .bind(user_id)
            .fetch_one(&state.db)
            .await
            .unwrap_or(false);
        let val = format!(
            "{}:{}:{}:{}",
            user_id,
            1,
            session_id,
            if is_admin { 1 } else { 0 }
        );
        if let Ok(ttl) = conn.ttl::<_, i64>(&key).await {
            if ttl > 0 {
                let _: Result<(), _> = conn.set_ex(&key, val, ttl as u64).await;
            } else {
                let _: Result<(), _> = conn.set(&key, val).await;
            }
        } else {
            let _: Result<(), _> = conn.set(&key, val).await;
        }
    }
}

#[derive(Serialize)]
pub struct TotpSetupResponse {
    pub secret: String,
    pub uri: String,
}

pub async fn totp_setup(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<TotpSetupResponse>, ApiError> {
    let mut raw = [0u8; 20];
    OsRng.fill_bytes(&mut raw);
    let secret = BASE32_NOPAD.encode(&raw);
    let codes = generate_backup_codes();

    sqlx::query(
        "INSERT INTO totp_secrets (user_id, secret, backup_codes, confirmed_at) VALUES ($1,$2,$3,NULL) ON CONFLICT (user_id) DO UPDATE SET secret=$2, backup_codes=$3, confirmed_at=NULL",
    )
    .bind(sess.user_id)
    .bind(&secret)
    .bind(&codes)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let row = sqlx::query("SELECT email FROM users WHERE id=$1")
        .bind(sess.user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let email: String = row.get("email");
    let uri = format!(
        "otpauth://totp/GPYou:{}?secret={}&issuer=GPYou",
        email, secret
    );

    Ok(Json(TotpSetupResponse { secret, uri }))
}

#[derive(Deserialize)]
pub struct TotpConfirmRequest {
    pub code: String,
}

#[derive(Serialize)]
pub struct TotpConfirmResponse {
    pub backup_codes: Vec<String>,
}

pub async fn totp_confirm(
    State(state): State<AppState>,
    headers: HeaderMap,
    SessionAuth(sess): SessionAuth,
    Json(req): Json<TotpConfirmRequest>,
) -> Result<Json<TotpConfirmResponse>, ApiError> {
    let row = sqlx::query("SELECT secret, backup_codes FROM totp_secrets WHERE user_id=$1")
        .bind(sess.user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let secret: String = row.get("secret");
    if !verify_totp(&secret, &req.code) {
        return Err(ApiError::Unauthorized);
    }

    sqlx::query("UPDATE totp_secrets SET confirmed_at=now() WHERE user_id=$1")
        .bind(sess.user_id)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let cookie = headers
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if let Some(token) = cookie.split(';').find_map(|s| {
        let s = s.trim();
        s.strip_prefix("session=")
    }) {
        mark_session_mfa(&state, token, sess.user_id, sess.id).await;
    }

    let codes: Vec<String> = row.get("backup_codes");
    Ok(Json(TotpConfirmResponse {
        backup_codes: codes,
    }))
}

pub async fn totp_disable(
    State(state): State<AppState>,
    _mfa: Mfa,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<serde_json::Value>, ApiError> {
    sqlx::query("DELETE FROM totp_secrets WHERE user_id=$1")
        .bind(sess.user_id)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(serde_json::json!({"status": "ok"})))
}

#[derive(Serialize)]
pub struct SessionInfo {
    pub id: Uuid,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub current: bool,
    pub mfa_verified_at: Option<DateTime<Utc>>,
}

pub async fn list_sessions(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<Vec<SessionInfo>>, ApiError> {
    let rows = sqlx::query(
        "SELECT id, created_at, expires_at, mfa_verified_at FROM sessions WHERE user_id=$1 ORDER BY created_at DESC",
    )
    .bind(sess.user_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let sessions = rows
        .into_iter()
        .map(|row| {
            let id: Uuid = row.get("id");
            let created_at: DateTime<Utc> = row.get("created_at");
            let expires_at: DateTime<Utc> = row.get("expires_at");
            let mfa_verified_at: Option<DateTime<Utc>> = row.get("mfa_verified_at");
            SessionInfo {
                id,
                created_at,
                expires_at,
                current: id == sess.id,
                mfa_verified_at,
            }
        })
        .collect();
    Ok(Json(sessions))
}

pub async fn revoke_session(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let row =
        sqlx::query("DELETE FROM sessions WHERE id=$1 AND user_id=$2 RETURNING session_token")
            .bind(id)
            .bind(sess.user_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
    if let Some(row) = row {
        let token_hash: String = row.get("session_token");
        if let Ok(mut conn) = state.redis.get().await {
            let key = format!("session:{token_hash}");
            let _: Result<(), _> = conn.del(&key).await;
        }
    }
    Ok(Json(serde_json::json!({"status": "ok"})))
}

pub async fn revoke_other_sessions(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<serde_json::Value>, ApiError> {
    let rows =
        sqlx::query("DELETE FROM sessions WHERE user_id=$1 AND id<>$2 RETURNING session_token")
            .bind(sess.user_id)
            .bind(sess.id)
            .fetch_all(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
    if let Ok(mut conn) = state.redis.get().await {
        for row in rows {
            let token_hash: String = row.get("session_token");
            let key = format!("session:{token_hash}");
            let _: Result<(), _> = conn.del(&key).await;
        }
    }
    Ok(Json(serde_json::json!({"status": "ok"})))
}

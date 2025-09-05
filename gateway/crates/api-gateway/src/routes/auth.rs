use anyhow::anyhow;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::{
    extract::{Query, State},
    http::{header, HeaderMap},
    response::IntoResponse,
    Json,
};
use password_hash::{
    rand_core::{OsRng, RngCore},
    SaltString,
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::{auth::SessionAuth, errors::ApiError};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{Duration, Utc};

#[derive(Deserialize)]
pub struct AuthRequest {
    pub email: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct UserResponse {
    pub id: Uuid,
    pub email: String,
}

const SESSION_TTL_SECS: i64 = 60 * 60 * 24 * 7; // 7 days

async fn create_session(state: &AppState, user_id: Uuid, mfa_passed: bool) -> Result<String, ApiError> {
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let token = hex::encode(raw);
    let expires_at = Utc::now() + Duration::seconds(SESSION_TTL_SECS);

    sqlx::query("INSERT INTO sessions (user_id, session_token, expires_at) VALUES ($1,$2,$3)")
        .bind(user_id)
        .bind(&token)
        .bind(expires_at)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("session:{token}");
        let val = format!("{}:{}", user_id, if mfa_passed { 1 } else { 0 });
        let _: Result<(), _> = conn.set_ex(key, val, SESSION_TTL_SECS as u64).await;
    }

    Ok(token)
}

pub async fn register(
    State(state): State<AppState>,
    Json(payload): Json<AuthRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let email = payload.email.to_lowercase();
    let salt = SaltString::generate(&mut OsRng);
    let phc = Argon2::default()
        .hash_password(payload.password.as_bytes(), &salt)
        .map_err(|e| ApiError::Anyhow(anyhow!("argon2: {:?}", e)))?
        .to_string();

    let user_id: Uuid =
        sqlx::query_scalar("INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id")
            .bind(&email)
            .bind(phc.as_bytes())
            .fetch_one(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Registration does not imply MFA; start with mfa_passed = false
    let token = create_session(&state, user_id, false).await?;
    let mut headers = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure { "; Secure" } else { "" };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    let body = Json(UserResponse { id: user_id, email });
    Ok((headers, body))
}

pub async fn login(
    State(state): State<AppState>,
    Json(payload): Json<AuthRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let email = payload.email.to_lowercase();
    let row = sqlx::query("SELECT id, password_hash FROM users WHERE email=$1")
        .bind(&email)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let row = row.ok_or(ApiError::Unauthorized)?;
    let user_id: Uuid = row.get("id");
    let hash_bytes: Vec<u8> = row.get("password_hash");
    let hash_str = std::str::from_utf8(&hash_bytes).map_err(|e| ApiError::Anyhow(e.into()))?;
    let parsed = PasswordHash::new(hash_str)
        .map_err(|e| ApiError::Anyhow(anyhow!("password hash: {:?}", e)))?;
    if Argon2::default()
        .verify_password(payload.password.as_bytes(), &parsed)
        .is_err()
    {
        return Err(ApiError::Unauthorized);
    }

    // Password login alone does not satisfy MFA
    let token = create_session(&state, user_id, false).await?;
    let mut headers = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure { "; Secure" } else { "" };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    let body = Json(UserResponse { id: user_id, email });
    Ok((headers, body))
}

pub async fn logout(
    State(state): State<AppState>,
    SessionAuth(_): SessionAuth,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let cookie = headers
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if let Some(token) = cookie.split(';').find_map(|s| {
        let s = s.trim();
        s.strip_prefix("session=")
    }) {
        let _ = sqlx::query("DELETE FROM sessions WHERE session_token = $1")
            .bind(token)
            .execute(&state.db)
            .await;
        if let Ok(mut conn) = state.redis.get().await {
            let key = format!("session:{token}");
            let _: Result<(), _> = conn.del(key).await;
        }
    }

    let mut out = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure { "; Secure" } else { "" };
    out.insert(
        header::SET_COOKIE,
        format!("session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax{}", secure_suffix)
            .parse()
            .unwrap(),
    );
    Ok((out, Json(serde_json::json!({"status": "ok"}))))
}

pub async fn me(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<UserResponse>, ApiError> {
    let row = sqlx::query("SELECT id, email FROM users WHERE id=$1")
        .bind(sess.user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let user_id: Uuid = row.get("id");
    let email: String = row.get("email");
    Ok(Json(UserResponse { id: user_id, email }))
}

#[derive(Deserialize)]
pub struct PasskeyChallengeParams {
    pub email: String,
}

#[derive(Serialize)]
pub struct PasskeyChallengeResponse {
    pub challenge: String,
    #[serde(rename = "allowCredentials")]
    pub allow_credentials: Vec<String>,
}

pub async fn passkey_challenge(
    State(state): State<AppState>,
    Query(params): Query<PasskeyChallengeParams>,
) -> Result<Json<PasskeyChallengeResponse>, ApiError> {
    let email = params.email.to_lowercase();
    let row = sqlx::query("SELECT id FROM users WHERE email=$1")
        .bind(&email)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let row = row.ok_or(ApiError::Unauthorized)?;
    let user_id: Uuid = row.get("id");

    let creds: Vec<String> =
        sqlx::query_scalar("SELECT credential_id FROM passkeys WHERE user_id=$1")
            .bind(user_id)
            .fetch_all(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;

    let mut raw = [0u8; 32];
    OsRng.fill_bytes(&mut raw);
    let challenge = URL_SAFE_NO_PAD.encode(raw);

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("passkey:login:{challenge}");
        let val = user_id.to_string();
        let _: Result<(), _> = conn.set_ex(key, val, 300).await;
    }

    Ok(Json(PasskeyChallengeResponse {
        challenge,
        allow_credentials: creds,
    }))
}

#[derive(Deserialize)]
pub struct PasskeyVerifyRequest {
    pub email: String,
    pub credential_id: String,
    pub challenge: String,
    pub sign_count: i64,
}

pub async fn passkey_verify(
    State(state): State<AppState>,
    Json(req): Json<PasskeyVerifyRequest>,
) -> Result<impl IntoResponse, ApiError> {
    let email = req.email.to_lowercase();
    let row = sqlx::query("SELECT id FROM users WHERE email=$1")
        .bind(&email)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let row = row.ok_or(ApiError::Unauthorized)?;
    let user_id: Uuid = row.get("id");

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("passkey:login:{}", req.challenge);
        match conn.get::<_, Option<String>>(&key).await {
            Ok(Some(v)) if v == user_id.to_string() => {
                let _: Result<(), _> = conn.del(&key).await;
            }
            _ => return Err(ApiError::Unauthorized),
        }
    } else {
        return Err(ApiError::Unauthorized);
    }

    let row =
        sqlx::query("SELECT id, sign_counter FROM passkeys WHERE user_id=$1 AND credential_id=$2")
            .bind(user_id)
            .bind(&req.credential_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
    let row = row.ok_or(ApiError::Unauthorized)?;
    let passkey_id: Uuid = row.get("id");
    let current_counter: i64 = row.get("sign_counter");
    if req.sign_count <= current_counter {
        return Err(ApiError::Unauthorized);
    }

    sqlx::query("UPDATE passkeys SET sign_counter=$1, last_used_at=now() WHERE id=$2")
        .bind(req.sign_count)
        .bind(passkey_id)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Passkey verification is a strong factor; mark session as MFA-passed
    let token = create_session(&state, user_id, true).await?;
    let mut headers = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure { "; Secure" } else { "" };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    let body = Json(UserResponse { id: user_id, email });
    Ok((headers, body))
}

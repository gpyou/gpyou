use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::{
    extract::{State},
    http::{header, HeaderMap},
    Json, response::IntoResponse,
};
use password_hash::{
    rand_core::{OsRng, RngCore},
    SaltString,
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;
use anyhow::anyhow;

use super::AppState;
use crate::{errors::ApiError, auth::SessionAuth};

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

async fn create_session(state: &AppState, user_id: Uuid) -> Result<String, ApiError> {
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let token = hex::encode(raw);

    sqlx::query("INSERT INTO sessions (user_id, session_token) VALUES ($1,$2)")
        .bind(user_id)
        .bind(&token)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("session:{token}");
        let val = format!("{}:{}", user_id, 0);
        let _: Result<(), _> = conn.set_ex(key, val, 300).await;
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

    let user_id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (email, password_hash) VALUES ($1,$2) RETURNING id",
    )
    .bind(&email)
    .bind(phc.as_bytes())
    .fetch_one(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let token = create_session(&state, user_id).await?;
    let mut headers = HeaderMap::new();
    headers.insert(
        header::SET_COOKIE,
        format!("session={}; HttpOnly; Path=/; SameSite=Lax", token)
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

    let token = create_session(&state, user_id).await?;
    let mut headers = HeaderMap::new();
    headers.insert(
        header::SET_COOKIE,
        format!("session={}; HttpOnly; Path=/; SameSite=Lax", token)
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

    if let Some(token) = cookie
        .split(';')
        .find_map(|s| {
            let s = s.trim();
            s.strip_prefix("session=")
        })
    {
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
    out.insert(
        header::SET_COOKIE,
        "session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax".parse().unwrap(),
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


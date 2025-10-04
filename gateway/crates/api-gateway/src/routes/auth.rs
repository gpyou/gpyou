use anyhow::anyhow;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::{
    extract::{Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Redirect},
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
use crate::{
    auth::{session::hash_session_token, SessionAuth},
    billing,
    config::Config,
    errors::ApiError,
    receipts::load_hmac_key,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use ring::{hmac, signature};
use sha2::{Digest, Sha256};

#[derive(Deserialize)]
pub struct AuthRequest {
    pub email: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct UserResponse {
    pub id: Uuid,
    pub email: String,
    pub is_admin: bool,
}

const SESSION_TTL_SECS: i64 = 60 * 60 * 24 * 7; // 7 days

fn should_expose_magic_link_token(cfg: &Config) -> bool {
    if !cfg.dev_magic_link_expose_token {
        return false;
    }

    match std::env::var("ENV") {
        Ok(value) => !value.eq_ignore_ascii_case("production"),
        Err(_) => false,
    }
}

async fn create_session(
    state: &AppState,
    user_id: Uuid,
    mfa_passed: bool,
) -> Result<String, ApiError> {
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let token = hex::encode(raw);
    let token_hash = hash_session_token(&token);
    let expires_at = Utc::now() + Duration::seconds(SESSION_TTL_SECS);

    billing::ledger::ensure_account(&state.db, user_id)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let session_id: Uuid = sqlx::query_scalar(
        "INSERT INTO sessions (user_id, session_token, expires_at, mfa_verified_at) VALUES ($1,$2,$3,$4) RETURNING id",
    )
    .bind(user_id)
    .bind(&token_hash)
    .bind(expires_at)
    .bind(if mfa_passed { Some(Utc::now()) } else { None })
    .fetch_one(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let is_admin: bool = sqlx::query_scalar("SELECT is_admin FROM users WHERE id=$1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("session:{token_hash}");
        let val = format!(
            "{}:{}:{}:{}",
            user_id,
            if mfa_passed { 1 } else { 0 },
            session_id,
            if is_admin { 1 } else { 0 }
        );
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
    let secure_suffix = if state.cfg.cookie_secure {
        "; Secure"
    } else {
        ""
    };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    let body = Json(UserResponse {
        id: user_id,
        email,
        is_admin: false,
    });
    Ok((headers, body))
}

#[derive(Deserialize)]
pub struct MagicLinkRequest {
    pub email: String,
}

pub async fn magic_link_send(
    State(state): State<AppState>,
    Json(req): Json<MagicLinkRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let email = req.email.to_lowercase();

    let user_id: Uuid = match sqlx::query("SELECT id FROM users WHERE email=$1")
        .bind(&email)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?
    {
        Some(row) => row.get("id"),
        None => sqlx::query_scalar("INSERT INTO users (email) VALUES ($1) RETURNING id")
            .bind(&email)
            .fetch_one(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?,
    };

    // generate token payload
    let mut raw = [0u8; 32];
    OsRng.fill_bytes(&mut raw);
    let payload = URL_SAFE_NO_PAD.encode(raw);

    // sign token
    let hkey = load_hmac_key(&state.db, &state.cfg.hmac_active_kid)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let sig = URL_SAFE_NO_PAD.encode(hmac::sign(&hkey.key, payload.as_bytes()).as_ref());
    let token = format!("{payload}.{sig}");

    let expires_at = Utc::now() + Duration::minutes(15);

    sqlx::query(
        "INSERT INTO email_tokens (user_id, token, purpose, expires_at) VALUES ($1,$2,$3,$4)",
    )
    .bind(user_id)
    .bind(&sig)
    .bind("magic_link")
    .bind(expires_at)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Avoid logging raw magic-link tokens. Log a hash for correlation instead.
    let token_hash = hex::encode(Sha256::digest(sig.as_bytes()));
    tracing::info!(%email, token_sha256=%token_hash, "magic link token generated");

    let body = if should_expose_magic_link_token(&state.cfg) {
        serde_json::json!({"status": "sent", "token": token})
    } else {
        serde_json::json!({"status": "sent"})
    };
    Ok(Json(body))
}

#[cfg(test)]
mod tests {
    use super::should_expose_magic_link_token;
    use crate::config::Config;
    use once_cell::sync::Lazy;
    use std::sync::Mutex;

    static ENV_GUARD: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

    fn with_env(env: Option<&str>, f: impl FnOnce()) {
        let _guard = ENV_GUARD.lock().expect("env guard lock");
        let prev = std::env::var("ENV").ok();

        match env {
            Some(value) => std::env::set_var("ENV", value),
            None => std::env::remove_var("ENV"),
        }

        f();

        match prev {
            Some(value) => std::env::set_var("ENV", value),
            None => std::env::remove_var("ENV"),
        }
    }

    #[test]
    fn magic_link_token_hidden_when_env_unset() {
        with_env(None, || {
            let cfg = Config::default();
            assert!(!should_expose_magic_link_token(&cfg));

            let mut cfg = Config::default();
            cfg.dev_magic_link_expose_token = true;
            assert!(!should_expose_magic_link_token(&cfg));
        });
    }

    #[test]
    fn magic_link_token_hidden_in_production_env_any_case() {
        for value in ["production", "Production", "PRODUCTION"] {
            with_env(Some(value), || {
                let mut cfg = Config::default();
                cfg.dev_magic_link_expose_token = true;
                assert!(!should_expose_magic_link_token(&cfg));
            });
        }
    }

    #[test]
    fn magic_link_token_visible_when_dev_flag_enabled() {
        with_env(Some("development"), || {
            let mut cfg = Config::default();
            cfg.dev_magic_link_expose_token = true;
            assert!(should_expose_magic_link_token(&cfg));
        });
    }
}

#[derive(Deserialize)]
pub struct MagicLinkParams {
    pub token: String,
}

pub async fn magic_link_verify(
    State(state): State<AppState>,
    Query(params): Query<MagicLinkParams>,
) -> Result<impl IntoResponse, ApiError> {
    let parts: Vec<&str> = params.token.split('.').collect();
    if parts.len() != 2 {
        return Err(ApiError::Unauthorized);
    }
    let payload = parts[0];
    let sig = parts[1];

    let hkey = load_hmac_key(&state.db, &state.cfg.hmac_active_kid)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let expected = URL_SAFE_NO_PAD.encode(hmac::sign(&hkey.key, payload.as_bytes()).as_ref());
    if sig != expected {
        return Err(ApiError::Unauthorized);
    }

    // Mark token as used and fetch user
    let row = sqlx::query(
        "UPDATE email_tokens SET used_at=now() WHERE token=$1 AND purpose=$2 AND expires_at > now() AND used_at IS NULL RETURNING user_id",
    )
    .bind(&sig)
    .bind("magic_link")
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let row = row.ok_or(ApiError::Unauthorized)?;
    let user_id: Uuid = row.get("user_id");

    let token = create_session(&state, user_id, false).await?;
    let mut headers = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure {
        "; Secure"
    } else {
        ""
    };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );

    let row = sqlx::query("SELECT email, is_admin FROM users WHERE id=$1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let email: String = row.get("email");
    let is_admin: bool = row.get("is_admin");
    let body = Json(UserResponse {
        id: user_id,
        email,
        is_admin,
    });
    Ok((headers, body))
}

#[derive(Deserialize)]
pub struct VerifyEmailParams {
    pub token: String,
}

pub async fn verify_email(
    State(state): State<AppState>,
    Query(params): Query<VerifyEmailParams>,
) -> Result<impl IntoResponse, ApiError> {
    let parts: Vec<&str> = params.token.split('.').collect();
    if parts.len() != 2 {
        return Err(ApiError::Unauthorized);
    }
    let payload = parts[0];
    let sig = parts[1];

    let hkey = load_hmac_key(&state.db, &state.cfg.hmac_active_kid)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let expected = URL_SAFE_NO_PAD.encode(hmac::sign(&hkey.key, payload.as_bytes()).as_ref());
    if sig != expected {
        return Err(ApiError::Unauthorized);
    }

    // Mark token as used
    let row = sqlx::query(
        "UPDATE email_tokens SET used_at=now() WHERE token=$1 AND purpose=$2 AND expires_at > now() AND used_at IS NULL RETURNING user_id",
    )
    .bind(&sig)
    .bind("verify_email")
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let _ = row.ok_or(ApiError::Unauthorized)?;

    Ok(Json(serde_json::json!({"status": "ok"})))
}

#[derive(Deserialize)]
pub struct SsoInitParams {
    // Either an organization-scoped SSO (preferred for enterprise) or a
    // simple provider name for generic login. For now we use org_id to
    // resolve issuer/client values.
    pub org_id: Uuid,
    pub next: Option<String>,
}

pub async fn sso_initiate(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SsoInitParams>,
) -> Result<impl IntoResponse, ApiError> {
    // Look up OIDC config for org
    let row =
        sqlx::query("SELECT issuer, client_id, client_secret FROM org_sso_configs WHERE org_id=$1")
            .bind(params.org_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;

    let Some(row) = row else {
        return Ok((StatusCode::BAD_REQUEST, "SSO not configured for org").into_response());
    };

    let issuer: String = row.get("issuer");
    let client_id: String = row.get("client_id");
    let client_secret: String = row.get("client_secret");

    // Discover provider endpoints
    let well_known = format!(
        "{}/.well-known/openid-configuration",
        issuer.trim_end_matches('/')
    );
    let cfg_resp = state
        .http
        .get(&well_known)
        .send()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if !cfg_resp.status().is_success() {
        return Ok((StatusCode::BAD_GATEWAY, "Issuer discovery failed").into_response());
    }
    let cfg_json: serde_json::Value = cfg_resp
        .json()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let auth_endpoint = cfg_json
        .get("authorization_endpoint")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?
        .to_string();
    let token_endpoint = cfg_json
        .get("token_endpoint")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?
        .to_string();
    let userinfo_endpoint = cfg_json
        .get("userinfo_endpoint")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let jwks_uri = cfg_json
        .get("jwks_uri")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?
        .to_string();

    // Compute redirect_uri based on request headers
    let host = headers
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("localhost");
    let scheme = headers
        .get("X-Forwarded-Proto")
        .and_then(|v| v.to_str().ok())
        .unwrap_or(if state.cfg.cookie_secure {
            "https"
        } else {
            "http"
        });
    let redirect_uri = format!("{}://{}/api/auth/sso/callback", scheme, host);

    // Create state, PKCE data, OIDC nonce, and cache ephemeral context in Redis
    let mut raw = [0u8; 16];
    OsRng.fill_bytes(&mut raw);
    let state_str = URL_SAFE_NO_PAD.encode(raw);

    // PKCE code_verifier and S256 code_challenge
    let mut ver_raw = [0u8; 32];
    OsRng.fill_bytes(&mut ver_raw);
    let code_verifier = URL_SAFE_NO_PAD.encode(ver_raw);
    let mut hasher = Sha256::new();
    hasher.update(&code_verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());

    // OIDC nonce
    let mut nonce_raw = [0u8; 16];
    OsRng.fill_bytes(&mut nonce_raw);
    let nonce = URL_SAFE_NO_PAD.encode(nonce_raw);
    let ctx = serde_json::json!({
        "org_id": params.org_id,
        "issuer": issuer,
        "client_id": client_id,
        "client_secret": client_secret,
        "token_endpoint": token_endpoint,
        "userinfo_endpoint": userinfo_endpoint,
        "redirect_uri": redirect_uri,
        "jwks_uri": jwks_uri,
        "code_verifier": code_verifier,
        "nonce": nonce,
        "next": params.next,
    })
    .to_string();
    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("sso:state:{}", state_str);
        let _: Result<(), _> = conn.set_ex(key, ctx, 600).await; // 10 min TTL
    }

    // Build authorization URL
    let mut url = reqwest::Url::parse(&auth_endpoint).map_err(|e| ApiError::Anyhow(e.into()))?;
    {
        let mut qp = url.query_pairs_mut();
        qp.append_pair("response_type", "code");
        qp.append_pair("client_id", &client_id);
        qp.append_pair("redirect_uri", &redirect_uri);
        qp.append_pair("scope", "openid email profile");
        qp.append_pair("state", &state_str);
        qp.append_pair("code_challenge", &challenge);
        qp.append_pair("code_challenge_method", "S256");
        qp.append_pair("nonce", &nonce);
    }

    Ok(Redirect::to(url.as_str()).into_response())
}

#[derive(Deserialize)]
pub struct SsoCallbackParams {
    pub code: String,
    pub state: String,
}

pub async fn sso_callback(
    State(state): State<AppState>,
    Query(params): Query<SsoCallbackParams>,
) -> Result<impl IntoResponse, ApiError> {
    // Load and consume state from Redis
    let ctx_opt = if let Ok(mut conn) = state.redis.get().await {
        let key = format!("sso:state:{}", params.state);
        // Get then delete
        let val: Option<String> = conn.get(&key).await.unwrap_or(None);
        let _: Result<(), _> = conn.del(&key).await; // best effort
        val
    } else {
        None
    };
    let ctx_str = ctx_opt.ok_or(ApiError::Unauthorized)?;
    let ctx: serde_json::Value =
        serde_json::from_str(&ctx_str).map_err(|_| ApiError::Unauthorized)?;
    let issuer = ctx
        .get("issuer")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    let client_id = ctx
        .get("client_id")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    let client_secret = ctx
        .get("client_secret")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    let token_endpoint = ctx
        .get("token_endpoint")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    let userinfo_endpoint = ctx
        .get("userinfo_endpoint")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let redirect_uri = ctx
        .get("redirect_uri")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    let jwks_uri = ctx
        .get("jwks_uri")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    let code_verifier = ctx
        .get("code_verifier")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    let nonce_expected = ctx
        .get("nonce")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;

    // Exchange code for tokens
    let form = [
        ("grant_type", "authorization_code"),
        ("code", params.code.as_str()),
        ("redirect_uri", redirect_uri),
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("code_verifier", code_verifier),
    ];
    let resp = state
        .http
        .post(token_endpoint)
        .form(&form)
        .send()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if !resp.status().is_success() {
        return Err(ApiError::Unauthorized);
    }
    let token_set: serde_json::Value = resp.json().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    let access_token = token_set.get("access_token").and_then(|v| v.as_str());
    let id_token = token_set.get("id_token").and_then(|v| v.as_str());

    // Fetch user info (prefer userinfo endpoint via access token)
    // Require a signed ID token and verify it with the issuer's JWKS
    let idt = id_token.ok_or(ApiError::Unauthorized)?;
    let claims = verify_id_token_with_jwks(
        &state,
        idt,
        jwks_uri,
        issuer,
        client_id,
        Some(nonce_expected),
    )
    .await?;

    let sub = claims
        .get("sub")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    // Prefer email in ID token, else fall back to userinfo if available
    let email = if let Some(e) = claims.get("email").and_then(|v| v.as_str()) {
        e.to_lowercase()
    } else if let Some(at) = access_token {
        if userinfo_endpoint.is_empty() {
            return Err(ApiError::Unauthorized);
        }
        let ui_resp = state
            .http
            .get(userinfo_endpoint)
            .bearer_auth(at)
            .send()
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        if !ui_resp.status().is_success() {
            return Err(ApiError::Unauthorized);
        }
        let ui: serde_json::Value = ui_resp
            .json()
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        ui.get("email")
            .and_then(|v| v.as_str())
            .ok_or(ApiError::Unauthorized)?
            .to_lowercase()
    } else {
        return Err(ApiError::Unauthorized);
    };

    let provider = issuer.to_string();
    let provider_id = sub.to_string();

    // Link or create the user and identity mapping
    let user_id = if let Some(row) =
        sqlx::query("SELECT user_id FROM user_identities WHERE provider=$1 AND provider_id=$2")
            .bind(&provider)
            .bind(&provider_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?
    {
        row.get("user_id")
    } else {
        let user_id: Uuid = match sqlx::query("SELECT id FROM users WHERE email=$1")
            .bind(&email)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?
        {
            Some(row) => row.get("id"),
            None => sqlx::query_scalar("INSERT INTO users (email) VALUES ($1) RETURNING id")
                .bind(&email)
                .fetch_one(&state.db)
                .await
                .map_err(|e| ApiError::Anyhow(e.into()))?,
        };

        sqlx::query(
            "INSERT INTO user_identities (user_id, provider, provider_id) VALUES ($1,$2,$3) ON CONFLICT (provider, provider_id) DO NOTHING",
        )
        .bind(user_id)
        .bind(&provider)
        .bind(&provider_id)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        user_id
    };

    // Create a session marked as MFA-passed (SSO)
    let token = create_session(&state, user_id, true).await?;
    let mut headers = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure {
        "; Secure"
    } else {
        ""
    };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    // Final redirect to `next` if present and safe; else return JSON body
    if let Some(next) = ctx.get("next").and_then(|v| v.as_str()) {
        if next.starts_with('/') && !next.starts_with("//") {
            return Ok((headers, Redirect::to(next)).into_response());
        }
    }
    let is_admin: bool = sqlx::query_scalar("SELECT is_admin FROM users WHERE id=$1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let body = Json(UserResponse {
        id: user_id,
        email,
        is_admin,
    });
    Ok((headers, body).into_response())
}

pub async fn dev_login(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let allow_dev_override = cfg!(debug_assertions)
        || std::env::var("ENV")
            .map(|v| v != "production")
            .unwrap_or(false);
    if !allow_dev_override {
        return Err(ApiError::Unauthorized);
    }

    let authz = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let token = authz.strip_prefix("Bearer ").unwrap_or("").trim();
    let dev_key = state.cfg.dev_override_api_key.clone().unwrap_or_default();
    if token.is_empty() || token != dev_key {
        return Err(ApiError::Unauthorized);
    }

    let row = sqlx::query(
        "SELECT id, email FROM users WHERE is_admin = true ORDER BY created_at LIMIT 1",
    )
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let (user_id, email): (Uuid, String) = if let Some(row) = row {
        (row.get("id"), row.get("email"))
    } else {
        let email = "dev-admin@example.com".to_string();
        let user_id: Uuid = sqlx::query_scalar(
            "INSERT INTO users (email, is_admin) VALUES ($1, true) RETURNING id",
        )
        .bind(&email)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
        (user_id, email)
    };

    let token = create_session(&state, user_id, true).await?;
    let mut out = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure {
        "; Secure"
    } else {
        ""
    };
    out.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    Ok((
        out,
        Json(UserResponse {
            id: user_id,
            email,
            is_admin: true,
        }),
    ))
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
    let secure_suffix = if state.cfg.cookie_secure {
        "; Secure"
    } else {
        ""
    };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    let is_admin: bool = sqlx::query_scalar("SELECT is_admin FROM users WHERE id=$1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let body = Json(UserResponse {
        id: user_id,
        email,
        is_admin,
    });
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
        let token_hash = hash_session_token(token);
        let _ = sqlx::query("DELETE FROM sessions WHERE session_token = $1")
            .bind(&token_hash)
            .execute(&state.db)
            .await;
        if let Ok(mut conn) = state.redis.get().await {
            let key = format!("session:{token_hash}");
            let _: Result<(), _> = conn.del(key).await;
        }
    }

    let mut out = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure {
        "; Secure"
    } else {
        ""
    };
    out.insert(
        header::SET_COOKIE,
        format!(
            "session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax{}",
            secure_suffix
        )
        .parse()
        .unwrap(),
    );
    Ok((out, Json(serde_json::json!({"status": "ok"}))))
}

pub async fn me(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<UserResponse>, ApiError> {
    let row = sqlx::query("SELECT id, email, is_admin FROM users WHERE id=$1")
        .bind(sess.user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let user_id: Uuid = row.get("id");
    let email: String = row.get("email");
    let is_admin: bool = row.get("is_admin");
    Ok(Json(UserResponse {
        id: user_id,
        email,
        is_admin,
    }))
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
    // WebAuthn assertion fields (base64url, no padding)
    pub client_data_json: String,
    pub authenticator_data: String,
    pub signature: String,
    // For backward compatibility; ignored in favor of authenticator_data counter
    pub sign_count: Option<i64>,
}

pub async fn passkey_verify(
    State(state): State<AppState>,
    headers: HeaderMap,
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

    let row = sqlx::query(
        "SELECT id, public_key, sign_counter FROM passkeys WHERE user_id=$1 AND credential_id=$2",
    )
    .bind(user_id)
    .bind(&req.credential_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let row = row.ok_or(ApiError::Unauthorized)?;
    let passkey_id: Uuid = row.get("id");
    let stored_public_key: String = row.get("public_key");
    let current_counter: i64 = row.get("sign_counter");

    // Decode client-provided WebAuthn data
    let client_data = URL_SAFE_NO_PAD
        .decode(req.client_data_json.as_bytes())
        .map_err(|_| ApiError::Unauthorized)?;
    let authenticator_data = URL_SAFE_NO_PAD
        .decode(req.authenticator_data.as_bytes())
        .map_err(|_| ApiError::Unauthorized)?;
    let signature = URL_SAFE_NO_PAD
        .decode(req.signature.as_bytes())
        .map_err(|_| ApiError::Unauthorized)?;

    // Parse clientDataJSON to ensure type and challenge match
    #[derive(Deserialize)]
    struct ClientData {
        #[serde(rename = "type")]
        typ: String,
        challenge: String,
        origin: Option<String>,
    }
    let client_data_json: ClientData =
        serde_json::from_slice(&client_data).map_err(|_| ApiError::Unauthorized)?;
    if client_data_json.typ != "webauthn.get" {
        return Err(ApiError::Unauthorized);
    }
    // Compare challenges as raw bytes
    let challenge_bytes_req = URL_SAFE_NO_PAD
        .decode(req.challenge.as_bytes())
        .map_err(|_| ApiError::Unauthorized)?;
    let challenge_bytes_client = URL_SAFE_NO_PAD
        .decode(client_data_json.challenge.as_bytes())
        .map_err(|_| ApiError::Unauthorized)?;
    if challenge_bytes_req != challenge_bytes_client {
        return Err(ApiError::Unauthorized);
    }

    // Best-effort RP ID check using Origin/Host header if available
    // authenticatorData layout: 32 bytes rpIdHash | 1 byte flags | 4 bytes signCount | ...
    if authenticator_data.len() < 37 {
        return Err(ApiError::Unauthorized);
    }
    let rp_id_hash = &authenticator_data[0..32];
    let flags = authenticator_data[32];
    let sig_count_bytes = &authenticator_data[33..37];
    let new_count = u32::from_be_bytes([
        sig_count_bytes[0],
        sig_count_bytes[1],
        sig_count_bytes[2],
        sig_count_bytes[3],
    ]) as i64;

    if let Some(client_sign_count) = req.sign_count {
        // This legacy field is only logged because authenticator_data's counter is the source of truth.
        tracing::debug!(
            client_sign_count,
            authenticator_sign_count = new_count,
            stored_sign_counter = current_counter,
            "passkey_verify request included legacy sign_count",
        );
    }

    // UP (User Present) must be set
    if flags & 0x01 == 0 {
        return Err(ApiError::Unauthorized);
    }
    // Optionally require UV if your policy needs it: (flags & 0x04) != 0

    // Derive rpId from Origin or Host and compare hash when possible
    let rp_id_opt = client_data_json
        .origin
        .as_ref()
        .and_then(|o| extract_host_from_origin(o))
        .or_else(|| {
            headers
                .get(header::HOST)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string())
                .and_then(|h| Some(strip_port(&h)))
        });
    if let Some(rp_id) = rp_id_opt {
        let mut hasher = Sha256::new();
        hasher.update(rp_id.as_bytes());
        let want = hasher.finalize();
        if want.as_slice() != rp_id_hash {
            return Err(ApiError::Unauthorized);
        }
    }

    // Compute clientDataJSON hash
    let mut hasher = Sha256::new();
    hasher.update(&client_data);
    let client_data_hash = hasher.finalize();

    // Verify signature over authenticatorData || SHA256(clientDataJSON)
    let mut signed = Vec::with_capacity(authenticator_data.len() + client_data_hash.len());
    signed.extend_from_slice(&authenticator_data);
    signed.extend_from_slice(&client_data_hash);

    // Prepare a SPKI public key from stored representation
    let spki = match to_spki_der(&stored_public_key) {
        Ok(v) => v,
        Err(_) => return Err(ApiError::Unauthorized),
    };
    let verifier = signature::UnparsedPublicKey::new(&signature::ECDSA_P256_SHA256_ASN1, &spki);
    verifier
        .verify(&signed, &signature)
        .map_err(|_| ApiError::Unauthorized)?;

    // Validate monotonic counter from authenticator_data
    if new_count <= current_counter {
        return Err(ApiError::Unauthorized);
    }

    sqlx::query("UPDATE passkeys SET sign_counter=$1, last_used_at=now() WHERE id=$2")
        .bind(new_count)
        .bind(passkey_id)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Passkey verification is a strong factor; mark session as MFA-passed
    let token = create_session(&state, user_id, true).await?;
    let mut headers = HeaderMap::new();
    let secure_suffix = if state.cfg.cookie_secure {
        "; Secure"
    } else {
        ""
    };
    headers.insert(
        header::SET_COOKIE,
        format!(
            "session={}; Max-Age={}; HttpOnly; Path=/; SameSite=Lax{}",
            token, SESSION_TTL_SECS, secure_suffix
        )
        .parse()
        .unwrap(),
    );
    let is_admin: bool = sqlx::query_scalar("SELECT is_admin FROM users WHERE id=$1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let body = Json(UserResponse {
        id: user_id,
        email,
        is_admin,
    });
    Ok((headers, body))
}

// Helpers to parse/normalize public keys and origins without adding heavy deps
fn strip_port(host: &str) -> String {
    host.split(':').next().unwrap_or(host).to_string()
}

fn extract_host_from_origin(origin: &str) -> Option<String> {
    // Very small parser: scheme://host[:port]/...
    let s = origin.trim();
    let parts: Vec<&str> = s.split("//").collect();
    let after = if parts.len() == 2 { parts[1] } else { parts[0] };
    let host = after.split('/').next().unwrap_or("");
    if host.is_empty() {
        None
    } else {
        Some(strip_port(host))
    }
}

fn to_spki_der(stored: &str) -> Result<Vec<u8>, ()> {
    // Accept a few formats:
    // 1) JWK JSON { kty: "EC", crv: "P-256", x, y } where x,y are base64url
    // 2) base64url of raw uncompressed point (0x04 || X || Y)
    // 3) base64url or base64 of DER-encoded SPKI

    // Try JWK
    if stored.trim_start().starts_with('{') {
        #[derive(Deserialize)]
        struct Jwk {
            kty: String,
            crv: String,
            x: String,
            y: String,
        }
        let jwk: Jwk = serde_json::from_str(stored).map_err(|_| ())?;
        if jwk.kty != "EC" || jwk.crv != "P-256" {
            return Err(());
        }
        let x = URL_SAFE_NO_PAD.decode(jwk.x.as_bytes()).map_err(|_| ())?;
        let y = URL_SAFE_NO_PAD.decode(jwk.y.as_bytes()).map_err(|_| ())?;
        if x.len() != 32 || y.len() != 32 {
            return Err(());
        }
        let mut raw = Vec::with_capacity(65);
        raw.push(0x04);
        raw.extend_from_slice(&x);
        raw.extend_from_slice(&y);
        return Ok(ec_point_to_spki(&raw));
    }

    // Try base64url no pad decode
    if let Ok(bytes) = URL_SAFE_NO_PAD.decode(stored.as_bytes()) {
        return decode_maybe_spki_or_point(bytes);
    }
    // Try standard base64 with padding
    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(stored.as_bytes()) {
        return decode_maybe_spki_or_point(bytes);
    }
    Err(())
}

fn decode_maybe_spki_or_point(bytes: Vec<u8>) -> Result<Vec<u8>, ()> {
    if bytes.len() == 65 && bytes[0] == 0x04 {
        return Ok(ec_point_to_spki(&bytes));
    }
    // Heuristic: DER SEQUENCE starts with 0x30
    if !bytes.is_empty() && bytes[0] == 0x30 {
        return Ok(bytes);
    }
    Err(())
}

fn ec_point_to_spki(uncompressed: &[u8]) -> Vec<u8> {
    // Build minimal SPKI for id-ecPublicKey + secp256r1
    // AlgorithmIdentifier: SEQUENCE(OID 1.2.840.10045.2.1, OID 1.2.840.10045.3.1.7)
    const ALG_ID: &[u8] = &[
        0x30, 0x13, // SEQ len 19
        0x06, 0x07, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x02, 0x01, // 1.2.840.10045.2.1
        0x06, 0x08, 0x2A, 0x86, 0x48, 0xCE, 0x3D, 0x03, 0x01, 0x07, // 1.2.840.10045.3.1.7
    ];
    // BIT STRING header: 0x03, len, 0 unused bits, then key bytes
    let bit_str_len = 1 + uncompressed.len();
    let bit_str_len_enc = if bit_str_len < 128 {
        vec![bit_str_len as u8]
    } else {
        vec![0x81, bit_str_len as u8]
    };
    let mut spki = Vec::with_capacity(2 + ALG_ID.len() + 2 + bit_str_len);
    let total_len = ALG_ID.len() + 2 + bit_str_len_enc.len() + bit_str_len;
    spki.push(0x30);
    if total_len < 128 {
        spki.push(total_len as u8);
    } else {
        spki.extend_from_slice(&[0x81, total_len as u8]);
    }
    spki.extend_from_slice(ALG_ID);
    spki.push(0x03);
    spki.extend_from_slice(&bit_str_len_enc);
    spki.push(0x00); // unused bits
    spki.extend_from_slice(uncompressed);
    spki
}

// Verify an ID token using the issuer's JWKS and return its claims on success.
async fn verify_id_token_with_jwks(
    state: &AppState,
    id_token: &str,
    jwks_uri: &str,
    expected_iss: &str,
    expected_aud: &str,
    expected_nonce: Option<&str>,
) -> Result<serde_json::Value, ApiError> {
    // Parse JOSE header to determine algorithm and key id
    let header = decode_header(id_token).map_err(|_| ApiError::Unauthorized)?;
    let alg = match header.alg {
        Algorithm::RS256 => Algorithm::RS256,
        Algorithm::ES256 => Algorithm::ES256,
        _ => return Err(ApiError::Unauthorized),
    };
    let kid = header.kid;

    // Fetch JWKS, with a short cache in Redis
    let jwks_value: serde_json::Value = if let Ok(mut conn) = state.redis.get().await {
        let cache_key = format!("jwks:{}", jwks_uri);
        if let Ok(Some(s)) = conn.get::<_, Option<String>>(&cache_key).await {
            serde_json::from_str(&s).map_err(|_| ApiError::Unauthorized)?
        } else {
            let resp = state
                .http
                .get(jwks_uri)
                .send()
                .await
                .map_err(|e| ApiError::Anyhow(e.into()))?;
            if !resp.status().is_success() {
                return Err(ApiError::Unauthorized);
            }
            let v: serde_json::Value = resp.json().await.map_err(|e| ApiError::Anyhow(e.into()))?;
            let _: Result<(), _> = conn.set_ex(&cache_key, v.to_string(), 300).await;
            v
        }
    } else {
        let resp = state
            .http
            .get(jwks_uri)
            .send()
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        if !resp.status().is_success() {
            return Err(ApiError::Unauthorized);
        }
        resp.json().await.map_err(|e| ApiError::Anyhow(e.into()))?
    };

    let keys = jwks_value
        .get("keys")
        .and_then(|k| k.as_array())
        .ok_or(ApiError::Unauthorized)?;
    let mut decoding_key: Option<DecodingKey> = None;

    for k in keys {
        let kty = k.get("kty").and_then(|v| v.as_str()).unwrap_or("");
        let this_kid = k.get("kid").and_then(|v| v.as_str());
        let this_alg = k.get("alg").and_then(|v| v.as_str());
        if kty == "RSA" && alg == Algorithm::RS256 {
            if let (Some(n), Some(e)) = (
                k.get("n").and_then(|v| v.as_str()),
                k.get("e").and_then(|v| v.as_str()),
            ) {
                // Match by kid when present; otherwise, accept first matching alg
                let kid_ok = match (&kid, this_kid) {
                    (Some(want), Some(have)) => want == have,
                    (None, _) => true,
                    _ => false,
                };
                let alg_ok = this_alg.map(|a| a == "RS256").unwrap_or(true);
                if kid_ok && alg_ok {
                    decoding_key = Some(
                        DecodingKey::from_rsa_components(n, e)
                            .map_err(|_| ApiError::Unauthorized)?,
                    );
                    break;
                }
            }
        } else if kty == "EC" && alg == Algorithm::ES256 {
            if let (Some(crv), Some(x), Some(y)) = (
                k.get("crv").and_then(|v| v.as_str()),
                k.get("x").and_then(|v| v.as_str()),
                k.get("y").and_then(|v| v.as_str()),
            ) {
                if crv != "P-256" {
                    continue;
                }
                let kid_ok = match (&kid, this_kid) {
                    (Some(want), Some(have)) => want == have,
                    (None, _) => true,
                    _ => false,
                };
                let alg_ok = this_alg.map(|a| a == "ES256").unwrap_or(true);
                if !kid_ok || !alg_ok {
                    continue;
                }
                let x = URL_SAFE_NO_PAD
                    .decode(x.as_bytes())
                    .or_else(|_| base64::engine::general_purpose::STANDARD.decode(x.as_bytes()))
                    .map_err(|_| ApiError::Unauthorized)?;
                let y = URL_SAFE_NO_PAD
                    .decode(y.as_bytes())
                    .or_else(|_| base64::engine::general_purpose::STANDARD.decode(y.as_bytes()))
                    .map_err(|_| ApiError::Unauthorized)?;
                if x.len() != 32 || y.len() != 32 {
                    continue;
                }
                let mut uncompressed = Vec::with_capacity(65);
                uncompressed.push(0x04);
                uncompressed.extend_from_slice(&x);
                uncompressed.extend_from_slice(&y);
                let spki = ec_point_to_spki(&uncompressed);
                decoding_key = Some(DecodingKey::from_ec_der(&spki));
                break;
            }
        }
    }

    let decoding_key = decoding_key.ok_or(ApiError::Unauthorized)?;

    // Verify signature, then validate claims manually (iss, aud, nonce, exp)
    let mut validation = Validation::new(alg);
    validation.validate_exp = false; // we'll check exp manually to avoid strict claim typing
    let data = decode::<serde_json::Value>(id_token, &decoding_key, &validation)
        .map_err(|_| ApiError::Unauthorized)?;
    let claims = data.claims;

    // iss
    let iss = claims
        .get("iss")
        .and_then(|v| v.as_str())
        .ok_or(ApiError::Unauthorized)?;
    if iss != expected_iss {
        return Err(ApiError::Unauthorized);
    }

    // aud: string or array
    let aud_ok = match claims.get("aud") {
        Some(serde_json::Value::String(s)) => s == expected_aud,
        Some(serde_json::Value::Array(arr)) => arr.iter().any(|v| v.as_str() == Some(expected_aud)),
        _ => false,
    };
    if !aud_ok {
        return Err(ApiError::Unauthorized);
    }

    // nonce
    if let Some(want) = expected_nonce {
        let got = claims
            .get("nonce")
            .and_then(|v| v.as_str())
            .ok_or(ApiError::Unauthorized)?;
        if got != want {
            return Err(ApiError::Unauthorized);
        }
    }

    // Time validation with leeway
    const SSO_SKEW_SECS: i64 = 300; // 5 minutes
    let now = Utc::now().timestamp();
    if let Some(exp) = claims.get("exp").and_then(|v| v.as_i64()) {
        if exp + SSO_SKEW_SECS <= now {
            return Err(ApiError::Unauthorized);
        }
    }
    if let Some(nbf) = claims.get("nbf").and_then(|v| v.as_i64()) {
        if nbf - SSO_SKEW_SECS > now {
            return Err(ApiError::Unauthorized);
        }
    }
    if let Some(iat) = claims.get("iat").and_then(|v| v.as_i64()) {
        if iat - SSO_SKEW_SECS > now {
            return Err(ApiError::Unauthorized);
        }
    }

    Ok(claims)
}

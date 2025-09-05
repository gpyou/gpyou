use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Utc};
use password_hash::rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::{auth::SessionAuth, errors::ApiError};

#[derive(Serialize)]
pub struct OrgSsoConfig {
    pub issuer: String,
    pub client_id: String,
    pub domain: Option<String>,
    pub scim_url: Option<String>,
    #[serde(rename = "scimToken")]
    pub scim_secret: Option<String>,
}

#[derive(Serialize)]
pub struct OrgSsoDomain {
    pub id: Uuid,
    pub domain: String,
    pub verified: bool,
    #[serde(rename = "addedAt")]
    pub added_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct OrgSsoDomainPayload {
    pub domain: String,
}

#[derive(Deserialize)]
pub struct OrgSsoConfigPayload {
    pub issuer: String,
    pub client_id: String,
    pub client_secret: String,
    pub domain: Option<String>,
    pub scim_url: Option<String>,
    pub scim_secret: Option<String>,
}

async fn require_org_admin(state: &AppState, org_id: Uuid, user_id: Uuid) -> Result<(), ApiError> {
    // Only allow organization admins/owners to manage SSO settings
    let role: Option<String> =
        sqlx::query_scalar("SELECT role FROM org_memberships WHERE org_id=$1 AND user_id=$2")
            .bind(org_id)
            .bind(user_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;

    match role.as_deref() {
        Some("admin") | Some("owner") => Ok(()),
        _ => Err(ApiError::Forbidden),
    }
}

pub async fn get_sso_config(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
) -> Result<Json<Option<OrgSsoConfig>>, ApiError> {
    require_org_admin(&state, id, sess.user_id).await?;
    let row = sqlx::query(
        "SELECT issuer, client_id, domain, scim_url, scim_secret FROM org_sso_configs WHERE org_id=$1",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let out = row.map(|r| OrgSsoConfig {
        issuer: r.get("issuer"),
        client_id: r.get("client_id"),
        domain: r.get("domain"),
        scim_url: r.get("scim_url"),
        scim_secret: r.get("scim_secret"),
    });
    Ok(Json(out))
}

pub async fn set_sso_config(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
    Json(payload): Json<OrgSsoConfigPayload>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_org_admin(&state, id, sess.user_id).await?;
    sqlx::query(
        "INSERT INTO org_sso_configs (org_id, issuer, client_id, client_secret, domain, scim_url, scim_secret) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (org_id) DO UPDATE SET issuer=EXCLUDED.issuer, client_id=EXCLUDED.client_id, client_secret=EXCLUDED.client_secret, domain=EXCLUDED.domain, scim_url=EXCLUDED.scim_url, scim_secret=EXCLUDED.scim_secret",
    )
    .bind(id)
    .bind(&payload.issuer)
    .bind(&payload.client_id)
    .bind(&payload.client_secret)
    .bind(&payload.domain)
    .bind(&payload.scim_url)
    .bind(&payload.scim_secret)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(serde_json::json!({"status": "ok"})))
}

pub async fn rotate_scim_token(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
    require_org_admin(&state, id, sess.user_id).await?;

    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let token = format!("sk_scim_{}", hex::encode(raw));

    sqlx::query(
        "INSERT INTO org_sso_configs (org_id, scim_secret) VALUES ($1, $2) \
         ON CONFLICT (org_id) DO UPDATE SET scim_secret=EXCLUDED.scim_secret",
    )
    .bind(id)
    .bind(&token)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(serde_json::json!({ "token": token })))
}

pub async fn add_sso_domain(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(org_id): Path<Uuid>,
    Json(payload): Json<OrgSsoDomainPayload>,
) -> Result<(StatusCode, Json<OrgSsoDomain>), ApiError> {
    require_org_admin(&state, org_id, sess.user_id).await?;

    let row = sqlx::query(
        "INSERT INTO org_sso_domains (org_id, domain) VALUES ($1,$2) \
         RETURNING id, domain, verified, added_at",
    )
    .bind(org_id)
    .bind(&payload.domain)
    .fetch_one(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let domain = OrgSsoDomain {
        id: row.get("id"),
        domain: row.get("domain"),
        verified: row.get("verified"),
        added_at: row.get("added_at"),
    };

    Ok((StatusCode::CREATED, Json(domain)))
}

pub async fn delete_sso_domain(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path((org_id, id)): Path<(Uuid, Uuid)>,
) -> Result<StatusCode, ApiError> {
    require_org_admin(&state, org_id, sess.user_id).await?;

    let _ = sqlx::query("DELETE FROM org_sso_domains WHERE org_id=$1 AND id=$2")
        .bind(org_id)
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(StatusCode::NO_CONTENT)
}

use axum::{extract::{Path, State}, Json};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::errors::ApiError;

#[derive(Serialize)]
pub struct OrgSsoConfig {
    pub issuer: String,
    pub client_id: String,
    pub domain: Option<String>,
    pub scim_url: Option<String>,
    pub scim_secret: Option<String>,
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

pub async fn get_sso_config(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<Option<OrgSsoConfig>>, ApiError> {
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
    Path(id): Path<Uuid>,
    Json(payload): Json<OrgSsoConfigPayload>,
) -> Result<Json<serde_json::Value>, ApiError> {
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

use axum::{extract::{Path, State}, Json};
use serde::Serialize;
use sqlx::Row;
use std::collections::BTreeMap;

use super::AppState;
use crate::auth::Admin;
use uuid::Uuid;

#[derive(Serialize)]
pub struct RegionRates {
    min: f64,
    median: f64,
    p90: f64,
}

#[derive(Serialize)]
pub struct PricingResponse {
    regions: BTreeMap<String, RegionRates>,
}

/// Return pricing statistics aggregated from current provider asks.
pub async fn spec(State(state): State<AppState>) -> Json<PricingResponse> {
    let rows = sqlx::query(
        "SELECT COALESCE(region,'global') AS region, price_usd_per_1k_output FROM current_provider_pricing",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut map: BTreeMap<String, Vec<f64>> = BTreeMap::new();
    for row in rows {
        let region: String = row.get("region");
        let price: f64 = row.get("price_usd_per_1k_output");
        map.entry(region).or_default().push(price);
    }

    let regions = map
        .into_iter()
        .map(|(region, mut vals)| {
            vals.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let min = *vals.first().unwrap_or(&0.0);
            let median = if vals.is_empty() {
                0.0
            } else {
                vals[vals.len() / 2]
            };
            let p90_idx = (((vals.len() as f64) * 0.9).ceil() as usize).saturating_sub(1);
            let p90 = *vals.get(p90_idx).unwrap_or(&median);
            (
                region,
                RegionRates {
                    min,
                    median,
                    p90,
                },
            )
        })
        .collect();

    Json(PricingResponse { regions })
}

// --- Admin overrides ---

#[derive(serde::Deserialize, serde::Serialize)]
pub struct AdminOverrideCreate {
    pub provider_id: Option<Uuid>,
    pub model_id: Option<String>,
    pub region: Option<String>,
    pub delta_pct: Option<f64>,
    pub floor: Option<f64>,
    pub ceiling: Option<f64>,
    pub reason: Option<String>,
}

#[derive(serde::Deserialize, serde::Serialize)]
pub struct AdminOverrideCreateResp { pub id: Uuid }

pub async fn admin_override_create(
    State(state): State<AppState>,
    _admin: Admin,
    Json(body): Json<AdminOverrideCreate>,
) -> Result<Json<AdminOverrideCreateResp>, crate::errors::ApiError> {
    let id = Uuid::now_v7();
    let region = body.region.as_deref().map(|s| s.trim().to_lowercase());
    sqlx::query(
        r#"INSERT INTO provider_pricing_overrides (id, provider_id, model_id, region, delta_pct, floor, ceiling, reason)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)"#,
    )
    .bind(id)
    .bind(body.provider_id)
    .bind(body.model_id.as_deref())
    .bind(region.as_deref())
    .bind(body.delta_pct)
    .bind(body.floor)
    .bind(body.ceiling)
    .bind(body.reason.as_deref())
    .execute(&state.db)
    .await
    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;

    Ok(Json(AdminOverrideCreateResp { id }))
}

pub async fn admin_override_delete(
    State(state): State<AppState>,
    _admin: Admin,
    Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, crate::errors::ApiError> {
    sqlx::query("DELETE FROM provider_pricing_overrides WHERE id=$1")
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(Json(serde_json::json!({"status":"ok"})))
}

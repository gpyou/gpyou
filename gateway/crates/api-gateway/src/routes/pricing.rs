use axum::{
    extract::{Path, State},
    http::HeaderMap,
    Json,
};
use serde::Serialize;
use sqlx::Row;
use std::collections::BTreeMap;

use super::AppState;
use crate::auth::Admin;
use uuid::Uuid;

// -----------------------------------------------------------------------------
// Public Pricing API
// -----------------------------------------------------------------------------

#[derive(Serialize, Clone)]
pub struct PublicModelPrice {
    #[serde(rename = "modelId")]
    model_id: String,
    region: String,
    #[serde(rename = "per1kTokensCredits")]
    per_1k_tokens_credits: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    notes: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct StudioWURate {
    op: String,
    #[serde(rename = "modelId", skip_serializing_if = "Option::is_none")]
    model_id: Option<String>,
    #[serde(rename = "wuCredits")]
    wu_credits: f64,
}

#[derive(Serialize, Clone)]
pub struct PublicPricingResponse {
    #[serde(rename = "updatedAt")]
    updated_at: chrono::DateTime<chrono::Utc>,
    models: Vec<PublicModelPrice>,
    #[serde(rename = "studioWU")]
    studio_wu: Vec<StudioWURate>,
}

/// GET /v1/pricing → expose effective model+region prices in credits + Studio WU
/// Cache-Control: public, max-age=60, stale-while-revalidate=60
pub async fn public_pricing(
    State(state): State<AppState>,
) -> (HeaderMap, Json<PublicPricingResponse>) {
    // 1) Load current provider pricing: (model, region) → list of USD/1k output asks
    let rows = sqlx::query(
        "SELECT model, COALESCE(region,'global') AS region, price_usd_per_1k_output FROM current_provider_pricing",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut groups: BTreeMap<(String, String), Vec<f64>> = BTreeMap::new();
    for row in rows {
        let model: String = row.get("model");
        let region: String = row.get("region");
        let price: f64 = row.get("price_usd_per_1k_output");
        groups.entry((model, region)).or_default().push(price);
    }

    // 2) Aggregate to median per (model,region), convert to credits, round up with engine steps
    let cfg_step_per_1k = pricing::EngineConfig::default().round_step_per_1k;
    let usd_per_credit = state.cfg.usd_per_credit.max(1e-9);
    let mut models: Vec<PublicModelPrice> = groups
        .into_iter()
        .map(|((model, region), mut vals)| {
            vals.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let median = if vals.is_empty() {
                0.0
            } else {
                vals[vals.len() / 2]
            };
            // Convert to credits and round up
            let raw_credits = median / usd_per_credit;
            let per1k = pricing::round_ceil_credits(raw_credits, cfg_step_per_1k);
            PublicModelPrice {
                model_id: model,
                region,
                per_1k_tokens_credits: per1k,
                notes: Some(format!("median of {} providers", vals.len())),
            }
        })
        .collect();

    // 3) Fallback to static model tiers if no provider data yet
    if models.is_empty() {
        for base in ["nano", "small", "large"] {
            let spec = pricing::for_model(base);
            let raw_credits = spec.usd_per_1k_output / usd_per_credit;
            let per1k = pricing::round_ceil_credits(raw_credits, cfg_step_per_1k);
            models.push(PublicModelPrice {
                model_id: base.to_string(),
                region: "global".into(),
                per_1k_tokens_credits: per1k,
                notes: Some("spec fallback".into()),
            });
        }
    }

    // 4) Studio WU baseline (credits per work unit), rounded with engine step
    let cfg_step_per_wu = pricing::EngineConfig::default().round_step_per_wu;
    let per_wu_usd = pricing::usd_per_wu();
    let per_wu_cr = pricing::round_ceil_credits(per_wu_usd / usd_per_credit, cfg_step_per_wu);
    let studio_wu = vec![StudioWURate {
        op: "wu".into(),
        model_id: None,
        wu_credits: per_wu_cr,
    }];

    let body = PublicPricingResponse {
        updated_at: chrono::Utc::now(),
        models,
        studio_wu,
    };

    // 5) Cache headers per spec
    let mut headers = HeaderMap::new();
    headers.insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("public, max-age=60, stale-while-revalidate=60"),
    );

    (headers, Json(body))
}

// A variant that includes a TTL hint per (model,region) based on the median provider's bid expiry.
#[derive(Serialize, Clone)]
pub struct PublicModelPriceWithTTL {
    #[serde(rename = "modelId")]
    model_id: String,
    region: String,
    #[serde(rename = "per1kTokensCredits")]
    per_1k_tokens_credits: f64,
    #[serde(rename = "ttlSecs", skip_serializing_if = "Option::is_none")]
    ttl_secs: Option<i64>,
}

#[derive(Serialize, Clone)]
pub struct PublicPricingModelsResponse {
    #[serde(rename = "updatedAt")]
    updated_at: chrono::DateTime<chrono::Utc>,
    models: Vec<PublicModelPriceWithTTL>,
}

/// GET /v1/pricing/models → effective model prices in credits with TTL hints
pub async fn public_pricing_models(
    State(state): State<AppState>,
) -> Json<PublicPricingModelsResponse> {
    // Gather current bids including expiry
    let rows = sqlx::query(
        "SELECT model, COALESCE(region,'global') AS region, price_usd_per_1k_output, expires_at FROM current_provider_pricing",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    // Group by (model, region)
    let mut groups: BTreeMap<(String, String), Vec<(f64, Option<chrono::DateTime<chrono::Utc>>)>> =
        BTreeMap::new();
    for row in rows {
        let model: String = row.get("model");
        let region: String = row.get("region");
        let price: f64 = row.get("price_usd_per_1k_output");
        let expires_at: Option<chrono::DateTime<chrono::Utc>> =
            row.try_get("expires_at").ok().flatten();
        groups
            .entry((model, region))
            .or_default()
            .push((price, expires_at));
    }

    // Compute median price and the TTL of that median bid
    let usd_per_credit = state.cfg.usd_per_credit.max(1e-9);
    let step = pricing::EngineConfig::default().round_step_per_1k;
    let now = chrono::Utc::now();
    let mut models: Vec<PublicModelPriceWithTTL> = groups
        .into_iter()
        .map(|((model, region), mut rows)| {
            rows.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
            let mid = if rows.is_empty() { 0 } else { rows.len() / 2 };
            let (median_price, median_exp) = if rows.is_empty() {
                (0.0, None)
            } else {
                rows[mid].clone()
            };
            let raw_credits = median_price / usd_per_credit;
            let per1k = pricing::round_ceil_credits(raw_credits, step);
            let ttl_secs = median_exp.map(|t| (t - now).num_seconds().max(0));
            PublicModelPriceWithTTL {
                model_id: model,
                region,
                per_1k_tokens_credits: per1k,
                ttl_secs,
            }
        })
        .collect();

    // Fallback if no bids
    if models.is_empty() {
        for base in ["nano", "small", "large"] {
            let spec = pricing::for_model(base);
            let raw_credits = spec.usd_per_1k_output / usd_per_credit;
            let per1k = pricing::round_ceil_credits(raw_credits, step);
            models.push(PublicModelPriceWithTTL {
                model_id: base.to_string(),
                region: "global".into(),
                per_1k_tokens_credits: per1k,
                ttl_secs: None,
            });
        }
    }

    Json(PublicPricingModelsResponse {
        updated_at: now,
        models,
    })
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
    #[serde(default)]
    pub ttl_secs: Option<i64>,
    #[serde(default)]
    pub expires_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(serde::Deserialize, serde::Serialize)]
pub struct AdminOverrideCreateResp {
    pub id: Uuid,
}

pub async fn admin_override_create(
    State(state): State<AppState>,
    _admin: Admin,
    Json(body): Json<AdminOverrideCreate>,
) -> Result<Json<AdminOverrideCreateResp>, crate::errors::ApiError> {
    let region = body.region.as_deref().map(|s| s.trim().to_lowercase());
    let expires_at = match (body.expires_at, body.ttl_secs) {
        (Some(ts), _) => Some(ts),
        (None, Some(ttl)) if ttl > 0 => Some(chrono::Utc::now() + chrono::Duration::seconds(ttl)),
        _ => None,
    };

    // Upsert by scope (provider_id, model_id, region) using NULL-safe equality
    let existing: Option<Uuid> = sqlx::query_scalar(
        r#"SELECT id FROM provider_pricing_overrides
            WHERE provider_id IS NOT DISTINCT FROM $1::uuid
              AND model_id   IS NOT DISTINCT FROM $2
              AND region     IS NOT DISTINCT FROM $3
            ORDER BY created_at DESC
            LIMIT 1"#,
    )
    .bind(body.provider_id)
    .bind(body.model_id.as_deref())
    .bind(region.as_deref())
    .fetch_optional(&state.db)
    .await
    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;

    let id = if let Some(eid) = existing {
        sqlx::query(
            r#"UPDATE provider_pricing_overrides
                SET delta_pct=$2, floor=$3, ceiling=$4, reason=$5, expires_at=$6, created_at=now()
              WHERE id=$1"#,
        )
        .bind(eid)
        .bind(body.delta_pct)
        .bind(body.floor)
        .bind(body.ceiling)
        .bind(body.reason.as_deref())
        .bind(expires_at)
        .execute(&state.db)
        .await
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
        eid
    } else {
        let id = Uuid::now_v7();
        sqlx::query(
            r#"INSERT INTO provider_pricing_overrides (id, provider_id, model_id, region, delta_pct, floor, ceiling, reason, expires_at)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)"#,
        )
        .bind(id)
        .bind(body.provider_id)
        .bind(body.model_id.as_deref())
        .bind(region.as_deref())
        .bind(body.delta_pct)
        .bind(body.floor)
        .bind(body.ceiling)
        .bind(body.reason.as_deref())
        .bind(expires_at)
        .execute(&state.db)
        .await
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
        id
    };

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

// List overrides (read-only)
#[derive(serde::Serialize)]
pub struct AdminOverrideView {
    pub id: Uuid,
    pub provider_id: Option<Uuid>,
    pub model_id: Option<String>,
    pub region: Option<String>,
    pub delta_pct: Option<f64>,
    pub floor: Option<f64>,
    pub ceiling: Option<f64>,
    pub reason: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<chrono::DateTime<chrono::Utc>>,
}

pub async fn admin_override_list(
    State(state): State<AppState>,
    _admin: Admin,
) -> Result<Json<Vec<AdminOverrideView>>, crate::errors::ApiError> {
    let rows = sqlx::query(
        r#"SELECT id, provider_id, model_id, region, delta_pct, floor, ceiling, reason, created_at, expires_at
            FROM provider_pricing_overrides
            ORDER BY created_at DESC
            LIMIT 500"#,
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let out = rows
        .into_iter()
        .map(|r| AdminOverrideView {
            id: r.get("id"),
            provider_id: r.try_get("provider_id").ok().flatten(),
            model_id: r.try_get("model_id").ok().flatten(),
            region: r.try_get("region").ok().flatten(),
            delta_pct: r.try_get("delta_pct").ok(),
            floor: r.try_get("floor").ok(),
            ceiling: r.try_get("ceiling").ok(),
            reason: r.try_get("reason").ok().flatten(),
            created_at: r.get("created_at"),
            expires_at: r.try_get("expires_at").ok(),
        })
        .collect();

    Ok(Json(out))
}

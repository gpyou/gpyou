use axum::{
    extract::{FromRequestParts, Query, State},
    http::{request::Parts, StatusCode},
    Json,
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::future::Future;
use uuid::Uuid;

use super::AppState;
use crate::{auth::Admin, errors::ApiError, pricing, provider_auth::ProviderAuth};

#[derive(Deserialize, Serialize, Clone)]
pub struct ProviderRate {
    pub model: String,
    pub price_usd_per_1k_prompt: f64,
    pub price_usd_per_1k_output: f64,
    pub price_usd_per_wu: f64,
    #[serde(default)]
    pub ttl_secs: Option<u64>,
}

#[derive(Deserialize)]
pub struct QuoteRequest {
    pub model: String,
}

#[derive(Serialize)]
pub struct QuoteResponse {
    pub quote_id: Uuid,
    pub price_usd_per_1k_prompt: f64,
    pub price_usd_per_1k_output: f64,
    pub price_usd_per_wu: f64,
    pub ttl_secs: u64,
}

#[derive(Deserialize)]
pub struct GetPricingQuery {
    pub provider: Option<String>,
    pub model: Option<String>,
}

#[derive(Serialize)]
pub struct ProviderPricingView {
    pub model: String,
    pub price_usd_per_1k_prompt: f64,
    pub price_usd_per_1k_output: f64,
    pub price_usd_per_wu: f64,
    pub effective_from: chrono::DateTime<chrono::Utc>,
}

pub enum ProvOrAdmin {
    Provider(Uuid),
    Admin,
}

impl FromRequestParts<AppState> for ProvOrAdmin {
    type Rejection = (StatusCode, &'static str);

    fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> impl Future<Output = Result<Self, Self::Rejection>> + Send {
        async move {
            if let Ok(ProviderAuth(p)) = ProviderAuth::from_request_parts(parts, state).await {
                Ok(ProvOrAdmin::Provider(p.provider_id))
            } else if Admin::from_request_parts(parts, state).await.is_ok() {
                Ok(ProvOrAdmin::Admin)
            } else {
                Err((StatusCode::UNAUTHORIZED, "Unauthorized"))
            }
        }
    }
}

/// Provider-authenticated bulk pricing upsert.
pub async fn upsert_pricing(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Json(payload): Json<Vec<ProviderRate>>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if !state.cfg.pricing_dynamic {
        return Err(ApiError::Anyhow(anyhow::anyhow!(
            "dynamic pricing disabled"
        )));
    }
    for rate in payload.iter() {
        let model = rate.model.to_lowercase();
        let ttl = rate.ttl_secs.unwrap_or(state.cfg.quote_ttl_seconds);

        sqlx::query(
            r#"INSERT INTO provider_pricing (
                    provider, model, price_usd_per_1k_prompt,
                    price_usd_per_1k_output, price_usd_per_wu,
                    effective_from, ttl_secs)
               VALUES ($1,$2,$3,$4,$5, now(), $6)"#,
        )
        .bind(p.provider_id.to_string())
        .bind(&model)
        .bind(rate.price_usd_per_1k_prompt)
        .bind(rate.price_usd_per_1k_output)
        .bind(rate.price_usd_per_wu)
        .bind(ttl as i32)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        if let Ok(mut conn) = state.redis.get().await {
            let key = format!("provider:pricing:{}:{}", p.provider_id, model);
            let val = serde_json::to_string(rate).unwrap_or_default();
            let _: Result<(), _> = conn.set_ex(key, val, ttl).await;
        }
    }
    Ok(Json(serde_json::json!({"status": "ok"})))
}

/// Generate a quote for the current provider pricing.
pub async fn quote(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Json(req): Json<QuoteRequest>,
) -> Result<Json<QuoteResponse>, ApiError> {
    if !state.cfg.pricing_dynamic {
        return Err(ApiError::Anyhow(anyhow::anyhow!(
            "dynamic pricing disabled"
        )));
    }
    let model = req.model.to_lowercase();
    let provider_id_str = p.provider_id.to_string();

    let mut ask: Option<ProviderRate> = None;
    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("provider:pricing:{}:{}", p.provider_id, model);
        if let Ok(Some(v)) = conn.get::<_, Option<String>>(&key).await {
            if let Ok(r) = serde_json::from_str::<ProviderRate>(&v) {
                ask = Some(r);
            }
        }
    }

    if ask.is_none() {
        if let Ok(row_opt) = sqlx::query(
            "SELECT price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, ttl_secs FROM current_provider_pricing WHERE provider=$1 AND model=$2",
        )
        .bind(&provider_id_str)
        .bind(&model)
        .fetch_optional(&state.db)
        .await
        {
            if let Some(row) = row_opt {
                let ttl: u64 = row
                    .try_get::<Option<i64>, _>("ttl_secs")
                    .unwrap_or(None)
                    .map(|v| v as u64)
                    .unwrap_or(state.cfg.quote_ttl_seconds);
                ask = Some(ProviderRate {
                    model: model.clone(),
                    price_usd_per_1k_prompt: row.get("price_usd_per_1k_prompt"),
                    price_usd_per_1k_output: row.get("price_usd_per_1k_output"),
                    price_usd_per_wu: row.get("price_usd_per_wu"),
                    ttl_secs: Some(ttl),
                });
            }
        }
    }

    let ask = ask.ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("no pricing for model")))?;

    // Validate against global pricing and provider min_multiplier
    let base = pricing::for_model(&model);
    let min_multiplier: f64 =
        sqlx::query_scalar("SELECT COALESCE(min_multiplier,1.0) FROM providers WHERE id=$1")
            .bind(p.provider_id)
            .fetch_one(&state.db)
            .await
            .unwrap_or(1.0);

    let floor_prompt = base.usd_per_1k_prompt * state.cfg.price_min_multiplier.max(min_multiplier);
    let floor_output = base.usd_per_1k_output * state.cfg.price_min_multiplier.max(min_multiplier);
    let base_wu = pricing::usd_per_wu();
    let floor_wu = base_wu * state.cfg.price_min_multiplier.max(min_multiplier);
    let cap_prompt = base.usd_per_1k_prompt * state.cfg.price_max_multiplier;
    let cap_output = base.usd_per_1k_output * state.cfg.price_max_multiplier;
    let cap_wu = base_wu * state.cfg.price_max_multiplier;

    if ask.price_usd_per_1k_prompt < floor_prompt
        || ask.price_usd_per_1k_prompt > cap_prompt
        || ask.price_usd_per_1k_output < floor_output
        || ask.price_usd_per_1k_output > cap_output
        || ask.price_usd_per_wu < floor_wu
        || ask.price_usd_per_wu > cap_wu
    {
        return Err(ApiError::Anyhow(anyhow::anyhow!("rates out of bounds")));
    }

    let ttl = ask.ttl_secs.unwrap_or(state.cfg.quote_ttl_seconds);
    let quote_id = Uuid::now_v7();

    sqlx::query(
        "INSERT INTO price_quotes (id, provider, model, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu) VALUES ($1,$2,$3,$4,$5,$6)",
    )
    .bind(quote_id)
    .bind(&provider_id_str)
    .bind(&model)
    .bind(ask.price_usd_per_1k_prompt)
    .bind(ask.price_usd_per_1k_output)
    .bind(ask.price_usd_per_wu)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("quote:{}", quote_id);
        let val = serde_json::to_string(&ask).unwrap_or_default();
        let _: Result<(), _> = conn.set_ex(key, val, ttl).await;
    }

    Ok(Json(QuoteResponse {
        quote_id,
        price_usd_per_1k_prompt: ask.price_usd_per_1k_prompt,
        price_usd_per_1k_output: ask.price_usd_per_1k_output,
        price_usd_per_wu: ask.price_usd_per_wu,
        ttl_secs: ttl,
    }))
}

/// Inspect current provider pricing.
pub async fn get_pricing(
    State(state): State<AppState>,
    prov: ProvOrAdmin,
    Query(q): Query<GetPricingQuery>,
) -> Result<Json<Vec<ProviderPricingView>>, ApiError> {
    if !state.cfg.pricing_dynamic {
        return Err(ApiError::Anyhow(anyhow::anyhow!(
            "dynamic pricing disabled"
        )));
    }
    let provider_id = match prov {
        ProvOrAdmin::Provider(pid) => pid.to_string(),
        ProvOrAdmin::Admin => q
            .provider
            .clone()
            .ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("provider required")))?,
    };

    let query = sqlx::query(
        "SELECT model, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, effective_from FROM current_provider_pricing WHERE provider=$1",
    )
    .bind(&provider_id);

    let rows = query
        .fetch_all(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let out = rows
        .into_iter()
        .map(|r| ProviderPricingView {
            model: r.get("model"),
            price_usd_per_1k_prompt: r.get("price_usd_per_1k_prompt"),
            price_usd_per_1k_output: r.get("price_usd_per_1k_output"),
            price_usd_per_wu: r.get("price_usd_per_wu"),
            effective_from: r.get("effective_from"),
        })
        .collect();

    Ok(Json(out))
}

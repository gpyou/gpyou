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
    #[serde(default)]
    pub region: Option<String>,
    // Legacy USD fields (still accepted)
    #[serde(default)]
    pub price_usd_per_1k_prompt: Option<f64>,
    #[serde(default)]
    pub price_usd_per_1k_output: Option<f64>,
    #[serde(default)]
    pub price_usd_per_wu: Option<f64>,
    // New credit-based fields
    #[serde(default)]
    pub price_per_1k_tokens_credits: Option<f64>,
    #[serde(default)]
    pub price_per_wu_credits: Option<f64>,
    #[serde(default, alias = "ttl_seconds")]
    pub ttl_secs: Option<u64>,
    // Optional throughput hints (ephemeral; stored in Redis alongside quote)
    #[serde(default, alias = "min_tokens_per_sec", alias = "min_tps")]
    pub min_tokens_per_sec: Option<f64>,
    #[serde(default, alias = "max_tokens_per_sec", alias = "max_tps")]
    pub max_tokens_per_sec: Option<f64>,
    #[serde(default, alias = "wu_rate", alias = "wu_per_sec")]
    pub wu_per_sec: Option<f64>,
}

#[derive(Deserialize)]
pub struct QuoteRequest {
    pub model: String,
    #[serde(default)]
    pub region: Option<String>,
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
    pub region: String,
    pub price_usd_per_1k_prompt: f64,
    pub price_usd_per_1k_output: f64,
    pub price_usd_per_wu: f64,
    pub ttl_secs: Option<i64>,
    pub effective_from: chrono::DateTime<chrono::Utc>,
    pub expires_at: Option<chrono::DateTime<chrono::Utc>>,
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
        let region = rate
            .region
            .as_deref()
            .map(|s| s.to_lowercase())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "*".to_string());

        let ttl = rate.ttl_secs.unwrap_or(state.cfg.quote_ttl_seconds);

        // Resolve pricing in USD, accepting either USD fields or credits
        let (p_prompt_usd, p_output_usd, p_wu_usd) = {
            if let (Some(c_tok), Some(c_wu)) =
                (rate.price_per_1k_tokens_credits, rate.price_per_wu_credits)
            {
                let usd_per_credit = state.cfg.usd_per_credit;
                (
                    c_tok * usd_per_credit,
                    c_tok * usd_per_credit,
                    c_wu * usd_per_credit,
                )
            } else {
                (
                    rate.price_usd_per_1k_prompt.unwrap_or(0.0),
                    rate.price_usd_per_1k_output.unwrap_or(0.0),
                    rate.price_usd_per_wu.unwrap_or(0.0),
                )
            }
        };

        sqlx::query(
            r#"INSERT INTO provider_pricing (
                    provider, model, region,
                    price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu,
                    effective_from, ttl_secs, source)
               VALUES ($1,$2,$3,$4,$5,$6, now(), $7, 'provider')"#,
        )
        .bind(p.provider_id.to_string())
        .bind(&model)
        .bind(&region)
        .bind(p_prompt_usd)
        .bind(p_output_usd)
        .bind(p_wu_usd)
        .bind(ttl as i32)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        crate::metrics::GPY_PROVIDER_BIDS_INGESTED_TOTAL.inc();

        if let Ok(mut conn) = state.redis.get().await {
            let key = format!("provider:pricing:{}:{}:{}", p.provider_id, model, region);
            let val = serde_json::to_string(&serde_json::json!({
                "model": model,
                "region": region,
                "price_usd_per_1k_prompt": p_prompt_usd,
                "price_usd_per_1k_output": p_output_usd,
                "price_usd_per_wu": p_wu_usd,
                "ttl_secs": ttl,
                "min_tokens_per_sec": rate.min_tokens_per_sec,
                "max_tokens_per_sec": rate.max_tokens_per_sec,
                "wu_per_sec": rate.wu_per_sec,
            }))
            .unwrap_or_default();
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
    let region = req
        .region
        .as_deref()
        .map(|s| s.to_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "*".to_string());
    let provider_id_str = p.provider_id.to_string();

    let mut ask: Option<ProviderRate> = None;
    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("provider:pricing:{}:{}:{}", p.provider_id, model, region);
        if let Ok(Some(v)) = conn.get::<_, Option<String>>(&key).await {
            if let Ok(r) = serde_json::from_str::<ProviderRate>(&v) {
                ask = Some(r);
            }
        }
    }

    if ask.is_none() {
        if let Ok(row_opt) = sqlx::query(
            "SELECT price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, ttl_secs FROM current_provider_pricing WHERE provider=$1 AND model IN ($2,'*') AND region IN ($3,'*') ORDER BY (model=$2)::int DESC, (region=$3)::int DESC LIMIT 1",
        )
        .bind(&provider_id_str)
        .bind(&model)
        .bind(&region)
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
                    region: Some(region.clone()),
                    price_usd_per_1k_prompt: Some(row.get("price_usd_per_1k_prompt")),
                    price_usd_per_1k_output: Some(row.get("price_usd_per_1k_output")),
                    price_usd_per_wu: Some(row.get("price_usd_per_wu")),
                    price_per_1k_tokens_credits: None,
                    price_per_wu_credits: None,
                    ttl_secs: Some(ttl),
                    min_tokens_per_sec: None,
                    max_tokens_per_sec: None,
                    wu_per_sec: None,
                });
            }
        }
    }

    let ask = ask.ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("no pricing for model")))?;

    // Normalize to USD f64s regardless of original units
    let (ask_usd_prompt, ask_usd_output, ask_usd_wu) = if let (Some(p), Some(o), Some(w)) = (
        ask.price_usd_per_1k_prompt,
        ask.price_usd_per_1k_output,
        ask.price_usd_per_wu,
    ) {
        (p, o, w)
    } else if let (Some(c_tok), Some(c_wu)) =
        (ask.price_per_1k_tokens_credits, ask.price_per_wu_credits)
    {
        let usd_per_credit = state.cfg.usd_per_credit;
        (
            c_tok * usd_per_credit,
            c_tok * usd_per_credit,
            c_wu * usd_per_credit,
        )
    } else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("invalid pricing object")));
    };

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

    if ask_usd_prompt < floor_prompt
        || ask_usd_prompt > cap_prompt
        || ask_usd_output < floor_output
        || ask_usd_output > cap_output
        || ask_usd_wu < floor_wu
        || ask_usd_wu > cap_wu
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
    .bind(ask_usd_prompt)
    .bind(ask_usd_output)
    .bind(ask_usd_wu)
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
        price_usd_per_1k_prompt: ask_usd_prompt,
        price_usd_per_1k_output: ask_usd_output,
        price_usd_per_wu: ask_usd_wu,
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
        "SELECT model, COALESCE(region,'*') AS region, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, ttl_secs, effective_from, expires_at FROM current_provider_pricing WHERE provider=$1",
    )
    .bind(&provider_id);

    let rows = query
        .fetch_all(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let model_filter = q.model.as_ref().map(|m| m.to_lowercase());

    let out = rows
        .into_iter()
        .filter_map(|r| {
            let model: String = r.get("model");
            if let Some(ref filter) = model_filter {
                if &model != filter {
                    return None;
                }
            }

            let region: String = r.get::<String, _>("region");
            let ttl_secs = r.try_get::<Option<i64>, _>("ttl_secs").ok().flatten();
            let expires_at = r
                .try_get::<Option<chrono::DateTime<chrono::Utc>>, _>("expires_at")
                .ok()
                .flatten();

            Some(ProviderPricingView {
                model,
                region,
                price_usd_per_1k_prompt: r.get("price_usd_per_1k_prompt"),
                price_usd_per_1k_output: r.get("price_usd_per_1k_output"),
                price_usd_per_wu: r.get("price_usd_per_wu"),
                ttl_secs,
                effective_from: r.get("effective_from"),
                expires_at,
            })
        })
        .collect();

    Ok(Json(out))
}

// Internal route variants with explicit provider path parameter
pub async fn upsert_pricing_internal(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    axum::extract::Path(provider_id): axum::extract::Path<Uuid>,
    Json(payload): Json<Vec<ProviderRate>>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if p.provider_id != provider_id {
        return Err(ApiError::Anyhow(anyhow::anyhow!(
            "forbidden: provider mismatch"
        )));
    }
    upsert_pricing(State(state), ProviderAuth(p), Json(payload)).await
}

pub async fn get_pricing_internal(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    axum::extract::Path(provider_id): axum::extract::Path<Uuid>,
) -> Result<Json<Vec<ProviderPricingView>>, ApiError> {
    if p.provider_id != provider_id {
        return Err(ApiError::Anyhow(anyhow::anyhow!(
            "forbidden: provider mismatch"
        )));
    }
    // Reuse existing get_pricing via ProvOrAdmin::Provider
    let prov = ProvOrAdmin::Provider(provider_id);
    get_pricing(
        State(state),
        prov,
        Query(GetPricingQuery {
            provider: None,
            model: None,
        }),
    )
    .await
}

// Back-compat: a simple internal ingestion endpoint matching the acceptance test shape.
// POST /internal/provider_pricing
// {
//   "provider_id": "p1",
//   "model": "qwen",
//   "price_per_1k_tokens": 0.0003,
//   "price_per_wu": 0.00001,        // optional
//   "ttl_sec": 120,
//   "region": "*"                  // optional
// }
#[derive(Deserialize)]
pub struct SimpleIngestReq {
    pub provider_id: String,
    pub model: String,
    #[serde(default)]
    pub region: Option<String>,
    #[serde(
        default,
        alias = "price_per_1k_tokens",
        alias = "price_usd_per_1k_tokens"
    )]
    pub price_per_1k_tokens: Option<f64>,
    #[serde(default, alias = "price_per_wu", alias = "price_usd_per_wu")]
    pub price_per_wu: Option<f64>,
    #[serde(default, alias = "ttl_sec", alias = "ttl_secs")]
    pub ttl_sec: Option<u64>,
}

pub async fn upsert_pricing_compat_single(
    State(state): State<AppState>,
    prov_or_admin: ProvOrAdmin,
    Json(req): Json<SimpleIngestReq>,
) -> Result<Json<serde_json::Value>, ApiError> {
    if !state.cfg.pricing_dynamic {
        return Err(ApiError::Anyhow(anyhow::anyhow!(
            "dynamic pricing disabled"
        )));
    }
    match prov_or_admin {
        ProvOrAdmin::Provider(provider_id) => {
            if req.provider_id != provider_id.to_string() {
                return Err(ApiError::Anyhow(anyhow::anyhow!(
                    "forbidden: provider mismatch"
                )));
            }
        }
        ProvOrAdmin::Admin => {}
    }
    let model = req.model.to_lowercase();
    let region = req
        .region
        .as_deref()
        .map(|s| s.to_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "*".to_string());
    let ttl = req.ttl_sec.unwrap_or(state.cfg.quote_ttl_seconds);
    let price_tok = req.price_per_1k_tokens.unwrap_or_else(|| {
        let base = pricing::for_model(&model);
        base.usd_per_1k_output
    });
    let price_wu = req.price_per_wu.unwrap_or_else(|| pricing::usd_per_wu());

    sqlx::query(
        r#"INSERT INTO provider_pricing (
                provider, model, region,
                price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu,
                effective_from, ttl_secs, source)
           VALUES ($1,$2,$3,$4,$5,$6, now(), $7, 'provider')"#,
    )
    .bind(&req.provider_id)
    .bind(&model)
    .bind(&region)
    .bind(price_tok) // assume symmetric prompt/output for simple path
    .bind(price_tok)
    .bind(price_wu)
    .bind(ttl as i32)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    crate::metrics::GPY_PROVIDER_BIDS_INGESTED_TOTAL.inc();

    if let Ok(mut conn) = state.redis.get().await {
        let key = format!("provider:pricing:{}:{}:{}", req.provider_id, model, region);
        let val = serde_json::to_string(&serde_json::json!({
            "model": model,
            "region": region,
            "price_usd_per_1k_prompt": price_tok,
            "price_usd_per_1k_output": price_tok,
            "price_usd_per_wu": price_wu,
            "ttl_secs": ttl,
        }))
        .unwrap_or_default();
        let _: Result<(), _> = conn.set_ex(key, val, ttl).await;
    }

    Ok(Json(serde_json::json!({"status":"ok"})))
}

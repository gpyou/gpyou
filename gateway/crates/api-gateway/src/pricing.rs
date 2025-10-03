// crates/api-gateway/src/pricing.rs
//! Minimal v1 pricing + WU helpers for LLM endpoints.
//! Now supports DB overrides with Redis caching.

use pricing as pricing_spec;
pub use pricing_spec::ModelPricing;

use crate::{config::Config, db::Db, redis::RedisPool};
use redis::AsyncCommands;
use sqlx::Row;
use uuid::Uuid;

use crate::metrics;

pub fn for_model(model: &str) -> ModelPricing {
    pricing_spec::for_model(model)
}

pub fn usd_per_wu() -> f64 {
    pricing_spec::usd_per_wu()
}

async fn cached_pricing_for_model(db: &Db, cache: &RedisPool, model: &str) -> Option<ModelPricing> {
    let key = format!("pricing_model:{}", model.to_lowercase());

    if let Ok(mut conn) = cache.get().await {
        if let Ok(Some(v)) = conn.get::<_, Option<String>>(&key).await {
            if let Ok(p) = serde_json::from_str::<ModelPricing>(&v) {
                return Some(p);
            }
        }
    }

    let row_opt = sqlx::query(
        r#"SELECT usd_per_1k_prompt, usd_per_1k_output, wu_per_1k_prompt, wu_per_1k_output
            FROM pricing_models
            WHERE model = $1 AND effective_from <= now()
            ORDER BY effective_from DESC
            LIMIT 1"#,
    )
    .bind(model)
    .fetch_optional(db)
    .await
    .ok()?;

    let row = row_opt?;

    let pricing = ModelPricing {
        usd_per_1k_prompt: row.get("usd_per_1k_prompt"),
        usd_per_1k_output: row.get("usd_per_1k_output"),
        wu_per_1k_prompt: row.get("wu_per_1k_prompt"),
        wu_per_1k_output: row.get("wu_per_1k_output"),
    };

    if let Ok(mut conn) = cache.get().await {
        let val = serde_json::to_string(&pricing).unwrap_or_default();
        let _: Result<(), _> = conn.set_ex(&key, val, 300).await;
    }

    Some(pricing)
}

#[derive(Clone, Debug)]
pub struct PricingResult {
    pub price_usd: Option<f64>,
    pub wu: Option<f64>,
    pub multiplier: f64,
    pub price_usd_per_1k_prompt: f64,
    pub price_usd_per_1k_output: f64,
    pub price_usd_per_wu: f64,
    pub quote_id: Option<Uuid>,
}

/// Compute price/WU and effective rate fields for given token counts.
/// Returns rounded 1e-6 precision.
pub async fn price_and_wu(
    db: &Db,
    cache: &RedisPool,
    cfg: &Config,
    model: &str,
    prompt_tokens: i32,
    output_tokens: i32,
    region: Option<&str>,
    queue_depth: Option<i32>,
    provider_id: Option<&str>,
    quote_id: Option<Uuid>,
) -> PricingResult {
    // Base WU rates always come from model pricing
    let base = cached_pricing_for_model(db, cache, model)
        .await
        .unwrap_or_else(|| for_model(model));
    if !cfg.pricing_dynamic {
        let pt = prompt_tokens.max(0) as f64 / 1000.0;
        let ot = output_tokens.max(0) as f64 / 1000.0;
        let price_usd = pt * base.usd_per_1k_prompt + ot * base.usd_per_1k_output;
        let wu = pt * base.wu_per_1k_prompt + ot * base.wu_per_1k_output;
        let r = |x: f64| (x * 1_000_000.0).round() / 1_000_000.0;
        let region_label = region.unwrap_or("");
        metrics::GATEWAY_PRICE_RESOLUTION
            .with_label_values(&["model"])
            .inc();
        metrics::GATEWAY_EFFECTIVE_PRICE_USD_PER_1K_OUTPUT
            .with_label_values(&[model, region_label])
            .observe(base.usd_per_1k_output);
        return PricingResult {
            price_usd: Some(r(price_usd)),
            wu: Some(r(wu)),
            multiplier: 1.0,
            price_usd_per_1k_prompt: r(base.usd_per_1k_prompt),
            price_usd_per_1k_output: r(base.usd_per_1k_output),
            price_usd_per_wu: r(usd_per_wu()),
            quote_id,
        };
    }

    // Start with model USD rates
    let mut usd_per_1k_prompt = base.usd_per_1k_prompt;
    let mut usd_per_1k_output = base.usd_per_1k_output;
    let mut usd_per_wu = usd_per_wu();
    let mut source = "model";
    let mut quote_override = false;

    // Quote override (Redis only; DB row kept for auditing)
    if let Some(qid) = quote_id {
        let key = format!("quote:{}", qid);
        if let Ok(mut conn) = cache.get().await {
            if let Ok(Some(val)) = conn.get::<_, Option<String>>(key).await {
                #[derive(serde::Deserialize)]
                struct QuoteRate {
                    price_usd_per_1k_prompt: f64,
                    price_usd_per_1k_output: f64,
                    price_usd_per_wu: f64,
                }
                if let Ok(q) = serde_json::from_str::<QuoteRate>(&val) {
                    usd_per_1k_prompt = q.price_usd_per_1k_prompt;
                    usd_per_1k_output = q.price_usd_per_1k_output;
                    usd_per_wu = q.price_usd_per_wu;
                    source = "quote";
                    quote_override = true;
                }
            }
        }
    }

    // Provider ask lookup with wildcard fallbacks
    if !quote_override {
        if let Some(pid) = provider_id {
            let region_q = region.unwrap_or("*");
            if let Ok(row_opt) = sqlx::query(
                "SELECT price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu \
                 FROM current_provider_pricing \
                 WHERE provider=$1 \
                   AND model IN ($2,'*') \
                   AND region IN ($3,'*') \
                 ORDER BY (model=$2)::int DESC, (region=$3)::int DESC LIMIT 1",
            )
            .bind(pid)
            .bind(model)
            .bind(region_q)
            .fetch_optional(db)
            .await
            {
                if let Some(row) = row_opt {
                    usd_per_1k_prompt = row.get("price_usd_per_1k_prompt");
                    usd_per_1k_output = row.get("price_usd_per_1k_output");
                    usd_per_wu = row.get("price_usd_per_wu");
                    source = "provider";

                    // Apply latest active admin override for this scope (provider/model/region)
                    if let Ok(ovr) = sqlx::query(
                        r#"SELECT delta_pct, floor, ceiling
                            FROM provider_pricing_overrides
                            WHERE (provider_id IS NULL OR provider_id = $1::uuid)
                              AND (model_id   IS NULL OR model_id   = $2)
                              AND (region     IS NULL OR region     = $3)
                              AND (expires_at IS NULL OR expires_at > now())
                            ORDER BY created_at DESC
                            LIMIT 1"#,
                    )
                    .bind(pid)
                    .bind(model)
                    .bind(region_q)
                    .fetch_optional(db)
                    .await
                    {
                        if let Some(ovr) = ovr {
                            let delta: Option<f64> = ovr.try_get("delta_pct").ok();
                            let floor: Option<f64> = ovr.try_get("floor").ok();
                            let ceil: Option<f64> = ovr.try_get("ceiling").ok();
                            let mult = delta.map(|d| 1.0 + d / 100.0).unwrap_or(1.0);
                            usd_per_1k_prompt *= mult;
                            usd_per_1k_output *= mult;
                            usd_per_wu *= mult;
                            if let Some(f) = floor {
                                usd_per_1k_prompt = usd_per_1k_prompt.max(f);
                                usd_per_1k_output = usd_per_1k_output.max(f);
                                usd_per_wu = usd_per_wu.max(f);
                            }
                            if let Some(c) = ceil {
                                usd_per_1k_prompt = usd_per_1k_prompt.min(c);
                                usd_per_1k_output = usd_per_1k_output.min(c);
                                usd_per_wu = usd_per_wu.min(c);
                            }
                        }
                    }
                }
            }
        }
    }

    // Multiplier adjustments
    let mut multiplier = 1.0;
    if let Some(r) = region {
        if let Ok(Some(m)) = sqlx::query_scalar::<_, f64>(
            "SELECT multiplier FROM pricing_adjustments WHERE region = $1 AND expires_at > now() ORDER BY expires_at DESC LIMIT 1",
        )
        .bind(r)
        .fetch_optional(db)
        .await
        {
            multiplier = m;
        }
    }
    if (multiplier - 1.0_f64).abs() < f64::EPSILON {
        if let Some(qd) = queue_depth {
            if let Ok(Some(m)) = sqlx::query_scalar::<_, f64>(
                "SELECT multiplier FROM pricing_adjustments WHERE queue_depth <= $1 AND expires_at > now() ORDER BY queue_depth DESC LIMIT 1",
            )
            .bind(qd)
            .fetch_optional(db)
            .await
            {
                multiplier = m;
            }
        }
    }

    // Clamp multiplier to provider min/max (with global floor/cap defaults)
    let mut min_mult = cfg.price_min_multiplier;
    let mut max_mult = cfg.price_max_multiplier;
    if let Some(pid) = provider_id {
        if let Ok(row) = sqlx::query_as::<_, (Option<f64>, Option<f64>)>(
            "SELECT min_multiplier, max_multiplier FROM providers WHERE id=$1",
        )
        .bind(pid)
        .fetch_optional(db)
        .await
        {
            if let Some((min_opt, max_opt)) = row {
                if let Some(m) = min_opt {
                    if m > min_mult {
                        min_mult = m;
                    }
                }
                if let Some(m) = max_opt {
                    if m < max_mult {
                        max_mult = m;
                    }
                }
            }
        }
    }
    multiplier = multiplier.clamp(min_mult, max_mult);

    // Effective rates and totals
    let pt = prompt_tokens.max(0) as f64 / 1000.0;
    let ot = output_tokens.max(0) as f64 / 1000.0;

    let price_usd_per_1k_prompt = usd_per_1k_prompt * multiplier;
    let price_usd_per_1k_output = usd_per_1k_output * multiplier;
    let price_usd_per_wu = usd_per_wu * multiplier;

    let price_usd = pt * price_usd_per_1k_prompt + ot * price_usd_per_1k_output;
    let wu = pt * base.wu_per_1k_prompt + ot * base.wu_per_1k_output;

    // round to micro-dollars / micro-WU
    let r = |x: f64| (x * 1_000_000.0).round() / 1_000_000.0;

    let region_label = region.unwrap_or("");
    metrics::GATEWAY_PRICE_RESOLUTION
        .with_label_values(&[source])
        .inc();
    metrics::GATEWAY_EFFECTIVE_PRICE_USD_PER_1K_OUTPUT
        .with_label_values(&[model, region_label])
        .observe(price_usd_per_1k_output);

    PricingResult {
        price_usd: Some(r(price_usd)),
        wu: Some(r(wu)),
        multiplier,
        price_usd_per_1k_prompt: r(price_usd_per_1k_prompt),
        price_usd_per_1k_output: r(price_usd_per_1k_output),
        price_usd_per_wu: r(price_usd_per_wu),
        quote_id,
    }
}

// Snapshot structures for engine consumption
#[derive(Clone, Debug, serde::Serialize)]
pub struct ProviderBid {
    pub provider: String,
    pub model: String,
    pub region: String,
    pub price_usd_per_1k_prompt: f64,
    pub price_usd_per_1k_output: f64,
    pub price_usd_per_wu: f64,
    pub expires_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct PricingSnapshot {
    pub bids: Vec<ProviderBid>,
}

/// Load active provider bids and apply the latest matching override (if any).
pub async fn load_provider_pricing_snapshot(db: &Db) -> PricingSnapshot {
    // Fetch active bids from TTL-aware view
    let rows = sqlx::query(
        r#"SELECT provider, model, COALESCE(region,'*') AS region,
                   price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu,
                   expires_at
            FROM current_provider_pricing"#,
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();

    let mut bids = Vec::with_capacity(rows.len());
    for r in rows.into_iter() {
        let mut p_prompt: f64 = r.get("price_usd_per_1k_prompt");
        let mut p_output: f64 = r.get("price_usd_per_1k_output");
        let mut p_wu: f64 = r.get("price_usd_per_wu");
        let provider: String = r.get("provider");
        let model: String = r.get("model");
        let region: String = r.get("region");

        // Apply most recent override for scope (provider/model/region), allowing NULL wildcards
        if let Ok(ovr) = sqlx::query(
            r#"SELECT delta_pct, floor, ceiling
                FROM provider_pricing_overrides
                WHERE (provider_id IS NULL OR provider_id = $1::uuid)
                  AND (model_id IS NULL OR model_id = $2)
                  AND (region IS NULL OR region = $3)
                  AND (expires_at IS NULL OR expires_at > now())
                ORDER BY created_at DESC
                LIMIT 1"#,
        )
        .bind(&provider)
        .bind(&model)
        .bind(&region)
        .fetch_optional(db)
        .await
        {
            if let Some(ovr) = ovr {
                let delta: Option<f64> = ovr.try_get("delta_pct").ok();
                let floor: Option<f64> = ovr.try_get("floor").ok();
                let ceil: Option<f64> = ovr.try_get("ceiling").ok();
                let mult = delta.map(|d| 1.0 + d / 100.0).unwrap_or(1.0);
                p_prompt *= mult;
                p_output *= mult;
                p_wu *= mult;
                if let Some(f) = floor {
                    p_prompt = p_prompt.max(f);
                    p_output = p_output.max(f);
                    p_wu = p_wu.max(f);
                }
                if let Some(c) = ceil {
                    p_prompt = p_prompt.min(c);
                    p_output = p_output.min(c);
                    p_wu = p_wu.min(c);
                }
            }
        }

        bids.push(ProviderBid {
            provider,
            model,
            region,
            price_usd_per_1k_prompt: p_prompt,
            price_usd_per_1k_output: p_output,
            price_usd_per_wu: p_wu,
            expires_at: r.try_get("expires_at").ok().flatten(),
        });
    }

    // Update gauge: active bids per model/region
    let mut counts: std::collections::HashMap<(String, String), i64> =
        std::collections::HashMap::new();
    for b in &bids {
        let k = (b.model.clone(), b.region.clone());
        *counts.entry(k).or_insert(0) += 1;
    }
    for ((model, region), count) in counts.into_iter() {
        metrics::GPY_ACTIVE_PROVIDER_BIDS
            .with_label_values(&[&model, &region])
            .set(count);
    }

    PricingSnapshot { bids }
}

/// Background maintenance for provider pricing: expire TTL rows + refresh active gauge.
pub async fn run_provider_pricing_maintenance(
    state: crate::routes::AppState,
    cancel: tokio_util::sync::CancellationToken,
) {
    use std::time::Duration;
    let db = state.db.clone();
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = tokio::time::sleep(Duration::from_secs(5)) => {
                // Expire rows past TTL
                if let Ok(rows) = sqlx::query(
                    r#"WITH expired AS (
                            SELECT ctid FROM provider_pricing
                            WHERE ttl_secs IS NOT NULL
                              AND (effective_from + make_interval(secs => ttl_secs)) <= now()
                        )
                        DELETE FROM provider_pricing p USING expired e WHERE p.ctid = e.ctid
                        RETURNING 1"#,
                ).fetch_all(&db).await {
                    let n = rows.len() as u64;
                    if n > 0 { metrics::GPY_PROVIDER_BIDS_EXPIRED_TOTAL.inc_by(n); }
                }
                // Refresh gauge counts
                let _ = load_provider_pricing_snapshot(&db).await;
            }
        }
    }
}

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

pub fn wu_rate() -> f64 {
    pricing_spec::wu_rate()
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
    let mut used_quote_id = quote_id;
    let mut source = "model";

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
                    model: Option<String>,
                }
                if let Ok(q) = serde_json::from_str::<QuoteRate>(&val) {
                    usd_per_1k_prompt = q.price_usd_per_1k_prompt;
                    usd_per_1k_output = q.price_usd_per_1k_output;
                    usd_per_wu = q.price_usd_per_wu;
                    used_quote_id = Some(qid);
                    source = "quote";
                }
            }
        }
    }

    // Provider ask lookup with wildcard fallbacks
    if used_quote_id.is_none() {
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
        quote_id: used_quote_id,
    }
}

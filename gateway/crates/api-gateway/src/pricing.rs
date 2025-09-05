// crates/api-gateway/src/pricing.rs
//! Minimal v1 pricing + WU helpers for LLM endpoints.
//! Now supports DB overrides with Redis caching.

use pricing as pricing_spec;
pub use pricing_spec::ModelPricing;

use crate::{db::Db, redis::RedisPool};
use redis::AsyncCommands;
use sqlx::Row;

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

/// Compute (price_usd, wu) for given token counts.
/// Returns (Some, Some) with rounded 1e-6 precision.
pub async fn price_and_wu(
    db: &Db,
    cache: &RedisPool,
    model: &str,
    prompt_tokens: i32,
    output_tokens: i32,
    region: Option<&str>,
    queue_depth: Option<i32>,
) -> (Option<f64>, Option<f64>, f64) {
    let p = cached_pricing_for_model(db, cache, model)
        .await
        .unwrap_or_else(|| for_model(model));
    let pt = prompt_tokens.max(0) as f64 / 1000.0;
    let ot = output_tokens.max(0) as f64 / 1000.0;

    let base_price = pt * p.usd_per_1k_prompt + ot * p.usd_per_1k_output;
    let wu = pt * p.wu_per_1k_prompt + ot * p.wu_per_1k_output;

    let mut multiplier = 1.0;
    if let Some(r) = region {
        if let Ok(Some(m)) = sqlx::query_scalar::<_, f64>(
            "SELECT multiplier FROM pricing_adjustments WHERE region = $1 AND expires_at > now() ORDER BY expires_at DESC LIMIT 1"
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
                "SELECT multiplier FROM pricing_adjustments WHERE queue_depth <= $1 AND expires_at > now() ORDER BY queue_depth DESC LIMIT 1"
            )
            .bind(qd)
            .fetch_optional(db)
            .await
            {
                multiplier = m;
            }
        }
    }

    let price = base_price * multiplier;

    // round to micro-dollars / micro-WU
    let r = |x: f64| (x * 1_000_000.0).round() / 1_000_000.0;
    (Some(r(price)), Some(r(wu)), multiplier)
}

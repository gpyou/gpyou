// crates/api-gateway/src/pricing.rs
//! Minimal v1 pricing + WU helpers for LLM endpoints.
//! Adjust freely or swap to DB-driven at any time.

use pricing as pricing_spec;
pub use pricing_spec::ModelPricing;

pub fn for_model(model: &str) -> ModelPricing {
    pricing_spec::for_model(model)
}

pub fn wu_rate() -> f64 {
    pricing_spec::wu_rate()
}

/// Compute (price_usd, wu) for given token counts.
/// Returns (Some, Some) with rounded 1e-6 precision.
pub fn price_and_wu(model: &str, prompt_tokens: i32, output_tokens: i32) -> (Option<f64>, Option<f64>) {
    let p = for_model(model);
    let pt = prompt_tokens.max(0) as f64 / 1000.0;
    let ot = output_tokens.max(0) as f64 / 1000.0;

    let price = pt * p.usd_per_1k_prompt + ot * p.usd_per_1k_output;
    let wu    = pt * p.wu_per_1k_prompt  + ot * p.wu_per_1k_output;

    // round to micro-dollars / micro-WU
    let r = |x: f64| (x * 1_000_000.0).round() / 1_000_000.0;
    (Some(r(price)), Some(r(wu)))
}



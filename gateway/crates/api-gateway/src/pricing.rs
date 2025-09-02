// crates/api-gateway/src/pricing.rs
//! Minimal v1 pricing + WU helpers for LLM endpoints.
//! Adjust freely or swap to DB-driven at any time.

/// USD per 1K tokens (prompt/output)
#[derive(Clone, Copy)]
pub struct ModelPricing {
    pub usd_per_1k_prompt: f64,
    pub usd_per_1k_output: f64,
    /// Work Units mapping (LLM v1): simple weighting by token class.
    pub wu_per_1k_prompt: f64,
    pub wu_per_1k_output: f64,
}

/// Return pricing for a model string (case-insensitive substring matching).
/// Defaults are intentionally conservative; tune to your GTM.
pub fn for_model(model: &str) -> ModelPricing {
    let m = model.to_lowercase();

    // Example tiers; tweak as desired (these are placeholders for v1).
    // Open-source “mid” class: llama/qwen/mistral variants.
    if m.contains("llama") || m.contains("qwen") || m.contains("mistral") {
        return ModelPricing {
            usd_per_1k_prompt: 0.04,
            usd_per_1k_output: 0.12,
            wu_per_1k_prompt: 1.0,
            wu_per_1k_output: 1.5,
        };
    }

    // Default catch-all
    ModelPricing {
        usd_per_1k_prompt: 0.05,
        usd_per_1k_output: 0.15,
        wu_per_1k_prompt: 1.0,
        wu_per_1k_output: 1.5,
    }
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



use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct ModelPricing {
    pub usd_per_1k_prompt: f64,
    pub usd_per_1k_output: f64,
    pub wu_per_1k_prompt: f64,
    pub wu_per_1k_output: f64,
}

#[derive(Debug, Deserialize)]
struct ModelEntry {
    #[serde(default, rename = "match")]
    patterns: Vec<String>,
    #[serde(flatten)]
    pricing: ModelPricing,
}

#[derive(Debug, Deserialize)]
struct PricingSpec {
    wu_rate: f64,
    models: Vec<ModelEntry>,
}

static SPEC: Lazy<PricingSpec> = Lazy::new(|| {
    let data = include_str!("../../../../pricing/pricing.json");
    serde_json::from_str(data).expect("invalid pricing spec")
});

pub fn for_model(model: &str) -> ModelPricing {
    let m = model.to_lowercase();
    for entry in &SPEC.models {
        if entry.patterns.iter().any(|p| m.contains(p)) {
            return entry.pricing;
        }
    }
    SPEC.models
        .iter()
        .find(|e| e.patterns.is_empty())
        .map(|e| e.pricing)
        .expect("pricing spec missing default")
}

pub fn wu_rate() -> f64 {
    SPEC.wu_rate
}

/// USD cost of one work unit (WU)
pub fn usd_per_wu() -> f64 {
    SPEC.wu_rate
}

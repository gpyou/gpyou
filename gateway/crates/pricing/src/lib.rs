use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct ModelPricing {
    pub usd_per_1k_prompt: f64,
    pub usd_per_1k_output: f64,
    pub wu_per_1k_prompt: f64,
    pub wu_per_1k_output: f64,
}

static DEFAULT: ModelPricing = ModelPricing {
    usd_per_1k_prompt: 0.0,
    usd_per_1k_output: 0.0,
    wu_per_1k_prompt: 1.0,
    wu_per_1k_output: 1.5,
};

pub fn for_model(_model: &str) -> ModelPricing {
    DEFAULT
}

pub fn wu_rate() -> f64 {
    0.0
}

/// USD cost of one work unit (WU)
pub fn usd_per_wu() -> f64 {
    wu_rate()
}

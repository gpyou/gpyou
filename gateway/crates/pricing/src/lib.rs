use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// -----------------------------------------------------------------------------
// Legacy static pricing (kept for backward compatibility)
// -----------------------------------------------------------------------------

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
    let data = include_str!("../../../pricing/pricing.json");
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
    wu_rate()
}

// -----------------------------------------------------------------------------
// Pricing Engine Core (credits)
// -----------------------------------------------------------------------------

use chrono::{DateTime, Duration as ChronoDuration, Utc};

/// Provider ask/bid in credits.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ProviderBid {
    pub provider_id: String,
    pub model_id: String,
    pub region: String,
    pub price_per_1k_tokens_credits: f64,
    pub price_per_wu_credits: f64,
    /// Time-to-live for the bid; used for decay of staleness.
    pub ttl: ChronoDuration,
    pub updated_at: DateTime<Utc>,
}

/// Raw QoS telemetry for a provider/model/region.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct QoS {
    /// p50 time-to-first-byte in milliseconds
    pub p50_ttfb_ms: f64,
    /// p95 time-to-first-byte in milliseconds
    pub p95_ttfb_ms: f64,
    /// tokens per second throughput
    pub tok_s: f64,
    /// uptime fraction [0.0, 1.0]
    pub uptime_pct: f64,
    /// Timestamp of this measurement
    pub updated_at: DateTime<Utc>,
}

/// Smoothed QoS values (EWMA) retained by the caller.
#[derive(Clone, Copy, Debug, Deserialize, Serialize, Default, PartialEq)]
pub struct SmoothedQoS {
    pub p50_ttfb_ms: f64,
    pub p95_ttfb_ms: f64,
    pub tok_s: f64,
    pub uptime_pct: f64,
}

/// Administrative adjustment to bids by model/region.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Adjustment {
    pub model_id: String,
    pub region: String,
    /// e.g., 0.10 = +10%
    pub delta_pct: f64,
    /// Optional lower bound on effective price (credits)
    pub floor: Option<f64>,
    /// Optional upper bound on effective price (credits)
    pub ceiling: Option<f64>,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>, // exclusive
}

/// Canonicalizer maps aliases to canonical keys (normalized, lowercased).
#[derive(Clone, Debug, Default)]
pub struct KeyCanonicalizer {
    model_aliases: HashMap<String, String>,
    region_aliases: HashMap<String, String>,
}

impl KeyCanonicalizer {
    pub fn new(
        model_aliases: HashMap<String, String>,
        region_aliases: HashMap<String, String>,
    ) -> Self {
        Self {
            model_aliases,
            region_aliases,
        }
    }

    fn norm_key(s: &str) -> String {
        let s = s.trim().to_lowercase();
        // Remove common separators and spaces to be tolerant of stylistic differences
        s.chars()
            .filter(|c| !matches!(c, ' ' | '-' | '_' | '.'))
            .collect::<String>()
    }

    pub fn canonicalize_model(&self, model: &str) -> String {
        let m = model;
        let key = Self::norm_key(m);
        if let Some(c) = self.model_aliases.get(&key) {
            return c.clone();
        }
        // Default canonicalization: collapse whitespace/separators, lowercase as a reasonable fallback
        m.trim().to_lowercase()
    }

    pub fn canonicalize_region(&self, region: &str) -> String {
        let r = region;
        let key = Self::norm_key(r);
        if let Some(c) = self.region_aliases.get(&key) {
            return c.clone();
        }
        r.trim().to_lowercase()
    }
}

/// Round x up to the nearest step (e.g., 0.001 credits).
pub fn round_ceil_credits(x: f64, step: f64) -> f64 {
    if !x.is_finite() || !step.is_finite() || step <= 0.0 {
        return x;
    }
    (x / step).ceil() * step
}

/// Round x down to the nearest step (e.g., 0.001 credits).
pub fn round_floor_credits(x: f64, step: f64) -> f64 {
    if !x.is_finite() || !step.is_finite() || step <= 0.0 {
        return x;
    }
    (x / step).floor() * step
}

/// Smoothing coefficients and TTL for QoS decay.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct SmoothingParams {
    /// Base EWMA alpha for updates (0..1]; effective alpha is scaled by decay weight
    pub alpha_tok_s: f64,
    pub alpha_ttfb: f64,
    /// Treat QoS stale after this TTL when weighting; weight = exp(-age/ttl).
    pub qos_ttl: ChronoDuration,
}

impl Default for SmoothingParams {
    fn default() -> Self {
        Self {
            alpha_tok_s: 0.5,
            alpha_ttfb: 0.5,
            qos_ttl: ChronoDuration::seconds(300),
        }
    }
}

/// Scoring parameters and normalizers.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct ScoringParams {
    pub alpha_price: f64,
    pub beta_tok_s: f64,
    pub gamma_p95_ttfb: f64,
    /// Half-saturation constants for normalizers
    pub tok_s_half: f64,
    pub ttfb_half_ms: f64,
}

impl Default for ScoringParams {
    fn default() -> Self {
        Self {
            alpha_price: 0.7,
            beta_tok_s: 0.2,
            gamma_p95_ttfb: 0.1,
            tok_s_half: 50.0,
            ttfb_half_ms: 400.0,
        }
    }
}

/// Engine configuration.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct EngineConfig {
    /// Rounding step for per-1k-tokens credits (ceil)
    pub round_step_per_1k: f64,
    /// Rounding step for per-WU credits (ceil)
    pub round_step_per_wu: f64,
    pub smoothing: SmoothingParams,
    pub scoring: ScoringParams,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            round_step_per_1k: 0.001,    // 1 milli-credit per 1k tokens
            round_step_per_wu: 0.000001, // micro-credit per WU
            smoothing: Default::default(),
            scoring: Default::default(),
        }
    }
}

/// Output effective prices in credits.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EffectivePrices {
    pub per_1k_tokens_credits: f64,
    pub per_wu_credits: f64,
}

/// Trait to compute credits for Studio operations given estimated WU.
pub trait StudioWUPrice {
    fn credits_for_image_generate(&self, wu: f64, per_wu_credits: f64) -> f64;
    fn credits_for_image_upscale(&self, wu: f64, per_wu_credits: f64) -> f64;
    fn credits_for_video_generate(&self, wu: f64, per_wu_credits: f64) -> f64;
}

/// Core pricing engine.
#[derive(Clone, Debug)]
pub struct PricingEngine {
    pub canonicalizer: KeyCanonicalizer,
    pub cfg: EngineConfig,
}

impl Default for PricingEngine {
    fn default() -> Self {
        Self {
            canonicalizer: KeyCanonicalizer::default(),
            cfg: EngineConfig::default(),
        }
    }
}

impl PricingEngine {
    pub fn new(canonicalizer: KeyCanonicalizer, cfg: EngineConfig) -> Self {
        Self { canonicalizer, cfg }
    }

    /// Determine if an adjustment is active at the given time.
    fn is_adjustment_active(&self, adj: &Adjustment, now: DateTime<Utc>) -> bool {
        if let Some(starts) = adj.starts_at {
            if now < starts {
                return false;
            }
        }
        if let Some(ends) = adj.ends_at {
            if now >= ends {
                return false;
            }
        }
        true
    }

    /// Compute decay weight in [0,1] given last update and TTL.
    fn decay_weight(updated_at: DateTime<Utc>, now: DateTime<Utc>, ttl: ChronoDuration) -> f64 {
        if ttl <= ChronoDuration::zero() {
            return 0.0;
        }
        let age = now.signed_duration_since(updated_at);
        if age <= ChronoDuration::zero() {
            return 1.0;
        }
        // e^(-age/ttl). If very stale (>= 10x TTL), treat as zero.
        let age_s = age.num_milliseconds() as f64 / 1000.0;
        let ttl_s = ttl.num_milliseconds() as f64 / 1000.0;
        if age_s >= 10.0 * ttl_s {
            return 0.0;
        }
        (-age_s / ttl_s.max(1e-9)).exp()
    }

    /// EWMA update helper with decay-scaled alpha; if prev is None, return current.
    fn ewma_update(prev: Option<f64>, current: f64, base_alpha: f64, weight: f64) -> f64 {
        let alpha = (base_alpha * weight).clamp(0.0, 1.0);
        match prev {
            None => current,
            Some(p) => (1.0 - alpha) * p + alpha * current,
        }
    }

    /// Smooth QoS using EWMA and staleness decay.
    pub fn smooth_qos(
        &self,
        prev: Option<SmoothedQoS>,
        qos: &QoS,
        now: DateTime<Utc>,
    ) -> SmoothedQoS {
        let w = Self::decay_weight(qos.updated_at, now, self.cfg.smoothing.qos_ttl);
        let p50 = Self::ewma_update(
            prev.map(|q| q.p50_ttfb_ms),
            qos.p50_ttfb_ms,
            self.cfg.smoothing.alpha_ttfb,
            w,
        );
        let p95 = Self::ewma_update(
            prev.map(|q| q.p95_ttfb_ms),
            qos.p95_ttfb_ms,
            self.cfg.smoothing.alpha_ttfb,
            w,
        );
        let tok = Self::ewma_update(
            prev.map(|q| q.tok_s),
            qos.tok_s,
            self.cfg.smoothing.alpha_tok_s,
            w,
        );
        let up = Self::ewma_update(prev.map(|q| q.uptime_pct), qos.uptime_pct, 0.25, w);
        SmoothedQoS {
            p50_ttfb_ms: p50,
            p95_ttfb_ms: p95,
            tok_s: tok,
            uptime_pct: up,
        }
    }

    /// Compute effective prices from a provider bid and optional admin adjustment.
    /// - Canonicalizes model/region keys before comparing to adjustment.
    /// - Applies delta percentage and clamps to floor/ceiling if active.
    /// - Rounds up using configured steps.
    pub fn effective_prices(
        &self,
        bid: &ProviderBid,
        adjustment: Option<&Adjustment>,
        now: DateTime<Utc>,
    ) -> EffectivePrices {
        let mut per1k = bid.price_per_1k_tokens_credits;
        let mut perwu = bid.price_per_wu_credits;

        if let Some(adj) = adjustment {
            let bid_model = self.canonicalizer.canonicalize_model(&bid.model_id);
            let bid_region = self.canonicalizer.canonicalize_region(&bid.region);
            let adj_model = self.canonicalizer.canonicalize_model(&adj.model_id);
            let adj_region = self.canonicalizer.canonicalize_region(&adj.region);
            if bid_model == adj_model
                && bid_region == adj_region
                && self.is_adjustment_active(adj, now)
            {
                let mult = 1.0 + adj.delta_pct;
                per1k = per1k * mult;
                perwu = perwu * mult;
                if let Some(floor) = adj.floor {
                    per1k = per1k.max(floor);
                    perwu = perwu.max(floor);
                }
                if let Some(ceil) = adj.ceiling {
                    per1k = per1k.min(ceil);
                    perwu = perwu.min(ceil);
                }
            }
        }

        EffectivePrices {
            per_1k_tokens_credits: round_ceil_credits(per1k, self.cfg.round_step_per_1k),
            per_wu_credits: round_ceil_credits(perwu, self.cfg.round_step_per_wu),
        }
    }

    /// Compute a value score (higher is better) using price and smoothed QoS.
    /// Incorporates bid staleness via TTL decay.
    pub fn value_score(
        &self,
        price_per_1k_tokens_credits: f64,
        qos: &SmoothedQoS,
        bid_updated_at: DateTime<Utc>,
        bid_ttl: ChronoDuration,
        now: DateTime<Utc>,
    ) -> f64 {
        let p = price_per_1k_tokens_credits.max(1e-9);
        let inv_price = 1.0 / p;
        let tok_norm = qos.tok_s / (qos.tok_s + self.cfg.scoring.tok_s_half);
        let p95_norm = qos.p95_ttfb_ms / (qos.p95_ttfb_ms + self.cfg.scoring.ttfb_half_ms);
        let mut score = self.cfg.scoring.alpha_price * inv_price
            + self.cfg.scoring.beta_tok_s * tok_norm
            - self.cfg.scoring.gamma_p95_ttfb * p95_norm;
        // Staleness penalty
        let w = Self::decay_weight(bid_updated_at, now, bid_ttl);
        score *= w;
        score
    }
}

impl PricingEngine {
    fn credits_from_wu(&self, wu: f64, per_wu_credits: f64) -> f64 {
        round_ceil_credits(wu * per_wu_credits, self.cfg.round_step_per_wu)
    }
}

impl StudioWUPrice for PricingEngine {
    fn credits_for_image_generate(&self, wu: f64, per_wu_credits: f64) -> f64 {
        self.credits_from_wu(wu, per_wu_credits)
    }
    fn credits_for_image_upscale(&self, wu: f64, per_wu_credits: f64) -> f64 {
        self.credits_from_wu(wu, per_wu_credits)
    }
    fn credits_for_video_generate(&self, wu: f64, per_wu_credits: f64) -> f64 {
        self.credits_from_wu(wu, per_wu_credits)
    }
}

// -----------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeDelta;

    #[test]
    fn canonicalization_works() {
        let mut models = HashMap::new();
        // normalized key removes separators and lowercases
        models.insert(
            "llama31instruct70b".to_string(),
            "llama-3.1-70b-instruct".to_string(),
        );
        let mut regions = HashMap::new();
        regions.insert("useast1".to_string(), "us-east".to_string());

        let kc = KeyCanonicalizer::new(models, regions);

        assert_eq!(
            kc.canonicalize_model("LLaMA-3.1 Instruct 70B"),
            "llama-3.1-70b-instruct"
        );
        assert_eq!(kc.canonicalize_region("us-east-1"), "us-east");
        // default fallback: lowercase/trim
        assert_eq!(kc.canonicalize_model(" Mixtral-8x7B "), "mixtral-8x7b");
    }

    #[test]
    fn rounding_helpers() {
        assert!((round_ceil_credits(1.3574, 0.001) - 1.358).abs() < 1e-9);
        assert!((round_floor_credits(1.3574, 0.001) - 1.357).abs() < 1e-9);
        assert_eq!(round_ceil_credits(0.0000002, 0.001), 0.001);
        assert_eq!(round_floor_credits(0.0009999, 0.001), 0.0);
    }

    #[test]
    fn effective_price_adjustment_and_rounding() {
        let engine = PricingEngine::default();
        let now = Utc::now();
        let bid = ProviderBid {
            provider_id: "p1".to_string(),
            model_id: "llama-3.1".to_string(),
            region: "us-east".to_string(),
            price_per_1k_tokens_credits: 1.234,
            price_per_wu_credits: 0.01234,
            ttl: ChronoDuration::seconds(60),
            updated_at: now,
        };
        let adj = Adjustment {
            model_id: "llama-3.1".to_string(),
            region: "us-east".to_string(),
            delta_pct: 0.10, // +10%
            floor: None,
            ceiling: None,
            starts_at: None,
            ends_at: None,
        };
        let eff = engine.effective_prices(&bid, Some(&adj), now);
        // 1.234 * 1.1 = 1.3574 -> ceil 0.001 => 1.358
        assert!((eff.per_1k_tokens_credits - 1.358).abs() < 1e-9);
        // per-WU: 0.01234 * 1.1 -> ceil micro
        let expected_per_wu = round_ceil_credits(0.01234 * 1.1, engine.cfg.round_step_per_wu);
        assert!((eff.per_wu_credits - expected_per_wu).abs() < 1e-12);
    }

    #[test]
    fn smoothing_decay_application() {
        let mut engine = PricingEngine::default();
        engine.cfg.smoothing = SmoothingParams {
            alpha_tok_s: 0.5,
            alpha_ttfb: 0.5,
            qos_ttl: TimeDelta::seconds(60),
        };
        let now = Utc::now();
        let prev = SmoothedQoS {
            p50_ttfb_ms: 200.0,
            p95_ttfb_ms: 600.0,
            tok_s: 50.0,
            uptime_pct: 0.99,
        };
        let qos = QoS {
            p50_ttfb_ms: 180.0,
            p95_ttfb_ms: 500.0,
            tok_s: 100.0,
            uptime_pct: 1.0,
            updated_at: now - TimeDelta::seconds(60),
        };
        let out = engine.smooth_qos(Some(prev), &qos, now);
        // weight = exp(-1) ≈ 0.367879, alpha_eff ≈ 0.183939
        let alpha_eff = 0.5 * (-1.0_f64).exp();
        let expected_tok = (1.0 - alpha_eff) * 50.0 + alpha_eff * 100.0;
        assert!((out.tok_s - expected_tok).abs() < 1e-6);
    }

    #[test]
    fn deterministic_value_score() {
        let engine = PricingEngine::default();
        let now = Utc::now();
        let qos = SmoothedQoS {
            p50_ttfb_ms: 200.0,
            p95_ttfb_ms: 400.0,
            tok_s: 75.0,
            uptime_pct: 0.999,
        };
        let score1 = engine.value_score(
            1.234,
            &qos,
            now - TimeDelta::seconds(10),
            TimeDelta::seconds(60),
            now,
        );
        let score2 = engine.value_score(
            1.234,
            &qos,
            now - TimeDelta::seconds(10),
            TimeDelta::seconds(60),
            now,
        );
        assert!((score1 - score2).abs() < 1e-12);
    }
}

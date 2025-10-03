// crates/api-gateway/src/billing/mod.rs
//! Billing services: credits ledger + helpers.

pub mod ledger;

/// Convert USD dollars to whole credits using the configured USD-per-credit rate, rounding up.
pub fn usd_to_credits_ceil(usd: f64, usd_per_credit: f64) -> i64 {
    if usd_per_credit <= 0.0 {
        return 0;
    }
    let credits = (usd / usd_per_credit).ceil();
    credits as i64
}

/// Convert credits to USD dollars using the configured USD-per-credit rate.
pub fn credits_to_usd(credits: i64, usd_per_credit: f64) -> f64 {
    (credits as f64) * usd_per_credit
}

/// Credit pack definition used for Stripe Checkout.
#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
pub struct CreditPack {
    pub id: String,
    pub usd_cents: i64,
    pub credits: i64,
}

/// Parse `CREDIT_PACKS_JSON` env variable; fall back to sensible defaults.
pub fn load_credit_packs() -> Vec<CreditPack> {
    if let Ok(raw) = std::env::var("CREDIT_PACKS_JSON") {
        if let Ok(v) = serde_json::from_str::<Vec<CreditPack>>(&raw) {
            if !v.is_empty() {
                return v;
            }
        }
    }
    // Defaults: 1 credit = $1
    vec![
        CreditPack {
            id: "p10".into(),
            usd_cents: 1_000,
            credits: 10,
        },
        CreditPack {
            id: "p25".into(),
            usd_cents: 2_500,
            credits: 25,
        },
        CreditPack {
            id: "p50".into(),
            usd_cents: 5_000,
            credits: 50,
        },
        CreditPack {
            id: "p100".into(),
            usd_cents: 10_000,
            credits: 100,
        },
    ]
}

pub fn pack_by_id(packs: &[CreditPack], id: &str) -> Option<CreditPack> {
    packs.iter().find(|p| p.id == id).cloned()
}

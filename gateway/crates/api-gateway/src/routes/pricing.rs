use axum::{extract::State, Json};
use serde::Serialize;
use sqlx::Row;
use std::collections::BTreeMap;

use super::AppState;

#[derive(Serialize)]
pub struct RegionRates {
    min: f64,
    median: f64,
    p90: f64,
}

#[derive(Serialize)]
pub struct PricingResponse {
    regions: BTreeMap<String, RegionRates>,
}

/// Return pricing statistics aggregated from current provider asks.
pub async fn spec(State(state): State<AppState>) -> Json<PricingResponse> {
    let rows = sqlx::query(
        "SELECT COALESCE(region,'global') AS region, price_usd_per_1k_output FROM current_provider_pricing",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut map: BTreeMap<String, Vec<f64>> = BTreeMap::new();
    for row in rows {
        let region: String = row.get("region");
        let price: f64 = row.get("price_usd_per_1k_output");
        map.entry(region).or_default().push(price);
    }

    let regions = map
        .into_iter()
        .map(|(region, mut vals)| {
            vals.sort_by(|a, b| a.partial_cmp(b).unwrap());
            let min = *vals.first().unwrap_or(&0.0);
            let median = if vals.is_empty() {
                0.0
            } else {
                vals[vals.len() / 2]
            };
            let p90_idx = (((vals.len() as f64) * 0.9).ceil() as usize).saturating_sub(1);
            let p90 = *vals.get(p90_idx).unwrap_or(&median);
            (
                region,
                RegionRates {
                    min,
                    median,
                    p90,
                },
            )
        })
        .collect();

    Json(PricingResponse { regions })
}

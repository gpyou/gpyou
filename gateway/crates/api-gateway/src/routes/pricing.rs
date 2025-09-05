use axum::Json;
use serde_json::Value;

/// Return the shared pricing specification as JSON.
pub async fn spec() -> Json<Value> {
    // Include the pricing spec at compile time so that the API always
    // serves the same data as other components.
    let data: Value = serde_json::from_str(include_str!("../../../../../pricing/pricing.json"))
        .expect("invalid pricing spec");
    Json(data)
}

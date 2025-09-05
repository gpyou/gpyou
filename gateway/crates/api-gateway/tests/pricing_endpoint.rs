use axum::Json;

#[tokio::test]
async fn pricing_endpoint_returns_spec() {
    let Json(body) = api_gateway::routes::pricing::spec().await;
    let expected: serde_json::Value = serde_json::from_str(
        include_str!("../../../../pricing/pricing.json"),
    )
    .unwrap();
    assert_eq!(body, expected);
}

#[tokio::test]
async fn metrics_scrape_works() {
    api_gateway::metrics::init();
    let resp = api_gateway::metrics::scrape().await.into_response();
    assert_eq!(resp.status(), http::StatusCode::OK);
    let ct = resp.headers().get(http::header::CONTENT_TYPE).unwrap();
    assert!(ct.to_str().unwrap().starts_with("text/plain"));
}
use axum::response::IntoResponse;

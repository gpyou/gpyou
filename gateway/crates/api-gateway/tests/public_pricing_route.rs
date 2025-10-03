use std::env;

use api_gateway::config::Config;
use api_gateway::db::Db;
use api_gateway::redis as app_redis;
use api_gateway::routes::{pricing, AppState};
use sqlx::postgres::PgPoolOptions;

#[tokio::test]
async fn public_pricing_sets_cache_headers_and_rounds() {
    // Minimal env for Config
    env::set_var("DATABASE_URL", "postgres://unused@localhost/unused");
    env::set_var("REDIS_URL", "redis://127.0.0.1:0/");
    env::set_var("VLLM_BASE_URL", "http://vllm");
    env::set_var("HMAC_ACTIVE_KID", "kid");

    // Use a tiny usd_per_credit so rounding is visible
    env::set_var("USD_PER_CREDIT", "0.007");
    let cfg = Config::from_env().unwrap();

    // Lazy pool that errors on use; handler tolerates and falls back
    let db: Db = PgPoolOptions::new()
        .connect_lazy("postgres://unused@localhost/unused")
        .unwrap();
    let redis = app_redis::connect("redis://127.0.0.1:0/").await.unwrap();
    let http = reqwest::Client::new();
    let ws = api_gateway::ws::ProviderHub::new(
        redis.clone(),
        redis::Client::open("redis://127.0.0.1:0/").unwrap(),
    );
    let epoch_storage = cfg.epoch_storage();
    let state = AppState {
        db,
        cfg,
        http,
        redis,
        ws,
        epoch_storage,
    };

    let (headers, axum::Json(body)) = pricing::public_pricing(axum::extract::State(state)).await;

    // Cache-Control should be set per spec
    let cc = headers.get(axum::http::header::CACHE_CONTROL).unwrap();
    assert_eq!(
        cc.to_str().unwrap(),
        "public, max-age=60, stale-while-revalidate=60"
    );

    // Fallback returns at least nano/small/large entries; check rounding of nano
    let body_json = serde_json::to_value(&body).expect("serialize response");
    let models = body_json
        .get("models")
        .and_then(|v| v.as_array())
        .expect("models array");
    assert!(!models.is_empty());
    // Expect credits per 1k for nano: 0.0012 USD / 0.007 = 0.171428… -> ceil to 0.172 (step 0.001)
    let nano = models
        .iter()
        .find(|m| m.get("modelId").and_then(|v| v.as_str()) == Some("nano"))
        .expect("nano entry missing");
    let per_credits = nano
        .get("per1kTokensCredits")
        .and_then(|v| v.as_f64())
        .expect("per1kTokensCredits missing");
    assert!((per_credits - 0.172).abs() < 1e-9);
}

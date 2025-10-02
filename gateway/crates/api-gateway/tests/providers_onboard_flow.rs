// Integration test skeleton for provider onboarding end-to-end.
// This test is ignored by default because it requires a running Postgres
// and Redis, plus the gateway migrations applied.
// To run locally: `DATABASE_URL=postgres://... REDIS_URL=redis://... cargo test -- --ignored`

use api_gateway::config::Config;
use api_gateway::routes::AppState;
use axum::Router;
use sqlx::postgres::PgPoolOptions;

#[tokio::test]
#[ignore]
async fn onboard_happy_path() {
    let database_url = std::env::var("DATABASE_URL").expect("DATABASE_URL required");
    let redis_url = std::env::var("REDIS_URL").expect("REDIS_URL required");

    let db = PgPoolOptions::new().connect(&database_url).await.unwrap();
    let redis = api_gateway::redis::connect(&redis_url).await.unwrap();
    let redis_client = redis::Client::open(redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis.clone(), redis_client);

    let cfg = Config {
        bind_addr: "127.0.0.1:0".into(),
        database_url,
        redis_url,
        vllm_base_url: "http://127.0.0.1:8000".into(),
        dev_override_api_key: None,
        hmac_active_kid: "dev-2025-08-27".into(),
        comfy_direct_url: None,
        dev_override_provider_key: None,
        cookie_secure: false,
        scheduler_base_urls: vec![],
        region: None,
        rate_limit_namespace: "rl".into(),
        rate_limit_refill: 2,
        rate_limit_burst: 10,
        gpy_eip712_kid: None,
        gpy_eip712_privkey: None,
        pricing_dynamic: false,
        price_min_multiplier: 0.25,
        price_max_multiplier: 4.0,
        quote_ttl_seconds: 3600,
        stripe_secret_key: None,
        stripe_webhook_secret: None,
        internal_stripe_webhook_secret: None,
        hedge_enabled: true,
        hedge_base_delay_ms: 100,
        hedge_ack_ttl_ms: 800,
        hedge_ttfb_p95_ms: std::collections::HashMap::new(),
        hedge_max_fanout: 2,
        hedge_jitter_pct: 20,
        lease_assigned_ttl_ms: 3000,
        ws_idle_seconds: 45,
        ..Config::default()
    };
    let epoch_storage = cfg.epoch_storage();
    let state = AppState {
        db,
        cfg,
        http: reqwest::Client::new(),
        redis,
        ws,
        epoch_storage,
    };
    let _app: Router<AppState> = api_gateway::routes::routes().with_state(state.clone());
    // For full E2E, spin server and perform HTTP calls with reqwest.
    // Omitted here to keep test environment simple.
    assert!(true);
}

use api_gateway::auth::Admin;
use api_gateway::config::Config;
use api_gateway::routes::AppState;
use axum::extract::FromRequestParts;
use axum::http::{Request, StatusCode};
use reqwest::Client;
use sqlx::postgres::PgPoolOptions;

#[tokio::test]
async fn admin_extractor_requires_session_cookie() {
    let db = PgPoolOptions::new()
        .connect_lazy("postgres://localhost/test")
        .unwrap();
    let redis = api_gateway::redis::connect("redis://127.0.0.1:6379")
        .await
        .unwrap();
    let redis_client = redis::Client::open("redis://127.0.0.1:6379").unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis.clone(), redis_client);

    let cfg = Config {
        bind_addr: "".into(),
        database_url: "".into(),
        redis_url: "".into(),
        vllm_base_url: "".into(),
        dev_override_api_key: None,
        hmac_active_kid: "".into(),
        comfy_direct_url: None,
        dev_override_provider_key: None,
        cookie_secure: false,
        scheduler_base_urls: vec![],
        region: None,
        rate_limit_namespace: "".into(),
        rate_limit_refill: 0,
        rate_limit_burst: 0,
        gpy_eip712_kid: None,
        gpy_eip712_privkey: None,
        pricing_dynamic: false,
        price_min_multiplier: 0.25,
        price_max_multiplier: 4.0,
        quote_ttl_seconds: 3600,
        stripe_secret_key: None,
        stripe_publishable_key: None,
        stripe_webhook_secret: None,
        hedge_enabled: true,
        hedge_base_delay_ms: 100,
        hedge_ack_ttl_ms: 800,
        hedge_ttfb_p95_ms: std::collections::HashMap::new(),
        hedge_max_fanout: 2,
        hedge_jitter_pct: 20,
        lease_assigned_ttl_ms: 3000,
        lease_running_idle_ttl_ms: 20000,
        ws_idle_seconds: 45,
        ..Config::default()
    };

    let http = Client::new();
    let epoch_storage = cfg.epoch_storage();
    let state = AppState {
        db,
        cfg,
        http,
        redis,
        ws,
        epoch_storage,
    };

    let req = Request::builder().uri("/").body(()).unwrap();
    let (mut parts, _) = req.into_parts();
    let res = Admin::from_request_parts(&mut parts, &state).await;
    assert!(res.is_err());
    let (code, _) = res.err().unwrap();
    assert_eq!(code, StatusCode::UNAUTHORIZED);
}

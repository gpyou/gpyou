use axum::extract::State;
use axum::Json;
use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

use api_gateway::config::Config;
use api_gateway::provider_auth::{ProviderAuth, ProviderPrincipal};
use api_gateway::routes::provider_pricing::QuoteRequest;
use api_gateway::routes::{self, provider_pricing};

#[tokio::test]
async fn quote_respects_ttl_from_db() {
    let db_url = match std::env::var("TEST_DATABASE_URL") {
        Ok(url) => url,
        Err(_) => return,
    };

    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    let provider_id = Uuid::new_v4();
    let _ = sqlx::query("INSERT INTO providers (id, name) VALUES ($1,$2)")
        .bind(provider_id)
        .bind("test")
        .execute(&db)
        .await;

    sqlx::query("INSERT INTO provider_pricing (provider, model, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, effective_from, ttl_secs) VALUES ($1,$2,$3,$4,$5, now(), $6)")
        .bind(provider_id.to_string())
        .bind("m")
        .bind(0.0)
        .bind(0.0)
        .bind(0.0)
        .bind(300_i32)
        .execute(&db)
        .await
        .unwrap();

    let cfg = Config {
        bind_addr: "127.0.0.1:0".to_string(),
        database_url: db_url.clone(),
        redis_url: "redis://127.0.0.1:65535".to_string(),
        vllm_base_url: "http://vllm".to_string(),
        dev_override_api_key: Some("override".to_string()),
        hmac_active_kid: "kid1".to_string(),
        comfy_direct_url: None,
        dev_override_provider_key: None,
        cookie_secure: false,
        scheduler_base_urls: vec![],
        region: None,
        rate_limit_namespace: "rl".to_string(),
        rate_limit_refill: 1,
        rate_limit_burst: 10,
        gpy_eip712_kid: None,
        gpy_eip712_privkey: None,
        pricing_dynamic: true,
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

    let http = reqwest::Client::new();
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);
    let epoch_storage = cfg.epoch_storage();
    let state = routes::AppState {
        db,
        cfg,
        http,
        redis: redis_pool,
        ws,
        epoch_storage,
    };

    let req = QuoteRequest {
        model: "m".to_string(),
        region: None,
    };
    let resp = provider_pricing::quote(
        State(state),
        ProviderAuth(ProviderPrincipal {
            provider_id,
            prefix: "pfx".into(),
        }),
        Json(req),
    )
    .await
    .unwrap();
    assert_eq!(resp.ttl_secs, 300);
}

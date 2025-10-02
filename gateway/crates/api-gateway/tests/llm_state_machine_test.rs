use sqlx::{postgres::PgPoolOptions, Row};
use uuid::Uuid;

#[tokio::test]
#[ignore]
async fn illegal_transition_completed_to_running_is_rejected() {
    let db_url = std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL");
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    let project_id = Uuid::new_v4();
    sqlx::query("INSERT INTO projects (id, name) VALUES ($1,$2)")
        .bind(project_id)
        .bind("test")
        .execute(&db)
        .await
        .unwrap();
    let api_key_id = Uuid::new_v4();
    let key_prefix = format!(
        "testprefix_{}",
        Uuid::new_v4()
            .to_string()
            .chars()
            .take(6)
            .collect::<String>()
    );
    sqlx::query("INSERT INTO api_keys (id, project_id, prefix, hash) VALUES ($1,$2,$3,$4)")
        .bind(api_key_id)
        .bind(project_id)
        .bind(&key_prefix)
        .bind(vec![0u8; 32])
        .execute(&db)
        .await
        .unwrap();
    let provider_id = Uuid::new_v4();
    sqlx::query("INSERT INTO providers (id, name, created_at) VALUES ($1,$2, now())")
        .bind(provider_id)
        .bind("prov")
        .execute(&db)
        .await
        .unwrap();

    // Insert a completed job
    let job_id = Uuid::now_v7();
    sqlx::query("INSERT INTO llm_jobs (id, project_id, api_key_id, model, spec, status, created_at, queued_at, ended_at, completed_at) VALUES ($1,$2,$3,$4,'{}','COMPLETED', now(), now(), now(), now())")
        .bind(job_id).bind(project_id).bind(api_key_id).bind("testmodel").execute(&db).await.unwrap();

    // Attempt to mark RUNNING via provider start should be ignored
    let cfg =
        api_gateway::config::Config::from_env().unwrap_or_else(|_| api_gateway::config::Config {
            bind_addr: "127.0.0.1:0".into(),
            database_url: db_url,
            redis_url: "redis://127.0.0.1:65535".into(),
            vllm_base_url: "http://unused".into(),
            dev_override_api_key: Some("override".into()),
            hmac_active_kid: "kid1".into(),
            comfy_direct_url: None,
            dev_override_provider_key: Some("override".into()),
            cookie_secure: false,
            scheduler_base_urls: vec![],
            region: Some("test".into()),
            rate_limit_namespace: "rl".into(),
            rate_limit_refill: 1,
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
            ..api_gateway::config::Config::default()
        });
    let http = reqwest::Client::builder().build().unwrap();
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);
    let epoch_storage = cfg.epoch_storage();
    let state = api_gateway::routes::AppState {
        db: db.clone(),
        cfg,
        http,
        redis: redis_pool,
        ws,
        epoch_storage,
    };

    let pa = api_gateway::provider_auth::ProviderPrincipal {
        provider_id,
        prefix: "override".into(),
    };
    let _ = api_gateway::routes::providers::llm_job_start(
        axum::extract::State(state),
        api_gateway::provider_auth::ProviderAuth(pa),
        axum::extract::Path(job_id),
    )
    .await
    .unwrap();

    let row = sqlx::query("SELECT status::text FROM llm_jobs WHERE id=$1")
        .bind(job_id)
        .fetch_one(&db)
        .await
        .unwrap();
    let status: String = row.get(0);
    assert_eq!(status, "COMPLETED");
}

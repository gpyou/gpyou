use sqlx::{postgres::PgPoolOptions, Row};
use uuid::Uuid;

#[tokio::test]
#[ignore]
async fn mark_winner_and_cancel_losers() {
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

    let provider_a = Uuid::new_v4();
    let provider_b = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO providers (id, name, created_at) VALUES ($1,$2, now()), ($3,$4, now())",
    )
    .bind(provider_a)
    .bind("A")
    .bind(provider_b)
    .bind("B")
    .execute(&db)
    .await
    .unwrap();

    let job_id = Uuid::now_v7();
    sqlx::query("INSERT INTO llm_jobs (id, project_id, api_key_id, model, spec, status, created_at, queued_at, scheduled_at) VALUES ($1,$2,$3,$4,'{}','PENDING', now(), now(), now())")
        .bind(job_id).bind(project_id).bind(api_key_id).bind("testmodel").execute(&db).await.unwrap();

    // Build state
    let cfg =
        api_gateway::config::Config::from_env().unwrap_or_else(|_| api_gateway::config::Config {
            bind_addr: "127.0.0.1:0".into(),
            database_url: db_url.clone(),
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
        cfg: cfg.clone(),
        http,
        redis: redis_pool.clone(),
        ws,
        epoch_storage,
    };

    // Create leases via internal lease_create
    let body = api_gateway::routes::internal_gateway::LeaseCreateReq {
        job_id,
        relay_id: Some("relay-1".into()),
        leases: vec![
            api_gateway::routes::internal_gateway::LeaseSpec {
                provider_id: provider_a,
                ttl_seconds: Some(60),
            },
            api_gateway::routes::internal_gateway::LeaseSpec {
                provider_id: provider_b,
                ttl_seconds: Some(60),
            },
        ],
    };
    let resp = api_gateway::routes::internal_gateway::lease_create(
        axum::extract::State(state.clone()),
        axum::Json(body),
    )
    .await
    .unwrap();
    let ids = resp.0.lease_ids;
    assert_eq!(ids.len(), 2);

    // Call mark_winner_and_cancel_others on first lease
    let _ = api_gateway::dispatch::hedge::mark_winner_and_cancel_others(&state, ids[0])
        .await
        .unwrap();

    // Verify DB: first is WINNER, second is CANCELED
    let win_row = sqlx::query("SELECT is_winner, status::text FROM llm_leases WHERE id=$1")
        .bind(ids[0])
        .fetch_one(&db)
        .await
        .unwrap();
    let is_win: bool = win_row.get("is_winner");
    let st_win: String = win_row.get("status");
    assert!(is_win && st_win == "WINNER");
    let lose_row = sqlx::query("SELECT status::text FROM llm_leases WHERE id=$1")
        .bind(ids[1])
        .fetch_one(&db)
        .await
        .unwrap();
    let st_lose: String = lose_row.get(0);
    assert_eq!(st_lose, "CANCELED");

    // Now test single cancel_lease
    let job2 = Uuid::now_v7();
    sqlx::query("INSERT INTO llm_jobs (id, project_id, api_key_id, model, spec, status, created_at, queued_at, scheduled_at) VALUES ($1,$2,$3,$4,'{}','PENDING', now(), now(), now())")
        .bind(job2).bind(project_id).bind(api_key_id).bind("testmodel").execute(&db).await.unwrap();
    let body2 = api_gateway::routes::internal_gateway::LeaseCreateReq {
        job_id: job2,
        relay_id: Some("relay-1".into()),
        leases: vec![api_gateway::routes::internal_gateway::LeaseSpec {
            provider_id: provider_a,
            ttl_seconds: Some(60),
        }],
    };
    let resp2 = api_gateway::routes::internal_gateway::lease_create(
        axum::extract::State(state.clone()),
        axum::Json(body2),
    )
    .await
    .unwrap();
    let lease2 = resp2.0.lease_ids[0];

    let _ = api_gateway::dispatch::hedge::cancel_lease(&state, lease2, "test_cancel")
        .await
        .unwrap();
    let l2 = sqlx::query("SELECT status::text FROM llm_leases WHERE id=$1")
        .bind(lease2)
        .fetch_one(&db)
        .await
        .unwrap();
    let l2s: String = l2.get(0);
    assert_eq!(l2s, "CANCELED");
}

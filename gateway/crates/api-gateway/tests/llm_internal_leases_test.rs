use sqlx::{postgres::PgPoolOptions, Row};
use uuid::Uuid;

#[tokio::test]
#[ignore]
async fn internal_leases_create_winner_end_and_expire() {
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

    // Create two leases
    let body = api_gateway::routes::internal_gateway::LeaseCreateReq {
        job_id,
        relay_id: Some("relay-1".into()),
        leases: vec![
            api_gateway::routes::internal_gateway::LeaseSpec {
                provider_id: provider_a,
                ttl_seconds: Some(1),
            },
            api_gateway::routes::internal_gateway::LeaseSpec {
                provider_id: provider_b,
                ttl_seconds: Some(1),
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

    // Winner selection for first lease
    let _ = api_gateway::routes::internal_gateway::lease_winner(
        axum::extract::State(state.clone()),
        axum::extract::Path(ids[0]),
    )
    .await
    .unwrap();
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

    // Winner ends COMPLETED with output tokens
    let end_body = api_gateway::routes::internal_gateway::LeaseEndReq {
        status: "COMPLETED".into(),
        latency_ms: Some(100),
        input_tokens: Some(3),
        output_tokens: Some(5),
        cost_credits: None,
        error_code: None,
        error_detail: None,
    };
    let _ = api_gateway::routes::internal_gateway::lease_end(
        axum::extract::State(state.clone()),
        axum::extract::Path(ids[0]),
        axum::Json(end_body),
    )
    .await
    .unwrap();
    let job_row = sqlx::query("SELECT status::text, output_tokens FROM llm_jobs WHERE id=$1")
        .bind(job_id)
        .fetch_one(&db)
        .await
        .unwrap();
    let job_status: String = job_row.get(0);
    let out_tok: Option<i32> = job_row.try_get(1).ok();
    assert_eq!(job_status, "COMPLETED");
    assert_eq!(out_tok, Some(5));

    // New job: ASSIGNED then expire to PENDING by task
    let job2 = Uuid::now_v7();
    sqlx::query("INSERT INTO llm_jobs (id, project_id, api_key_id, model, spec, status, created_at, queued_at, scheduled_at) VALUES ($1,$2,$3,$4,'{}','PENDING', now(), now(), now())")
        .bind(job2).bind(project_id).bind(api_key_id).bind("testmodel").execute(&db).await.unwrap();
    let body2 = api_gateway::routes::internal_gateway::LeaseCreateReq {
        job_id: job2,
        relay_id: Some("relay-1".into()),
        leases: vec![api_gateway::routes::internal_gateway::LeaseSpec {
            provider_id: provider_a,
            ttl_seconds: Some(1),
        }],
    };
    let resp2 = api_gateway::routes::internal_gateway::lease_create(
        axum::extract::State(state.clone()),
        axum::Json(body2),
    )
    .await
    .unwrap();
    let lease2 = resp2.0.lease_ids[0];
    // Force expiry timestamp to past
    sqlx::query(
        "UPDATE llm_leases SET lease_expires_at = now() - interval '2 seconds' WHERE id=$1",
    )
    .bind(lease2)
    .execute(&db)
    .await
    .unwrap();

    // Run one tick of expiry task
    let cancel = tokio_util::sync::CancellationToken::new();
    let st2 = api_gateway::routes::AppState {
        db: db.clone(),
        cfg: cfg.clone(),
        http: state.http.clone(),
        redis: redis_pool.clone(),
        ws: state.ws.clone(),
        epoch_storage: cfg.epoch_storage(),
    };
    let c2 = cancel.clone();
    let jh = tokio::spawn(async move {
        api_gateway::llm_queue::expire_llm_leases(st2, c2).await;
    });
    tokio::time::sleep(std::time::Duration::from_millis(2500)).await;
    cancel.cancel();
    let _ = jh.await;

    let l2 = sqlx::query("SELECT status::text FROM llm_leases WHERE id=$1")
        .bind(lease2)
        .fetch_one(&db)
        .await
        .unwrap();
    let l2s: String = l2.get(0);
    assert_eq!(l2s, "EXPIRED");
    let j2 = sqlx::query("SELECT status::text FROM llm_jobs WHERE id=$1")
        .bind(job2)
        .fetch_one(&db)
        .await
        .unwrap();
    let j2s: String = j2.get(0);
    assert_eq!(j2s, "PENDING");
}

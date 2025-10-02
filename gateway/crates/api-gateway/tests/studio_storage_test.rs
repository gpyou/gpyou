use axum::Router;
use http::{HeaderValue, StatusCode};
use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

use api_gateway::{config::Config, routes};

async fn serve_router(r: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let jh = tokio::spawn(async move {
        axum::serve(listener, r).await.unwrap();
    });
    (format!("http://{}", addr), jh)
}

fn test_cfg() -> Config {
    Config {
        bind_addr: "127.0.0.1:0".to_string(),
        database_url: std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL"),
        redis_url: "redis://127.0.0.1:65535".to_string(),
        vllm_base_url: "http://127.0.0.1:65535".to_string(),
        dev_override_api_key: Some("override".to_string()),
        hmac_active_kid: "kid1".to_string(),
        comfy_direct_url: None,
        dev_override_provider_key: None,
        cookie_secure: false,
        scheduler_base_urls: vec![],
        region: Some("test".to_string()),
        rate_limit_namespace: "rl".to_string(),
        rate_limit_refill: 100,
        rate_limit_burst: 1000,
        gpy_eip712_kid: None,
        gpy_eip712_privkey: None,
        pricing_dynamic: false,
        price_min_multiplier: 0.25,
        price_max_multiplier: 4.0,
        quote_ttl_seconds: 3600,
        stripe_secret_key: None,
        stripe_webhook_secret: None,
        internal_stripe_webhook_secret: None,
        hedge_enabled: false,
        hedge_base_delay_ms: 100,
        hedge_ack_ttl_ms: 1000,
        hedge_ttfb_p95_ms: std::collections::HashMap::new(),
        hedge_max_fanout: 1,
        hedge_jitter_pct: 10,
        lease_assigned_ttl_ms: 3000,
        ws_idle_seconds: 45,
        usd_per_credit: 1.0,
        s3_endpoint: Some(
            std::env::var("TEST_S3_ENDPOINT")
                .unwrap_or_else(|_| "http://localhost:9000".to_string()),
        ),
        s3_access_key: Some(
            std::env::var("TEST_S3_ACCESS").unwrap_or_else(|_| "minioadmin".to_string()),
        ),
        s3_secret_key: Some(
            std::env::var("TEST_S3_SECRET").unwrap_or_else(|_| "minioadmin".to_string()),
        ),
        s3_region: Some(
            std::env::var("TEST_S3_REGION").unwrap_or_else(|_| "us-east-1".to_string()),
        ),
        s3_bucket_inputs: Some(
            std::env::var("TEST_S3_BUCKET_INPUTS").unwrap_or_else(|_| "inputs".to_string()),
        ),
        s3_bucket_outputs: Some(
            std::env::var("TEST_S3_BUCKET_OUTPUTS").unwrap_or_else(|_| "outputs".to_string()),
        ),
        s3_sign_ttl_seconds: Some(300),
        studio_input_ttl_days: 7,
        studio_output_ttl_days: 30,
        ..Config::default()
    }
}

#[tokio::test]
async fn presign_creation() {
    if std::env::var("TEST_DATABASE_URL").is_err() {
        eprintln!("skipping presign_creation; TEST_DATABASE_URL not set");
        return;
    }
    let cfg = test_cfg();
    let key = format!("studio/{}/{}", Uuid::new_v4(), Uuid::now_v7());
    let put = api_gateway::storage::s3::presign_put(
        &cfg,
        cfg.s3_bucket_inputs.as_deref().unwrap(),
        &key,
        "image/png",
        Some("deadbeef"),
    )
    .await
    .expect("presign put");
    assert!(put.url.contains(&key));
    assert!(put.url.contains(cfg.s3_bucket_inputs.as_ref().unwrap()));
    assert_eq!(
        put.headers.get("content-type").map(|s| s.as_str()),
        Some("image/png")
    );
    assert_eq!(
        put.headers.get("x-amz-meta-sha256").map(|s| s.as_str()),
        Some("deadbeef")
    );

    let get =
        api_gateway::storage::s3::presign_get(&cfg, cfg.s3_bucket_inputs.as_deref().unwrap(), &key)
            .await
            .expect("presign get");
    assert!(get.url.contains(&key));
}

#[tokio::test]
#[ignore]
async fn upload_download_and_janitor_integration() {
    // Requires local MinIO buckets from env; ignored by default.
    let db_url = std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL");
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    let cfg = test_cfg();
    let http = reqwest::Client::builder().build().unwrap();
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);
    let epoch_storage = cfg.epoch_storage();
    let state = routes::AppState {
        db: db.clone(),
        cfg: cfg.clone(),
        http: http.clone(),
        redis: redis_pool,
        ws,
        epoch_storage,
    };

    // Seed project + api key for dev override flow
    let project_id = Uuid::new_v4();
    sqlx::query("INSERT INTO projects (id, name) VALUES ($1,$2)")
        .bind(project_id)
        .bind("test")
        .execute(&db)
        .await
        .unwrap();
    let api_key_id = Uuid::new_v4();
    let prefix = "override".chars().take(8).collect::<String>();
    sqlx::query("INSERT INTO api_keys (id, project_id, prefix, hash) VALUES ($1,$2,$3,$4)")
        .bind(api_key_id)
        .bind(project_id)
        .bind(&prefix)
        .bind(vec![0u8; 32])
        .execute(&db)
        .await
        .unwrap();

    // Create job and presign upload
    let job_id = Uuid::now_v7();
    sqlx::query("INSERT INTO studio_jobs (id, project_id, kind, model, spec, status, created_at) VALUES ($1,$2,$3,$4,$5,'PENDING', now())")
        .bind(job_id)
        .bind(project_id)
        .bind("image.generate")
        .bind("sdxl")
        .bind(serde_json::json!({}))
        .execute(&db).await.unwrap();

    let key = format!("studio/{}/{}", job_id, Uuid::now_v7());
    let put = api_gateway::storage::s3::presign_put(
        &cfg,
        cfg.s3_bucket_inputs.as_deref().unwrap(),
        &key,
        "text/plain",
        None,
    )
    .await
    .unwrap();
    let _ = http
        .put(&put.url)
        .header("content-type", "text/plain")
        .body("hello")
        .send()
        .await
        .unwrap();

    // Insert asset row
    sqlx::query("INSERT INTO studio_assets (id, job_id, kind, bucket, object_key, bytes, content_type, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7, now() + interval '1 minute')")
        .bind(Uuid::now_v7()).bind(job_id).bind("input").bind(cfg.s3_bucket_inputs.as_deref().unwrap()).bind(&key).bind(5_i64).bind("text/plain")
        .execute(&db).await.unwrap();

    // Start router and call download-url
    let app = routes::routes().with_state(state.clone());
    let (base, _jh) = serve_router(app).await;
    let url = format!(
        "{}/v1/studio/download-url?job_id={}&file={}",
        base,
        job_id,
        urlencoding::encode(&key)
    );
    let res = http
        .get(&url)
        .header("Authorization", "Bearer override")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let presigned: serde_json::Value = res.json().await.unwrap();
    let get_url = presigned
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap()
        .to_string();
    let body = http
        .get(&get_url)
        .send()
        .await
        .unwrap()
        .bytes()
        .await
        .unwrap();
    assert_eq!(&body[..], b"hello");

    // Expire and run janitor sweep
    sqlx::query(
        "UPDATE studio_assets SET expires_at = now() - interval '1 second' WHERE job_id=$1",
    )
    .bind(job_id)
    .execute(&db)
    .await
    .unwrap();
    api_gateway::ops::janitor::sweep_once(&state).await.unwrap();

    // Verify row removed
    let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM studio_assets WHERE job_id=$1")
        .bind(job_id)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(count.0, 0);
}

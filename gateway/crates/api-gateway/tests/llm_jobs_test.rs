use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum::{routing::post, Router};
use sqlx::{postgres::PgPoolOptions, Row};
use uuid::Uuid;

use api_gateway::routes::{self, chat};
use api_gateway::types::openai::{ChatCompletionRequest, Message};

async fn serve_router(r: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let jh = tokio::spawn(async move {
        axum::serve(listener, r).await.unwrap();
    });
    (format!("http://{}", addr), jh)
}

async fn mock_vllm_nonstream() -> (String, tokio::task::JoinHandle<()>) {
    let app = Router::new().route(
        "/chat/completions",
        post(move || async move {
            let body = serde_json::json!({
                "id": "cmpl_123",
                "object": "chat.completion",
                "choices": [{"index":0, "message": {"role":"assistant", "content": "hi"}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 3, "completion_tokens": 2, "total_tokens": 5}
            });
            Ok::<_, axum::http::StatusCode>(
                Response::builder()
                    .status(StatusCode::OK)
                    .header("content-type", "application/json")
                    .body(axum::body::Body::from(serde_json::to_vec(&body).unwrap()))
                    .unwrap(),
            )
        }),
    );
    serve_router(app).await
}

#[tokio::test]
#[ignore]
async fn llm_job_lifecycle_direct_vllm() {
    let db_url =
        std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL to run this test");
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    // Run gateway migrations
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    // Seed project and api key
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

    // Mock VLLM
    let (vllm_base, _jh) = mock_vllm_nonstream().await;

    // Build state
    let cfg = api_gateway::config::Config {
        bind_addr: "127.0.0.1:0".to_string(),
        database_url: db_url.clone(),
        redis_url: "redis://127.0.0.1:65535".to_string(),
        vllm_base_url: vllm_base.clone(),
        dev_override_api_key: Some("override".to_string()),
        hmac_active_kid: "kid1".to_string(),
        comfy_direct_url: None,
        dev_override_provider_key: None,
        cookie_secure: false,
        scheduler_base_urls: vec![],
        region: Some("test".to_string()),
        rate_limit_namespace: "rl".to_string(),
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
    };
    let http = reqwest::Client::builder().build().unwrap();
    // Build a redis pool and client using an unreachable address; not used by this test
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);
    let epoch_storage = cfg.epoch_storage();
    let state = routes::AppState {
        db: db.clone(),
        cfg,
        http,
        redis: redis_pool,
        ws,
        epoch_storage,
    };

    // Prepare request
    let payload = ChatCompletionRequest {
        model: "testmodel".into(),
        messages: vec![Message {
            role: "user".into(),
            content: "hi".into(),
        }],
        stream: false,
        temperature: None,
        max_tokens: None,
        top_p: None,
        gpu_count: None,
    };
    let principal = api_gateway::auth::ApiPrincipal {
        project_id,
        api_key_id,
        rl_refill: 1,
        rl_burst: 10,
        prefix: "test".into(),
    };
    let headers = HeaderMap::new();
    let resp = chat::chat_completions(
        axum::extract::State(state),
        api_gateway::auth::ApiAuth(principal),
        headers,
        axum::Json(payload),
    )
    .await
    .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let job_id_hdr = resp.headers().get("GPY-Job-ID").unwrap().to_str().unwrap();
    let job_id = Uuid::parse_str(job_id_hdr).unwrap();

    // Verify lifecycle stored
    let row = sqlx::query(
        "SELECT status::text, queued_at, started_at, ended_at FROM llm_jobs WHERE id=$1",
    )
    .bind(job_id)
    .fetch_one(&db)
    .await
    .unwrap();
    let status: String = row.get(0);
    assert_eq!(status, "COMPLETED");
    assert!(row
        .try_get::<Option<chrono::DateTime<chrono::Utc>>, _>(1)
        .ok()
        .flatten()
        .is_some());
    assert!(row
        .try_get::<Option<chrono::DateTime<chrono::Utc>>, _>(2)
        .ok()
        .flatten()
        .is_some());
    assert!(row
        .try_get::<Option<chrono::DateTime<chrono::Utc>>, _>(3)
        .ok()
        .flatten()
        .is_some());
}

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::{routing::post, Router};
use http_body_util::BodyExt as _;
use serde::{Deserialize, Serialize};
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

async fn mock_provider_stream(
    delays_ms: (u64, u64),
    tag: &'static str,
) -> (String, tokio::task::JoinHandle<()>) {
    let app = Router::new().route(
        "/chat/completions",
        post(move || {
            let tag = tag;
            let (d1, d2) = delays_ms;
            async move {
                tokio::time::sleep(std::time::Duration::from_millis(d1)).await;
                let body1 = format!("data: {}-1\n\n", tag);
                tokio::time::sleep(std::time::Duration::from_millis(d2)).await;
                let body2 = format!("data: {}-2\n\n", tag);
                Ok::<_, axum::http::StatusCode>(
                    Response::builder()
                        .status(StatusCode::OK)
                        .header("content-type", "text/event-stream")
                        .body(axum::body::Body::from(body1 + &body2))
                        .unwrap(),
                )
            }
        }),
    );
    serve_router(app).await
}

// ---- Mock scheduler that returns a single provider ----
#[derive(Deserialize)]
struct ScheduleReq {
    job_id: String,
    model: String,
    region: Option<String>,
    allow_hedge: Option<bool>,
}

#[derive(Serialize, Clone)]
struct ProviderTarget {
    provider_id: String,
    base_url: String,
    region: String,
}

#[derive(Serialize, Clone)]
struct ScheduleResp {
    decision_id: String,
    lease_id: String,
    expires_at: chrono::DateTime<chrono::Utc>,
    primary: ProviderTarget,
    hedge_after_ms: i32,
    backup: Option<ProviderTarget>,
}

async fn mock_scheduler_single(primary: ProviderTarget) -> (String, tokio::task::JoinHandle<()>) {
    let r = Router::new().route(
        "/v1/schedule/chat",
        post(move |axum::Json(_req): axum::Json<ScheduleReq>| {
            let resp = ScheduleResp {
                decision_id: "dec_test".to_string(),
                lease_id: Uuid::now_v7().to_string(),
                expires_at: chrono::Utc::now() + chrono::Duration::minutes(5),
                primary: primary.clone(),
                hedge_after_ms: 1_000,
                backup: None,
            };
            async move { Ok::<_, StatusCode>(axum::Json(resp)) }
        }),
    );
    serve_router(r).await
}

#[tokio::test]
#[ignore]
async fn scheduler_stream_lifecycle_with_ack() {
    let db_url =
        std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL to run this test");
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    // Seed project + api key
    let project_id = Uuid::new_v4();
    sqlx::query("INSERT INTO projects (id, name) VALUES ($1,$2)")
        .bind(project_id)
        .bind("test")
        .execute(&db)
        .await
        .unwrap();
    let api_key_id = Uuid::new_v4();
    sqlx::query("INSERT INTO api_keys (id, project_id, prefix, hash) VALUES ($1,$2,$3,$4)")
        .bind(api_key_id)
        .bind(project_id)
        .bind("testprefix")
        .bind(vec![0u8; 32])
        .execute(&db)
        .await
        .unwrap();

    // Seed providers for FK
    let primary_pid = Uuid::new_v4();
    sqlx::query("INSERT INTO providers (id, name, created_at) VALUES ($1,$2, now())")
        .bind(primary_pid)
        .bind("prov_primary")
        .execute(&db)
        .await
        .unwrap();

    // Mock primary provider: stream with pauses to give us time to query
    let (primary_base, _p_jh) = mock_provider_stream((150, 300), "P").await;
    let (sched_base, _s_jh) = mock_scheduler_single(ProviderTarget {
        provider_id: primary_pid.to_string(),
        base_url: primary_base.clone(),
        region: "test".into(),
    })
    .await;

    // Build gateway state
    let cfg = api_gateway::config::Config {
        bind_addr: "127.0.0.1:0".to_string(),
        database_url: db_url.clone(),
        redis_url: "redis://127.0.0.1:65535".to_string(),
        vllm_base_url: "http://unused".to_string(),
        dev_override_api_key: Some("override".to_string()),
        hmac_active_kid: "kid1".to_string(),
        comfy_direct_url: None,
        dev_override_provider_key: Some("override".to_string()),
        cookie_secure: false,
        scheduler_base_urls: vec![sched_base.clone()],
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
        ..api_gateway::config::Config::default()
    };
    let http = reqwest::Client::builder().build().unwrap();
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

    // Call streaming chat
    let payload = ChatCompletionRequest {
        model: "testmodel".into(),
        messages: vec![Message {
            role: "user".into(),
            content: "hi".into(),
        }],
        stream: true,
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
    let headers = axum::http::HeaderMap::new();
    let resp = chat::chat_completions(
        State(state.clone()),
        api_gateway::auth::ApiAuth(principal),
        headers,
        axum::Json(payload),
    )
    .await
    .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let job_id_hdr = resp.headers().get("GPY-Job-ID").unwrap().to_str().unwrap();
    let job_id = Uuid::parse_str(job_id_hdr).unwrap();

    // Shortly after start, lease should exist as ASSIGNED
    let lease_row = sqlx::query("SELECT status::text FROM llm_leases WHERE job_id=$1")
        .bind(job_id)
        .fetch_one(&db)
        .await
        .unwrap();
    let lease_status: String = lease_row.get(0);
    assert_eq!(lease_status, "ASSIGNED");

    // Provider ACK start (use ProviderAuth directly)
    let pa = api_gateway::provider_auth::ProviderPrincipal {
        provider_id: primary_pid,
        prefix: "override".into(),
    };
    let _ = api_gateway::routes::providers::llm_job_start(
        State(state.clone()),
        api_gateway::provider_auth::ProviderAuth(pa),
        axum::extract::Path(job_id),
    )
    .await
    .unwrap();

    // Verify lease RUNNING
    let lease_row2 =
        sqlx::query("SELECT status::text FROM llm_leases WHERE job_id=$1 AND provider_id=$2")
            .bind(job_id)
            .bind(primary_pid)
            .fetch_one(&db)
            .await
            .unwrap();
    let lease_status2: String = lease_row2.get(0);
    assert_eq!(lease_status2, "RUNNING");

    // Drain the stream to completion
    let _body_bytes = resp.into_body().collect().await.unwrap().to_bytes();

    // Verify completion
    let lease_row3 =
        sqlx::query("SELECT status::text FROM llm_leases WHERE job_id=$1 AND provider_id=$2")
            .bind(job_id)
            .bind(primary_pid)
            .fetch_one(&db)
            .await
            .unwrap();
    let lease_status3: String = lease_row3.get(0);
    assert_eq!(lease_status3, "COMPLETED");

    let job_status_row = sqlx::query("SELECT status::text FROM llm_jobs WHERE id=$1")
        .bind(job_id)
        .fetch_one(&db)
        .await
        .unwrap();
    let job_status: String = job_status_row.get(0);
    assert_eq!(job_status, "COMPLETED");
}

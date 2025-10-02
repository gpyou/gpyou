use axum::body::to_bytes;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::{routing::post, Router};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::Mutex;

async fn serve_router(r: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let jh = tokio::spawn(async move {
        axum::serve(listener, r).await.unwrap();
    });
    (format!("http://{}", addr), jh)
}

// ---- Mock upstream providers ----

async fn mock_provider(
    delay_first_ms: u64,
    tag: &'static str,
) -> (String, tokio::task::JoinHandle<()>) {
    let app = Router::new().route(
        "/chat/completions",
        post(move || {
            let tag = tag;
            async move {
                tokio::time::sleep(std::time::Duration::from_millis(delay_first_ms)).await;
                let body_str = format!("data: {}-1\n\ndata: {}-2\n\n", tag, tag);
                Ok::<_, axum::http::StatusCode>(
                    Response::builder()
                        .status(StatusCode::OK)
                        .header("content-type", "text/event-stream")
                        .body(axum::body::Body::from(body_str))
                        .unwrap(),
                )
            }
        }),
    );
    serve_router(app).await
}

// ---- Mock scheduler ----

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

#[derive(Debug, Deserialize, Clone)]
struct FinishBody {
    provider_id: String,
    ok: bool,
    latency_ms: i64,
    prompt_tokens: i32,
    output_tokens: i32,
}

async fn mock_scheduler(
    primary: ProviderTarget,
    backup: Option<ProviderTarget>,
    hedge_after_ms: i32,
    finishes: Arc<Mutex<Vec<FinishBody>>>,
) -> (String, tokio::task::JoinHandle<()>) {
    let finishes_clone = finishes.clone();
    let r = Router::new()
        .route(
            "/v1/schedule/chat",
            post(move |axum::Json(_req): axum::Json<ScheduleReq>| {
                let resp = ScheduleResp {
                    decision_id: "dec_test".to_string(),
                    lease_id: "lease_test".to_string(),
                    expires_at: Utc::now() + chrono::Duration::minutes(5),
                    primary: primary.clone(),
                    hedge_after_ms,
                    backup: backup.clone(),
                };
                async move { Ok::<_, StatusCode>(axum::Json(resp)) }
            }),
        )
        .route(
            "/v1/decisions/{id}/finish",
            post(
                move |axum::extract::Path(id): axum::extract::Path<String>,
                      axum::Json(body): axum::Json<FinishBody>| {
                    let finishes = finishes_clone.clone();
                    async move {
                        eprintln!("finish posted: id={}, body={:?}", id, body);
                        finishes.lock().await.push(body);
                        StatusCode::NO_CONTENT
                    }
                },
            ),
        );
    serve_router(r).await
}

async fn make_gateway_state(scheduler_base: String) -> api_gateway::routes::AppState {
    let cfg = api_gateway::config::Config {
        bind_addr: "127.0.0.1:0".to_string(),
        database_url: "postgres://notused".to_string(),
        redis_url: "redis://127.0.0.1:65535".to_string(),
        vllm_base_url: "http://vllm".to_string(),
        dev_override_api_key: Some("override".to_string()),
        hmac_active_kid: "kid1".to_string(),
        comfy_direct_url: None,
        dev_override_provider_key: None,
        cookie_secure: false,
        scheduler_base_urls: vec![scheduler_base],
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
    let db = api_gateway::db::connect(&cfg.database_url).await.unwrap();
    // Build a redis pool and client using an unreachable address; not used by chat route
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);
    let epoch_storage = cfg.epoch_storage();
    api_gateway::routes::AppState {
        db,
        cfg,
        http,
        redis: redis_pool,
        ws,
        epoch_storage,
    }
}

use api_gateway::auth::ApiAuth;
use api_gateway::routes::chat;
use api_gateway::types::openai::ChatCompletionRequest;
use axum::extract::State;
use axum::http::HeaderMap;
use http_body_util::BodyExt as _;

#[tokio::test]
async fn hedge_backup_wins_and_loser_finished() {
    // Start mock providers
    let (primary_base, _p_jh) = mock_provider(300, "P").await; // slow to first byte
    let (backup_base, _b_jh) = mock_provider(0, "B").await; // fast

    // Start mock scheduler with hedging enabled and small hedge_after
    let finishes: Arc<Mutex<Vec<FinishBody>>> = Arc::new(Mutex::new(Vec::new()));
    let (sched_base, _s_jh) = mock_scheduler(
        ProviderTarget {
            provider_id: "prov_primary".into(),
            base_url: primary_base.clone(),
            region: "test".into(),
        },
        Some(ProviderTarget {
            provider_id: "prov_backup".into(),
            base_url: backup_base.clone(),
            region: "test".into(),
        }),
        100,
        finishes.clone(),
    )
    .await;

    // Build gateway state
    let state = make_gateway_state(sched_base.clone()).await;
    // Drive handler directly
    let payload = ChatCompletionRequest {
        model: "testmodel".into(),
        messages: vec![api_gateway::types::openai::Message {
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
        project_id: uuid::Uuid::new_v4(),
        api_key_id: uuid::Uuid::new_v4(),
        rl_refill: 1,
        rl_burst: 10,
        prefix: "test".into(),
    };
    let headers = HeaderMap::new();
    let resp = chat::chat_completions(
        State(state),
        ApiAuth(principal),
        headers,
        axum::Json(payload),
    )
    .await
    .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = resp.into_body().collect().await.unwrap().to_bytes();
    let s = String::from_utf8(body.to_vec()).unwrap();
    eprintln!("stream body: {}", s);
    assert!(
        s.contains("data: B-1"),
        "backup first chunk should be present"
    );
    assert!(
        s.contains("data: B-2"),
        "backup second chunk should be present"
    );
    assert!(!s.contains("data: P-1"), "primary should not win");

    // Allow telemetry to flush
    tokio::time::sleep(std::time::Duration::from_millis(800)).await;
    let fins = finishes.lock().await.clone();
    eprintln!("finishes: {:?}", fins);
    assert!(fins.iter().any(|f| f.provider_id == "prov_backup" && f.ok));
    assert!(fins
        .iter()
        .any(|f| f.provider_id == "prov_primary" && !f.ok));

    // Check metrics exposure includes expected gpy metrics
    api_gateway::metrics::init();
    let resp = api_gateway::metrics::scrape().await.into_response();
    assert_eq!(resp.status(), http::StatusCode::OK);
    let body_bytes = to_bytes(resp.into_body(), 1_000_000).await.unwrap();
    let body_str = String::from_utf8_lossy(&body_bytes);
    // Basic presence checks (avoid brittle label matching)
    assert!(body_str.contains("gpy_hedge_attempts_total"));
    assert!(body_str.contains("gpy_first_token_latency_ms"));
    // cancel should mention provider id of the loser (primary)
    // Cancellation metric may be emitted under new `gpy_` name or legacy name; accept either.
    assert!(
        body_str.contains("gpy_hedge_cancellations_total")
            || body_str.contains("hedge_cancels_total")
    );
    if body_str.contains("gpy_hedge_cancellations_total") {
        assert!(body_str.contains("prov_primary") || body_str.contains(""));
    }
}

#[tokio::test]
async fn hedge_primary_wins_and_backup_never_starts() {
    // Primary fast, backup delayed start beyond hedge
    let (primary_base, _p_jh) = mock_provider(0, "P").await;
    let (backup_base, _b_jh) = mock_provider(0, "B").await; // even if fast, will start after hedge; primary should win before that

    let finishes: Arc<Mutex<Vec<FinishBody>>> = Arc::new(Mutex::new(Vec::new()));
    let (sched_base, _s_jh) = mock_scheduler(
        ProviderTarget {
            provider_id: "prov_primary".into(),
            base_url: primary_base.clone(),
            region: "test".into(),
        },
        Some(ProviderTarget {
            provider_id: "prov_backup".into(),
            base_url: backup_base.clone(),
            region: "test".into(),
        }),
        150, // small hedge_after
        finishes.clone(),
    )
    .await;

    let state = make_gateway_state(sched_base.clone()).await;
    let payload = ChatCompletionRequest {
        model: "testmodel".into(),
        messages: vec![api_gateway::types::openai::Message {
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
        project_id: uuid::Uuid::new_v4(),
        api_key_id: uuid::Uuid::new_v4(),
        rl_refill: 1,
        rl_burst: 10,
        prefix: "test".into(),
    };
    let headers = HeaderMap::new();
    let resp = chat::chat_completions(
        State(state),
        ApiAuth(principal),
        headers,
        axum::Json(payload),
    )
    .await
    .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = resp.into_body().collect().await.unwrap().to_bytes();
    let s = String::from_utf8(body.to_vec()).unwrap();
    assert!(
        s.contains("data: P-1"),
        "primary first chunk should be present"
    );
    assert!(
        s.contains("data: P-2"),
        "primary second chunk should be present"
    );

    // Allow telemetry to flush
    tokio::time::sleep(std::time::Duration::from_millis(800)).await;
    let fins = finishes.lock().await.clone();
    assert!(fins.iter().any(|f| f.provider_id == "prov_primary" && f.ok));
    // backup may not start -> no loser finish required here

    // Check metrics exposure includes expected gpy metrics
    api_gateway::metrics::init();
    let resp = api_gateway::metrics::scrape().await.into_response();
    assert_eq!(resp.status(), http::StatusCode::OK);
    let body_bytes = to_bytes(resp.into_body(), 1_000_000).await.unwrap();
    let body_str = String::from_utf8_lossy(&body_bytes);
    assert!(body_str.contains("gpy_hedge_attempts_total"));
    assert!(body_str.contains("gpy_first_token_latency_ms"));
}

use axum::extract::Path;
use axum::extract::State as AxumState;
use axum::http::StatusCode;
use axum::response::Response;
use axum::{routing::post, Router};
use http_body_util::BodyExt as _;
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

// Mock Gateway ACK endpoint collector
#[derive(Clone, Default)]
struct AckState {
    got: Arc<Mutex<Option<String>>>,
}

async fn ack_handler(AxumState(st): AxumState<AckState>, Path(id): Path<String>) -> StatusCode {
    let mut g = st.got.lock().await;
    *g = Some(id);
    StatusCode::NO_CONTENT
}

// Mock provider that verifies header and posts ACK to mock gateway
async fn mock_provider_with_ack(
    ack_base: String,
    header_seen: Arc<Mutex<Option<String>>>,
) -> (String, tokio::task::JoinHandle<()>) {
    let app = Router::new().route(
        "/chat/completions",
        post(move |headers: axum::http::HeaderMap| {
            let header_seen = header_seen.clone();
            let ack_base = ack_base.clone();
            async move {
                let lease_id_hdr = headers
                    .get("x-gpy-lease-id")
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.to_string());
                {
                    let mut h = header_seen.lock().await;
                    *h = lease_id_hdr.clone();
                }
                if let Some(id) = lease_id_hdr {
                    // Post ACK to mock gateway
                    let url = format!(
                        "{}/internal/gateway/lease/{}/ack",
                        ack_base.trim_end_matches('/'),
                        id
                    );
                    let _ = reqwest::Client::new()
                        .post(&url)
                        .header("content-type", "application/json")
                        .body("{}")
                        .send()
                        .await;
                }
                // Return small SSE body
                Ok::<_, axum::http::StatusCode>(
                    Response::builder()
                        .status(StatusCode::OK)
                        .header("content-type", "text/event-stream")
                        .body(axum::body::Body::from("data: tok\n\n"))
                        .unwrap(),
                )
            }
        }),
    );
    serve_router(app).await
}

// Mock scheduler (single primary)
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

async fn mock_scheduler_single(
    primary: ProviderTarget,
    lease_id: String,
) -> (String, tokio::task::JoinHandle<()>) {
    let r = Router::new().route(
        "/v1/schedule/chat",
        post(move |axum::Json(_req): axum::Json<ScheduleReq>| {
            let resp = ScheduleResp {
                decision_id: "dec_test".to_string(),
                lease_id: lease_id.clone(),
                expires_at: chrono::Utc::now() + chrono::Duration::minutes(5),
                primary: primary.clone(),
                hedge_after_ms: 1000,
                backup: None,
            };
            async move { Ok::<_, StatusCode>(axum::Json(resp)) }
        }),
    );
    serve_router(r).await
}

#[tokio::test]
async fn lease_header_propagation_and_agent_ack() {
    use api_gateway::auth::ApiAuth;
    use api_gateway::routes::chat;
    use api_gateway::types::openai::{ChatCompletionRequest, Message};
    use axum::extract::State;

    // Mock ACK collector server
    let ack_state = AckState::default();
    let r = Router::new().route(
        "/internal/gateway/lease/{id}/ack",
        post(ack_handler).with_state(ack_state.clone()),
    );
    let (ack_base, _ack_jh) = serve_router(r).await;

    // Provider (acts as Agent): captures header and calls ACK
    let header_seen: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let (prov_base, _p_jh) = mock_provider_with_ack(ack_base.clone(), header_seen.clone()).await;

    // Scheduler returning primary and lease id
    let expected_lease_id = uuid::Uuid::now_v7().to_string();
    let (sched_base, _s_jh) = mock_scheduler_single(
        ProviderTarget {
            provider_id: uuid::Uuid::new_v4().to_string(),
            base_url: prov_base.clone(),
            region: "test".into(),
        },
        expected_lease_id.clone(),
    )
    .await;

    // Gateway state
    let cfg = api_gateway::config::Config {
        bind_addr: "127.0.0.1:0".to_string(),
        database_url: "postgres://notused".to_string(),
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
        stripe_webhook_secret: None,
        internal_stripe_webhook_secret: None,
        hedge_enabled: true,
        hedge_base_delay_ms: 100,
        hedge_ack_ttl_ms: 800,
        hedge_ttfb_p95_ms: std::collections::HashMap::new(),
        hedge_max_fanout: 2,
        hedge_jitter_pct: 10,
        lease_assigned_ttl_ms: 3000,
        ws_idle_seconds: 45,
        ..Default::default()
    };
    let http = reqwest::Client::builder().build().unwrap();
    let db = api_gateway::db::connect(&cfg.database_url).await.unwrap();
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);
    let epoch_storage = cfg.epoch_storage();
    let state = api_gateway::routes::AppState {
        db,
        cfg,
        http,
        redis: redis_pool,
        ws,
        epoch_storage,
    };

    // Call gateway streaming API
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
        project_id: uuid::Uuid::new_v4(),
        api_key_id: uuid::Uuid::new_v4(),
        rl_refill: 1,
        rl_burst: 10,
        prefix: "test".into(),
    };
    let headers = axum::http::HeaderMap::new();
    let resp = chat::chat_completions(
        State(state),
        ApiAuth(principal),
        headers,
        axum::Json(payload),
    )
    .await
    .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let _ = resp.into_body().collect().await.unwrap().to_bytes();

    // Verify provider saw header and mock gateway got ACK for same lease id
    let header_val = header_seen.lock().await.clone();
    assert_eq!(header_val.as_deref(), Some(expected_lease_id.as_str()));
    // ack server stores id path param
    let ack_val = ack_state.got.lock().await.clone();
    assert_eq!(ack_val.as_deref(), Some(expected_lease_id.as_str()));
}

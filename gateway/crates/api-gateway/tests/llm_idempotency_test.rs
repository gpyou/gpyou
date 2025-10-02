use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::Response;
use axum::{routing::post, Router};
use http_body_util::BodyExt as _;
use sqlx::postgres::PgPoolOptions;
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
async fn nonstream_idempotency_header_reuse() {
    let db_url = std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL");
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

    // First call (stores response in idempotency cache)
    let mut headers = HeaderMap::new();
    headers.insert("Idempotency-Key", HeaderValue::from_static("same-key"));
    let resp1 = chat::chat_completions(
        axum::extract::State(state.clone()),
        api_gateway::auth::ApiAuth(principal.clone()),
        headers.clone(),
        axum::Json(payload),
    )
    .await
    .unwrap();
    assert_eq!(resp1.status(), StatusCode::OK);
    let body1 = resp1.into_body().collect().await.unwrap().to_bytes();

    // Second call (should short-circuit and not create a new job)
    let payload2 = ChatCompletionRequest {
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
    let resp2 = chat::chat_completions(
        axum::extract::State(state.clone()),
        api_gateway::auth::ApiAuth(principal.clone()),
        headers.clone(),
        axum::Json(payload2),
    )
    .await
    .unwrap();
    assert_eq!(resp2.status(), StatusCode::OK);
    let body2 = resp2.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(body1, body2);

    let cnt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM llm_jobs WHERE project_id=$1")
        .bind(project_id)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(
        cnt, 1,
        "exactly one job should be stored for first non-stream call"
    );
}

#[tokio::test]
#[ignore]
async fn streaming_idempotency_bucket_reuses_job_id() {
    use axum::http::StatusCode;
    use axum::response::Response;
    use axum::{routing::post, Router};
    use serde::{Deserialize, Serialize};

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

    async fn mock_provider() -> (String, tokio::task::JoinHandle<()>) {
        let app = Router::new().route(
            "/chat/completions",
            post(move || async move {
                let body = "data: tok\n\n";
                Ok::<_, axum::http::StatusCode>(
                    Response::builder()
                        .status(StatusCode::OK)
                        .header("content-type", "text/event-stream")
                        .body(axum::body::Body::from(body))
                        .unwrap(),
                )
            }),
        );
        serve_router(app).await
    }
    async fn mock_scheduler(primary: ProviderTarget) -> (String, tokio::task::JoinHandle<()>) {
        let r = Router::new().route(
            "/v1/schedule/chat",
            post(move |axum::Json(_req): axum::Json<ScheduleReq>| {
                let resp = ScheduleResp {
                    decision_id: "dec_test".to_string(),
                    lease_id: Uuid::now_v7().to_string(),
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
    let key_prefix2 = format!(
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
        .bind(&key_prefix2)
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

    let (prov_base, _p_jh) = mock_provider().await;
    let (sched_base, _s_jh) = mock_scheduler(ProviderTarget {
        provider_id: provider_id.to_string(),
        base_url: prov_base.clone(),
        region: "test".into(),
    })
    .await;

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
    let headers = HeaderMap::new();

    let resp1 = chat::chat_completions(
        axum::extract::State(state.clone()),
        api_gateway::auth::ApiAuth(principal.clone()),
        headers.clone(),
        axum::Json(payload),
    )
    .await
    .unwrap();
    assert_eq!(resp1.status(), StatusCode::OK);
    let job_id1 = resp1
        .headers()
        .get("GPY-Job-ID")
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();

    // Send the same request quickly (within 10s bucket)
    let payload_again = ChatCompletionRequest {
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
    let resp2 = chat::chat_completions(
        axum::extract::State(state.clone()),
        api_gateway::auth::ApiAuth(principal.clone()),
        headers.clone(),
        axum::Json(payload_again),
    )
    .await
    .unwrap();
    assert_eq!(resp2.status(), StatusCode::OK);
    let job_id2 = resp2
        .headers()
        .get("GPY-Job-ID")
        .unwrap()
        .to_str()
        .unwrap()
        .to_string();
    assert_eq!(job_id1, job_id2, "bucketed idempotency should reuse job id");
}

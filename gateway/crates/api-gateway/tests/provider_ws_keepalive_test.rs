use axum::Router;
use futures::{SinkExt, StreamExt};
use sqlx::{postgres::PgPoolOptions, Row};
use tokio_tungstenite::tungstenite;
use uuid::Uuid;

async fn serve_router(r: Router) -> (String, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let jh = tokio::spawn(async move {
        axum::serve(listener, r).await.unwrap();
    });
    (format!("http://{}", addr), jh)
}

#[tokio::test]
#[ignore]
async fn provider_ws_ping_pong_and_disconnect_requeue() {
    // DB setup
    let db_url = std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL");
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    // Seed provider (so dev override can pick first row)
    let provider_id = Uuid::new_v4();
    sqlx::query("INSERT INTO providers (id, name, created_at) VALUES ($1,$2, now())")
        .bind(provider_id)
        .bind("prov")
        .execute(&db)
        .await
        .unwrap();

    // Build state with short WS idle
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
        ws_idle_seconds: 3,
        ..api_gateway::config::Config::default()
    };
    let http = reqwest::Client::builder().build().unwrap();
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws_hub = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);
    let epoch_storage = cfg.epoch_storage();
    let state = api_gateway::routes::AppState {
        db: db.clone(),
        cfg: cfg.clone(),
        http,
        redis: redis_pool,
        ws: ws_hub,
        epoch_storage,
    };

    let app = api_gateway::routes::routes().with_state(state.clone());
    let (base, _jh) = serve_router(app).await;
    let ws_url = base.replace("http://", "ws://") + "/v1/providers/ws";

    // Build WS request with provider header
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    let mut req = ws_url.into_client_request().unwrap();
    use http::header::{HeaderName, HeaderValue};
    req.headers_mut().append(
        HeaderName::from_static("x-provider-key"),
        HeaderValue::from_static("override"),
    );

    let (mut stream, _resp) = tokio_tungstenite::connect_async(req).await.unwrap();

    // Server should greet
    let hello = stream.next().await.unwrap().unwrap();
    match hello {
        tungstenite::Message::Text(s) => {
            assert!(s.contains("hello"));
        }
        other => panic!("expected hello Text, got {:?}", other),
    }

    // Ping -> expect Pong
    stream
        .send(tungstenite::Message::Ping(b"xyz".to_vec()))
        .await
        .unwrap();
    // Receive until we see Pong
    let mut got_pong = false;
    let start = std::time::Instant::now();
    while start.elapsed() < std::time::Duration::from_secs(1) {
        if let Some(Ok(msg)) = stream.next().await {
            if let tungstenite::Message::Pong(data) = msg {
                assert_eq!(data, b"xyz".to_vec());
                got_pong = true;
                break;
            }
        }
    }
    assert!(got_pong, "expected Pong frame within 1s");

    // Arrange a RUNNING lease for this provider and a RUNNING job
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

    let job_id = Uuid::now_v7();
    sqlx::query("INSERT INTO llm_jobs (id, project_id, api_key_id, model, spec, status, created_at, queued_at, scheduled_at, started_at) VALUES ($1,$2,$3,$4,'{}','RUNNING', now(), now(), now(), now())")
        .bind(job_id)
        .bind(project_id)
        .bind(api_key_id)
        .bind("testmodel")
        .execute(&db)
        .await
        .unwrap();
    let lease_id = Uuid::now_v7();
    sqlx::query("INSERT INTO llm_leases (id, job_id, provider_id, status, leased_at, acked_at) VALUES ($1,$2,$3,'RUNNING', now(), now())")
        .bind(lease_id)
        .bind(job_id)
        .bind(provider_id)
        .execute(&db)
        .await
        .unwrap();

    // Close client socket to trigger recovery
    let _ = stream.close(None).await;

    // Allow some time for server to process close and run recovery
    tokio::time::sleep(std::time::Duration::from_millis(500)).await;

    // Assert: lease EXPIRED, job PENDING
    let lrow = sqlx::query("SELECT status::text FROM llm_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_one(&db)
        .await
        .unwrap();
    let lstatus: String = lrow.get(0);
    assert_eq!(lstatus, "EXPIRED");

    let jrow = sqlx::query("SELECT status::text FROM llm_jobs WHERE id=$1")
        .bind(job_id)
        .fetch_one(&db)
        .await
        .unwrap();
    let jstatus: String = jrow.get(0);
    assert_eq!(jstatus, "PENDING");
}

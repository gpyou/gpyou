use api_gateway::config::Config;
use api_gateway::routes::{self, AppState};
use axum::body::Body;
use http::{header, Method, Request, StatusCode};
use serde_json::json;
use sqlx::postgres::PgPoolOptions;
use sqlx::Row;
use tower::ServiceExt;
use uuid::Uuid;

struct EnvGuard {
    key: &'static str,
    prev: Option<String>,
}

impl EnvGuard {
    fn set(key: &'static str, value: &str) -> Self {
        let prev = std::env::var(key).ok();
        std::env::set_var(key, value);
        Self { key, prev }
    }
}

impl Drop for EnvGuard {
    fn drop(&mut self) {
        if let Some(ref val) = self.prev {
            std::env::set_var(self.key, val);
        } else {
            std::env::remove_var(self.key);
        }
    }
}

fn fallback_db_url() -> String {
    std::env::var("TEST_DATABASE_URL")
        .unwrap_or_else(|_| "postgres://postgres:postgres@localhost/test".to_string())
}

fn fallback_redis_url() -> String {
    std::env::var("TEST_REDIS_URL").unwrap_or_else(|_| "redis://127.0.0.1:6379".to_string())
}

#[tokio::test]
async fn internal_provider_pricing_disabled_in_production_env() {
    let _env_guard = EnvGuard::set("ENV", "production");

    let db_url = fallback_db_url();
    let db = PgPoolOptions::new()
        .max_connections(1)
        .connect_lazy(&db_url)
        .expect("lazy pool");
    let redis_url = fallback_redis_url();
    let redis_pool = api_gateway::redis::connect(&redis_url).await.unwrap();
    let redis_client = redis::Client::open(redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);

    let mut cfg = Config::default();
    cfg.database_url = db_url;
    cfg.redis_url = redis_url;
    cfg.pricing_dynamic = true;
    let epoch_storage = cfg.epoch_storage();

    let state = AppState {
        db,
        cfg,
        http: reqwest::Client::new(),
        redis: redis_pool,
        ws,
        epoch_storage,
    };

    let app = routes::routes().with_state(state);

    let resp = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/internal/provider_pricing")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from("{}"))
                .unwrap(),
        )
        .await
        .unwrap();

    assert!(matches!(
        resp.status(),
        StatusCode::NOT_FOUND | StatusCode::FORBIDDEN
    ));
}

#[tokio::test]
async fn internal_provider_pricing_dev_happy_path() {
    let db_url = match std::env::var("TEST_DATABASE_URL") {
        Ok(url) => url,
        Err(_) => return,
    };
    let _env_guard = EnvGuard::set("ENV", "development");

    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    let redis_url = fallback_redis_url();
    let redis_pool = api_gateway::redis::connect(&redis_url).await.unwrap();
    let redis_client = redis::Client::open(redis_url.clone()).unwrap();
    let ws = api_gateway::ws::ProviderHub::new(redis_pool.clone(), redis_client);

    let dev_admin_key = "sk_dev_test".to_string();

    let mut cfg = Config::default();
    cfg.database_url = db_url.clone();
    cfg.redis_url = redis_url;
    cfg.pricing_dynamic = true;
    cfg.dev_override_api_key = Some(dev_admin_key.clone());
    let epoch_storage = cfg.epoch_storage();

    let state = AppState {
        db: db.clone(),
        cfg,
        http: reqwest::Client::new(),
        redis: redis_pool,
        ws,
        epoch_storage,
    };

    let app = routes::routes().with_state(state);

    let provider_id = Uuid::new_v4().to_string();
    let payload = json!({
        "provider_id": provider_id,
        "model": "claude-instant",
        "price_per_1k_tokens": 0.123,
        "price_per_wu": 0.004,
        "ttl_sec": 180,
    });

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/internal/provider_pricing")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::AUTHORIZATION, format!("Bearer {}", dev_admin_key))
                .body(Body::from(payload.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(resp.status(), StatusCode::OK);

    let row = sqlx::query(
        "SELECT price_usd_per_1k_prompt, ttl_secs FROM provider_pricing WHERE provider = $1 AND model = $2 ORDER BY effective_from DESC LIMIT 1",
    )
    .bind(&provider_id)
    .bind("claude-instant")
    .fetch_one(&db)
    .await
    .unwrap();
    let price: f64 = row.get("price_usd_per_1k_prompt");
    let ttl: i32 = row.get("ttl_secs");
    assert!((price - 0.123).abs() < 1e-9);
    assert_eq!(ttl, 180);
}

use std::sync::Mutex;

use api_gateway::config::Config;
use api_gateway::routes::{self, AppState};
use axum::body::Body;
use http::{header, Method, Request, StatusCode};
use once_cell::sync::Lazy;
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;

static ENV_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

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

    fn remove(key: &'static str) -> Self {
        let prev = std::env::var(key).ok();
        std::env::remove_var(key);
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

async fn build_state(secret: Option<String>) -> AppState {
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
    cfg.internal_stripe_webhook_secret = secret;
    let epoch_storage = cfg.epoch_storage();

    AppState {
        db,
        cfg,
        http: reqwest::Client::new(),
        redis: redis_pool,
        ws,
        epoch_storage,
    }
}

#[tokio::test]
async fn internal_stripe_webhook_rejects_without_secret_in_production() {
    let _lock = ENV_LOCK.lock().unwrap();
    let _env_guard = EnvGuard::set("ENV", "production");
    let _secret_guard = EnvGuard::remove("INTERNAL_STRIPE_WEBHOOK_SECRET");

    let state = build_state(None).await;
    let app = routes::routes().with_state(state);

    let response = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/internal/stripe/webhook")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from("{}"))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn internal_stripe_webhook_allows_dev_with_valid_secret() {
    let _lock = ENV_LOCK.lock().unwrap();
    let _env_guard = EnvGuard::set("ENV", "development");
    let _secret_guard = EnvGuard::set("INTERNAL_STRIPE_WEBHOOK_SECRET", "shared-secret");

    let state = build_state(Some("shared-secret".to_string())).await;
    let app = routes::routes().with_state(state);

    let response = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/internal/stripe/webhook")
                .header(header::CONTENT_TYPE, "application/json")
                .header("X-Internal-Stripe-Secret", "shared-secret")
                .body(Body::from("{}"))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
}

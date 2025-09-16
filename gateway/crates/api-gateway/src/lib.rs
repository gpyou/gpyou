// Library facade for integration tests and external reuse
pub mod rate_limit;
pub mod auth;
pub mod db;
pub mod redis;
pub mod routes;
pub mod config;
pub mod errors;
pub mod receipts;
pub mod provider_auth;
pub mod pricing;
pub mod billing;
pub mod idempotency;
pub mod tokenization;
pub mod webhooks;
pub mod studio;
pub mod types;
pub mod relay;
pub mod ws;
pub mod crypto;
pub mod metrics;
pub mod llm_queue;
pub mod dispatch;
pub mod storage;
pub mod ops;

pub use axum::extract::State;
pub use routes::AppState;

impl AppState {
    pub fn db(&self) -> &db::Db {
        &self.db
    }
    pub fn redis(&self) -> &redis::RedisPool {
        &self.redis
    }
    /// Placeholder mailer configuration accessor.
    pub fn mailer_config(&self) -> &config::Config {
        &self.cfg
    }
    /// Placeholder OAuth configuration accessor.
    pub fn oauth_config(&self) -> &config::Config {
        &self.cfg
    }
}

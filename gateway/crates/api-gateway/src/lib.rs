// Library facade for integration tests and external reuse
pub mod auth;
pub mod billing;
pub mod config;
pub mod crypto;
pub mod db;
pub mod dispatch;
pub mod errors;
pub mod idempotency;
pub mod llm_queue;
pub mod metrics;
pub mod ops;
pub mod pricing;
pub mod provider_auth;
pub mod rate_limit;
pub mod receipts;
pub mod redis;
pub mod relay;
pub mod routes;
pub mod storage;
pub mod studio;
pub mod tokenization;
pub mod types;
pub mod webhooks;
pub mod ws;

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

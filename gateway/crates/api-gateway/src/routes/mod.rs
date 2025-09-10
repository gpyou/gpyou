// crates/api-gateway/src/routes/mod.rs
use axum::{
    routing::{delete, get, post, put},
    Router,
};

use crate::ws::ProviderHub;
use crate::{config::Config, db::Db, redis::RedisPool};

pub mod account;
pub mod admin;
pub mod auth;
pub mod billing;
pub mod chat;
pub mod embeddings;
pub mod health;
pub mod llm;
pub mod models;
pub mod orgs;
pub mod pricing;
pub mod provider_pricing;
pub mod providers;
pub mod stripe_webhook;
pub mod studio;
pub mod usage;
pub mod well_known;

#[derive(Clone)]
pub struct AppState {
    pub db: Db,
    pub cfg: Config,
    pub http: reqwest::Client,
    pub redis: RedisPool,
    pub ws: ProviderHub,
}

pub fn routes() -> Router<AppState> {
    let router = Router::new()
        // User authentication
        .route("/api/auth/register", post(auth::register))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/magic-link", post(auth::magic_link_send))
        .route("/api/auth/magic-link/verify", post(auth::magic_link_verify))
        .route("/api/auth/verify-email", get(auth::verify_email))
        .route("/api/auth/sso/initiate", get(auth::sso_initiate))
        .route("/api/auth/sso/callback", get(auth::sso_callback))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/passkey/challenge", get(auth::passkey_challenge))
        .route("/api/auth/passkey/verify", post(auth::passkey_verify))
        .route(
            "/api/account/security/passkeys/register/options",
            get(account::passkeys_register_options),
        )
        .route(
            "/api/account/security/passkeys/register/verify",
            post(account::passkeys_register_verify),
        )
        .route(
            "/api/account/security/passkeys/{id}",
            delete(account::delete_passkey),
        )
        .route(
            "/api/account/security/totp/setup",
            post(account::totp_setup),
        )
        .route(
            "/api/account/security/totp/confirm",
            post(account::totp_confirm),
        )
        .route(
            "/api/account/security/totp/disable",
            post(account::totp_disable),
        )
        .route(
            "/api/account/security/sessions",
            get(account::list_sessions),
        )
        .route(
            "/api/account/security/sessions/{id}/revoke",
            post(account::revoke_session),
        )
        .route(
            "/api/account/security/sessions/revoke-others",
            post(account::revoke_other_sessions),
        )
        // Metrics for Prometheus
        .route("/metrics", get(crate::metrics::scrape))
        // OpenAI-compatible
        .route("/v1/chat/completions", post(chat::chat_completions))
        .route("/v1/embeddings", post(embeddings::embeddings))
        .route("/v1/models", get(models::models))
        .route("/v1/pricing", get(pricing::spec))
        // Health
        .route("/health", get(health::healthz))
        // Billing / Estimates
        .route("/v1/billing/estimate/chat", post(billing::estimate_chat))
        .route(
            "/v1/billing/estimate/embeddings",
            post(billing::estimate_embeddings),
        )
        .route("/v1/billing/estimate/studio", post(studio::estimate_studio))
        .route(
            "/v1/billing/credits/checkout",
            post(billing::credits_checkout),
        )
        .route("/v1/billing/balance", get(billing::credit_balance))
        .route("/v1/billing/stripe/webhook", post(billing::stripe_webhook))
        .route("/webhooks/stripe", post(stripe_webhook::stripe_webhook))
        // Usage (for dashboard charts)
        .route("/v1/usage/daily", get(usage::daily))
        .route(
            "/api/orgs/{id}/sso",
            get(orgs::get_sso_config).post(orgs::set_sso_config),
        )
        .route(
            "/api/orgs/{id}/sso/scim/rotate",
            post(orgs::rotate_scim_token),
        )
        .route("/api/orgs/{id}/sso/domains", post(orgs::add_sso_domain))
        .route(
            "/api/orgs/{org_id}/sso/domains/{id}",
            delete(orgs::delete_sso_domain),
        )
        // Studio
        .route("/v1/studio/jobs", post(studio::create_job))
        .route("/v1/studio/jobs/{id}", get(studio::job_status))
        // LLM job status
        .route("/v1/llm/jobs/{id}", get(llm::job_status))
        .route("/v1/llm/jobs/{id}/events", get(llm::job_events))
        .route("/v1/llm/jobs/{id}/start", post(providers::llm_job_start))
        // Admin (key management + pricing)
        .route(
            "/v1/api-keys",
            get(admin::list_api_keys).post(admin::create_api_key),
        )
        .route("/v1/admin/pricing", post(admin::upsert_pricing_model))
        // Providers (heartbeat + lease lifecycle)
        .route("/v1/providers/heartbeat", post(providers::heartbeat))
        .route("/v1/providers/ws", get(providers::ws_upgrade))
        .route(
            "/v1/studio/leases/{lease_id}/progress",
            post(providers::lease_progress),
        )
        .route(
            "/v1/studio/leases/{lease_id}/complete",
            post(providers::lease_complete),
        )
        // Provider pricing & quotes
        .route(
            "/v1/provider/pricing",
            get(provider_pricing::get_pricing).put(provider_pricing::upsert_pricing),
        )
        .route("/v1/provider/quote", post(provider_pricing::quote))
        // Well-known signer registry
        .route(
            "/.well-known/gpy-signers.json",
            get(well_known::gpy_signers),
        );

    if cfg!(debug_assertions)
        || std::env::var("ENV")
            .map(|v| v != "production")
            .unwrap_or(false)
    {
        router.route("/api/auth/dev-login", post(auth::dev_login))
    } else {
        router
    }
}

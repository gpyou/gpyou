// crates/api-gateway/src/routes/mod.rs
use axum::{
    middleware,
    routing::{delete, get, post},
    Router,
};

use crate::ws::ProviderHub;
use crate::{
    config::{Config, EpochStorageConfig},
    db::Db,
    redis::RedisPool,
};

pub mod account;
pub mod admin;
pub mod admin_epochs;
pub mod auth;
pub mod billing;
pub mod chat;
pub mod chat_ui;
pub mod embeddings;
pub mod health;
pub mod internal_gateway;
pub mod llm;
pub mod models;
pub mod orgs;
pub mod pricing;
pub mod provider_payouts;
pub mod provider_pricing;
pub mod providers;
pub mod providers_onboard;
pub mod rebates;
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
    pub epoch_storage: Option<EpochStorageConfig>,
}

pub fn routes() -> Router<AppState> {
    let env = std::env::var("ENV").ok();
    let is_production_env = matches!(env.as_deref(), Some("production"));
    let dev_tools_enabled = !is_production_env
        && (cfg!(debug_assertions) || env.as_ref().map(|v| v != "production").unwrap_or(false));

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
        .route("/v1/llm/jobs", get(chat::llm_jobs_list))
        .route("/v1/pricing", get(pricing::public_pricing))
        .route("/v1/pricing/models", get(pricing::public_pricing_models))
        // Chat UI storage (threads, messages, folders, search)
        .route(
            "/v1/chat/folders",
            get(chat_ui::folders_list).post(chat_ui::folder_create),
        )
        .route(
            "/v1/chat/folders/{id}",
            post(chat_ui::folder_update).delete(chat_ui::folder_delete),
        )
        .route(
            "/v1/chat/threads",
            get(chat_ui::threads_list).post(chat_ui::thread_create),
        )
        .route("/v1/chat/threads/{id}", post(chat_ui::thread_update))
        .route(
            "/v1/chat/threads/{id}/messages",
            get(chat_ui::messages_list).post(chat_ui::message_create),
        )
        .route("/v1/chat/search", post(chat_ui::search))
        // Public job status (alias non-llm prefix, minimal view)
        .route("/v1/jobs/{id}", get(llm::job_status_public))
        .route("/v1/jobs/{id}", delete(llm::job_cancel))
        .route("/v1/jobs/{id}/events", get(llm::job_events))
        // Job status aliases (explicit namespaces for clients)
        .route("/v1/jobs/llm/{id}", get(llm::job_status))
        .route("/v1/jobs/llm/{id}/events", get(llm::job_events))
        .route("/v1/jobs/studio/{id}", get(studio::job_status))
        .route("/v1/jobs/studio/{id}/events", get(studio::job_events))
        // Health
        .route("/health", get(health::healthz))
        .route("/readyz", get(health::readyz))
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
        .route("/v1/billing/credits/summary", get(billing::credits_summary))
        .route(
            "/v1/billing/credits/transactions",
            get(billing::credits_transactions),
        )
        .route("/v1/billing/stripe/webhook", post(billing::stripe_webhook))
        .route("/v1/billing/invoices", get(billing::invoices_list))
        .route(
            "/v1/billing/payment_methods",
            get(billing::payment_methods_list),
        )
        .route(
            "/v1/billing/payment_methods/{id}/default",
            post(billing::payment_method_set_default),
        )
        .route(
            "/v1/billing/payment_methods/{id}",
            delete(billing::payment_method_detach),
        )
        .route(
            "/v1/billing/customer_portal",
            post(billing::customer_portal),
        )
        .route("/v1/billing/setup_intent", post(billing::setup_intent))
        .route("/webhooks/stripe", post(stripe_webhook::stripe_webhook));

    let router = if dev_tools_enabled {
        router.route(
            "/internal/stripe/webhook",
            post(stripe_webhook::internal_webhook),
        )
    } else {
        let secret = std::env::var("INTERNAL_STRIPE_WEBHOOK_SECRET").ok();
        router.route(
            "/internal/stripe/webhook",
            post(stripe_webhook::internal_webhook).route_layer(middleware::from_fn_with_state(
                secret,
                stripe_webhook::require_internal_stripe_secret,
            )),
        )
    };

    let router = router
        // Usage (for dashboard charts)
        .route("/v1/usage/daily", get(usage::daily))
        // Rebates (user-scoped)
        .route("/v1/rebates/summary", get(rebates::rebates_summary))
        .route("/v1/rebates/history", get(rebates::rebates_history))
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
        .route("/v1/studio/jobs/{id}", delete(studio::job_cancel))
        .route("/v1/studio/jobs/{id}/events", get(studio::job_events))
        .route("/v1/studio/upload-url", post(studio::upload_url))
        .route("/v1/studio/upload-verify", post(studio::upload_verify))
        .route("/v1/studio/download-url", get(studio::download_url))
        // LLM job status
        .route("/v1/llm/jobs/{id}", get(llm::job_status))
        .route("/v1/llm/jobs/{id}/events", get(llm::job_events))
        .route("/v1/llm/jobs/{id}/start", post(providers::llm_job_start))
        // Admin: job listing and control
        .route("/admin/jobs", get(admin::admin_list_llm_jobs))
        .route("/admin/jobs/{id}", get(admin::admin_get_llm_job))
        .route("/admin/jobs/{id}/cancel", post(admin::admin_cancel_llm_job))
        .route("/admin/epochs/{epoch}", get(admin_epochs::get_epoch))
        // Admin (key management + pricing)
        .route(
            "/v1/api-keys",
            get(admin::list_api_keys).post(admin::create_api_key),
        )
        .route("/v1/admin/pricing", post(admin::upsert_pricing_model))
        .route(
            "/admin/pricing/overrides",
            get(pricing::admin_override_list).post(pricing::admin_override_create),
        )
        .route(
            "/admin/pricing/overrides/{id}",
            delete(pricing::admin_override_delete),
        )
        // Versioned admin overrides endpoints (preferred)
        .route(
            "/v1/admin/pricing/overrides",
            get(pricing::admin_override_list).post(pricing::admin_override_create),
        )
        .route(
            "/v1/admin/pricing/overrides/{id}",
            delete(pricing::admin_override_delete),
        )
        // Admin: emissions config and recent dashboard
        .route(
            "/admin/emissions/config",
            get(admin::get_emissions_config).post(admin::update_emissions_config),
        )
        .route("/admin/emissions/recent", get(admin::get_emissions_recent))
        .route("/admin/emissions/run", post(admin::run_weekly))
        // Providers (heartbeat + lease lifecycle)
        .route("/v1/providers/heartbeat", post(providers::heartbeat))
        // Providers: settings and model install
        .route(
            "/v1/providers/settings",
            get(providers::get_settings).post(providers::set_settings),
        )
        .route("/v1/providers/storage", get(providers::storage_info))
        .route(
            "/v1/providers/models/install",
            post(providers::models_install),
        )
        .route("/v1/providers/models", get(providers::models_list))
        .route("/v1/providers/vllm/launch", post(providers::vllm_launch))
        .route("/v1/providers/ws", get(providers::ws_upgrade))
        // Provider payouts (proofs)
        .route(
            "/v1/providers/payouts/epochs",
            get(provider_payouts::list_epochs),
        )
        .route(
            "/v1/providers/payouts/proof",
            get(provider_payouts::get_proof),
        )
        .route(
            "/v1/providers/payouts/summary",
            get(provider_payouts::summary),
        )
        .route(
            "/v1/studio/leases/{lease_id}/progress",
            post(providers::lease_progress),
        )
        .route(
            "/v1/studio/leases/{lease_id}/complete",
            post(providers::lease_complete),
        )
        .route("/v1/studio/leases/{lease_id}", get(providers::lease_get))
        // Internal (Relay ↔ Gateway): Lease lifecycle for LLM hedging
        .route(
            "/internal/gateway/lease/create",
            post(internal_gateway::lease_create),
        )
        .route(
            "/internal/gateway/lease/{id}/ack",
            post(internal_gateway::lease_ack),
        )
        .route(
            "/internal/gateway/lease/{id}/winner",
            post(internal_gateway::lease_winner),
        )
        .route(
            "/internal/gateway/lease/{id}/end",
            post(internal_gateway::lease_end),
        )
        // Internal: Studio progress fanout (Relay → Gateway)
        .route(
            "/internal/gateway/studio/{lease_id}/progress",
            post(internal_gateway::studio_progress),
        )
        // Provider Onboarding (KYC-lite)
        .route(
            "/v1/providers/onboard/start",
            post(providers_onboard::start),
        )
        .route(
            "/v1/providers/onboard/verify-email",
            post(providers_onboard::verify_email),
        )
        .route(
            "/v1/providers/onboard/verify-phone",
            post(providers_onboard::verify_phone),
        )
        .route(
            "/v1/providers/onboard/wallet",
            post(providers_onboard::set_wallet),
        )
        .route(
            "/v1/providers/onboard/benchmark/init",
            post(providers_onboard::bench_init),
        )
        .route(
            "/v1/providers/onboard/benchmark/submit",
            post(providers_onboard::bench_submit),
        )
        .route("/v1/providers/onboard/me", get(providers_onboard::me))
        // Admin: provider onboarding moderation
        .route(
            "/v1/admin/providers",
            get(providers_onboard::admin_list_providers),
        )
        .route(
            "/v1/admin/providers/{id}",
            get(providers_onboard::admin_get_provider),
        )
        .route(
            "/v1/admin/providers/{id}/approve",
            post(providers_onboard::admin_approve),
        )
        .route(
            "/v1/admin/providers/{id}/suspend",
            post(providers_onboard::admin_suspend),
        )
        .route(
            "/v1/admin/providers/{id}/set-wallet",
            post(providers_onboard::admin_set_wallet),
        )
        .route(
            "/v1/admin/providers/{id}/set-provider-id",
            post(providers_onboard::admin_set_provider_id),
        )
        // Provider pricing & quotes
        .route(
            "/v1/provider/pricing",
            get(provider_pricing::get_pricing).put(provider_pricing::upsert_pricing),
        )
        .route("/v1/provider/quote", post(provider_pricing::quote))
        .route(
            "/v1/internal/providers/{id}/pricing",
            get(provider_pricing::get_pricing_internal)
                .post(provider_pricing::upsert_pricing_internal),
        )
        // Well-known signer registry
        .route(
            "/.well-known/gpy-signers.json",
            get(well_known::gpy_signers),
        );

    if dev_tools_enabled {
        router
            .route(
                "/internal/provider_pricing",
                post(provider_pricing::upsert_pricing_compat_single),
            )
            .route("/api/auth/dev-login", post(auth::dev_login))
    } else {
        router
    }
}

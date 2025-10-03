// crates/api-gateway/src/main.rs
use std::{net::SocketAddr, time::Duration};

use futures::future;
use http::{HeaderValue, Method};
use tokio::net::TcpListener;
use tokio_stream::wrappers::SignalStream;
use tokio_stream::StreamExt;
use tokio_util::sync::CancellationToken;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing::info;

mod auth;
mod billing;
mod config;
mod crypto;
mod db;
mod dispatch;
mod errors;
mod idempotency;
mod llm_queue;
mod metrics;
mod ops;
mod pricing;
mod provider_auth;
mod rate_limit;
mod receipts;
mod redis;
mod relay;
mod routes;
mod storage;
mod studio;
mod telemetry;
mod tokenization;
mod types;
mod webhooks;
mod ws;
use crate::rate_limit::RateLimitLayer;

use crate::config::Config;
use crate::routes::AppState;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    telemetry::init("api-gateway");
    metrics::init();

    let cfg = Config::from_env()?;
    let db = db::connect(&cfg.database_url).await?;
    let redis_pool = redis::connect(&cfg.redis_url).await?;
    let redis_client = ::redis::Client::open(cfg.redis_url.clone())?;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()?;

    let app_state = AppState {
        db,
        cfg: cfg.clone(),
        http: http.clone(),
        redis: redis_pool.clone(),
        ws: ws::ProviderHub::new(redis_pool.clone(), redis_client.clone()),
        epoch_storage: cfg.epoch_storage(),
    };

    // CORS: allow your Next.js origin(s) in dev; defaults to permissive for local hacking.
    let cors = {
        let origins = std::env::var("CORS_ORIGINS").unwrap_or_default();
        if origins.trim().is_empty() {
            CorsLayer::permissive()
        } else {
            let list = origins
                .split(',')
                .filter_map(|s| s.trim().parse::<HeaderValue>().ok())
                .collect::<Vec<_>>();
            CorsLayer::new()
                .allow_origin(AllowOrigin::list(list))
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    Method::DELETE,
                    Method::PUT,
                    Method::PATCH,
                    Method::OPTIONS,
                ])
                .allow_headers([
                    http::header::AUTHORIZATION,
                    http::header::CONTENT_TYPE,
                    http::header::HeaderName::from_static("idempotency-key"),
                ])
                .allow_credentials(true)
        }
    };

    // Global rate-limiting backed by Redis
    let rate_layer = RateLimitLayer::new(
        app_state.redis.clone(),
        cfg.rate_limit_namespace.clone(),
        cfg.rate_limit_refill,
        cfg.rate_limit_burst,
        cfg.rate_limit_unauth_refill,
        cfg.rate_limit_unauth_burst,
    );

    let app = routes::routes()
        .with_state(app_state.clone())
        .layer(rate_layer)
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .layer(cors);

    let addr: SocketAddr = cfg.bind_addr.parse()?;
    info!(%addr, "listening");

    let cancel = CancellationToken::new();

    // spawn webhook dispatcher
    {
        let st = app_state.clone();
        let c = cancel.clone();
        tokio::spawn(async move {
            let _ = webhooks::run_dispatcher(st, c).await;
        });
    }

    // spawn LLM queue tasks: metrics + lease expiry
    {
        let st = app_state.clone();
        let c = cancel.clone();
        tokio::spawn(async move {
            llm_queue::run_llm_metrics(st, c).await;
        });
    }

    // spawn storage janitor (daily)
    {
        let st = app_state.clone();
        let c = cancel.clone();
        tokio::spawn(async move {
            ops::janitor::run_storage_janitor(st, c).await;
        });
    }
    {
        let st = app_state.clone();
        let c = cancel.clone();
        tokio::spawn(async move {
            llm_queue::expire_llm_leases(st, c).await;
        });
    }

    // spawn Studio lease expiry/requeue
    {
        let st = app_state.clone();
        let c = cancel.clone();
        tokio::spawn(async move {
            studio::queue::expire_studio_leases(st, c).await;
        });
    }

    // spawn provider pricing maintenance (TTL expiry + gauges)
    {
        let st = app_state.clone();
        let c = cancel.clone();
        tokio::spawn(async move {
            pricing::run_provider_pricing_maintenance(st, c).await;
        });
    }

    let listener = TcpListener::bind(addr).await?;

    let server = axum::serve(listener, app).with_graceful_shutdown(async move {
        let term_fut = async {
            #[cfg(unix)]
            {
                match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
                    Ok(sig) => {
                        let mut s = SignalStream::new(sig);
                        s.next().await;
                    }
                    Err(_) => future::pending::<()>().await,
                }
            }
            #[cfg(not(unix))]
            {
                future::pending::<()>().await;
            }
        };

        tokio::select! {
            _ = tokio::signal::ctrl_c() => {
                info!("ctrl_c received");
            }
            _ = term_fut => {
                info!("sigterm received");
            }
        }
        cancel.cancel();
    });

    server.await?;

    telemetry::shutdown();
    Ok(())
}

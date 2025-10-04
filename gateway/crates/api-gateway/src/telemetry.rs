use tracing_subscriber::{layer::SubscriberExt, EnvFilter, Registry};

pub fn init(service_name: &str) {
    let env = std::env::var("RUST_LOG")
        .unwrap_or_else(|_| "info,api_gateway=info,tower_http=info".into());

    let subscriber = Registry::default()
        .with(EnvFilter::new(env))
        .with(
            tracing_subscriber::fmt::layer()
                .json()
                .with_target(false)
                .with_current_span(true)
                .with_span_list(true),
        );

    let _ = tracing::subscriber::set_global_default(subscriber);
    tracing::info!(%service_name, "telemetry initialized");
}

pub fn shutdown() {
    // no-op for console-only
}

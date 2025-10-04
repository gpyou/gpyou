mod config;
mod heartbeat;
mod provider;
mod studio;
mod llm;
mod state;

use anyhow::Context;
use clap::Parser;
use std::path::PathBuf;
use tracing::*;

#[derive(Parser, Debug)]
struct Args {
    /// Path to a file of KEY=VALUE pairs to populate environment variables
    #[arg(long, value_name = "PATH")]
    config: Option<PathBuf>,

    /// Heartbeat interval override in milliseconds
    #[arg(long, value_name = "MS")]
    heartbeat_ms: Option<u64>,
}

fn load_env_file(path: &std::path::Path) -> anyhow::Result<()> {
    let contents = std::fs::read_to_string(path)
        .with_context(|| format!("failed to read config file {}", path.display()))?;
    for line in contents.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (k, v) = line
            .split_once('=')
            .context("invalid line in config file")?;
        std::env::set_var(k.trim(), v.trim());
    }
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .json()
        .try_init();

    let args = Args::parse();
    if let Some(cfg_path) = args.config.as_deref() {
        load_env_file(cfg_path)?;
    }

    let mut cfg = config::Config::from_env()?;
    if let Some(ms) = args.heartbeat_ms {
        cfg.heartbeat_every = std::time::Duration::from_millis(ms);
    }

    // Prefer HTTP/1.1 for broad compatibility (vLLM/relay do not use h2c)
    let http = reqwest::Client::builder().http1_only().build()?;
    info!(?cfg, "agentd starting");

    // Relay heartbeat (LLM scheduler/registry)
    let cfg_hb = cfg.clone();
    let http_hb = http.clone();
    tokio::spawn(async move {
        let mut t = tokio::time::interval(cfg_hb.heartbeat_every);
        loop {
            t.tick().await;
            if let Err(e) = heartbeat::send(&cfg_hb, &http_hb).await {
                warn!(?e, "heartbeat failed")
            }
        }
    });

    // vLLM supervisor + health
    let cfg_llm = cfg.clone();
    let http_llm = http.clone();
    if let Err(e) = llm::supervise_vllm(&cfg_llm, &http_llm).await { warn!(?e, "vLLM supervisor error") }

    // Provider heartbeat (Gateway) + Studio lease executor
    let in_flight = std::sync::Arc::new(tokio::sync::Semaphore::new(cfg.max_concurrency as usize));
    let running_count = std::sync::Arc::new(parking_lot::Mutex::new(0));
    let runner = std::sync::Arc::new(studio::DefaultStudioRunner);
    let cfg_prov = cfg.clone();
    let http_prov = http.clone();
    tokio::spawn(async move {
        if let Err(e) = provider::run_provider_heartbeat(
            cfg_prov,
            http_prov,
            in_flight,
            running_count,
            runner,
            std::time::Duration::from_millis(2000),
        ).await {
            warn!(?e, "provider heartbeat loop failed")
        }
    });

    // Keep process alive
    loop { tokio::time::sleep(std::time::Duration::from_secs(3600)).await; }
}

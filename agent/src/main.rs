mod config;
mod heartbeat;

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
        .try_init();

    let args = Args::parse();
    if let Some(cfg_path) = args.config.as_deref() {
        load_env_file(cfg_path)?;
    }

    let mut cfg = config::Config::from_env()?;
    if let Some(ms) = args.heartbeat_ms {
        cfg.heartbeat_every = std::time::Duration::from_millis(ms);
    }

    let http = reqwest::Client::builder().http2_prior_knowledge().build()?;
    info!(?cfg, "agentd starting");

    let mut t = tokio::time::interval(cfg.heartbeat_every);
    loop {
        t.tick().await;
        if let Err(e) = heartbeat::send(&cfg, &http).await {
            warn!(?e, "heartbeat failed")
        }
    }
}

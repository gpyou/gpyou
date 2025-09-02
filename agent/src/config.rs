use std::time::Duration;
use anyhow::{Context, Result};

#[derive(Clone, Debug)]
pub struct Config {
    pub relay_base: String,
    pub provider_id: String,
    pub provider_url: String, // e.g. http://127.0.0.1:8000/v1 (vLLM)
    pub region: String,
    pub models: Vec<String>,
    pub gpus: Vec<(String, i32)>, // (name, vram_gb)
    pub perf_norm: f32,
    pub max_concurrency: i32,
    pub heartbeat_every: Duration,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let relay_base = std::env::var("RELAY_BASE").context("RELAY_BASE is not set")?;
        let provider_id = std::env::var("PROVIDER_ID").context("PROVIDER_ID is not set")?;
        let provider_url = std::env::var("PROVIDER_URL").context("PROVIDER_URL is not set")?;
        let region = std::env::var("REGION").context("REGION is not set")?;
        let models = std::env::var("MODELS")
            .context("MODELS is not set")?
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        let gpus = vec![
            (
                std::env::var("GPU_NAME").context("GPU_NAME is not set")?,
                std::env::var("GPU_VRAM_GB")
                    .context("GPU_VRAM_GB is not set")?
                    .parse()
                    .context("GPU_VRAM_GB is not a valid integer")?,
            ),
        ];
        let perf_norm: f32 = std::env::var("PERF_NORM")
            .context("PERF_NORM is not set")?
            .parse()
            .context("PERF_NORM is not a valid number")?;
        let max_concurrency: i32 = std::env::var("MAX_CONCURRENCY")
            .context("MAX_CONCURRENCY is not set")?
            .parse()
            .context("MAX_CONCURRENCY is not a valid integer")?;
        let heartbeat_every = Duration::from_millis(
            std::env::var("HEARTBEAT_MS")
                .context("HEARTBEAT_MS is not set")?
                .parse()
                .context("HEARTBEAT_MS is not a valid integer")?,
        );
        Ok(Self {
            relay_base,
            provider_id,
            provider_url,
            region,
            models,
            gpus,
            perf_norm,
            max_concurrency,
            heartbeat_every,
        })
    }
}

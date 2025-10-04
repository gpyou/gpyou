use anyhow::{Context, Result};
use std::time::Duration;

#[derive(Clone, Debug)]
pub struct Config {
    pub relay_base: String,
    pub provider_id: String,
    pub provider_key: String,
    pub provider_url: String, // e.g. http://127.0.0.1:8000/v1 (vLLM)
    pub region: String,
    pub models: Vec<String>,
    pub studio_models: Vec<String>,
    pub gpus: Vec<(String, i32)>, // (name, vram_gb)
    pub perf_norm: f32,
    pub max_concurrency: i32,
    pub heartbeat_every: Duration,
    // New
    pub gateway_base: Option<String>, // Base URL of Gateway (for Studio lease lifecycle)
    pub comfy_direct_url: Option<String>, // If set, we call ComfyUI directly
    pub vllm_base_url: Option<String>, // vLLM HTTP base (e.g. http://127.0.0.1:8001/v1)
    pub progress_interval: Duration,  // Min interval between Studio progress posts
    pub preview_target_url: Option<String>, // Optional signed URL template/provider
    pub per_job_vram_gb: f32,         // Estimated VRAM usage per running job (GB)
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let relay_base = std::env::var("RELAY_BASE").context("RELAY_BASE is not set")?;
        let provider_id = std::env::var("PROVIDER_ID").context("PROVIDER_ID is not set")?;
        let provider_key = std::env::var("PROVIDER_KEY").unwrap_or_default();
        let provider_url = std::env::var("PROVIDER_URL").context("PROVIDER_URL is not set")?;
        let region = std::env::var("REGION").context("REGION is not set")?;
        let models = std::env::var("MODELS")
            .context("MODELS is not set")?
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        let studio_models: Vec<String> = std::env::var("STUDIO_MODELS")
            .ok()
            .map(|v| {
                v.split(',')
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_else(|| vec![]);
        let gpus = if let Ok(names_csv) = std::env::var("GPU_NAMES") {
            let vram_csv = std::env::var("GPU_VRAM_GB").context("GPU_VRAM_GB is not set")?;
            let names: Vec<String> = names_csv
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            let vram: Vec<i32> = vram_csv
                .split(',')
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(|s| s.parse().context("GPU_VRAM_GB is not a valid integer"))
                .collect::<Result<Vec<_>>>()?;
            if names.len() != vram.len() {
                anyhow::bail!("GPU_NAMES and GPU_VRAM_GB must have the same number of entries");
            }
            names.into_iter().zip(vram).collect()
        } else {
            vec![(
                std::env::var("GPU_NAME").context("GPU_NAME is not set")?,
                std::env::var("GPU_VRAM_GB")
                    .context("GPU_VRAM_GB is not set")?
                    .parse()
                    .context("GPU_VRAM_GB is not a valid integer")?,
            )]
        };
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
        let gateway_base = std::env::var("GATEWAY_BASE").ok();
        let comfy_direct_url = std::env::var("COMFY_DIRECT_URL").ok();
        let vllm_base_url = std::env::var("VLLM_BASE_URL").ok();
        let progress_interval = Duration::from_millis(
            std::env::var("PROGRESS_INTERVAL_MS")
                .ok()
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(2000),
        );
        let preview_target_url = std::env::var("PREVIEW_TARGET_URL").ok();
        let per_job_vram_gb: f32 = std::env::var("PER_JOB_VRAM_GB")
            .ok()
            .and_then(|s| s.parse::<f32>().ok())
            .unwrap_or(8.0);
        Ok(Self {
            relay_base,
            provider_id,
            provider_key,
            provider_url,
            region,
            models,
            studio_models,
            gpus,
            perf_norm,
            max_concurrency,
            heartbeat_every,
            gateway_base,
            comfy_direct_url,
            vllm_base_url,
            progress_interval,
            preview_target_url,
            per_job_vram_gb,
        })
    }
}

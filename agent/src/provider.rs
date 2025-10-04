use crate::config::Config;
use crate::state;
use anyhow::Result;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::Semaphore;
use tracing::{debug, info, warn};
use uuid::Uuid;

#[derive(Serialize)]
struct Capacity {
    max_parallel: i32,
    in_use: i32,
}

#[derive(Serialize)]
struct GPUBrief {
    name: Option<String>,
    vram_gb: Option<i32>,
    perf_norm: Option<f32>,
}

#[derive(Serialize)]
struct Supports {
    kinds: Vec<String>,
    models: Vec<String>,
}

#[derive(Serialize)]
struct ProviderHeartbeatReq<'a> {
    region: Option<&'a str>,
    capacity: Capacity,
    gpus: Vec<GPUBrief>,
    supports: Supports,
    cached: Option<serde_json::Value>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Assignment {
    pub lease_id: Uuid,
    pub job_id: Uuid,
    pub spec: serde_json::Value,
}

#[derive(Deserialize)]
struct ProviderHeartbeatResp {
    assigned: Vec<Assignment>,
}

/// Drives the Provider heartbeat to Gateway and spawns Studio jobs as leases arrive.
pub async fn run_provider_heartbeat(
    cfg: Config,
    http: reqwest::Client,
    in_flight: Arc<Semaphore>,
    running_count: Arc<Mutex<i32>>,
    studio_runner: Arc<dyn StudioRunner + Send + Sync>,
    interval: std::time::Duration,
) -> Result<()> {
    if cfg.gateway_base.is_none() {
        info!("GATEWAY_BASE not set; provider heartbeat disabled");
        return Ok(());
    }
    let base = cfg.gateway_base.clone().unwrap();
    let kinds = vec![
        "image.generate".to_string(),
        "image.upscale".to_string(),
        "video.generate".to_string(),
    ];
    // Combine dynamically discovered vLLM models, configured LLM models, and Studio models
    let vllm_models = state::get_models();
    let mut models_src = Vec::new();
    models_src.extend(cfg.models.clone());
    models_src.extend(cfg.studio_models.clone());
    models_src.extend(vllm_models);
    // Deduplicate while preserving order
    let mut seen = std::collections::HashSet::new();
    models_src.retain(|m| seen.insert(m.to_lowercase()));
    let models = models_src
        .iter()
        .map(|s| s.to_lowercase())
        .collect::<Vec<_>>();

    let mut t = tokio::time::interval(interval);
    loop {
        t.tick().await;

        let in_use = *running_count.lock();
        let gpus = cfg
            .gpus
            .iter()
            .map(|(name, vram)| GPUBrief {
                name: Some(name.clone()),
                vram_gb: Some(*vram),
                perf_norm: Some(cfg.perf_norm),
            })
            .collect();
        let body = ProviderHeartbeatReq {
            region: Some(&cfg.region),
            capacity: Capacity {
                max_parallel: cfg.max_concurrency,
                in_use,
            },
            gpus,
            supports: Supports {
                kinds: kinds.clone(),
                models: models.clone(),
            },
            cached: Some(serde_json::json!({ "models": models_src })),
        };

        let url = format!("{}/v1/providers/heartbeat", base.trim_end_matches('/'));
        let res = http
            .post(&url)
            .header("X-Provider-Key", cfg.provider_key.as_str())
            .json(&body)
            .send()
            .await;
        let Ok(res) = res else { continue };
        if !res.status().is_success() {
            warn!(status = %res.status(), "provider heartbeat failed");
            continue;
        }
        let Ok(resp) = res.json::<ProviderHeartbeatResp>().await else {
            continue;
        };
        if resp.assigned.is_empty() {
            continue;
        }
        debug!(assigned = resp.assigned.len(), "leases assigned");
        for a in resp.assigned {
            let permit = match in_flight.clone().try_acquire_owned() {
                Ok(p) => p,
                Err(_) => {
                    let currently = *running_count.lock();
                    info!(
                        running = currently,
                        max = cfg.max_concurrency,
                        "concurrency limit reached; deferring leases"
                    );
                    break;
                }
            };
            {
                let mut n = running_count.lock();
                *n += 1;
                state::set_running_jobs(*n);
                info!(running = *n, max = cfg.max_concurrency, lease_id = %a.lease_id, job_id = %a.job_id, "lease started");
            }
            let http_c = http.clone();
            let cfg_c = cfg.clone();
            let runner = studio_runner.clone();
            let running_count = running_count.clone();
            tokio::spawn(async move {
                let lease_id = a.lease_id;
                let job_id = a.job_id;
                let spec = a.spec;

                if let Err(e) = runner
                    .run_lease(&cfg_c, &http_c, lease_id, job_id, spec)
                    .await
                {
                    warn!(?e, ?lease_id, "lease execution failed");
                }
                drop(permit);
                // decrement running_count
                let mut n = running_count.lock();
                *n = (*n - 1).max(0);
                state::set_running_jobs(*n);
                info!(running = *n, max = cfg_c.max_concurrency, lease_id = %lease_id, job_id = %job_id, "lease finished");
            });
        }
    }
}

#[async_trait::async_trait]
pub trait StudioRunner {
    async fn run_lease(
        &self,
        cfg: &Config,
        http: &reqwest::Client,
        lease_id: Uuid,
        job_id: Uuid,
        spec: serde_json::Value,
    ) -> Result<()>;
}

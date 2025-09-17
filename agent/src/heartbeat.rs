use crate::config::Config;
use crate::state;
use serde::Serialize;
use tracing::warn;

#[derive(Serialize)]
struct Cache {
    base_models: Vec<String>,
    loras: i32,
    controlnets: i32,
}
#[derive(Serialize)]
struct Gpu {
    name: String,
    vram_gb: i32,
}
#[derive(Serialize)]
struct Heartbeat<'a> {
    provider_id: &'a str,
    provider_url: &'a str,
    region: &'a str,
    capabilities: Vec<&'static str>,
    gpus: Vec<Gpu>,
    available_vram_gb: f32,
    running_jobs: i32,
    max_concurrency: i32,
    perf_norm: f32,
    #[serde(skip_serializing_if = "is_zero_f32")]
    perf_tps: f32,
    #[serde(skip_serializing_if = "is_zero_f32")]
    load: f32,
    cache: Cache,
    queue_eta_ms: i32,
    models: Vec<String>,
    p95_ms: i32,
    version: &'static str,
}

fn is_zero_f32(v: &f32) -> bool { *v == 0.0 }

pub async fn send(cfg: &Config, http: &reqwest::Client) -> anyhow::Result<()> {
    let mut caps: Vec<&'static str> = vec!["llm"];
    if cfg.comfy_direct_url.is_some() {
        caps.push("studio");
    }
    let vllm_models = {
        let m = state::get_models();
        if m.is_empty() {
            cfg.models.clone()
        } else {
            m
        }
    };
    let hb = Heartbeat {
        provider_id: &cfg.provider_id,
        provider_url: &cfg.provider_url,
        region: &cfg.region,
        capabilities: caps,
        gpus: cfg
            .gpus
            .iter()
            .map(|(n, v)| Gpu {
                name: n.clone(),
                vram_gb: *v,
            })
            .collect(),
        available_vram_gb: {
            // Per-job VRAM estimate: total*headroom - running*per_job_vram
            let total: f32 = cfg.gpus.iter().map(|(_, v)| *v as f32).sum::<f32>();
            let headroom = 0.8f32; // reserve for drivers/overhead/cache
            let used = state::get_running_jobs().max(0) as f32 * cfg.per_job_vram_gb.max(0.0);
            let avail = total * headroom - used;
            if avail < 0.0 {
                0.0
            } else {
                avail
            }
        },
        running_jobs: state::get_running_jobs(),
        max_concurrency: cfg.max_concurrency,
        perf_norm: cfg.perf_norm,
        // Optional advisories
        perf_tps: 0.0,
        load: {
            let mc = cfg.max_concurrency.max(1);
            let rj = state::get_running_jobs().max(0) as f32;
            (rj / mc as f32).clamp(0.0, 1.0)
        },
        cache: Cache {
            base_models: vllm_models.clone(),
            loras: 0,
            controlnets: 0,
        },
        queue_eta_ms: 0,
        models: vllm_models,
        p95_ms: 800,
        version: "0.1.0",
    };
    let url = format!(
        "{}/v1/provider/heartbeat",
        cfg.relay_base.trim_end_matches('/')
    );
    let req = http
        .post(url)
        .header(
            "X-Provider-Key",
            std::env::var("PROVIDER_KEY").unwrap_or_default(),
        )
        .json(&hb);
    let res = req.send().await?;
    if let Err(e) = res.error_for_status_ref() {
        let status = res.status();
        let body = res.text().await.unwrap_or_default();
        warn!(status = %status, body = %body, "heartbeat request failed");
        return Err(e.into());
    }
    res.error_for_status()?;
    Ok(())
}

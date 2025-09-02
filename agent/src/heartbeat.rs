use crate::config::Config;
use serde::Serialize;
use tracing::warn;

#[derive(Serialize)]
struct Cache {
    base_models: Vec<String>,
    loras: i32,
    controlnets: i32,
}
#[derive(Serialize)]
struct GPU {
    name: String,
    vram_gb: i32,
}
#[derive(Serialize)]
struct Heartbeat<'a> {
    provider_id: &'a str,
    provider_url: &'a str,
    region: &'a str,
    capabilities: Vec<&'static str>,
    gpus: Vec<GPU>,
    available_vram_gb: f32,
    running_jobs: i32,
    max_concurrency: i32,
    perf_norm: f32,
    cache: Cache,
    queue_eta_ms: i32,
    models: Vec<String>,
    p95_ms: i32,
    version: &'static str,
}

pub async fn send(cfg: &Config, http: &reqwest::Client) -> anyhow::Result<()> {
    let hb = Heartbeat {
        provider_id: &cfg.provider_id,
        provider_url: &cfg.provider_url,
        region: &cfg.region,
        capabilities: vec!["llm"],
        gpus: cfg
            .gpus
            .iter()
            .map(|(n, v)| GPU {
                name: n.clone(),
                vram_gb: *v,
            })
            .collect(),
        available_vram_gb: cfg.gpus.iter().map(|(_, v)| *v as f32).sum::<f32>() * 0.8, // rough
        running_jobs: 0,
        max_concurrency: cfg.max_concurrency,
        perf_norm: cfg.perf_norm,
        cache: Cache {
            base_models: cfg.models.clone(),
            loras: 0,
            controlnets: 0,
        },
        queue_eta_ms: 0,
        models: cfg.models.clone(),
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

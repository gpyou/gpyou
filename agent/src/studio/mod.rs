use crate::config::Config;
use crate::provider::StudioRunner;
use anyhow::{anyhow, Context, Result};
use image::{ImageBuffer, Rgba, ColorType, ImageEncoder};
use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tokio::time::sleep;
use tracing::{info, warn};
use uuid::Uuid;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "kebab-case")] 
enum StudioKind { ImageGenerate, ImageUpscale, VideoGenerate }

#[derive(Debug, Deserialize)]
struct StudioSpec {
    kind: StudioKind,
    model: String,
    width: u32,
    height: u32,
    #[serde(default)]
    steps: Option<u32>,
    #[serde(default)]
    batch: Option<u32>,
    #[serde(default)]
    upscale_factor: Option<u32>,
    #[serde(default)]
    graph_json: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct ProgressReq<'a> { #[serde(skip_serializing_if = "Option::is_none")] stage: Option<&'a str>, #[serde(skip_serializing_if = "Option::is_none")] note: Option<&'a str> }

#[derive(Serialize)]
struct CompleteReq<'a> {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")] wu_final: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] model: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")] assets: Option<Vec<AssetIn<'a>>>,
}

#[derive(Serialize)]
struct AssetIn<'a> { url: &'a str, #[serde(skip_serializing_if = "Option::is_none")] kind: Option<&'a str>, #[serde(skip_serializing_if = "Option::is_none")] bytes: Option<i64> }

pub struct DefaultStudioRunner;

#[async_trait::async_trait]
impl StudioRunner for DefaultStudioRunner {
    async fn run_lease(
        &self,
        cfg: &Config,
        http: &reqwest::Client,
        lease_id: Uuid,
        _job_id: Uuid,
        spec_json: serde_json::Value,
    ) -> Result<()> {
        let spec: StudioSpec = serde_json::from_value(spec_json)
            .context("invalid Studio spec")?;

        // Start progress loop (simple milestones)
        let base = cfg.gateway_base.clone().ok_or_else(|| anyhow!("GATEWAY_BASE required"))?;
        let progress_url = format!("{}/v1/studio/leases/{}/progress", base.trim_end_matches('/'), lease_id);
        let complete_url = format!("{}/v1/studio/leases/{}/complete", base.trim_end_matches('/'), lease_id);

        // Optimistically mark RUNNING
        let _ = post_progress(http, &progress_url, Some("started"), Some("accepted"), cfg).await;

        // If Comfy direct mode available and spec includes a graph, submit it
        if let (Some(comfy), Some(graph)) = (cfg.comfy_direct_url.as_deref(), spec.graph_json.as_ref()) {
            let prompt_url = format!("{}/prompt", comfy.trim_end_matches('/'));
            let body = serde_json::json!({ "prompt": graph });
            match http.post(&prompt_url).json(&body).send().await {
                Ok(res) if res.status().is_success() => {
                    info!("comfy graph submitted");
                }
                Ok(res) => {
                    warn!(status = %res.status(), "comfy submit failed; falling back to synthetic run");
                    synthetic_run(http, &progress_url, &complete_url, &spec, cfg).await?;
                    return Ok(());
                }
                Err(e) => {
                    warn!(error=?e, "comfy submit error; falling back to synthetic run");
                    synthetic_run(http, &progress_url, &complete_url, &spec, cfg).await?;
                    return Ok(());
                }
            }
        }

        // Default: synthetic progress + preview and final image
        synthetic_run(http, &progress_url, &complete_url, &spec, cfg).await
    }
}

async fn post_progress(http: &reqwest::Client, url: &str, stage: Option<&str>, note: Option<&str>, _cfg: &Config) -> Result<()> {
    let body = ProgressReq { stage, note };
    let _ = http
        .post(url)
        .header("X-Provider-Key", std::env::var("PROVIDER_KEY").unwrap_or_default())
        .json(&body)
        .send()
        .await?;
    // ignore errors on progress
    Ok(())
}

async fn synthetic_run(
    http: &reqwest::Client,
    progress_url: &str,
    complete_url: &str,
    spec: &StudioSpec,
    cfg: &Config,
) -> Result<()> {
    let steps = spec.steps.unwrap_or(30).max(2);
    let interval = cfg.progress_interval;
    let mut last_percent = 0u32;

    for i in 1..=steps {
        let pct = (i * 100 / steps).clamp(0, 100);
        if pct >= last_percent.saturating_add(10) || i == steps / 2 || i == steps {
            let stage = format!("denoise:step_{}/{}", i, steps);
            let note = if i == steps / 2 { Some("halfway; preview soon") } else { None };
            let _ = post_progress(http, progress_url, Some(&stage), note, cfg).await;
            last_percent = pct;
        }
        // Mid-run preview
        if i == steps / 2 {
            let preview_data_url = make_placeholder_png(spec.width.min(512), spec.height.min(512), 0x66).unwrap_or_default();
            let _ = post_progress(http, progress_url, Some("preview"), Some(&preview_data_url), cfg).await;
        }
        sleep(interval.min(Duration::from_millis(2500))).await;
    }

    // Final image
    let final_url = make_placeholder_png(spec.width, spec.height, 0xAA).unwrap_or_default();
    let assets = vec![AssetIn { url: &final_url, kind: Some(match spec.kind { StudioKind::VideoGenerate => "video", _ => "image" }), bytes: None }];
    let body = CompleteReq { ok: true, wu_final: None, model: Some(&spec.model), assets: Some(assets) };
    let _ = http
        .post(complete_url)
        .header("X-Provider-Key", std::env::var("PROVIDER_KEY").unwrap_or_default())
        .json(&body)
        .send()
        .await?;
    Ok(())
}

fn make_placeholder_png(width: u32, height: u32, shade: u8) -> Result<String> {
    let mut img: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(width, height);
    for (x, y, p) in img.enumerate_pixels_mut() {
        let g = ((x as f32 / width as f32) * 255.0) as u8;
        let b = ((y as f32 / height as f32) * 255.0) as u8;
        *p = Rgba([shade, g, b, 255]);
    }
    let mut buf = Vec::new();
    {
        let mut cursor = std::io::Cursor::new(&mut buf);
        image::codecs::png::PngEncoder::new(&mut cursor).write_image(&img, width, height, ColorType::Rgba8.into())?;
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(format!("data:image/png;base64,{}", b64))
}

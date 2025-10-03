// crates/api-gateway/src/studio/comfy.rs
//! Minimal ComfyUI client for DEV single-node “direct run” mode.
//! In prod we’ll route via a scheduler → provider lease.
//! Endpoints assumed: POST /prompt with {"prompt": <graph>} returns {"prompt_id": "..."}.
//! Polling is out of scope for v0; we mark jobs queued and let operator inspect.

use anyhow::{Context, Result};

pub async fn submit_graph(
    http: &reqwest::Client,
    base: &str,
    graph: &serde_json::Value,
) -> Result<Option<String>> {
    let url = format!("{}/prompt", base.trim_end_matches('/'));
    let body = serde_json::json!({ "prompt": graph });
    let res = http
        .post(&url)
        .json(&body)
        .send()
        .await
        .context("comfy: POST /prompt failed")?;

    if !res.status().is_success() {
        return Ok(None);
    }
    let v: serde_json::Value = res.json().await.unwrap_or(serde_json::json!({}));
    Ok(v.get("prompt_id")
        .and_then(|x| x.as_str())
        .map(str::to_string))
}

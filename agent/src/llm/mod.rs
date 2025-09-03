use crate::config::Config;
use anyhow::Result;
use tokio::process::Command;
use tracing::{info, warn};

pub async fn supervise_vllm(cfg: &Config, http: &reqwest::Client) -> Result<()> {
    // Optional: spawn local vLLM if VLLM_CMD is provided
    if let Ok(cmdline) = std::env::var("VLLM_CMD") {
        tokio::spawn(async move {
            loop {
                let mut parts = shell_words::split(&cmdline).unwrap_or_else(|_| vec![cmdline.clone()]);
                if parts.is_empty() {
                    warn!("VLLM_CMD empty");
                    return;
                }
                let bin = parts.remove(0);
                info!(%bin, args=?parts, "starting vLLM process");
                match Command::new(&bin).args(&parts).spawn() {
                    Ok(mut child) => {
                        let status = child.wait().await.ok();
                        warn!(?status, "vLLM process exited; restarting in 3s");
                    }
                    Err(e) => {
                        warn!(error=?e, "failed to start vLLM process; retry in 5s");
                        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    }
                }
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            }
        });
    }

    // Health check loop: GET /models
    if let Some(base) = cfg.vllm_base_url.as_deref() {
        let url = format!("{}/models", base.trim_end_matches('/'));
        let http = http.clone();
        tokio::spawn(async move {
            let mut t = tokio::time::interval(std::time::Duration::from_secs(10));
            loop {
                t.tick().await;
                match http.get(&url).send().await {
                    Ok(res) if res.status().is_success() => {}
                    Ok(res) => warn!(status = %res.status(), "vLLM health failed"),
                    Err(e) => warn!(error=?e, "vLLM health error"),
                }
            }
        });
    }

    Ok(())
}

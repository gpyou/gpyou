use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize)]
pub struct ScheduleChatReq<'a> {
    pub job_id: &'a str,
    pub region: Option<&'a str>,
    pub kind: &'a str, // "llm.chat"
    pub model: &'a str,
    pub priority: &'a str, // "standard"
    pub min_vram_gb: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gpu_count: Option<i32>,
    pub cache_keys: &'a [&'a str],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lease_id: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allow_hedge: Option<bool>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct ProviderTarget {
    pub provider_id: String,
    pub base_url: String,
    pub region: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
}

#[derive(Deserialize, Clone)]
pub struct ScheduleChatResp {
    pub decision_id: String,
    pub lease_id: String,
    pub expires_at: DateTime<Utc>,
    pub primary: ProviderTarget,
    pub hedge_after_ms: i32,
    pub backup: Option<ProviderTarget>,
    pub quote_id: Option<Uuid>,
    #[serde(default)]
    pub ttl_seconds: Option<i32>,
    #[serde(default)]
    pub hedge_group_id: Option<String>,
}

#[derive(Serialize)]
pub struct DecisionFinish<'a> {
    pub provider_id: &'a str,
    pub ok: bool,
    pub latency_ms: i64,
    pub prompt_tokens: i32,
    pub output_tokens: i32,
}

pub async fn schedule_chat(
    http: &reqwest::Client,
    base: &str,
    job_id: &str,
    model: &str,
    region: Option<&str>,
    allow_hedge: bool,
    gpu_count: Option<i32>,
    cache_keys: &[&str],
    sticky_lease: Option<&str>,
) -> anyhow::Result<ScheduleChatResp> {
    let url = format!("{}/v1/schedule/chat", base.trim_end_matches('/'));
    let body = ScheduleChatReq {
        job_id,
        region,
        kind: "llm.chat",
        model,
        priority: "standard",
        min_vram_gb: 0.0,
        gpu_count,
        // Hint scheduler to prioritize providers advertising this model in cache
        cache_keys,
        lease_id: sticky_lease,
        allow_hedge: Some(allow_hedge),
    };
    let resp = http.post(url).json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() && status.as_u16() != 202 {
        anyhow::ensure!(false, "scheduler status {}", status);
    }
    Ok(resp.json::<ScheduleChatResp>().await?)
}

// Try each scheduler base URL until one succeeds, returning the response and the
// base URL that produced it.
pub async fn schedule_chat_any(
    http: &reqwest::Client,
    bases: &[String],
    job_id: &str,
    model: &str,
    region: Option<&str>,
    allow_hedge: bool,
    gpu_count: Option<i32>,
    cache_keys: &[&str],
    sticky_lease: Option<&str>,
) -> anyhow::Result<(ScheduleChatResp, String)> {
    let mut last_err = None;
    for base in bases {
        match schedule_chat(
            http,
            base,
            job_id,
            model,
            region,
            allow_hedge,
            gpu_count,
            cache_keys,
            sticky_lease,
        )
        .await
        {
            Ok(resp) => return Ok((resp, base.clone())),
            Err(e) => last_err = Some(e),
        }
    }
    Err(last_err.unwrap_or_else(|| anyhow::anyhow!("no scheduler available")))
}

pub async fn decision_finish(
    http: &reqwest::Client,
    base: &str,
    decision_id: &str,
    body: &DecisionFinish<'_>,
) -> anyhow::Result<()> {
    let url = format!(
        "{}/v1/decisions/{}/finish",
        base.trim_end_matches('/'),
        decision_id
    );
    let _ = http.post(url).json(body).send().await?;
    Ok(())
}

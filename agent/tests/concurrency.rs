use anyhow::Result;
use gpyou_agent::{config::Config, provider};
use parking_lot::Mutex;
use provider::StudioRunner;
use serde_json::Value;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};
use std::time::Duration;
use tokio::sync::Semaphore;
use uuid::Uuid;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

struct CountingRunner {
    running: Arc<AtomicUsize>,
    max: Arc<AtomicUsize>,
}

#[async_trait::async_trait]
impl StudioRunner for CountingRunner {
    async fn run_lease(
        &self,
        _cfg: &Config,
        _http: &reqwest::Client,
        _lease_id: Uuid,
        _job_id: Uuid,
        _spec: Value,
    ) -> Result<()> {
        let current = self.running.fetch_add(1, Ordering::SeqCst) + 1;
        loop {
            let max = self.max.load(Ordering::SeqCst);
            if current > max {
                if self
                    .max
                    .compare_exchange(max, current, Ordering::SeqCst, Ordering::SeqCst)
                    .is_ok()
                {
                    break;
                }
            } else {
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
        self.running.fetch_sub(1, Ordering::SeqCst);
        Ok(())
    }
}

#[tokio::test]
async fn runs_two_jobs_concurrently_with_two_gpus() {
    let server = MockServer::start().await;
    let assignments = serde_json::json!({
        "assigned": [
            {"lease_id": Uuid::nil(), "job_id": Uuid::nil(), "spec": serde_json::json!({})},
            {"lease_id": Uuid::nil(), "job_id": Uuid::nil(), "spec": serde_json::json!({})}
        ]
    });
    Mock::given(method("POST"))
        .and(path("/v1/providers/heartbeat"))
        .respond_with(ResponseTemplate::new(200).set_body_json(assignments))
        .mount(&server)
        .await;

    let cfg = Config {
        relay_base: String::new(),
        provider_id: "prov".into(),
        provider_key: String::new(),
        provider_url: "http://provider".into(),
        region: "us-east".into(),
        models: vec![],
        gpus: vec![("g1".into(), 24), ("g2".into(), 24)],
        perf_norm: 1.0,
        max_concurrency: 2,
        heartbeat_every: Duration::from_millis(1000),
        gateway_base: Some(server.uri()),
        comfy_direct_url: None,
        vllm_base_url: None,
        progress_interval: Duration::from_millis(1000),
        preview_target_url: None,
        per_job_vram_gb: 8.0,
    };

    let client = reqwest::Client::new();
    let in_flight = Arc::new(Semaphore::new(cfg.max_concurrency as usize));
    let running_count = Arc::new(Mutex::new(0));
    let runner = Arc::new(CountingRunner {
        running: Arc::new(AtomicUsize::new(0)),
        max: Arc::new(AtomicUsize::new(0)),
    });
    let max_clone = runner.max.clone();

    let handle = tokio::spawn(provider::run_provider_heartbeat(
        cfg,
        client,
        in_flight,
        running_count,
        runner,
        Duration::from_millis(10),
    ));

    tokio::time::sleep(Duration::from_millis(300)).await;
    handle.abort();

    assert!(max_clone.load(Ordering::SeqCst) >= 2);
}

struct RejectRunner {
    errors: Arc<AtomicUsize>,
}

#[async_trait::async_trait]
impl StudioRunner for RejectRunner {
    async fn run_lease(
        &self,
        cfg: &Config,
        _http: &reqwest::Client,
        _lease_id: Uuid,
        _job_id: Uuid,
        spec: Value,
    ) -> Result<()> {
        let requested = spec.get("gpus").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
        if requested > cfg.gpus.len() {
            self.errors.fetch_add(1, Ordering::SeqCst);
            anyhow::bail!("insufficient gpus");
        }
        Ok(())
    }
}

#[tokio::test]
async fn rejects_job_requesting_too_many_gpus() {
    let server = MockServer::start().await;
    let first = serde_json::json!({
        "assigned": [
            {"lease_id": Uuid::nil(), "job_id": Uuid::nil(), "spec": serde_json::json!({"gpus": 3})}
        ]
    });
    let empty = serde_json::json!({"assigned": []});
    Mock::given(method("POST"))
        .and(path("/v1/providers/heartbeat"))
        .respond_with(ResponseTemplate::new(200).set_body_json(first))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/v1/providers/heartbeat"))
        .respond_with(ResponseTemplate::new(200).set_body_json(empty))
        .mount(&server)
        .await;

    let cfg = Config {
        relay_base: String::new(),
        provider_id: "prov".into(),
        provider_key: String::new(),
        provider_url: "http://provider".into(),
        region: "us-east".into(),
        models: vec![],
        gpus: vec![("g1".into(), 24), ("g2".into(), 24)],
        perf_norm: 1.0,
        max_concurrency: 2,
        heartbeat_every: Duration::from_millis(1000),
        gateway_base: Some(server.uri()),
        comfy_direct_url: None,
        vllm_base_url: None,
        progress_interval: Duration::from_millis(1000),
        preview_target_url: None,
        per_job_vram_gb: 8.0,
    };

    let client = reqwest::Client::new();
    let in_flight = Arc::new(Semaphore::new(cfg.max_concurrency as usize));
    let running_count = Arc::new(Mutex::new(0));
    let runner = Arc::new(RejectRunner {
        errors: Arc::new(AtomicUsize::new(0)),
    });
    let err_clone = runner.errors.clone();

    let handle = tokio::spawn(provider::run_provider_heartbeat(
        cfg,
        client,
        in_flight,
        running_count,
        runner,
        Duration::from_secs(1),
    ));

    tokio::time::sleep(Duration::from_millis(50)).await;
    handle.abort();

    assert_eq!(err_clone.load(Ordering::SeqCst), 1);
}

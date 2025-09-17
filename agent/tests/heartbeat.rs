use gpyou_agent::{config::Config, heartbeat};
use serde_json::Value;
use std::time::Duration;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

#[tokio::test]
async fn heartbeat_sends_expected_payload() {
    let server = MockServer::start().await;

    Mock::given(method("POST"))
        .and(path("/v1/provider/heartbeat"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;

    let cfg = Config {
        relay_base: server.uri(),
        provider_id: "prov".into(),
        provider_key: "secret".into(),
        provider_url: "http://provider".into(),
        region: "us-east".into(),
        models: vec!["m1".into(), "m2".into()],
        gpus: vec![("gpu".into(), 24)],
        perf_norm: 1.0,
        max_concurrency: 2,
        heartbeat_every: Duration::from_millis(1000),
        gateway_base: None,
        comfy_direct_url: None,
        vllm_base_url: None,
        progress_interval: Duration::from_millis(1000),
        preview_target_url: None,
        per_job_vram_gb: 8.0,
    };

    let client = reqwest::Client::new();
    heartbeat::send(&cfg, &client).await.unwrap();

    let requests = server.received_requests().await.unwrap();
    assert_eq!(requests.len(), 1);
    let req = &requests[0];
    assert_eq!(
        req.headers.get("x-provider-key").unwrap(),
        cfg.provider_key.as_str()
    );
    let body: Value = serde_json::from_slice(&req.body).unwrap();
    assert_eq!(body["provider_id"], cfg.provider_id);
    assert_eq!(body["provider_url"], cfg.provider_url);
    assert_eq!(body["region"], cfg.region);
    assert_eq!(body["models"], serde_json::json!(cfg.models));
    assert_eq!(body["gpus"][0]["name"], "gpu");
    assert_eq!(body["gpus"][0]["vram_gb"], 24);
    assert_eq!(body["max_concurrency"], cfg.max_concurrency);
}

#[tokio::test]
async fn heartbeat_contains_all_gpus() {
    let server = MockServer::start().await;

    Mock::given(method("POST"))
        .and(path("/v1/provider/heartbeat"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;

    let cfg = Config {
        relay_base: server.uri(),
        provider_id: "prov".into(),
        provider_key: String::new(),
        provider_url: "http://provider".into(),
        region: "us-east".into(),
        models: vec!["m1".into()],
        gpus: vec![("gpu0".into(), 16), ("gpu1".into(), 32)],
        perf_norm: 1.0,
        max_concurrency: 2,
        heartbeat_every: Duration::from_millis(1000),
        gateway_base: None,
        comfy_direct_url: None,
        vllm_base_url: None,
        progress_interval: Duration::from_millis(1000),
        preview_target_url: None,
        per_job_vram_gb: 8.0,
    };

    let client = reqwest::Client::new();
    heartbeat::send(&cfg, &client).await.unwrap();

    let requests = server.received_requests().await.unwrap();
    assert_eq!(requests.len(), 1);
    let body: Value = serde_json::from_slice(&requests[0].body).unwrap();
    assert_eq!(body["gpus"].as_array().unwrap().len(), 2);
    assert_eq!(body["gpus"][0]["name"], "gpu0");
    assert_eq!(body["gpus"][1]["name"], "gpu1");
}

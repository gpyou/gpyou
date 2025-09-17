use std::collections::HashMap;
use std::sync::Arc;

use aggregator_core::storage::{Publisher, S3ObjectUploader, StorageKind};
use anyhow::Result;
use async_trait::async_trait;
use tempfile::tempdir;
use tokio::sync::Mutex;

#[derive(Clone, Debug)]
struct UploadCall {
    bucket: String,
    key: String,
    content_type: Option<String>,
    metadata: HashMap<String, String>,
    size: usize,
}

#[derive(Default)]
struct MockUploader {
    calls: Mutex<Vec<UploadCall>>,
}

#[async_trait]
impl S3ObjectUploader for MockUploader {
    async fn put_object(
        &self,
        bucket: &str,
        key: &str,
        body: Vec<u8>,
        content_type: Option<&str>,
        metadata: HashMap<String, String>,
    ) -> Result<()> {
        let call = UploadCall {
            bucket: bucket.to_string(),
            key: key.to_string(),
            content_type: content_type.map(|s| s.to_string()),
            metadata,
            size: body.len(),
        };
        self.calls.lock().await.push(call);
        Ok(())
    }
}

#[tokio::test]
async fn publishes_s3_artifacts_with_expected_layout() {
    let tmp = tempdir().expect("tempdir");
    let base = tmp.path();

    std::fs::write(base.join("manifest.json"), "{}\n").unwrap();
    std::fs::write(base.join("summary.json"), "{}\n").unwrap();
    std::fs::write(base.join("root.txt"), "0xdeadbeef\n").unwrap();
    std::fs::write(base.join("leaves.csv"), "account,amount\n").unwrap();
    std::fs::write(base.join("quarantine.json"), "[]").unwrap();
    std::fs::write(base.join("run.log"), "log").unwrap();
    std::fs::write(base.join("reproduce.sh"), "#!/usr/bin/env bash\n").unwrap();
    std::fs::write(base.join("receipts.jsonl"), "{}\n{}\n").unwrap();

    let proofs = base.join("proofs");
    std::fs::create_dir_all(&proofs).unwrap();
    std::fs::write(proofs.join("0xabc.json"), "{}\n").unwrap();

    let uploader = Arc::new(MockUploader::default());
    let publisher = Publisher::with_s3_uploader(
        StorageKind::S3 {
            bucket: "epoch-bucket".into(),
            region: "us-east-1".into(),
            base_url: Some("https://cdn.example.com".into()),
            prefix: Some("artifacts".into()),
        },
        uploader.clone(),
    );

    let remote = publisher
        .publish_dir(base, "/epochs/2025_01/")
        .await
        .expect("publish");

    assert_eq!(remote, "https://cdn.example.com/artifacts/epochs/2025_01");

    let calls = uploader.calls.lock().await.clone();
    assert_eq!(calls.len(), 9);

    let mut by_key = HashMap::new();
    for call in calls {
        assert_eq!(call.bucket, "epoch-bucket");
        assert!(call.size > 0);
        by_key.insert(call.key.clone(), call);
    }

    let prefix = "artifacts/epochs/2025_01";

    let manifest = by_key
        .get(&format!("{prefix}/manifest.json"))
        .expect("manifest uploaded");
    assert_eq!(manifest.content_type.as_deref(), Some("application/json"));
    assert_eq!(
        manifest.metadata.get("artifact-kind").map(String::as_str),
        Some("manifest")
    );
    assert!(manifest.metadata.get("artifact-legacy").is_none());

    let summary = by_key
        .get(&format!("{prefix}/summary.json"))
        .expect("summary uploaded");
    assert_eq!(summary.content_type.as_deref(), Some("application/json"));
    assert_eq!(
        summary.metadata.get("artifact-kind").map(String::as_str),
        Some("summary")
    );

    let root = by_key
        .get(&format!("{prefix}/root.txt"))
        .expect("root uploaded");
    assert_eq!(root.content_type.as_deref(), Some("text/plain"));
    assert_eq!(
        root.metadata.get("artifact-kind").map(String::as_str),
        Some("root")
    );
    assert_eq!(
        root.metadata.get("artifact-legacy").map(String::as_str),
        Some("true")
    );

    let leaves = by_key
        .get(&format!("{prefix}/leaves.csv"))
        .expect("leaves uploaded");
    assert_eq!(leaves.content_type.as_deref(), Some("text/csv"));
    assert_eq!(
        leaves.metadata.get("artifact-kind").map(String::as_str),
        Some("leaves")
    );
    assert_eq!(
        leaves.metadata.get("artifact-legacy").map(String::as_str),
        Some("true")
    );

    let quarantine = by_key
        .get(&format!("{prefix}/quarantine.json"))
        .expect("quarantine uploaded");
    assert_eq!(quarantine.content_type.as_deref(), Some("application/json"));
    assert_eq!(
        quarantine.metadata.get("artifact-kind").map(String::as_str),
        Some("quarantine")
    );
    assert_eq!(
        quarantine
            .metadata
            .get("artifact-legacy")
            .map(String::as_str),
        Some("true")
    );

    let log_call = by_key
        .get(&format!("{prefix}/run.log"))
        .expect("run.log uploaded");
    assert_eq!(log_call.content_type.as_deref(), Some("text/plain"));
    assert_eq!(
        log_call.metadata.get("artifact-kind").map(String::as_str),
        Some("log")
    );
    assert_eq!(
        log_call.metadata.get("artifact-legacy").map(String::as_str),
        Some("true")
    );

    let script = by_key
        .get(&format!("{prefix}/reproduce.sh"))
        .expect("reproduce.sh uploaded");
    assert_eq!(script.content_type.as_deref(), Some("text/x-shellscript"));
    assert_eq!(
        script.metadata.get("artifact-kind").map(String::as_str),
        Some("script")
    );
    assert_eq!(
        script.metadata.get("artifact-legacy").map(String::as_str),
        Some("true")
    );

    let receipts = by_key
        .get(&format!("{prefix}/receipts.jsonl"))
        .expect("receipts uploaded");
    assert_eq!(
        receipts.content_type.as_deref(),
        Some("application/x-ndjson")
    );
    assert_eq!(
        receipts.metadata.get("artifact-kind").map(String::as_str),
        Some("receipts")
    );
    assert!(receipts.metadata.get("artifact-legacy").is_none());

    let proof = by_key
        .get(&format!("{prefix}/proofs/0xabc.json"))
        .expect("proof uploaded");
    assert_eq!(proof.content_type.as_deref(), Some("application/json"));
    assert_eq!(
        proof.metadata.get("artifact-kind").map(String::as_str),
        Some("proof")
    );
    assert_eq!(
        proof.metadata.get("artifact-legacy").map(String::as_str),
        Some("true")
    );
}

use std::collections::HashSet;

use aggregator_core::storage::{Publisher, StorageKind};
use anyhow::Result;
use aws_config::{BehaviorVersion, Region};
use aws_sdk_s3::Client as S3Client;
use tempfile::tempdir;
use uuid::Uuid;

#[tokio::test]
#[ignore]
async fn publishes_to_real_s3() -> Result<()> {
    let bucket = match std::env::var("S3_TEST_BUCKET") {
        Ok(v) => v,
        Err(_) => {
            eprintln!("S3_TEST_BUCKET not set; skipping real S3 test");
            return Ok(());
        }
    };
    let region = match std::env::var("S3_TEST_REGION") {
        Ok(v) => v,
        Err(_) => {
            eprintln!("S3_TEST_REGION not set; skipping real S3 test");
            return Ok(());
        }
    };

    let tmp = tempdir()?;
    let base = tmp.path();

    std::fs::write(base.join("manifest.json"), "{}\n")?;
    std::fs::write(base.join("summary.json"), "{}\n")?;
    std::fs::write(base.join("root.txt"), "0xdeadbeef\n")?;
    std::fs::write(base.join("leaves.csv"), "account,amount\n")?;
    std::fs::write(base.join("quarantine.json"), "[]")?;
    std::fs::write(base.join("run.log"), "log")?;
    std::fs::write(base.join("reproduce.sh"), "#!/usr/bin/env bash\n")?;
    std::fs::write(base.join("receipts.jsonl"), "{}\n{}\n")?;
    let proofs = base.join("proofs");
    std::fs::create_dir_all(&proofs)?;
    std::fs::write(proofs.join("0xabc.json"), "{}\n")?;

    let remote_prefix = format!("integration/{}/artifacts", Uuid::new_v4());

    let publisher = Publisher::new(StorageKind::S3 {
        bucket: bucket.clone(),
        region: region.clone(),
        base_url: None,
        prefix: Some("aggregator".into()),
    });

    let remote_base = publisher.publish_dir(base, &remote_prefix).await?;

    let expected_base = format!(
        "https://{}.s3.{}.amazonaws.com/{}/{}",
        bucket,
        region,
        "aggregator".trim_matches('/'),
        remote_prefix.trim_matches('/')
    );
    assert_eq!(remote_base, expected_base);

    let sdk_cfg = aws_config::defaults(BehaviorVersion::latest())
        .region(Region::new(region.clone()))
        .load()
        .await;
    let client = S3Client::new(&sdk_cfg);

    let mut expected_rel: HashSet<&str> = HashSet::new();
    expected_rel.insert("manifest.json");
    expected_rel.insert("summary.json");
    expected_rel.insert("root.txt");
    expected_rel.insert("leaves.csv");
    expected_rel.insert("quarantine.json");
    expected_rel.insert("run.log");
    expected_rel.insert("reproduce.sh");
    expected_rel.insert("receipts.jsonl");
    expected_rel.insert("proofs/0xabc.json");

    let remote_prefix_trimmed = remote_prefix.trim_matches('/');
    let mut keys = Vec::new();
    for rel in expected_rel.iter() {
        let key = format!(
            "{}/{}/{}",
            "aggregator".trim_matches('/'),
            remote_prefix_trimmed,
            rel
        );
        client
            .head_object()
            .bucket(&bucket)
            .key(&key)
            .send()
            .await?;
        keys.push(key);
    }

    // Best-effort cleanup
    for key in keys {
        let _ = client
            .delete_object()
            .bucket(&bucket)
            .key(&key)
            .send()
            .await;
    }

    Ok(())
}

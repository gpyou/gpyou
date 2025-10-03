//! Ignored integration test for readiness gating and exclusions.
//! Requires a migrated Postgres and a running environment similar to simnet.
//! Run with:
//!   TEST_DATABASE_URL=postgres://... cargo test -p epoch-aggregator --tests -- --ignored --nocapture

use epoch_aggregator as agg;
use sqlx::PgPool;

#[tokio::test]
#[ignore]
async fn readiness_exclusion_records_reason() {
    let db_url = match std::env::var("TEST_DATABASE_URL") {
        Ok(v) => v,
        Err(_) => {
            eprintln!("TEST_DATABASE_URL not set; skipping test");
            return;
        }
    };

    std::env::set_var("DATABASE_URL", &db_url);
    // Ensure aggregator uses DB
    let pool = PgPool::connect(&db_url).await.expect("db connect");

    // Create two approved providers with payout addresses
    let good_addr = "0x00000000000000000000000000000000000000aa".to_string();
    let bad_addr = "0x00000000000000000000000000000000000000bb".to_string();

    let good_id: uuid::Uuid = sqlx::query_scalar(
        "INSERT INTO providers (display_name, payout_address, status, registry_provider_id) VALUES ($1,$2,'approved'::provider_status, $3) RETURNING id",
    )
    .bind("prov-good")
    .bind(&good_addr)
    .bind(vec![1u8; 32])
    .fetch_one(&pool)
    .await
    .expect("insert good provider");

    let bad_id: uuid::Uuid = sqlx::query_scalar(
        "INSERT INTO providers (display_name, payout_address, status, registry_provider_id) VALUES ($1,$2,'approved'::provider_status, $3) RETURNING id",
    )
    .bind("prov-bad")
    .bind(&bad_addr)
    .bind(vec![2u8; 32])
    .fetch_one(&pool)
    .await
    .expect("insert bad provider");

    // Heartbeats window: now-10m..now
    let end = chrono::Utc::now();
    let start = end - chrono::Duration::minutes(10);

    // Insert heartbeats: good has 100% readiness, bad has 80% readiness
    for i in 0..100i32 {
        let ts = start + chrono::Duration::seconds(i as i64 * 6);
        sqlx::query("INSERT INTO provider_heartbeats (provider_id, ts, online, readiness_ok, perf_norm, vram_gb) VALUES ($1,$2,true,true,1.0,24)")
            .bind(good_id)
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();
        let tsb = start + chrono::Duration::seconds(i as i64 * 6);
        let ok = i % 5 != 0; // ~80% readiness
        sqlx::query("INSERT INTO provider_heartbeats (provider_id, ts, online, readiness_ok, perf_norm, vram_gb) VALUES ($1,$2,true,$3,1.0,24)")
            .bind(bad_id)
            .bind(tsb)
            .bind(ok)
            .execute(&pool)
            .await
            .unwrap();
    }

    // Run aggregator for the custom window and write to temp dir
    let tmp = tempfile::tempdir().unwrap();
    let out_dir = tmp.path().to_string_lossy().to_string();
    let args = agg::Args {
        epoch: None,
        epoch_week: None,
        start: Some(start.timestamp()),
        end: Some(end.timestamp()),
        rho: None,
        payout_share: None,
        out: out_dir.clone(),
        with_proofs: false,
        quarantine: false,
        signer_registry: None,
        no_db: false,
        publish: false,
        submit: false,
        publish_s3_bucket: None,
        publish_s3_region: None,
        publish_s3_base_url: None,
        publish_s3_prefix: None,
        publish_remote_prefix: None,
        rpc_url: None,
        chain_id: None,
        merkle_payouts: None,
        submitter_key: None,
    };

    let res = agg::run_epoch(&args).await.expect("run epoch");

    // Load acceptance epoch file and assert exclusions contains the bad provider
    let epoch = res.build.epoch;
    let path = std::path::Path::new(&out_dir)
        .join("acceptance")
        .join(format!("epoch-{}.json", epoch));
    let data = std::fs::read_to_string(&path).expect("read epoch json");
    let v: serde_json::Value = serde_json::from_str(&data).expect("json");
    let exclusions = v
        .get("exclusions")
        .and_then(|e| e.as_array())
        .cloned()
        .unwrap_or_default();
    assert!(exclusions
        .iter()
        .any(|e| e.get("provider").and_then(|s| s.as_str()) == Some(&bad_addr)));
}

use aggregator_core as core;

#[test]
fn dry_run_small_fixture() {
    // Prepare small in-memory receipts file under a temp dir
    let tmp = tempfile::tempdir().unwrap();
    let receipts_path = tmp.path().join("r.jsonl");
    std::fs::write(&receipts_path, r#"
{"job_id":"j1","provider_id":"p","account":"0x1111111111111111111111111111111111111111","usage":1,"amount_wei":"1000","sig":"s","ts":"2025-01-01T00:00:00Z"}
{"job_id":"j2","provider_id":"p","account":"0x2222222222222222222222222222222222222222","usage":1,"amount_wei":"2000","sig":"s","ts":"2025-01-01T00:00:01Z"}
{"job_id":"j3","provider_id":"p","account":"0x1111111111111111111111111111111111111111","usage":1,"amount_wei":"3000","sig":"s","ts":"2025-01-01T00:00:02Z"}
"#).unwrap();

    let pattern = receipts_path.to_string_lossy().to_string();
    let receipts = core::read_receipts_from_glob(&pattern).unwrap();
    assert_eq!(receipts.len(), 3);

    let from = chrono::DateTime::parse_from_rfc3339("2024-12-31T00:00:00Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    let to = chrono::DateTime::parse_from_rfc3339("2025-01-02T00:00:00Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    let br = core::build_epoch(core::BuildParams {
        epoch_id: "e1",
        from,
        to,
        receipts,
        min_payout_wei: ethers_core::types::U256::from(0u64),
        max_zscore: None,
    })
    .unwrap();
    // Two accounts after aggregation: 0x11... gets 1000+3000=4000; 0x22... gets 2000
    assert_eq!(br.leaves.len(), 2);
    assert!(!br.manifest.merkle_root.is_empty());
}

#[tokio::test]
#[ignore]
async fn staging_chain_smoke() {
    // Requires env: RPC_URL, MERKLE_PAYOUTS_ADDR
    let rpc = std::env::var("RPC_URL").expect("RPC_URL required for smoke test");
    let addr: ethers_core::types::Address = std::env::var("MERKLE_PAYOUTS_ADDR")
        .expect("MERKLE_PAYOUTS_ADDR")
        .parse()
        .unwrap();
    let provider = core::chain::connect_provider(&rpc).unwrap();
    let client = std::sync::Arc::new(provider);
    let c = core::chain::MerklePayouts::new(addr, client.clone());
    // basic call
    let token_addr = core::chain::get_token_address(&c).await.unwrap();
    // balanceOf contract address should be callable
    let bal = core::chain::erc20_balance_of(client.clone(), token_addr, addr)
        .await
        .unwrap();
    println!("staging token balance: {}", bal);
}

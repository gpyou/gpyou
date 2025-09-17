#![cfg(feature = "e2e")]

// Run with:
// DATABASE_URL=… S3_TEST_BUCKET=… AWS_ACCESS_KEY_ID=… AWS_SECRET_ACCESS_KEY=… ANVIL_RPC_URL=… \
//   cargo test -p epoch-aggregator --features e2e -- --ignored

use std::sync::Arc;

use aggregator_core::chain::{self, MerklePayouts};
use anyhow::{Context, Result};
use aws_config::{BehaviorVersion, Region};
use aws_sdk_s3::Client as S3Client;
use base64::Engine as _;
use chrono::{TimeZone, Utc};
use epoch_aggregator::{self, run_epoch, Args};
use ethers_core::types::TransactionRequest;
use ethers_core::utils::parse_ether;
use ring::hmac;
use sqlx::PgPool;
use tempfile::tempdir;
use uuid::Uuid;

fn require_env(name: &str) -> Option<String> {
    match std::env::var(name) {
        Ok(v) if !v.is_empty() => Some(v),
        _ => {
            eprintln!("{name} not set; skipping e2e test");
            None
        }
    }
}

#[tokio::test]
#[ignore]
async fn publishes_and_submits_epoch_end_to_end() -> Result<()> {
    let _ = dotenvy::dotenv();

    let database_url = match require_env("DATABASE_URL") {
        Some(v) => v,
        None => return Ok(()),
    };
    let bucket = match require_env("S3_TEST_BUCKET") {
        Some(v) => v,
        None => return Ok(()),
    };
    let region = match require_env("S3_TEST_REGION") {
        Some(v) => v,
        None => return Ok(()),
    };
    let access_key = match require_env("AWS_ACCESS_KEY_ID") {
        Some(v) => v,
        None => return Ok(()),
    };
    let secret_key = match require_env("AWS_SECRET_ACCESS_KEY") {
        Some(v) => v,
        None => return Ok(()),
    };
    let rpc_url = match require_env("ANVIL_RPC_URL") {
        Some(v) => v,
        None => return Ok(()),
    };
    let submitter_key = match require_env("ANVIL_PRIVATE_KEY") {
        Some(v) => v,
        None => return Ok(()),
    };

    let provider = chain::connect_provider(&rpc_url).context("connect provider")?;
    let chain_id = provider
        .get_chainid()
        .await
        .context("fetch chain id")?
        .as_u64();
    let (client, wallet_addr) = chain::client_with_wallet(&rpc_url, chain_id, &submitter_key)
        .context("instantiate submitter wallet")?;

    let token_addr = wallet_addr;
    let contract = MerklePayouts::deploy(Arc::clone(&client), (token_addr, wallet_addr))
        .context("deploy MerklePayouts")?
        .send()
        .await
        .context("send deployment tx")?;
    let contract_addr = contract.address();

    contract
        .grant_root_submitter(wallet_addr)
        .send()
        .await
        .context("grant root submitter send")?
        .await
        .context("grant root submitter mined")?;

    client
        .send_transaction(
            TransactionRequest::pay(
                contract_addr,
                parse_ether(1).context("parse funding amount")?,
            ),
            None,
        )
        .await
        .context("fund contract send")?
        .await
        .context("fund contract mined")?;

    let pool = PgPool::connect(&database_url)
        .await
        .context("connect database for setup")?;
    let schema_name = format!("agg_e2e_{}", Uuid::new_v4().simple());
    let create_schema = format!("CREATE SCHEMA IF NOT EXISTS \"{}\"", schema_name);
    sqlx::query(&create_schema)
        .execute(&pool)
        .await
        .context("create schema")?;

    let usage_receipts = format!(
        r#"
        CREATE TABLE "{schema}".usage_receipts (
            id UUID PRIMARY KEY,
            project_id UUID NOT NULL,
            model_id TEXT NOT NULL,
            provider_id UUID,
            registry_provider_id BYTEA,
            payout_address TEXT,
            hedge_group UUID,
            request_id UUID,
            ended_at TIMESTAMPTZ NOT NULL,
            latency_ms BIGINT NOT NULL,
            status_code INT NOT NULL,
            started_at TIMESTAMPTZ NOT NULL,
            prompt_tokens INT NOT NULL,
            output_tokens INT NOT NULL,
            price_usd NUMERIC,
            eip712_kid SMALLINT,
            eip712_sig BYTEA,
            eip712_signer BYTEA,
            body_keccak256 BYTEA,
            body_sha256 BYTEA NOT NULL,
            sig_kid TEXT NOT NULL,
            sig_mac_b64 TEXT NOT NULL
        )
        "#,
        schema = schema_name
    );
    sqlx::query(&usage_receipts)
        .execute(&pool)
        .await
        .context("create usage_receipts")?;

    let leases = format!(
        r#"
        CREATE TABLE "{schema}".llm_leases (
            provider_id UUID,
            hedge_group UUID,
            job_id UUID,
            is_winner BOOLEAN,
            winner_at TIMESTAMPTZ,
            ended_at TIMESTAMPTZ,
            leased_at TIMESTAMPTZ
        )
        "#,
        schema = schema_name
    );
    sqlx::query(&leases)
        .execute(&pool)
        .await
        .context("create llm_leases")?;

    let providers = format!(
        r#"
        CREATE TABLE "{schema}".providers (
            id UUID PRIMARY KEY,
            registry_provider_id BYTEA,
            payout_address TEXT
        )
        "#,
        schema = schema_name
    );
    sqlx::query(&providers)
        .execute(&pool)
        .await
        .context("create providers")?;

    let hmac_keys = format!(
        r#"
        CREATE TABLE "{schema}".hmac_keys (
            kid TEXT PRIMARY KEY,
            key_b64 TEXT NOT NULL,
            disabled_at TIMESTAMPTZ
        )
        "#,
        schema = schema_name
    );
    sqlx::query(&hmac_keys)
        .execute(&pool)
        .await
        .context("create hmac_keys")?;

    let hmac_key_bytes = b"0123456789abcdef0123456789abcdef".to_vec();
    let hmac_key_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&hmac_key_bytes);
    let body_sha256 = vec![1u8; 32];
    let mac = hmac::sign(
        &hmac::Key::new(hmac::HMAC_SHA256, &hmac_key_bytes),
        &body_sha256,
    );
    let mac_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(mac.as_ref());

    let provider_row_id = Uuid::new_v4();
    let request_id = Uuid::new_v4();
    let ended_at = Utc
        .timestamp_opt(1_200, 0)
        .single()
        .context("ended_at timestamp")?;
    let started_at = Utc
        .timestamp_opt(600, 0)
        .single()
        .context("started_at timestamp")?;

    let insert_hmac = format!(
        r#"INSERT INTO "{schema}".hmac_keys (kid, key_b64, disabled_at) VALUES ($1, $2, NULL)"#,
        schema = schema_name
    );
    sqlx::query(&insert_hmac)
        .bind("agg-test")
        .bind(&hmac_key_b64)
        .execute(&pool)
        .await
        .context("seed hmac_keys")?;

    let insert_provider = format!(
        r#"INSERT INTO "{schema}".providers (id, registry_provider_id, payout_address) VALUES ($1, NULL, $2)"#,
        schema = schema_name
    );
    sqlx::query(&insert_provider)
        .bind(provider_row_id)
        .bind(format!("{:#x}", wallet_addr))
        .execute(&pool)
        .await
        .context("seed providers")?;

    let insert_lease = format!(
        r#"INSERT INTO "{schema}".llm_leases (provider_id, hedge_group, job_id, is_winner, winner_at, ended_at, leased_at)
           VALUES ($1, NULL, $2, TRUE, $3, $3, $3)"#,
        schema = schema_name
    );
    sqlx::query(&insert_lease)
        .bind(provider_row_id)
        .bind(request_id)
        .bind(ended_at)
        .execute(&pool)
        .await
        .context("seed llm_leases")?;

    let insert_receipt = format!(
        r#"
        INSERT INTO "{schema}".usage_receipts (
            id, project_id, model_id, provider_id, registry_provider_id, payout_address, hedge_group, request_id,
            ended_at, latency_ms, status_code, started_at, prompt_tokens, output_tokens, price_usd, eip712_kid,
            eip712_sig, eip712_signer, body_keccak256, body_sha256, sig_kid, sig_mac_b64
        ) VALUES (
            $1, $2, $3, NULL, NULL, $4, NULL, $5, $6, $7, $8, $9, $10, $11, $12, NULL, NULL, NULL, NULL, $13, $14, $15
        )
        "#,
        schema = schema_name
    );
    sqlx::query(&insert_receipt)
        .bind(Uuid::new_v4())
        .bind(Uuid::new_v4())
        .bind("test-model")
        .bind(format!("{:#x}", wallet_addr))
        .bind(request_id)
        .bind(ended_at)
        .bind(250i64)
        .bind(200i32)
        .bind(started_at)
        .bind(120i32)
        .bind(80i32)
        .bind("1.23")
        .bind(&body_sha256)
        .bind("agg-test")
        .bind(mac_b64)
        .execute(&pool)
        .await
        .context("seed usage_receipts")?;

    let scoped_db_url = if database_url.contains('?') {
        format!(
            "{database_url}&options=-csearch_path%3D{schema}",
            schema = schema_name
        )
    } else {
        format!(
            "{database_url}?options=-csearch_path%3D{schema}",
            schema = schema_name
        )
    };
    let original_db_env = std::env::var("DATABASE_URL").ok();
    std::env::set_var("DATABASE_URL", &scoped_db_url);
    std::env::set_var("EPOCH_BUCKET", &bucket);
    std::env::set_var("AWS_REGION", &region);
    std::env::set_var("AWS_ACCESS_KEY_ID", &access_key);
    std::env::set_var("AWS_SECRET_ACCESS_KEY", &secret_key);

    let base_url_override = std::env::var("S3_TEST_BASE_URL").ok();
    let remote_prefix = format!("e2e/{}/epoch", Uuid::new_v4().simple());
    let artifacts_dir = tempdir().context("create temp dir")?;
    let out_dir = artifacts_dir.path().to_string_lossy().into_owned();

    let args = Args {
        epoch: None,
        epoch_week: None,
        start: Some(started_at.timestamp()),
        end: Some(started_at.timestamp() + 604_800),
        rho: None,
        payout_share: None,
        out: out_dir,
        with_proofs: true,
        quarantine: false,
        signer_registry: None,
        no_db: false,
        publish: true,
        submit: true,
        publish_s3_bucket: Some(bucket.clone()),
        publish_s3_region: Some(region.clone()),
        publish_s3_base_url: base_url_override,
        publish_s3_prefix: None,
        publish_remote_prefix: Some(remote_prefix.clone()),
        rpc_url: Some(rpc_url.clone()),
        chain_id: Some(chain_id),
        merkle_payouts: Some(format!("{:#x}", contract_addr)),
        submitter_key: Some(submitter_key.clone()),
    };

    let result = run_epoch(&args).await.context("run aggregator pipeline")?;
    let publish = result.publish.as_ref().context("publish result present")?;

    let expected_manifest = format!(
        "{}/manifest.json",
        publish.remote_base.trim_end_matches('/')
    );
    assert_eq!(
        publish.manifest_uri, expected_manifest,
        "manifest uri canonicalized"
    );

    let remote_prefix_trimmed = remote_prefix.trim_matches('/');
    let mut expected_keys = vec![
        format!("{remote_prefix_trimmed}/manifest.json"),
        format!("{remote_prefix_trimmed}/summary.json"),
        format!("{remote_prefix_trimmed}/root.txt"),
        format!("{remote_prefix_trimmed}/leaves.csv"),
    ];
    if let Some(first_leaf) = result.build.leaves_with_hash.first() {
        expected_keys.push(format!(
            "{remote_prefix_trimmed}/proofs/{}.json",
            first_leaf.provider
        ));
    }

    let sdk_cfg = aws_config::defaults(BehaviorVersion::latest())
        .region(Region::new(region.clone()))
        .load()
        .await;
    let s3_client = S3Client::new(&sdk_cfg);

    for key in &expected_keys {
        s3_client
            .head_object()
            .bucket(&bucket)
            .key(key)
            .send()
            .await
            .with_context(|| format!("head s3://{}/{}", bucket, key))?;
    }

    let on_chain = contract
        .epochs(result.build.epoch)
        .call()
        .await
        .context("fetch epoch state")?;
    assert_eq!(on_chain.0, result.build.root, "on-chain root matches");
    assert_eq!(
        on_chain.1, publish.manifest_uri,
        "on-chain manifest matches"
    );

    for key in &expected_keys {
        let _ = s3_client
            .delete_object()
            .bucket(&bucket)
            .key(key)
            .send()
            .await;
    }

    let drop_schema = format!("DROP SCHEMA IF EXISTS \"{}\" CASCADE", schema_name);
    let _ = sqlx::query(&drop_schema).execute(&pool).await;

    if let Some(original) = original_db_env {
        std::env::set_var("DATABASE_URL", original);
    } else {
        std::env::remove_var("DATABASE_URL");
    }

    Ok(())
}

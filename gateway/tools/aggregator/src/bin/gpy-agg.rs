use aggregator::{build_epoch, parse_config, read_receipts_from_glob, BuildParams};
use aggregator::{storage, signing};
use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use ethers_core::types::{Address, U256};
use sha2::Digest as _;
use std::path::{Path, PathBuf};
use std::io::Write as _;

#[derive(Parser, Debug)]
#[command(version, about = "GPY Aggregator — build, publish, submit weekly Merkle roots")] 
struct Cli {
    /// Path to config TOML
    #[arg(long, default_value = "ops/aggregator/aggregator.toml")]
    config: String,

    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand, Debug)]
enum Cmd {
    Build { #[arg(long)] epoch: String, #[arg(long)] from: String, #[arg(long)] to: String, #[arg(long)] dry_run: bool },
    Publish { #[arg(long)] epoch: String },
    Submit { #[arg(long)] epoch: String },
    RunWeekly { #[arg(long)] epoch: String, #[arg(long)] from: String, #[arg(long)] to: String },
}

fn artifacts_dir(epoch: &str) -> PathBuf { Path::new("artifacts/epochs").join(epoch) }

fn write_file(path: &Path, data: &str) -> Result<()> {
    if let Some(p) = path.parent() { std::fs::create_dir_all(p)?; }
    std::fs::write(path, data).with_context(|| format!("write {}", path.display()))
}

fn sha256_file(path: &Path) -> Result<String> {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    let mut f = std::fs::File::open(path)?;
    std::io::copy(&mut f, &mut hasher)?;
    let h = hasher.finalize();
    Ok(format!("0x{}", hex::encode(h)))
}

fn write_artifacts(br: &aggregator::BuildResult, base_dir: &Path) -> Result<()> {
    std::fs::create_dir_all(base_dir)?;
    // root.txt
    write_file(&base_dir.join("root.txt"), &format!("0x{}\n", hex::encode(br.root.0)))?;

    // leaves.csv
    let mut csv = String::from("account,amount_wei,leaf_hash\n");
    for (addr, amt, leaf) in &br.leaves {
        csv.push_str(&format!("0x{:x},{} ,0x{}\n", addr, amt, hex::encode(leaf)));
    }
    write_file(&base_dir.join("leaves.csv"), &csv)?;

    // proofs/<account>.json
    let proofs_dir = base_dir.join("proofs");
    std::fs::create_dir_all(&proofs_dir)?;
    for (addr, amt, leaf) in &br.leaves {
        let pr = br.proofs.get(addr).cloned().unwrap_or_default();
        let obj = serde_json::json!({
            "amount": amt.to_string(),
            "proof": pr.into_iter().map(|h| format!("0x{}", hex::encode(h))).collect::<Vec<_>>()
        });
        let p = proofs_dir.join(format!("0x{:x}.json", addr));
        write_file(&p, &serde_json::to_string_pretty(&obj)?)?;
    }

    // quarantine.json
    if !br.quarantine.is_empty() {
        let qpath = base_dir.join("quarantine.json");
        write_file(&qpath, &serde_json::to_string_pretty(&br.quarantine)?)?;
    }

    // manifest.json
    let mpath = base_dir.join("manifest.json");
    write_file(&mpath, &serde_json::to_string_pretty(&br.manifest)?)?;

    // summary.json (sha256 of artifacts + signature)
    let mut sha = std::collections::BTreeMap::new();
    for rel in ["root.txt", "leaves.csv", "manifest.json"] {
        let p = base_dir.join(rel);
        if p.exists() { sha.insert(rel.to_string(), sha256_file(&p)?); }
    }
    let sum = serde_json::json!({
        "epochId": br.epoch_id,
        "merkleRoot": format!("0x{}", hex::encode(br.root.0)),
        "submitter": "",
        "sha256": sha,
        "signature": "",
    });
    write_file(&base_dir.join("summary.json"), &serde_json::to_string_pretty(&sum)?)?;

    // run.log
    let mut logf = std::fs::File::create(base_dir.join("run.log"))?;
    writeln!(logf, "epoch {} build at {}", br.epoch_id, chrono::Utc::now().to_rfc3339())?;

    // reproduce.sh
    let mut rep = std::fs::File::create(base_dir.join("reproduce.sh"))?;
    let git_hash = std::process::Command::new("git").args(["rev-parse", "HEAD"]).output().ok().and_then(|o| String::from_utf8(o.stdout).ok()).unwrap_or_default();
    writeln!(rep, "#!/usr/bin/env bash\n# git {}", git_hash.trim())?;
    writeln!(rep, "gpy-agg build --epoch {} --from {} --to {}", br.epoch_id, br.manifest.from, br.manifest.to)?;

    Ok(())
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let args = Cli::parse();
    let cfg_path = Path::new(&args.config);
    let cfg = parse_config(cfg_path).with_context(|| format!("load config {}", cfg_path.display()))?;

    match args.cmd {
        Cmd::Build { epoch, from, to, dry_run: _ } => {
            let receipts = read_receipts_from_glob(&cfg.inputs.receipts_glob)?;
            let from_dt = chrono::DateTime::parse_from_rfc3339(&from)?.with_timezone(&chrono::Utc);
            let to_dt = chrono::DateTime::parse_from_rfc3339(&to)?.with_timezone(&chrono::Utc);
            let min = cfg.policy.min_payout_wei.as_deref().unwrap_or("0");
            let min_u = if let Ok(v) = U256::from_dec_str(min) { v } else { U256::zero() };
            let max_z = cfg.policy.max_zscore;
            let br = build_epoch(BuildParams { epoch_id: &epoch, from: from_dt, to: to_dt, receipts, min_payout_wei: min_u, max_zscore: max_z })?;
            let base = artifacts_dir(&epoch);
            write_artifacts(&br, &base)?;
            println!("built epoch {} root=0x{} accounts={}", epoch, hex::encode(br.root.0), br.leaves.len());
        }
        Cmd::Publish { epoch } => {
            let base = artifacts_dir(&epoch);
            let proofs_base_prefix = format!("artifacts/epochs/{}/", epoch);
            let publisher = match cfg.storage {
                aggregator::StorageCfg::S3 { ref bucket, ref region, ref base_url, ref prefix } => {
                    storage::Publisher::new(storage::StorageKind::S3 { bucket: bucket.clone(), region: region.clone(), base_url: base_url.clone(), prefix: prefix.clone() })
                }
                aggregator::StorageCfg::IPFS { ref api, ref gateway, ref prefix } => {
                    storage::Publisher::new(storage::StorageKind::IPFS { api: api.clone(), gateway: gateway.clone(), prefix: prefix.clone() })
                }
                _ => storage::Publisher::new(storage::StorageKind::Local),
            };
            let remote = publisher.publish_dir(&base, &format!("epochs/{}", epoch)).await?;
            // Update manifest with canonical proofsBaseURI
            let man_path = base.join("manifest.json");
            let mut manifest: aggregator::Manifest = serde_json::from_slice(&std::fs::read(&man_path)?)?;
            let proofs_base = format!("{}/proofs", remote.trim_end_matches('/'));
            manifest.proofsBaseURI = proofs_base.clone();
            storage::write_json_pretty(&man_path, &manifest)?;
            println!("published to {}", remote);
        }
        Cmd::Submit { epoch } => {
            let base = artifacts_dir(&epoch);
            let man: aggregator::Manifest = serde_json::from_slice(&std::fs::read(base.join("manifest.json"))?)?;
            let root_hex = std::fs::read_to_string(base.join("root.txt"))?;
            let root_str = root_hex.trim();
            let mut root32 = [0u8; 32];
            hex::decode_to_slice(root_str.trim_start_matches("0x"), &mut root32)?;
            let pk = cfg.wallet.submitter_key.or_else(|| std::env::var("ETH_PRIVATE_KEY").ok()).context("missing submitter key")?;
            let (client, addr) = aggregator::chain::client_with_wallet(&cfg.chain.rpc_url, cfg.chain.chain_id, &pk)?;
            let contract_addr: Address = cfg.contracts.merkle_payouts_addr.parse()?;
            let c = aggregator::chain::contract(client.clone(), contract_addr);

            // Sign summary.json
            let sum_path = base.join("summary.json");
            let mut sum: serde_json::Value = serde_json::from_slice(&std::fs::read(&sum_path)?)?;
            let submitter = format!("0x{:x}", addr);
            if let Some(obj) = sum.as_object_mut() {
                obj.insert("submitter".to_string(), serde_json::Value::String(submitter.clone()));
                let man_bytes = std::fs::read(base.join("manifest.json"))?;
                let sig = signing::personal_sign(&signing::wallet_from_hex_sk(&pk, cfg.chain.chain_id)?, &sha2::Sha256::digest(&man_bytes))?;
                obj.insert("signature".to_string(), serde_json::Value::String(format!("0x{}", hex::encode(sig))));
            }
            storage::write_json_pretty(&sum_path, &sum)?;

            // Pre-check balance
            let token_addr = aggregator::chain::get_token_address(&c).await?;
            let bal = aggregator::chain::erc20_balance_of(client.clone(), token_addr, contract_addr).await?;
            let net = aggregator::parse_u256_dec(&man.totalsWei.net).unwrap_or(U256::zero());
            if bal < net {
                eprintln!("warning: contract balance {} < net_wei {}", bal, net);
            }

            // Submit tx
            let base_uri = man.proofsBaseURI.trim_end_matches('/').trim_end_matches("proofs").trim_end_matches('/');
            let manifest_uri = format!("{}/manifest.json", base_uri);
            let tx_hash = aggregator::chain::submit_root(&c, epoch.parse::<u64>()?, root32, &manifest_uri).await?;
            println!("submitRoot sent tx 0x{}", hex::encode(tx_hash.0));

            // Verify on-chain
            let got = aggregator::chain::get_epoch(&c, epoch.parse::<u64>()?).await?;
            if got.0 != root32 { anyhow::bail!("on-chain root mismatch") }
            if got.1 != manifest_uri { anyhow::bail!("on-chain manifest uri mismatch") }
            println!("verified epoch {} on-chain.", epoch);
        }
        Cmd::RunWeekly { epoch, from, to } => {
            // build → publish → submit
            let receipts = read_receipts_from_glob(&cfg.inputs.receipts_glob)?;
            let from_dt = chrono::DateTime::parse_from_rfc3339(&from)?.with_timezone(&chrono::Utc);
            let to_dt = chrono::DateTime::parse_from_rfc3339(&to)?.with_timezone(&chrono::Utc);
            let min = cfg.policy.min_payout_wei.as_deref().unwrap_or("0");
            let min_u = if let Ok(v) = U256::from_dec_str(min) { v } else { U256::zero() };
            let max_z = cfg.policy.max_zscore;
            let br = build_epoch(BuildParams { epoch_id: &epoch, from: from_dt, to: to_dt, receipts, min_payout_wei: min_u, max_zscore: max_z })?;
            let base = artifacts_dir(&epoch);
            write_artifacts(&br, &base)?;

            // publish
            let publisher = match cfg.storage {
                aggregator::StorageCfg::S3 { ref bucket, ref region, ref base_url, ref prefix } => {
                    storage::Publisher::new(storage::StorageKind::S3 { bucket: bucket.clone(), region: region.clone(), base_url: base_url.clone(), prefix: prefix.clone() })
                }
                aggregator::StorageCfg::IPFS { ref api, ref gateway, ref prefix } => {
                    storage::Publisher::new(storage::StorageKind::IPFS { api: api.clone(), gateway: gateway.clone(), prefix: prefix.clone() })
                }
                _ => storage::Publisher::new(storage::StorageKind::Local),
            };
            let remote = publisher.publish_dir(&base, &format!("epochs/{}", epoch)).await?;
            let man_path = base.join("manifest.json");
            let mut manifest: aggregator::Manifest = serde_json::from_slice(&std::fs::read(&man_path)?)?;
            manifest.proofsBaseURI = format!("{}/proofs", remote.trim_end_matches('/'));
            storage::write_json_pretty(&man_path, &manifest)?;

            // pre-check balance
            let pk = cfg.wallet.submitter_key.or_else(|| std::env::var("ETH_PRIVATE_KEY").ok()).context("missing submitter key")?;
            let (client, addr) = aggregator::chain::client_with_wallet(&cfg.chain.rpc_url, cfg.chain.chain_id, &pk)?;
            let contract_addr: Address = cfg.contracts.merkle_payouts_addr.parse()?;
            let c = aggregator::chain::contract(client.clone(), contract_addr);
            let token_addr = aggregator::chain::get_token_address(&c).await?;
            let bal = aggregator::chain::erc20_balance_of(client.clone(), token_addr, contract_addr).await?;
            let net = aggregator::parse_u256_dec(&manifest.totalsWei.net).unwrap_or(U256::zero());
            if bal < net { eprintln!("warning: contract balance {} < net_wei {}", bal, net); }

            // sign summary
            let sum_path = base.join("summary.json");
            let mut sum: serde_json::Value = serde_json::from_slice(&std::fs::read(&sum_path)?)?;
            let submitter = format!("0x{:x}", addr);
            if let Some(obj) = sum.as_object_mut() {
                obj.insert("submitter".to_string(), serde_json::Value::String(submitter.clone()));
                let man_bytes = std::fs::read(base.join("manifest.json"))?;
                let sig = signing::personal_sign(&signing::wallet_from_hex_sk(&pk, cfg.chain.chain_id)?, &sha2::Sha256::digest(&man_bytes))?;
                obj.insert("signature".to_string(), serde_json::Value::String(format!("0x{}", hex::encode(sig))));
            }
            storage::write_json_pretty(&sum_path, &sum)?;

            // root
            let root_hex = std::fs::read_to_string(base.join("root.txt"))?;
            let mut root32 = [0u8; 32];
            hex::decode_to_slice(root_hex.trim().trim_start_matches("0x"), &mut root32)?;

            let base_uri = manifest.proofsBaseURI.trim_end_matches('/').trim_end_matches("proofs").trim_end_matches('/');
            let manifest_uri = format!("{}/manifest.json", base_uri);
            let tx_hash = aggregator::chain::submit_root(&c, epoch.parse::<u64>()?, root32, &manifest_uri).await?;
            println!("submitted epoch {} tx=0x{}", epoch, hex::encode(tx_hash.0));
            let got = aggregator::chain::get_epoch(&c, epoch.parse::<u64>()?).await?;
            if got.0 != root32 { anyhow::bail!("on-chain root mismatch") }
            if got.1 != manifest_uri { anyhow::bail!("on-chain manifest uri mismatch") }
            println!("verified on-chain epoch {}", epoch);
        }
    }

    Ok(())
}

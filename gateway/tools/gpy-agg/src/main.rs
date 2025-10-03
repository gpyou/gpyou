use aggregator_core as core;
use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use ethers_core::types::{Address, U256};
use sha2::Digest as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};

#[derive(Parser, Debug)]
#[command(
    version,
    about = "GPY Aggregator — build, publish, submit weekly Merkle roots"
)]
struct Cli {
    #[arg(long, default_value = "ops/aggregator/aggregator.toml")]
    config: String,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand, Debug)]
enum Cmd {
    Build {
        #[arg(long)]
        epoch: String,
        #[arg(long)]
        from: String,
        #[arg(long)]
        to: String,
        #[arg(long)]
        dry_run: bool,
    },
    Publish {
        #[arg(long)]
        epoch: String,
    },
    Submit {
        #[arg(long)]
        epoch: String,
        #[arg(long = "submitter-key")]
        submitter_key: Option<String>,
    },
    RunWeekly {
        #[arg(long)]
        epoch: String,
        #[arg(long)]
        from: String,
        #[arg(long)]
        to: String,
        #[arg(long)]
        submit: bool,
        #[arg(long = "submitter-key")]
        submitter_key: Option<String>,
    },
}

fn artifacts_dir(epoch: &str) -> PathBuf {
    Path::new("artifacts/epochs").join(epoch)
}
fn write_file(path: &Path, data: &str) -> Result<()> {
    if let Some(p) = path.parent() {
        std::fs::create_dir_all(p)?;
    }
    std::fs::write(path, data).with_context(|| format!("write {}", path.display()))
}
fn sha256_file(path: &Path) -> Result<String> {
    let mut h = sha2::Sha256::new();
    let mut f = std::fs::File::open(path)?;
    std::io::copy(&mut f, &mut h)?;
    Ok(format!("0x{}", hex::encode(h.finalize())))
}

fn derive_submitter_addr(sk_hex: &str, chain_id: u64) -> Result<Address> {
    let wallet = core::signing::wallet_from_hex_sk(sk_hex, chain_id)?;
    Ok(core::signing::address_of(&wallet))
}

fn update_summary_with_submitter(
    base_dir: &Path,
    sk_hex: &str,
    chain_id: u64,
    submitter: Address,
) -> Result<()> {
    let sum_path = base_dir.join("summary.json");
    let mut sum: serde_json::Value = serde_json::from_slice(&std::fs::read(&sum_path)?)?;
    if let Some(obj) = sum.as_object_mut() {
        obj.insert(
            "submitter".to_string(),
            serde_json::Value::String(format!("0x{:x}", submitter)),
        );
        let man_bytes = std::fs::read(base_dir.join("manifest.json"))?;
        let wallet = core::signing::wallet_from_hex_sk(sk_hex, chain_id)?;
        let sig = core::signing::personal_sign(&wallet, &sha2::Sha256::digest(&man_bytes))?;
        obj.insert(
            "signature".to_string(),
            serde_json::Value::String(format!("0x{}", hex::encode(sig))),
        );
    }
    core::storage::write_json_pretty(&sum_path, &sum)?;
    Ok(())
}

fn write_artifacts(br: &core::BuildResult, base_dir: &Path) -> Result<()> {
    std::fs::create_dir_all(base_dir)?;
    // root.txt
    write_file(
        &base_dir.join("root.txt"),
        &format!("0x{}\n", hex::encode(br.root.0)),
    )?;
    // leaves.csv
    let mut csv = String::from("account,amount_wei,leaf_hash\n");
    for (addr, amt, leaf) in &br.leaves {
        csv.push_str(&format!("0x{:x},{} ,0x{}\n", addr, amt, hex::encode(leaf)));
    }
    write_file(&base_dir.join("leaves.csv"), &csv)?;
    // proofs
    let proofs_dir = base_dir.join("proofs");
    std::fs::create_dir_all(&proofs_dir)?;
    for (addr, amt, _leaf) in &br.leaves {
        let pr = br.proofs.get(addr).cloned().unwrap_or_default();
        let obj = serde_json::json!({"amount": amt.to_string(), "proof": pr.into_iter().map(|h| format!("0x{}", hex::encode(h))).collect::<Vec<_>>()});
        write_file(
            &proofs_dir.join(format!("0x{:x}.json", addr)),
            &serde_json::to_string_pretty(&obj)?,
        )?;
    }
    // quarantine
    if !br.quarantine.is_empty() {
        write_file(
            &base_dir.join("quarantine.json"),
            &serde_json::to_string_pretty(&br.quarantine)?,
        )?;
    }
    // manifest.json
    write_file(
        &base_dir.join("manifest.json"),
        &serde_json::to_string_pretty(&br.manifest)?,
    )?;
    // summary.json
    let mut sha = std::collections::BTreeMap::new();
    for rel in ["root.txt", "leaves.csv", "manifest.json"] {
        let p = base_dir.join(rel);
        if p.exists() {
            sha.insert(rel.to_string(), sha256_file(&p)?);
        }
    }
    let sum = serde_json::json!({ "epochId": br.epoch_id, "merkleRoot": format!("0x{}", hex::encode(br.root.0)), "submitter": "", "sha256": sha, "signature": "" });
    write_file(
        &base_dir.join("summary.json"),
        &serde_json::to_string_pretty(&sum)?,
    )?;
    // run.log and reproduce.sh
    let mut logf = std::fs::File::create(base_dir.join("run.log"))?;
    writeln!(
        logf,
        "epoch {} build at {}",
        br.epoch_id,
        chrono::Utc::now().to_rfc3339()
    )?;
    let mut rep = std::fs::File::create(base_dir.join("reproduce.sh"))?;
    let git_hash = std::process::Command::new("git")
        .args(["rev-parse", "HEAD"])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .unwrap_or_default();
    writeln!(
        rep,
        "#!/usr/bin/env bash\n# git {}\ngpy-agg build --epoch {} --from {} --to {}",
        git_hash.trim(),
        br.epoch_id,
        br.manifest.from,
        br.manifest.to
    )?;
    Ok(())
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let args = Cli::parse();
    let cfg_path = Path::new(&args.config);
    let cfg = core::parse_config(cfg_path)
        .with_context(|| format!("load config {}", cfg_path.display()))?;

    match args.cmd {
        Cmd::Build {
            epoch,
            from,
            to,
            dry_run: _,
        } => {
            let receipts = core::read_receipts_from_glob(&cfg.inputs.receipts_glob)?;
            let from_dt = chrono::DateTime::parse_from_rfc3339(&from)?.with_timezone(&chrono::Utc);
            let to_dt = chrono::DateTime::parse_from_rfc3339(&to)?.with_timezone(&chrono::Utc);
            let min = cfg.policy.min_payout_wei.as_deref().unwrap_or("0");
            let min_u = if let Ok(v) = U256::from_dec_str(min) {
                v
            } else {
                U256::zero()
            };
            let max_z = cfg.policy.max_zscore;
            let br = core::build_epoch(core::BuildParams {
                epoch_id: &epoch,
                from: from_dt,
                to: to_dt,
                receipts,
                min_payout_wei: min_u,
                max_zscore: max_z,
            })?;
            let base = artifacts_dir(&epoch);
            write_artifacts(&br, &base)?;
            println!(
                "built epoch {} root=0x{} accounts={}",
                epoch,
                hex::encode(br.root.0),
                br.leaves.len()
            );
        }
        Cmd::Publish { epoch } => {
            let base = artifacts_dir(&epoch);
            let publisher = match cfg.storage {
                core::StorageCfg::S3 {
                    ref bucket,
                    ref region,
                    ref base_url,
                    ref prefix,
                } => core::storage::Publisher::new(core::storage::StorageKind::S3 {
                    bucket: bucket.clone(),
                    region: region.clone(),
                    base_url: base_url.clone(),
                    prefix: prefix.clone(),
                }),
                core::StorageCfg::IPFS {
                    ref api,
                    ref gateway,
                    ref prefix,
                } => core::storage::Publisher::new(core::storage::StorageKind::IPFS {
                    api: api.clone(),
                    gateway: gateway.clone(),
                    prefix: prefix.clone(),
                }),
                _ => core::storage::Publisher::new(core::storage::StorageKind::Local),
            };
            let remote_prefix = format!("epochs/{}", epoch);
            let remote = publisher.remote_base(&base, &remote_prefix)?;
            let man_path = base.join("manifest.json");
            let mut manifest: core::Manifest = serde_json::from_slice(&std::fs::read(&man_path)?)?;
            manifest.proofs_base_uri = format!("{}/proofs", remote.trim_end_matches('/'));
            core::storage::write_json_pretty(&man_path, &manifest)?;
            let published = publisher.publish_dir(&base, &remote_prefix).await?;
            if published != remote {
                anyhow::bail!("publish_dir remote base mismatch")
            }
            println!("published to {}", published);
        }
        Cmd::Submit {
            epoch,
            submitter_key,
        } => {
            let base = artifacts_dir(&epoch);
            let man: core::Manifest =
                serde_json::from_slice(&std::fs::read(base.join("manifest.json"))?)?;
            let root_hex = std::fs::read_to_string(base.join("root.txt"))?;
            let mut root32 = [0u8; 32];
            hex::decode_to_slice(root_hex.trim().trim_start_matches("0x"), &mut root32)?;
            let pk = submitter_key
                .or_else(|| cfg.wallet.submitter_key.clone())
                .or_else(|| std::env::var("ETH_PRIVATE_KEY").ok())
                .context("missing submitter key")?;
            let (client, addr) =
                core::chain::client_with_wallet(&cfg.chain.rpc_url, cfg.chain.chain_id, &pk)?;
            println!("submitter: from=0x{:x}", addr);
            let contract_addr: Address = cfg.contracts.merkle_payouts_addr.parse()?;
            let c = core::chain::contract(client.clone(), contract_addr);

            update_summary_with_submitter(&base, &pk, cfg.chain.chain_id, addr)?;

            // pre-check token balance
            let token_addr = core::chain::get_token_address(&c).await?;
            let bal =
                core::chain::erc20_balance_of(client.clone(), token_addr, contract_addr).await?;
            let net = core::parse_u256_dec(&man.totals_wei.net).unwrap_or(U256::zero());
            if bal < net {
                eprintln!("warning: contract balance {} < net_wei {}", bal, net);
            }

            // submit
            let base_uri = man
                .proofs_base_uri
                .trim_end_matches('/')
                .trim_end_matches("proofs")
                .trim_end_matches('/');
            let manifest_uri = format!("{}/manifest.json", base_uri);
            let tx_hash =
                core::chain::submit_root(&c, epoch.parse::<u64>()?, root32, &manifest_uri, addr)
                    .await?;
            println!("submitRoot sent tx 0x{}", hex::encode(tx_hash.0));
            let got = core::chain::get_epoch(&c, epoch.parse::<u64>()?).await?;
            if got.0 != root32 {
                anyhow::bail!("on-chain root mismatch")
            }
            if got.1 != manifest_uri {
                anyhow::bail!("on-chain manifest uri mismatch")
            }
            println!("verified epoch {} on-chain.", epoch);
        }
        Cmd::RunWeekly {
            epoch,
            from,
            to,
            submit,
            submitter_key,
        } => {
            let submitter_key = submitter_key
                .or_else(|| cfg.wallet.submitter_key.clone())
                .or_else(|| std::env::var("ETH_PRIVATE_KEY").ok());
            let submitter_addr = if let Some(pk) = submitter_key.as_deref() {
                let addr = derive_submitter_addr(pk, cfg.chain.chain_id)?;
                println!("submitter: from=0x{:x}", addr);
                Some(addr)
            } else {
                println!("submitter: from=(not configured)");
                None
            };
            if submit && submitter_key.is_none() {
                anyhow::bail!(
                    "--submit requires --submitter-key or wallet.submitter_key or ETH_PRIVATE_KEY"
                );
            }

            // build
            let receipts = core::read_receipts_from_glob(&cfg.inputs.receipts_glob)?;
            let from_dt = chrono::DateTime::parse_from_rfc3339(&from)?.with_timezone(&chrono::Utc);
            let to_dt = chrono::DateTime::parse_from_rfc3339(&to)?.with_timezone(&chrono::Utc);
            let min = cfg.policy.min_payout_wei.as_deref().unwrap_or("0");
            let min_u = if let Ok(v) = U256::from_dec_str(min) {
                v
            } else {
                U256::zero()
            };
            let max_z = cfg.policy.max_zscore;
            let br = core::build_epoch(core::BuildParams {
                epoch_id: &epoch,
                from: from_dt,
                to: to_dt,
                receipts,
                min_payout_wei: min_u,
                max_zscore: max_z,
            })?;
            let base = artifacts_dir(&epoch);
            write_artifacts(&br, &base)?;

            // publish
            let publisher = match cfg.storage {
                core::StorageCfg::S3 {
                    ref bucket,
                    ref region,
                    ref base_url,
                    ref prefix,
                } => core::storage::Publisher::new(core::storage::StorageKind::S3 {
                    bucket: bucket.clone(),
                    region: region.clone(),
                    base_url: base_url.clone(),
                    prefix: prefix.clone(),
                }),
                core::StorageCfg::IPFS {
                    ref api,
                    ref gateway,
                    ref prefix,
                } => core::storage::Publisher::new(core::storage::StorageKind::IPFS {
                    api: api.clone(),
                    gateway: gateway.clone(),
                    prefix: prefix.clone(),
                }),
                _ => core::storage::Publisher::new(core::storage::StorageKind::Local),
            };
            let remote_prefix = format!("epochs/{}", epoch);
            let remote = publisher.remote_base(&base, &remote_prefix)?;
            let man_path = base.join("manifest.json");
            let mut manifest: core::Manifest = serde_json::from_slice(&std::fs::read(&man_path)?)?;
            manifest.proofs_base_uri = format!("{}/proofs", remote.trim_end_matches('/'));
            core::storage::write_json_pretty(&man_path, &manifest)?;
            let published = publisher.publish_dir(&base, &remote_prefix).await?;
            if published != remote {
                anyhow::bail!("publish_dir remote base mismatch")
            }

            if submit {
                let pk = submitter_key.expect("checked above");
                let (client, addr) =
                    core::chain::client_with_wallet(&cfg.chain.rpc_url, cfg.chain.chain_id, &pk)?;
                if let Some(expected) = submitter_addr {
                    if addr != expected {
                        anyhow::bail!("derived submitter address mismatch");
                    }
                }
                let contract_addr: Address = cfg.contracts.merkle_payouts_addr.parse()?;
                let c = core::chain::contract(client.clone(), contract_addr);
                update_summary_with_submitter(&base, &pk, cfg.chain.chain_id, addr)?;
                // pre-check
                let token_addr = core::chain::get_token_address(&c).await?;
                let bal = core::chain::erc20_balance_of(client.clone(), token_addr, contract_addr)
                    .await?;
                let net = core::parse_u256_dec(&manifest.totals_wei.net).unwrap_or(U256::zero());
                if bal < net {
                    eprintln!("warning: contract balance {} < net_wei {}", bal, net);
                }

                let root_hex = std::fs::read_to_string(base.join("root.txt"))?;
                let mut root32 = [0u8; 32];
                hex::decode_to_slice(root_hex.trim().trim_start_matches("0x"), &mut root32)?;
                let base_uri = manifest
                    .proofs_base_uri
                    .trim_end_matches('/')
                    .trim_end_matches("proofs")
                    .trim_end_matches('/');
                let manifest_uri = format!("{}/manifest.json", base_uri);
                let tx_hash = core::chain::submit_root(
                    &c,
                    epoch.parse::<u64>()?,
                    root32,
                    &manifest_uri,
                    addr,
                )
                .await?;
                println!("submitted epoch {} tx=0x{}", epoch, hex::encode(tx_hash.0));
                let got = core::chain::get_epoch(&c, epoch.parse::<u64>()?).await?;
                if got.0 != root32 {
                    anyhow::bail!("on-chain root mismatch")
                }
                if got.1 != manifest_uri {
                    anyhow::bail!("on-chain manifest uri mismatch")
                }
                println!("verified on-chain epoch {}", epoch);
            } else {
                println!("skipping on-chain submit (--submit not set)");
            }
        }
    }
    Ok(())
}

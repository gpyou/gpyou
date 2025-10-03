#![doc = include_str!("../README.md")]

pub mod db;
pub mod io;
pub mod merkle;
pub mod providers;
pub mod qos;
pub mod rebates;
pub mod verify;

use aggregator_core::{
    chain,
    storage::{write_json_pretty, Publisher, StorageKind},
    Manifest, ManifestCounts, ManifestTotals, SummaryArtifact,
};
use anyhow::{Context, Result};
use base64::Engine as _;
use clap::Parser;
use ethers_core::types::{Address, H256, U256};
use rust_decimal::{Decimal, RoundingStrategy};
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::collections::{BTreeMap, HashMap};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use thiserror::Error;
use tokio_stream::StreamExt as _;

#[derive(Parser, Debug, Clone)]
#[command(version, about = "Aggregate weekly receipts into a Merkle root")]
pub struct Args {
    #[arg(long)]
    pub epoch: Option<u64>,
    #[arg(long, value_name = "YYYY-MM-DD")]
    pub epoch_week: Option<String>,
    #[arg(long)]
    pub start: Option<i64>,
    #[arg(long)]
    pub end: Option<i64>,
    #[arg(long, value_parser = parse_decimal)]
    pub rho: Option<Decimal>,
    #[arg(long, value_parser = parse_decimal)]
    pub payout_share: Option<Decimal>,
    #[arg(long, default_value = "gateway/crates/epoch-aggregator/artifacts")]
    pub out: String,
    #[arg(long)]
    pub with_proofs: bool,
    #[arg(long)]
    pub quarantine: bool,
    #[arg(long)]
    pub signer_registry: Option<String>,
    #[arg(long)]
    pub no_db: bool,
    #[arg(long)]
    pub publish: bool,
    #[arg(long)]
    pub submit: bool,
    #[arg(long)]
    pub publish_s3_bucket: Option<String>,
    #[arg(long)]
    pub publish_s3_region: Option<String>,
    #[arg(long)]
    pub publish_s3_base_url: Option<String>,
    #[arg(long)]
    pub publish_s3_prefix: Option<String>,
    #[arg(long)]
    pub publish_remote_prefix: Option<String>,
    #[arg(long)]
    pub rpc_url: Option<String>,
    #[arg(long)]
    pub chain_id: Option<u64>,
    #[arg(long)]
    pub merkle_payouts: Option<String>,
    #[arg(long)]
    pub submitter_key: Option<String>,
}

#[derive(Clone, Debug)]
struct EpochTiming {
    epoch: u64,
    start_unix: i64,
    end_unix: i64,
    window: db::Window,
}

#[derive(Clone, Debug)]
struct ProviderAllocation {
    provider: String,
    amount_wei: U256,
}

#[derive(serde::Serialize)]
struct AggregatorProof<'a> {
    #[serde(rename = "amountWei")]
    amount_wei: String,
    #[serde(rename = "leafHash")]
    leaf_hash: &'a str,
    proof: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct BuildArtifacts {
    pub epoch: u64,
    pub(crate) timing: EpochTiming,
    pub rho: Decimal,
    pub payout_share: Decimal,
    pub total_receipts: u64,
    pub total_usd: Decimal,
    pub total_gpy: Decimal,
    pub total_gpy_wei: U256,
    pub generated_at: String,
    pub signer_kid: i32,
    pub root: [u8; 32],
    pub root_hex: String,
    pub leaves_with_hash: Vec<merkle::LeafWithHash>,
    pub(crate) allocations: Vec<ProviderAllocation>,
    pub proofs: BTreeMap<String, Vec<[u8; 32]>>,
    pub invalid: Vec<io::InvalidReceipt>,
    pub exclusions: Vec<io::EpochExclusion>,
}

#[derive(Clone, Debug)]
pub struct LocalArtifacts {
    pub epoch_dir: PathBuf,
    pub acceptance_dir: PathBuf,
    pub legacy_dir: PathBuf,
    pub manifest_path: PathBuf,
    pub summary_path: PathBuf,
    pub root_txt_path: PathBuf,
    pub leaves_csv_path: PathBuf,
}

#[derive(Clone, Debug)]
pub struct PublishResult {
    pub remote_base: String,
    pub manifest_uri: String,
}

#[derive(Clone, Debug)]
pub struct RunResult {
    pub build: BuildArtifacts,
    pub local: LocalArtifacts,
    pub publish: Option<PublishResult>,
}

pub async fn run_epoch(args: &Args) -> Result<RunResult> {
    let build = build_epoch(args).await?;
    // Compute and write customer rebates for this epoch (best-effort, requires DATABASE_URL)
    if !args.no_db {
        if let Ok(db_url) = std::env::var("DATABASE_URL") {
            if let Ok(pool) = db::connect(&db_url).await {
                let _ = rebates::compute_and_write(&pool, build.timing.epoch, &build.timing.window)
                    .await;
            }
        }
    }
    let local = write_local_artifacts(args, &build)?;

    let mut publish_result = None;
    if args.publish || args.submit {
        let publish = publish_epoch(args, &build, &local).await?;
        publish_result = Some(publish);
    }

    if args.submit {
        let publish = publish_result
            .as_ref()
            .context("--submit requires --publish (or publication in this run)")?;
        submit_epoch(args, &build, publish).await?;
    }

    Ok(RunResult {
        build,
        local,
        publish: publish_result,
    })
}

pub async fn run(args: Args) -> Result<()> {
    let result = run_epoch(&args).await?;
    let build = &result.build;
    println!(
        "epoch {}: providers={} receipts={} root={}",
        build.epoch,
        build.leaves_with_hash.len(),
        build.total_receipts,
        build.root_hex
    );

    Ok(())
}

fn parse_decimal(s: &str) -> std::result::Result<Decimal, String> {
    Decimal::from_str_exact(s).map_err(|e| format!("{e}"))
}

fn weekly_epoch(unix: i64) -> u64 {
    (unix.max(0) as u64) / 604_800
}

fn epoch_bounds(epoch: u64) -> (i64, i64) {
    let start = (epoch * 604_800) as i64;
    let end = ((epoch + 1) * 604_800) as i64;
    (start, end)
}

fn provider_hex(addr: &Address) -> String {
    format!("{:#x}", addr)
}

#[derive(Debug, Error)]
enum ProviderResolutionError {
    #[error("missing provider mapping")]
    MissingMapping,
    #[error("invalid registry_provider_id length {length} (value={value})")]
    InvalidRegistryId { length: usize, value: String },
    #[error("invalid payout_address: {0}")]
    InvalidPayoutAddress(String),
    #[error("registry lookup failed: {0}")]
    RegistryLookupFailed(String),
    #[error("registry {0} missing payout address")]
    RegistryMissing(String),
}

async fn resolve_provider_address(
    row: &db::ReceiptRow,
    registry: &providers::ProviderRegistry,
) -> std::result::Result<Address, ProviderResolutionError> {
    if let Some(addr_str) = row.payout_address.as_deref() {
        return addr_str
            .parse::<Address>()
            .map_err(|_| ProviderResolutionError::InvalidPayoutAddress(addr_str.to_string()));
    }

    let raw = row
        .registry_provider_id
        .as_ref()
        .ok_or(ProviderResolutionError::MissingMapping)?;
    if raw.len() != 32 {
        return Err(ProviderResolutionError::InvalidRegistryId {
            length: raw.len(),
            value: format!("0x{}", hex::encode(raw)),
        });
    }
    let provider_id = H256::from_slice(raw);
    match registry.resolve(provider_id).await {
        Ok(Some(addr)) if addr != Address::zero() => Ok(addr),
        Ok(Some(_)) | Ok(None) => Err(ProviderResolutionError::RegistryMissing(format!(
            "{:#x}",
            provider_id
        ))),
        Err(e) => Err(ProviderResolutionError::RegistryLookupFailed(e.to_string())),
    }
}

fn determine_epoch(args: &Args) -> Result<EpochTiming> {
    let (epoch, start_unix, end_unix) = if let (Some(s), Some(e)) = (args.start, args.end) {
        let epoch = weekly_epoch(s);
        (epoch, s, e)
    } else if let Some(date_str) = args.epoch_week.as_deref() {
        let nd = chrono::NaiveDate::parse_from_str(date_str, "%Y-%m-%d")
            .context("--epoch-week parse")?;
        let dt = chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(
            nd.and_hms_opt(0, 0, 0)
                .ok_or_else(|| anyhow::anyhow!("bad date"))?,
            chrono::Utc,
        );
        let s = dt.timestamp();
        let e = s + 604_800;
        let ep = weekly_epoch(s);
        (ep, s, e)
    } else {
        let epoch = if let Some(ep) = args.epoch {
            ep
        } else {
            let now = chrono::Utc::now().timestamp();
            let cur = weekly_epoch(now);
            cur.saturating_sub(1)
        };
        let (s, e) = epoch_bounds(epoch);
        (epoch, s, e)
    };
    let window = db::Window {
        start: chrono::DateTime::from_timestamp(start_unix, 0)
            .ok_or_else(|| anyhow::anyhow!("bad start"))?,
        end: chrono::DateTime::from_timestamp(end_unix, 0)
            .ok_or_else(|| anyhow::anyhow!("bad end"))?,
    };
    Ok(EpochTiming {
        epoch,
        start_unix,
        end_unix,
        window,
    })
}

fn load_economics(args: &Args) -> Result<(Decimal, Decimal)> {
    let rho = match args.rho.or_else(|| {
        std::env::var("RHO_USD_PER_GPY")
            .ok()
            .and_then(|v| Decimal::from_str_exact(&v).ok())
    }) {
        Some(v) => v,
        None => Decimal::new(50, 2),
    };
    let payout_share = match args.payout_share.or_else(|| {
        std::env::var("PAYOUT_SHARE")
            .ok()
            .and_then(|v| Decimal::from_str_exact(&v).ok())
    }) {
        Some(v) => v,
        None => Decimal::new(60, 2),
    };
    Ok((rho, payout_share))
}

async fn build_epoch(args: &Args) -> Result<BuildArtifacts> {
    let timing = determine_epoch(args)?;
    let (rho, payout_share) = load_economics(args)?;

    let reg_url = args
        .signer_registry
        .clone()
        .or_else(|| std::env::var("SIGNER_REGISTRY_URL").ok())
        .unwrap_or_else(|| "http://127.0.0.1:8080/.well-known/gpy-signers.json".to_string());
    let signer_reg = verify::SignerRegistry::fetch(&reg_url)
        .await
        .unwrap_or_default();

    let provider_registry = match providers::ProviderRegistry::connect_from_env().await {
        Ok(reg) => reg,
        Err(e) => {
            eprintln!("provider registry resolver unavailable: {e}");
            providers::ProviderRegistry::new()
        }
    };

    let mut per_provider: BTreeMap<String, qos::ProviderStats> = BTreeMap::new();
    let mut total_receipts: u64 = 0;
    let mut invalid: Vec<io::InvalidReceipt> = Vec::new();

    if !args.no_db {
        if let Ok(db_url) = std::env::var("DATABASE_URL") {
            match db::connect(&db_url).await {
                Ok(pool) => {
                    let mut hmac_keys: HashMap<String, Vec<u8>> = HashMap::new();
                    let rows =
                        sqlx::query("SELECT kid, key_b64 FROM hmac_keys WHERE disabled_at IS NULL")
                            .fetch_all(&pool)
                            .await
                            .unwrap_or_default();
                    for r in rows {
                        let kid: String = r.get("kid");
                        let kb64: String = r.get("key_b64");
                        if let Ok(raw) =
                            base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(kb64)
                        {
                            hmac_keys.insert(kid, raw);
                        }
                    }
                    let mut stream = db::stream_receipts(&pool, &timing.window).await?;
                    while let Some(item) = stream.next().await {
                        let r = match item {
                            Ok(v) => v,
                            Err(e) => {
                                eprintln!("db stream err: {e}");
                                break;
                            }
                        };
                        let provider_addr =
                            match resolve_provider_address(&r, &provider_registry).await {
                                Ok(addr) => addr,
                                Err(err) => {
                                    invalid.push(io::InvalidReceipt {
                                        receipt_id: r.id.to_string(),
                                        reason: format!("provider: {err}"),
                                    });
                                    continue;
                                }
                            };
                        let mut is_valid = true;
                        if let (Some(kid), Some(sig), Some(bkh)) = (
                            r.eip712_kid,
                            r.eip712_sig.as_ref(),
                            r.body_keccak256.as_ref(),
                        ) {
                            if bkh.len() == 32 {
                                let mut bh = [0u8; 32];
                                bh.copy_from_slice(&bkh);
                                let parts = verify::Eip712Parts {
                                    receipt_id: r.id,
                                    project_id: r.project_id,
                                    model_id: &r.model_id,
                                    provider: provider_addr,
                                    total_tokens: (r.prompt_tokens as i64 + r.output_tokens as i64)
                                        .max(0)
                                        as u64,
                                    started_at: r.started_at.timestamp() as u64,
                                    finished_at: r.ended_at.timestamp() as u64,
                                    body_hash: bh,
                                    kid: kid as u16,
                                };
                                if let Some(exp) = signer_reg.get(kid as u16) {
                                    match verify::verify_eip712(&parts, sig, exp) {
                                        verify::VerifyResult::Valid => {}
                                        verify::VerifyResult::Invalid(reason) => {
                                            is_valid = false;
                                            invalid.push(io::InvalidReceipt {
                                                receipt_id: r.id.to_string(),
                                                reason: format!("eip712: {reason}"),
                                            });
                                        }
                                    }
                                } else {
                                    is_valid = false;
                                    invalid.push(io::InvalidReceipt {
                                        receipt_id: r.id.to_string(),
                                        reason: format!("eip712: unknown kid {}", kid),
                                    });
                                }
                            } else {
                                is_valid = false;
                                invalid.push(io::InvalidReceipt {
                                    receipt_id: r.id.to_string(),
                                    reason: "eip712: bad body_keccak256".into(),
                                });
                            }
                        } else if let Some(key) = hmac_keys.get(&r.sig_kid) {
                            match verify::verify_hmac(&r.body_sha256, &r.sig_mac_b64, key) {
                                verify::VerifyResult::Valid => {}
                                verify::VerifyResult::Invalid(reason) => {
                                    is_valid = false;
                                    invalid.push(io::InvalidReceipt {
                                        receipt_id: r.id.to_string(),
                                        reason: format!("hmac: {reason}"),
                                    });
                                }
                            }
                        } else {
                            is_valid = false;
                            invalid.push(io::InvalidReceipt {
                                receipt_id: r.id.to_string(),
                                reason: format!("hmac: unknown kid {}", r.sig_kid),
                            });
                        }
                        if !is_valid {
                            continue;
                        }
                        total_receipts += 1;
                        let provider = provider_hex(&provider_addr);
                        let entry =
                            per_provider
                                .entry(provider)
                                .or_insert_with(|| qos::ProviderStats {
                                    ok_count: 0,
                                    err_count: 0,
                                    latencies_ms: Vec::new(),
                                    usd_total: Decimal::ZERO,
                                    tokens_total: 0,
                                    provider_uuid: None,
                                });
                        if (200..300).contains(&r.status_code) {
                            entry.ok_count += 1;
                        } else {
                            entry.err_count += 1;
                        }
                        entry.latencies_ms.push(r.latency_ms);
                        let tok = (r.prompt_tokens as i64 + r.output_tokens as i64).max(0) as u64;
                        entry.tokens_total = entry.tokens_total.saturating_add(tok);
                        if let Some(us) = r
                            .price_usd
                            .as_deref()
                            .and_then(|s| Decimal::from_str_exact(s).ok())
                        {
                            entry.usd_total += us;
                        }
                    }
                }
                Err(e) => {
                    eprintln!("db connect failed: {e}; continuing dry-run with 0 receipts");
                }
            }
        } else {
            eprintln!("DATABASE_URL not set; continuing dry-run with 0 receipts");
        }
    }

    // ---------- Provider emissions & heartbeats math ----------
    // Config: prefer DB emissions_config, fallback to env
    let (
        mut prov_pool_gpy_opt,
        mut prov_halflife_weeks_opt,
        mut prov_genesis_epoch_opt,
        mut prov_h0_opt,
        mut prov_heart_halflife_weeks_opt,
        mut prov_beta_opt,
        mut prov_theta_opt,
        mut prov_vram_baseline_gb_opt,
    ): (
        Option<Decimal>,
        Option<f64>,
        Option<u64>,
        Option<f64>,
        Option<f64>,
        Option<f64>,
        Option<f64>,
        Option<f64>,
    ) = (None, None, None, None, None, None, None, None);
    if !args.no_db {
        if let Ok(db_url) = std::env::var("DATABASE_URL") {
            if let Ok(pool) = db::connect(&db_url).await {
                if let Ok(Some(r)) = sqlx::query("SELECT prov_pool_gpy::float8, prov_halflife_weeks, prov_genesis_epoch, prov_h0, prov_heart_halflife_weeks, prov_beta, prov_theta, prov_vram_baseline_gb FROM emissions_config WHERE singleton=true").fetch_optional(&pool).await {
                    prov_pool_gpy_opt = r.try_get::<f64,_>(0).ok().and_then(|v| Decimal::try_from(v).ok());
                    prov_halflife_weeks_opt = r.try_get::<f64,_>(1).ok();
                    prov_genesis_epoch_opt = r.try_get::<i64,_>(2).ok().map(|x| x.max(0) as u64);
                    prov_h0_opt = r.try_get::<f64,_>(3).ok();
                    prov_heart_halflife_weeks_opt = r.try_get::<f64,_>(4).ok();
                    prov_beta_opt = r.try_get::<f64,_>(5).ok();
                    prov_theta_opt = r.try_get::<f64,_>(6).ok();
                    prov_vram_baseline_gb_opt = r.try_get::<f64,_>(7).ok();
                }
            }
        }
    }
    let p_pool = prov_pool_gpy_opt
        .or_else(|| {
            std::env::var("PROV_POOL_GPY")
                .ok()
                .and_then(|v| Decimal::from_str_exact(&v).ok())
        })
        .unwrap_or_else(|| Decimal::from(500_000_000u64));
    let hl_p = prov_halflife_weeks_opt
        .or_else(|| {
            std::env::var("PROV_HALFLIFE_WEEKS")
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
        })
        .unwrap_or(156.0);
    let h0 = prov_h0_opt
        .or_else(|| {
            std::env::var("PROV_H0")
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
        })
        .unwrap_or(0.40);
    let hl_h = prov_heart_halflife_weeks_opt
        .or_else(|| {
            std::env::var("PROV_HEART_HALFLIFE_WEEKS")
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
        })
        .unwrap_or(26.0);
    let beta = prov_beta_opt
        .or_else(|| {
            std::env::var("PROV_BETA")
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
        })
        .unwrap_or(2.0);
    let theta = prov_theta_opt
        .or_else(|| {
            std::env::var("PROV_THETA")
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
        })
        .unwrap_or(0.5);
    let v_baseline = prov_vram_baseline_gb_opt
        .or_else(|| {
            std::env::var("PROV_VRAM_BASELINE_GB")
                .ok()
                .and_then(|v| v.parse::<f64>().ok())
        })
        .unwrap_or(24.0);
    let genesis = prov_genesis_epoch_opt
        .or_else(|| {
            std::env::var("PROV_GENESIS_EPOCH")
                .ok()
                .and_then(|v| v.parse::<u64>().ok())
        })
        .unwrap_or(0);
    let t_weeks = (timing.epoch.saturating_sub(genesis)) as f64;
    let d_p = (2f64).ln() / hl_p.max(1.0);
    let e_prov = {
        // E_prov[t] = P_pool * (1 - e^(−d_P)) * e^(−d_P*t)
        let one_minus = Decimal::try_from(1.0 - (-d_p).exp()).unwrap_or(Decimal::ONE);
        let decay = Decimal::try_from((-(d_p * t_weeks)).exp()).unwrap_or(Decimal::ONE);
        p_pool * one_minus * decay
    };

    // Global utilization U = billable_gpu_minutes / online_gpu_minutes
    let (online_map, online_total_minutes): (BTreeMap<String, (f64, f64, f64, f64)>, f64) = if !args
        .no_db
    {
        if let Ok(db_url) = std::env::var("DATABASE_URL") {
            match db::connect(&db_url).await {
                Ok(pool) => {
                    // Online minutes & readiness/perf/VRAM from heartbeats
                    let rows = sqlx::query(
                        r#"SELECT p.id, p.registry_provider_id, p.payout_address, COUNT(h.*) AS samples,
                                   AVG(CASE WHEN h.readiness_ok THEN 1.0 ELSE 0.0 END) AS ready_rate,
                                   AVG(COALESCE(h.perf_norm,1.0)) AS perf_norm,
                                   AVG(COALESCE(h.vram_gb,0)) AS vram_gb
                            FROM providers p
                            JOIN provider_heartbeats h ON h.provider_id = p.id
                            WHERE h.ts >= $1 AND h.ts < $2
                            GROUP BY p.id, p.registry_provider_id, p.payout_address"#,
                    )
                    .bind(timing.window.start)
                    .bind(timing.window.end)
                    .fetch_all(&pool)
                    .await
                    .unwrap_or_default();
                    let mut map: BTreeMap<String, (f64, f64, f64, f64)> = BTreeMap::new();
                    let mut total_online = 0f64;
                    for r in rows {
                        let provider_hex = if let Some(payout) = r
                            .try_get::<Option<String>, _>("payout_address")
                            .ok()
                            .flatten()
                        {
                            payout
                        } else if let Some(reg) =
                            r.try_get::<Vec<u8>, _>("registry_provider_id").ok()
                        {
                            use ethers_core::types::H256;
                            let h = H256::from_slice(&reg);
                            format!("{:#x}", h)
                        } else {
                            continue;
                        };
                        let samples: i64 = r.get::<i64, _>("samples");
                        let ready_rate: f64 = r.get::<f64, _>("ready_rate");
                        let perf_norm: f64 = r.get::<f64, _>("perf_norm");
                        let vram_gb: f64 = r.get::<f64, _>("vram_gb");
                        let online_min = samples as f64; // assume ~1 per minute
                        total_online += online_min;
                        map.insert(
                            provider_hex,
                            (
                                online_min,
                                ready_rate,
                                (perf_norm * vram_gb).max(0.0),
                                vram_gb,
                            ),
                        );
                    }
                    (map, total_online)
                }
                Err(_) => (BTreeMap::new(), 0.0),
            }
        } else {
            (BTreeMap::new(), 0.0)
        }
    } else {
        (BTreeMap::new(), 0.0)
    };

    let billable_total_minutes: f64 = if !args.no_db {
        if let Ok(db_url) = std::env::var("DATABASE_URL") {
            match db::connect(&db_url).await {
                Ok(pool) => {
                    let rows = sqlx::query(
                        r#"SELECT l.provider_id, SUM(GREATEST(EXTRACT(EPOCH FROM (LEAST(COALESCE(l.ended_at,$2), $2) - GREATEST(l.leased_at, $1))) / 60.0, 0)) AS minutes
                            FROM llm_leases l
                            WHERE l.leased_at < $2 AND (l.ended_at IS NULL OR l.ended_at > $1)
                              AND l.is_winner = true
                            GROUP BY l.provider_id"#,
                    )
                    .bind(timing.window.start)
                    .bind(timing.window.end)
                    .fetch_all(&pool)
                    .await
                    .unwrap_or_default();
                    rows.into_iter().map(|r| r.get::<f64, _>("minutes")).sum()
                }
                Err(_) => 0.0,
            }
        } else {
            0.0
        }
    } else {
        0.0
    };

    let u_global = if online_total_minutes > 0.0 {
        (billable_total_minutes / online_total_minutes).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let h_share = {
        let d_h = (2f64).ln() / hl_h.max(1.0);
        let decay = (-(d_h * t_weeks)).exp();
        (h0 * decay * (1.0 - u_global).powf(beta)).clamp(0.0, 1.0)
    };
    let w_share = (1.0 - h_share).clamp(0.0, 1.0);

    // Work weights
    let mut work_weights: BTreeMap<String, f64> = BTreeMap::new();
    for (prov, stats) in &per_provider {
        let q = 1.0f64; // placeholder quality factor
        let w = (stats.tokens_total as f64) * q;
        if w > 0.0 {
            work_weights.insert(prov.clone(), w);
        }
    }
    let total_work_w: f64 = work_weights.values().sum();

    // Heartbeat weights
    let mut hb_weights: BTreeMap<String, f64> = BTreeMap::new();
    for (prov, (online_min, ready_rate, perf_times_vram, _vram_avg)) in &online_map {
        if *online_min <= 0.0 {
            continue;
        }
        let perf_cap = (perf_times_vram / v_baseline).clamp(0.0, 1.0);
        let hb_w = *online_min * (*ready_rate) * perf_cap.powf(theta);
        if hb_w > 0.0 {
            hb_weights.insert(prov.clone(), hb_w);
        }
    }
    let total_hb_w: f64 = hb_weights.values().sum();

    // Pools
    let e_work = e_prov * Decimal::try_from(w_share).unwrap_or(Decimal::ZERO);
    let e_hb = e_prov * Decimal::try_from(h_share).unwrap_or(Decimal::ZERO);

    let mut leaves_nohash: Vec<(String, merkle::LeafNoHash)> = Vec::new();
    let mut allocations: Vec<ProviderAllocation> = Vec::new();
    let mut exclusions: Vec<io::EpochExclusion> = Vec::new();
    let mut total_usd = Decimal::ZERO;
    let mut total_gpy = Decimal::ZERO;
    let mut total_gpy_wei = U256::zero();

    // Eligibility thresholds
    let readiness_min: f64 = std::env::var("READINESS_MIN_RATE")
        .ok()
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(0.95);
    let min_vram_opt: Option<f64> = std::env::var("PROV_MIN_VRAM_GB")
        .ok()
        .and_then(|v| v.parse::<f64>().ok());

    // Registered providers: payout_address -> is_registered (status=approved AND registry_provider_id present)
    let mut registered: BTreeMap<String, bool> = BTreeMap::new();
    if !args.no_db {
        if let Ok(db_url) = std::env::var("DATABASE_URL") {
            if let Ok(pool) = db::connect(&db_url).await {
                if let Ok(rows) = sqlx::query("SELECT payout_address, status, (registry_provider_id IS NOT NULL) AS has_regid FROM providers")
                    .fetch_all(&pool)
                    .await
                {
                    for r in rows {
                        let payout: Option<String> = r.try_get("payout_address").ok();
                        if let Some(pa) = payout.filter(|s| !s.is_empty()) {
                            let status: String = r.try_get::<String, _>("status").unwrap_or_else(|_| "pending".into());
                            let has_regid: bool = r.try_get::<bool, _>("has_regid").unwrap_or(false);
                            let ok = status == "approved" && has_regid;
                            registered.insert(pa, ok);
                        }
                    }
                }
            }
        }
    }

    for (provider, stats) in &per_provider {
        let mul = qos::compute_multiplier(stats);
        let usd_adj = stats.usd_total * mul;
        total_usd += usd_adj;
        // Shares
        let w_i = work_weights.get(provider).copied().unwrap_or(0.0);
        let hb_i = hb_weights.get(provider).copied().unwrap_or(0.0);
        let mut gpy_work = if total_work_w > 0.0 {
            e_work * Decimal::try_from(w_i / total_work_w).unwrap_or(Decimal::ZERO)
        } else {
            Decimal::ZERO
        };
        let mut gpy_hb = if total_hb_w > 0.0 {
            e_hb * Decimal::try_from(hb_i / total_hb_w).unwrap_or(Decimal::ZERO)
        } else {
            Decimal::ZERO
        };

        // Eligibility gates
        let mut reasons: Vec<String> = Vec::new();
        let is_registered = registered.get(provider).copied().unwrap_or(false);
        if !is_registered {
            reasons.push("unregistered".into());
        }
        if let Some((_min, ready, _pv, vram_avg)) = online_map.get(provider).copied() {
            if ready < readiness_min {
                reasons.push(format!("readiness_below_{:.2}", readiness_min));
            }
            if let Some(min_vram) = min_vram_opt {
                if vram_avg < min_vram {
                    reasons.push("vram_below_min".into());
                }
            }
        } else {
            // No heartbeat data this epoch → treat as not ready
            reasons.push(format!("readiness_below_{:.2}", readiness_min));
        }
        if reasons.iter().any(|r| r == "unregistered")
            || reasons.iter().any(|r| r.starts_with("readiness_below_"))
        {
            gpy_work = Decimal::ZERO;
            gpy_hb = Decimal::ZERO;
        } else if reasons.iter().any(|r| r == "vram_below_min") {
            // Only zero heartbeat portion if under VRAM minimum
            gpy_hb = Decimal::ZERO;
        }
        if !reasons.is_empty() {
            exclusions.push(io::EpochExclusion {
                provider: provider.clone(),
                reasons: reasons.clone(),
            });
        }
        let gpy_total = gpy_work + gpy_hb;
        let gpy_total_wei = decimal_to_wei(gpy_total)?;
        let gpy_work_wei = decimal_to_wei(gpy_work)?;
        let gpy_hb_wei = decimal_to_wei(gpy_hb)?;
        total_gpy += gpy_total;
        total_gpy_wei = total_gpy_wei.saturating_add(gpy_total_wei);
        let receipt_count = stats.ok_count + stats.err_count;
        leaves_nohash.push((
            provider.clone(),
            merkle::LeafNoHash {
                epoch: timing.epoch,
                provider: provider.clone(),
                usd_total: usd_adj,
                rho_usd_per_gpy: Decimal::ZERO,
                payout_share: Decimal::ZERO,
                gpy: gpy_total_wei,
                gpy_work: gpy_work_wei,
                gpy_hb: gpy_hb_wei,
                receipt_count,
                provider_uuid: stats.provider_uuid,
            },
        ));
        allocations.push(ProviderAllocation {
            provider: provider.clone(),
            amount_wei: gpy_total_wei,
        });
    }

    leaves_nohash.sort_by(|a, b| a.0.cmp(&b.0));
    allocations.sort_by(|a, b| a.provider.cmp(&b.provider));

    let mut leaf_hashes: Vec<[u8; 32]> = Vec::with_capacity(leaves_nohash.len());
    let mut leaves_with_hash: Vec<merkle::LeafWithHash> = Vec::with_capacity(leaves_nohash.len());
    for (_, leaf) in &leaves_nohash {
        let cj = merkle::canonical_json_without_hash(leaf);
        let h = merkle::compute_leaf_hash(&cj);
        leaf_hashes.push(h);
        leaves_with_hash.push(merkle::attach_hash(leaf.clone()));
    }
    let root = merkle::build_merkle(&leaf_hashes);
    let root_hex = format!("0x{}", hex::encode(root));

    let mut proofs: BTreeMap<String, Vec<[u8; 32]>> = BTreeMap::new();
    for (i, (prov, _)) in leaves_nohash.iter().enumerate() {
        proofs.insert(prov.clone(), merkle::build_proof(&leaf_hashes, i));
    }

    let generated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

    Ok(BuildArtifacts {
        epoch: timing.epoch,
        timing,
        rho,
        payout_share,
        total_receipts,
        total_usd,
        total_gpy,
        total_gpy_wei,
        generated_at,
        signer_kid: 1,
        root,
        root_hex,
        leaves_with_hash,
        allocations,
        proofs,
        invalid,
        exclusions,
    })
}
fn decimal_to_wei(value: Decimal) -> Result<U256> {
    let factor = Decimal::new(10i64.pow(18), 0);
    let scaled = value
        .checked_mul(factor)
        .ok_or_else(|| anyhow::anyhow!("decimal overflow"))?;
    let rounded = scaled.round_dp_with_strategy(0, RoundingStrategy::ToZero);
    let mut s = rounded.to_string();
    if let Some(idx) = s.find('.') {
        s.truncate(idx);
    }
    if s.is_empty() {
        s.push('0');
    }
    Ok(U256::from_dec_str(&s).context("u256 parse")?)
}

fn sha256_file_hex(path: &Path) -> Result<String> {
    let mut file = std::fs::File::open(path).with_context(|| format!("open {}", path.display()))?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher)?;
    Ok(format!("0x{}", hex::encode(hasher.finalize())))
}

fn ensure_dir(path: &Path) -> Result<()> {
    std::fs::create_dir_all(path).with_context(|| format!("mkdir -p {}", path.display()))
}
fn write_local_artifacts(args: &Args, build: &BuildArtifacts) -> Result<LocalArtifacts> {
    let base_dir = Path::new(&args.out).join(build.epoch.to_string());
    ensure_dir(&base_dir)?;
    let acceptance_dir = base_dir.join("acceptance");
    ensure_dir(&acceptance_dir)?;
    let legacy_dir = base_dir.join("legacy");
    ensure_dir(&legacy_dir)?;

    let meta = io::EpochMeta {
        epoch: build.epoch,
        window: io::EpochWindow {
            start: build.timing.start_unix,
            end: build.timing.end_unix,
        },
        merkle_root: build.root_hex.clone(),
        rho_usd_per_gpy: build.rho.normalize().to_string(),
        rho_source: "dev_stub".to_string(),
        payout_share: build.payout_share.normalize().to_string(),
        provider_count: build.leaves_with_hash.len(),
        total_receipts: build.total_receipts,
        total_usd: build.total_usd.normalize().to_string(),
        total_gpy: build.total_gpy.normalize().to_string(),
        generated_at: build.generated_at.clone(),
        signer_kid: build.signer_kid,
        exclusions: build.exclusions.clone(),
    };

    let mut proofs_acceptance: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (prov, proof) in &build.proofs {
        proofs_acceptance.insert(
            prov.clone(),
            proof
                .iter()
                .map(|h| format!("0x{}", hex::encode(h)))
                .collect(),
        );
    }

    io::write_acceptance_root(&acceptance_dir, build.epoch, &build.root_hex)?;
    io::write_acceptance_epoch(&acceptance_dir, &meta)?;
    io::write_acceptance_merkle(
        &acceptance_dir,
        build.epoch,
        &build.root_hex,
        &build.leaves_with_hash,
        &proofs_acceptance,
    )?;

    io::write_leaves_jsonl(&legacy_dir, &build.leaves_with_hash)?;
    io::write_epoch_root(&legacy_dir, &build.root)?;
    if args.with_proofs {
        for leaf in &build.leaves_with_hash {
            let proof = build
                .proofs
                .get(&leaf.provider)
                .cloned()
                .unwrap_or_default();
            io::write_proof(&legacy_dir, &leaf.provider, &proof, &leaf.leaf_hash)?;
        }
    }
    if args.quarantine && !build.invalid.is_empty() {
        io::write_quarantine(&legacy_dir, &build.invalid)?;
    }

    let root_txt_path = base_dir.join("root.txt");
    std::fs::write(&root_txt_path, format!("{}\n", build.root_hex))
        .with_context(|| format!("write {}", root_txt_path.display()))?;

    let leaves_csv_path = base_dir.join("leaves.csv");
    let mut csv = String::from("account,amount_wei,leaf_hash\n");
    debug_assert_eq!(build.allocations.len(), build.leaves_with_hash.len());
    for (leaf, alloc) in build.leaves_with_hash.iter().zip(build.allocations.iter()) {
        debug_assert_eq!(leaf.provider, alloc.provider);
        csv.push_str(&format!(
            "{},{},{}\n",
            leaf.provider,
            alloc.amount_wei.to_string(),
            leaf.leaf_hash
        ));
    }
    std::fs::write(&leaves_csv_path, csv)
        .with_context(|| format!("write {}", leaves_csv_path.display()))?;

    let proofs_dir = base_dir.join("proofs");
    ensure_dir(&proofs_dir)?;
    for leaf in &build.leaves_with_hash {
        let proof_raw = build
            .proofs
            .get(&leaf.provider)
            .cloned()
            .unwrap_or_default();
        let proof_hex: Vec<String> = proof_raw
            .iter()
            .map(|h| format!("0x{}", hex::encode(h)))
            .collect();
        let amount = build
            .allocations
            .iter()
            .find(|a| a.provider == leaf.provider)
            .map(|a| a.amount_wei.to_string())
            .unwrap_or_else(|| "0".to_string());
        let proof_obj = AggregatorProof {
            amount_wei: amount,
            leaf_hash: &leaf.leaf_hash,
            proof: proof_hex,
        };
        let proof_path = proofs_dir.join(format!("{}.json", leaf.provider));
        let proof_json = serde_json::to_string_pretty(&proof_obj)?;
        std::fs::write(&proof_path, proof_json)
            .with_context(|| format!("write {}", proof_path.display()))?;
    }

    let manifest_path = base_dir.join("manifest.json");
    let summary_path = base_dir.join("summary.json");

    let manifest = Manifest {
        epoch_id: build.epoch.to_string(),
        merkle_root: build.root_hex.clone(),
        algo: "keccak256-json".into(),
        leaf: "canonical-json".into(),
        from: build
            .timing
            .window
            .start
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        to: build
            .timing
            .window
            .end
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        generated_at: build.generated_at.clone(),
        generator_version: env!("CARGO_PKG_VERSION").to_string(),
        counts: ManifestCounts {
            accounts: build.leaves_with_hash.len(),
            receipts: usize::try_from(build.total_receipts).unwrap_or(usize::MAX),
            quarantined: build.invalid.len(),
        },
        totals_wei: ManifestTotals {
            gross: build.total_gpy_wei.to_string(),
            quarantined: "0".into(),
            net: build.total_gpy_wei.to_string(),
        },
        proofs_base_uri: String::new(),
    };
    write_json_pretty(&manifest_path, &manifest)?;

    let mut sha_map = std::collections::BTreeMap::new();
    sha_map.insert("root.txt".into(), sha256_file_hex(&root_txt_path)?);
    sha_map.insert("leaves.csv".into(), sha256_file_hex(&leaves_csv_path)?);
    sha_map.insert("manifest.json".into(), sha256_file_hex(&manifest_path)?);
    let summary = SummaryArtifact {
        epoch_id: build.epoch.to_string(),
        merkle_root: build.root_hex.clone(),
        submitter: String::new(),
        sha256: sha_map,
        signature: String::new(),
    };
    write_json_pretty(&summary_path, &summary)?;

    Ok(LocalArtifacts {
        epoch_dir: base_dir,
        acceptance_dir,
        legacy_dir,
        manifest_path,
        summary_path,
        root_txt_path,
        leaves_csv_path,
    })
}

fn update_publish_artifacts(local: &LocalArtifacts, proofs_uri: &str) -> Result<()> {
    let mut manifest: Manifest = serde_json::from_slice(&std::fs::read(&local.manifest_path)?)
        .context("read manifest.json")?;
    manifest.proofs_base_uri = proofs_uri.to_string();
    write_json_pretty(&local.manifest_path, &manifest)?;

    let summary_bytes = std::fs::read(&local.summary_path)?;
    let mut summary_json: serde_json::Value =
        serde_json::from_slice(&summary_bytes).context("read summary.json")?;
    if let Some(obj) = summary_json.as_object_mut() {
        let sha_entry = obj
            .entry("sha256".to_string())
            .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
        if let Some(map) = sha_entry.as_object_mut() {
            map.insert(
                "manifest.json".into(),
                serde_json::Value::String(sha256_file_hex(&local.manifest_path)?),
            );
            map.insert(
                "root.txt".into(),
                serde_json::Value::String(sha256_file_hex(&local.root_txt_path)?),
            );
            map.insert(
                "leaves.csv".into(),
                serde_json::Value::String(sha256_file_hex(&local.leaves_csv_path)?),
            );
        }
    }
    write_json_pretty(&local.summary_path, &summary_json)?;

    Ok(())
}
async fn publish_epoch(
    args: &Args,
    build: &BuildArtifacts,
    local: &LocalArtifacts,
) -> Result<PublishResult> {
    let bucket = args
        .publish_s3_bucket
        .clone()
        .or_else(|| std::env::var("EPOCH_BUCKET").ok())
        .context("missing --publish-s3-bucket or EPOCH_BUCKET")?;
    let region = args
        .publish_s3_region
        .clone()
        .or_else(|| std::env::var("AWS_REGION").ok())
        .context("missing --publish-s3-region or AWS_REGION")?;

    let storage_kind = StorageKind::S3 {
        bucket,
        region,
        base_url: args.publish_s3_base_url.clone(),
        prefix: args.publish_s3_prefix.clone(),
    };
    let publisher = Publisher::new(storage_kind);
    let remote_prefix = args
        .publish_remote_prefix
        .clone()
        .unwrap_or_else(|| format!("epochs/{}", build.epoch));
    let remote_base = publisher.remote_base(&local.epoch_dir, &remote_prefix)?;
    let remote_trimmed = remote_base.trim_end_matches('/');
    let manifest_uri = format!("{}/manifest.json", remote_trimmed);
    let proofs_uri = format!("{}/proofs", remote_trimmed);

    update_publish_artifacts(local, &proofs_uri)?;

    let published_remote = publisher
        .publish_dir(&local.epoch_dir, &remote_prefix)
        .await?;
    if published_remote != remote_base {
        anyhow::bail!("publish_dir remote base mismatch");
    }

    println!("published artifacts to {}", remote_base);
    println!("manifest uri: {}", manifest_uri);

    Ok(PublishResult {
        remote_base,
        manifest_uri,
    })
}

async fn submit_epoch(args: &Args, build: &BuildArtifacts, publish: &PublishResult) -> Result<()> {
    let rpc_url = args
        .rpc_url
        .clone()
        .or_else(|| std::env::var("RPC_URL").ok())
        .context("missing --rpc-url or RPC_URL")?;
    let chain_id = if let Some(id) = args.chain_id {
        id
    } else if let Ok(val) = std::env::var("CHAIN_ID") {
        val.parse::<u64>().context("parse CHAIN_ID")?
    } else {
        anyhow::bail!("missing --chain-id or CHAIN_ID");
    };
    let contract_addr_str = args
        .merkle_payouts
        .clone()
        .or_else(|| std::env::var("MERKLE_PAYOUTS_ADDR").ok())
        .context("missing --merkle-payouts or MERKLE_PAYOUTS_ADDR")?;
    let submitter_key = args
        .submitter_key
        .clone()
        .or_else(|| std::env::var("ETH_PRIVATE_KEY").ok())
        .context("missing --submitter-key or ETH_PRIVATE_KEY")?;

    let (client, wallet_addr) = chain::client_with_wallet(&rpc_url, chain_id, &submitter_key)?;
    println!("submitter: from=0x{:x}", wallet_addr);
    let contract_addr: Address = contract_addr_str
        .parse()
        .context("parse merkle payouts address")?;
    let contract = Arc::new(chain::contract(client, contract_addr));
    let submitter_addr = wallet_addr;
    let tx_hash =
        submit_epoch_with(build.epoch, build.root, &publish.manifest_uri, {
            let contract = Arc::clone(&contract);
            move |epoch, root, uri| {
                let contract = Arc::clone(&contract);
                let uri_owned = uri.to_string();
                async move {
                    chain::submit_root(&contract, epoch, root, &uri_owned, submitter_addr).await
                }
            }
        })
        .await?;

    println!("submitRoot tx=0x{}", hex::encode(tx_hash.0));
    println!(
        "submitted epoch {} manifest {}",
        build.epoch, publish.manifest_uri
    );
    Ok(())
}

async fn submit_epoch_with<F, Fut>(
    epoch: u64,
    root: [u8; 32],
    manifest_uri: &str,
    submit_fn: F,
) -> Result<H256>
where
    F: Fn(u64, [u8; 32], &str) -> Fut,
    Fut: Future<Output = Result<H256>> + Send,
{
    submit_fn(epoch, root, manifest_uri).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use ethers_core::types::{Address, H256};
    use std::collections::BTreeMap;
    use tempfile::tempdir;
    use uuid::Uuid;

    #[test]
    fn updates_manifest_and_summary_before_publish_dir() -> anyhow::Result<()> {
        let tmp = tempdir()?;
        let base = tmp.path();

        let manifest_path = base.join("manifest.json");
        let summary_path = base.join("summary.json");
        let root_txt_path = base.join("root.txt");
        let leaves_csv_path = base.join("leaves.csv");

        std::fs::write(&root_txt_path, b"root-bytes")?;
        std::fs::write(&leaves_csv_path, b"leaves-bytes")?;

        let manifest = Manifest {
            epoch_id: "1".into(),
            merkle_root: "0xabc".into(),
            algo: "algo".into(),
            leaf: "leaf".into(),
            from: "2024-01-01T00:00:00Z".into(),
            to: "2024-01-02T00:00:00Z".into(),
            generated_at: "2024-01-02T00:00:00Z".into(),
            generator_version: "0.1.0".into(),
            counts: ManifestCounts {
                accounts: 1,
                receipts: 1,
                quarantined: 0,
            },
            totals_wei: ManifestTotals {
                gross: "1".into(),
                quarantined: "0".into(),
                net: "1".into(),
            },
            proofs_base_uri: String::new(),
        };
        write_json_pretty(&manifest_path, &manifest)?;

        let mut sha_map = BTreeMap::new();
        sha_map.insert("manifest.json".into(), "stale".into());
        sha_map.insert("root.txt".into(), "stale".into());
        sha_map.insert("leaves.csv".into(), "stale".into());
        sha_map.insert("other.json".into(), "keep".into());
        let summary = SummaryArtifact {
            epoch_id: "1".into(),
            merkle_root: "0xabc".into(),
            submitter: String::new(),
            sha256: sha_map,
            signature: String::new(),
        };
        write_json_pretty(&summary_path, &summary)?;

        let local = LocalArtifacts {
            epoch_dir: base.to_path_buf(),
            acceptance_dir: base.join("acceptance"),
            legacy_dir: base.join("legacy"),
            manifest_path: manifest_path.clone(),
            summary_path: summary_path.clone(),
            root_txt_path: root_txt_path.clone(),
            leaves_csv_path: leaves_csv_path.clone(),
        };

        let proofs_uri = "https://cdn.example.com/epochs/1/proofs";
        update_publish_artifacts(&local, proofs_uri)?;

        let manifest_after: Manifest = serde_json::from_slice(&std::fs::read(&manifest_path)?)?;
        assert_eq!(manifest_after.proofs_base_uri, proofs_uri);

        let summary_after: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&summary_path)?)?;
        let sha_map = summary_after
            .get("sha256")
            .and_then(|v| v.as_object())
            .expect("sha map");
        let expected_manifest_sha = sha256_file_hex(&manifest_path)?;
        let expected_root_sha = sha256_file_hex(&root_txt_path)?;
        let expected_leaves_sha = sha256_file_hex(&leaves_csv_path)?;
        assert_eq!(
            sha_map.get("manifest.json").and_then(|v| v.as_str()),
            Some(expected_manifest_sha.as_str())
        );
        assert_eq!(
            sha_map.get("root.txt").and_then(|v| v.as_str()),
            Some(expected_root_sha.as_str())
        );
        assert_eq!(
            sha_map.get("leaves.csv").and_then(|v| v.as_str()),
            Some(expected_leaves_sha.as_str())
        );
        assert_eq!(
            sha_map.get("other.json").and_then(|v| v.as_str()),
            Some("keep")
        );

        Ok(())
    }

    fn sample_receipt() -> db::ReceiptRow {
        db::ReceiptRow {
            id: Uuid::now_v7(),
            project_id: Uuid::now_v7(),
            model_id: "test-model".to_string(),
            provider_id: None,
            registry_provider_id: None,
            payout_address: None,
            started_at: chrono::Utc::now(),
            ended_at: chrono::Utc::now(),
            latency_ms: 100,
            status_code: 200,
            prompt_tokens: 10,
            output_tokens: 5,
            price_usd: None,
            eip712_kid: None,
            eip712_sig: None,
            eip712_signer: None,
            body_keccak256: None,
            body_sha256: vec![0u8; 32],
            sig_kid: "kid".to_string(),
            sig_mac_b64: String::new(),
        }
    }

    #[tokio::test]
    async fn provider_resolution_prefers_payout_address() {
        let resolver = providers::ProviderRegistry::new();
        let mut receipt = sample_receipt();
        receipt.payout_address = Some("0x00000000000000000000000000000000000000aa".into());
        let addr = resolve_provider_address(&receipt, &resolver)
            .await
            .expect("provider address");
        let expected: Address = "0x00000000000000000000000000000000000000aa"
            .parse()
            .unwrap();
        assert_eq!(addr, expected);
        assert_eq!(
            provider_hex(&addr),
            "0x00000000000000000000000000000000000000aa"
        );
    }

    #[tokio::test]
    async fn provider_resolution_uses_registry_fallback() {
        let resolver = providers::ProviderRegistry::new();
        let provider_id = H256::from_low_u64_be(7);
        let payout: Address = "0x00000000000000000000000000000000000000bb"
            .parse()
            .unwrap();
        resolver.insert_override(provider_id, payout).await;
        let mut receipt = sample_receipt();
        receipt.registry_provider_id = Some(provider_id.to_fixed_bytes().to_vec());
        let addr = resolve_provider_address(&receipt, &resolver)
            .await
            .expect("registry payout");
        assert_eq!(addr, payout);
        assert_eq!(
            provider_hex(&addr),
            "0x00000000000000000000000000000000000000bb"
        );
    }

    #[tokio::test]
    async fn provider_resolution_quarantines_without_mapping() {
        let resolver = providers::ProviderRegistry::new();
        let mut receipt = sample_receipt();
        let err = resolve_provider_address(&receipt, &resolver)
            .await
            .expect_err("missing mapping");
        assert!(matches!(err, ProviderResolutionError::MissingMapping));

        let provider_id = H256::from_low_u64_be(8);
        receipt.registry_provider_id = Some(provider_id.to_fixed_bytes().to_vec());
        let err = resolve_provider_address(&receipt, &resolver)
            .await
            .expect_err("registry missing");
        assert!(matches!(err, ProviderResolutionError::RegistryMissing(_)));
    }

    #[tokio::test]
    async fn submit_helper_forwards_arguments() {
        let root = [7u8; 32];
        let epoch = 42u64;
        let manifest_uri = "https://example.com/manifest.json";
        let tx = submit_epoch_with(epoch, root, manifest_uri, |ep, r, uri| {
            let uri_owned = uri.to_string();
            async move {
                assert_eq!(ep, epoch);
                assert_eq!(r, root);
                assert_eq!(uri_owned, manifest_uri);
                Ok(H256::from_low_u64_be(99))
            }
        })
        .await
        .expect("submit helper");
        assert_eq!(tx, H256::from_low_u64_be(99));
    }

    #[test]
    fn provider_emissions_math() {
        // E_prov pool decays with HL_P and t
        let p_pool = 500_000_000f64;
        let hl_p = 156.0;
        let d_p = (2f64).ln() / hl_p;
        let e0 = p_pool * (1.0 - (-d_p).exp()) * (-(d_p * 0.0)).exp();
        let e52 = p_pool * (1.0 - (-d_p).exp()) * (-(d_p * 52.0)).exp();
        assert!(e52 < e0);

        // H_share sensitivity: increases as utilization drops
        let h0 = 0.40;
        let hl_h = 26.0;
        let d_h = (2f64).ln() / hl_h;
        let t = 0.0;
        let h_u0 = (h0 * (-(d_h * t)).exp() * (1.0f64 - 0.0f64).powf(2.0)).clamp(0.0, 1.0);
        let h_u5 = (h0 * (-(d_h * t)).exp() * (1.0f64 - 0.5f64).powf(2.0)).clamp(0.0, 1.0);
        let h_u9 = (h0 * (-(d_h * t)).exp() * (1.0f64 - 0.9f64).powf(2.0)).clamp(0.0, 1.0);
        assert!(h_u0 > h_u5 && h_u5 > h_u9);

        // Sanity: split sums to pool
        let w_share = 1.0 - h_u5;
        let e_work = e0 * w_share;
        let e_hb = e0 * h_u5;
        // Two providers: work weights 1 and 3 → 25%/75%; hb weights 2 and 1 → 66%/33%
        let gpy_work_a = e_work * (1.0 / 4.0);
        let gpy_work_b = e_work * (3.0 / 4.0);
        let gpy_hb_a = e_hb * (2.0 / 3.0);
        let gpy_hb_b = e_hb * (1.0 / 3.0);
        let total = gpy_work_a + gpy_work_b + gpy_hb_a + gpy_hb_b;
        assert!((total - e0).abs() / e0 < 1e-9);
    }
}

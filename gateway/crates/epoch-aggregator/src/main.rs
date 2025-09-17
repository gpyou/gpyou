use anyhow::{Context, Result};
use clap::Parser;
use rust_decimal::Decimal;
use sqlx::Row;
use std::collections::{BTreeMap, HashMap};
use tokio_stream::StreamExt as _;
use base64::Engine as _;

mod db;
mod io;
mod merkle;
mod qos;
mod verify;

#[derive(Parser, Debug)]
#[command(version, about = "Aggregate weekly receipts into a Merkle root (dry-run)")]
struct Args {
    /// Epoch id (weekly = floor(unix/604800)). Defaults to last completed week.
    #[arg(long)]
    epoch: Option<u64>,

    /// Week anchor date, e.g. 2025-09-08 (UTC midnight). Overrides --epoch.
    #[arg(long, value_name = "YYYY-MM-DD")]
    epoch_week: Option<String>,

    /// Start unix (inclusive) override.
    #[arg(long)]
    start: Option<i64>,

    /// End unix (exclusive) override.
    #[arg(long)]
    end: Option<i64>,

    /// USD per GPY (rho). If omitted, reads RHO_USD_PER_GPY from env.
    #[arg(long, value_parser = parse_decimal)]
    rho: Option<Decimal>,

    /// Payout share (0..1). If omitted, reads PAYOUT_SHARE from env.
    #[arg(long, value_parser = parse_decimal)]
    payout_share: Option<Decimal>,

    /// Output directory
    #[arg(long, default_value = "gateway/crates/epoch-aggregator/artifacts")]
    out: String,

    /// Emit per-provider proofs
    #[arg(long)]
    with_proofs: bool,

    /// Write invalid receipts quarantine file
    #[arg(long)]
    quarantine: bool,

    /// Optional signer registry URL
    #[arg(long)]
    signer_registry: Option<String>,

    /// Skip DB and generate empty epoch artifacts (dry-run)
    #[arg(long)]
    no_db: bool,
}

fn parse_decimal(s: &str) -> std::result::Result<Decimal, String> {
    Decimal::from_str_exact(s).map_err(|e| format!("{e}"))
}

fn weekly_epoch(unix: i64) -> u64 { (unix.max(0) as u64) / 604_800 }

fn epoch_bounds(epoch: u64) -> (i64, i64) {
    let start = (epoch * 604_800) as i64;
    let end = ((epoch + 1) * 604_800) as i64;
    (start, end)
}

fn hex20_from_model(model_id: &str) -> String {
    // Dev-stub provider derivation from model_id → 20-byte keccak
    let k = ethers_core::utils::keccak256(model_id.as_bytes());
    let addr = &k[12..32]; // last 20 bytes
    format!("0x{}", hex::encode(addr))
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let args = Args::parse();

    // Determine epoch window
    let (epoch, start_unix, end_unix) = if let (Some(s), Some(e)) = (args.start, args.end) {
        let epoch = weekly_epoch(s);
        (epoch, s, e)
    } else if let Some(date_str) = args.epoch_week.as_deref() {
        // Parse YYYY-MM-DD as UTC midnight
        let nd = chrono::NaiveDate::parse_from_str(date_str, "%Y-%m-%d").context("--epoch-week parse")?;
        let dt = chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(nd.and_hms_opt(0,0,0).ok_or_else(|| anyhow::anyhow!("bad date"))?, chrono::Utc);
        let s = dt.timestamp();
        let e = s + 604_800;
        let ep = weekly_epoch(s);
        (ep, s, e)
    } else {
        let epoch = if let Some(ep) = args.epoch { ep } else {
            // last completed week
            let now = chrono::Utc::now().timestamp();
            let cur = weekly_epoch(now);
            cur.saturating_sub(1)
        };
        let (s, e) = epoch_bounds(epoch);
        (epoch, s, e)
    };
    let window = db::Window {
        start: chrono::DateTime::from_timestamp(start_unix, 0).ok_or_else(|| anyhow::anyhow!("bad start"))?,
        end: chrono::DateTime::from_timestamp(end_unix, 0).ok_or_else(|| anyhow::anyhow!("bad end"))?,
    };

    // Economic params
    let rho = match args.rho.or_else(|| std::env::var("RHO_USD_PER_GPY").ok().and_then(|v| Decimal::from_str_exact(&v).ok())) {
        Some(v) => v,
        None => Decimal::new(50, 2), // default 0.50
    };
    let payout_share = match args.payout_share.or_else(|| std::env::var("PAYOUT_SHARE").ok().and_then(|v| Decimal::from_str_exact(&v).ok())) {
        Some(v) => v,
        None => Decimal::new(60, 2), // default 0.60
    };

    // Signer registry for EIP-712
    let reg_url = args.signer_registry.or_else(|| std::env::var("SIGNER_REGISTRY_URL").ok())
        .unwrap_or_else(|| "http://127.0.0.1:8080/.well-known/gpy-signers.json".to_string());
    let signer_reg = verify::SignerRegistry::fetch(&reg_url).await.unwrap_or_default();

<<<<<<< HEAD
    // Optionally connect to DB
=======
    // Optionally query DB
>>>>>>> feat/agent-ws-channel
    let mut per_provider: BTreeMap<String, qos::ProviderStats> = BTreeMap::new();
    let mut total_receipts: u64 = 0;
    let mut invalid: Vec<io::InvalidReceipt> = Vec::new();
    if !args.no_db {
<<<<<<< HEAD
        match std::env::var("DATABASE_URL") {
            Ok(db_url) => {
                let pool_opt = match db::connect(&db_url).await { Ok(p) => Some(p), Err(e) => { eprintln!("db connect failed: {e}; continuing dry-run with 0 receipts"); None } };
                if let Some(pool) = pool_opt {
                    // Load HMAC keys into a map kid->raw key
=======
        if let Ok(db_url) = std::env::var("DATABASE_URL") {
            match db::connect(&db_url).await {
                Ok(pool) => {
                    // HMAC keys
>>>>>>> feat/agent-ws-channel
                    let mut hmac_keys: HashMap<String, Vec<u8>> = HashMap::new();
                    let rows = sqlx::query("SELECT kid, key_b64 FROM hmac_keys WHERE disabled_at IS NULL")
                        .fetch_all(&pool).await.unwrap_or_default();
                    for r in rows {
                        let kid: String = r.get("kid");
                        let kb64: String = r.get("key_b64");
                        if let Ok(raw) = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(kb64) { hmac_keys.insert(kid, raw); }
                    }
<<<<<<< HEAD
=======
                    // stream
>>>>>>> feat/agent-ws-channel
                    let mut stream = db::stream_receipts(&pool, &window).await?;
                    while let Some(item) = stream.next().await {
                        let r = match item { Ok(v) => v, Err(e) => { eprintln!("db stream err: {e}"); break; } };
                        // Verify signature: prefer EIP-712 if present, else HMAC
                        let mut is_valid = true;
                        if let (Some(kid), Some(sig), Some(bkh)) = (r.eip712_kid, r.eip712_sig.as_ref(), r.body_keccak256.as_ref()) {
                            if bkh.len() == 32 {
                                let mut bh = [0u8; 32]; bh.copy_from_slice(&bkh);
                                let parts = verify::Eip712Parts {
                                    receipt_id: r.id,
                                    project_id: r.project_id,
                                    model_id: &r.model_id,
                                    total_tokens: (r.prompt_tokens as i64 + r.output_tokens as i64).max(0) as u64,
                                    started_at: r.started_at.timestamp() as u64,
                                    finished_at: r.ended_at.timestamp() as u64,
                                    body_hash: bh,
                                    kid: kid as u16,
                                };
                                if let Some(exp) = signer_reg.get(kid as u16) {
                                    match verify::verify_eip712(&parts, sig, exp) { verify::VerifyResult::Valid => {}, verify::VerifyResult::Invalid(reason) => { is_valid = false; invalid.push(io::InvalidReceipt { receipt_id: r.id.to_string(), reason: format!("eip712: {reason}") }); } }
<<<<<<< HEAD
                                } else {
                                    is_valid = false; invalid.push(io::InvalidReceipt { receipt_id: r.id.to_string(), reason: format!("eip712: unknown kid {}", kid) });
                                }
=======
                                } else { is_valid = false; invalid.push(io::InvalidReceipt { receipt_id: r.id.to_string(), reason: format!("eip712: unknown kid {}", kid) }); }
>>>>>>> feat/agent-ws-channel
                            } else { is_valid = false; invalid.push(io::InvalidReceipt { receipt_id: r.id.to_string(), reason: "eip712: bad body_keccak256".into() }); }
                        } else {
                            if let Some(key) = hmac_keys.get(&r.sig_kid) {
                                match verify::verify_hmac(&r.body_sha256, &r.sig_mac_b64, key) { verify::VerifyResult::Valid => {}, verify::VerifyResult::Invalid(reason) => { is_valid = false; invalid.push(io::InvalidReceipt { receipt_id: r.id.to_string(), reason: format!("hmac: {reason}") }); } }
                            } else { is_valid = false; invalid.push(io::InvalidReceipt { receipt_id: r.id.to_string(), reason: format!("hmac: unknown kid {}", r.sig_kid) }); }
                        }
                        if !is_valid { continue; }
                        total_receipts += 1;
                        // Provider mapping — dev stub: derive from model_id until real mapping exists
                        let provider = hex20_from_model(&r.model_id);
                        let entry = per_provider.entry(provider).or_insert_with(|| qos::ProviderStats { ok_count: 0, err_count: 0, latencies_ms: Vec::new(), usd_total: Decimal::ZERO });
                        if (200..300).contains(&r.status_code) { entry.ok_count += 1; } else { entry.err_count += 1; }
                        entry.latencies_ms.push(r.latency_ms);
                        if let Some(us) = r.price_usd.as_deref().and_then(|s| Decimal::from_str_exact(s).ok()) { entry.usd_total += us; }
                    }
                } else {
                    eprintln!("db not available; continuing with 0 receipts");
                }
            }
            Err(_) => { eprintln!("DATABASE_URL not set; continuing dry-run with 0 receipts"); }
        }
    }

    // Build leaves
    let mut leaves_nohash: Vec<(String, merkle::LeafNoHash)> = Vec::new();
    let mut total_usd = Decimal::ZERO;
    let mut total_gpy = Decimal::ZERO;
    for (provider, stats) in &per_provider {
        let mul = qos::compute_multiplier(stats);
        let usd_adj = stats.usd_total * mul;
        let gpy = if rho.is_zero() { Decimal::ZERO } else { (usd_adj * payout_share) / rho };
        total_usd += usd_adj;
        total_gpy += gpy;
        let l = merkle::LeafNoHash {
            epoch,
            provider: provider.clone(),
            usd_total: usd_adj,
            rho_usd_per_gpy: rho,
            payout_share,
            gpy,
            receipt_count: stats.ok_count + stats.err_count,
        };
        leaves_nohash.push((provider.clone(), l));
    }
    // Deterministic order by provider key is kept
    leaves_nohash.sort_by(|a, b| a.0.cmp(&b.0));

    // Hash leaves and build merkle
    let mut leaf_hashes: Vec<[u8; 32]> = Vec::with_capacity(leaves_nohash.len());
    let mut leaves_with_hash: Vec<merkle::LeafWithHash> = Vec::with_capacity(leaves_nohash.len());
    for (_, l) in &leaves_nohash {
        let cj = merkle::canonical_json_without_hash(l);
        let h = merkle::compute_leaf_hash(&cj);
        leaf_hashes.push(h);
        leaves_with_hash.push(merkle::attach_hash(l.clone()));
    }
    let root = merkle::build_merkle(&leaf_hashes);

    // Build proofs map for acceptance merkle json
    let mut proofs_map: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for (i, (prov, _)) in leaves_nohash.iter().enumerate() {
        let proof = merkle::build_proof(&leaf_hashes, i)
            .into_iter()
            .map(|h| format!("0x{}", hex::encode(h)))
            .collect::<Vec<_>>();
        proofs_map.insert(prov.clone(), proof);
    }

    // Write artifacts (acceptance format)
    let out_dir = std::path::Path::new(&args.out);
    io::ensure_dir(out_dir)?;

    // Epoch JSON
    let generated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let meta = io::EpochMeta {
        epoch,
        window: io::EpochWindow { start: start_unix, end: end_unix },
        merkle_root: format!("0x{}", hex::encode(root)),
        rho_usd_per_gpy: rho.normalize().to_string(),
        rho_source: "dev_stub".to_string(),
        payout_share: payout_share.normalize().to_string(),
        provider_count: per_provider.len(),
        total_receipts,
        total_usd: total_usd.normalize().to_string(),
        total_gpy: total_gpy.normalize().to_string(),
        generated_at,
        signer_kid: 1,
    };
    // New files per acceptance
    let root_hex_prefixed = format!("0x{}", hex::encode(root));
    io::write_acceptance_root(out_dir, epoch, &root_hex_prefixed)?;
    io::write_acceptance_epoch(out_dir, &meta)?;
    io::write_acceptance_merkle(out_dir, epoch, &root_hex_prefixed, &leaves_with_hash, &proofs_map)?;

    // Legacy outputs (kept for compatibility)
    let legacy_dir = out_dir.join(format!("{}", epoch));
    io::ensure_dir(&legacy_dir)?;
    io::write_leaves_jsonl(&legacy_dir, &leaves_with_hash)?;
    io::write_epoch_root(&legacy_dir, &root)?;
    if args.with_proofs {
        for (i, (prov, _)) in leaves_nohash.iter().enumerate() {
            let proof = merkle::build_proof(&leaf_hashes, i);
            let leaf_hash_hex = leaves_with_hash[i].leaf_hash.clone();
            io::write_proof(&legacy_dir, prov, &proof, &leaf_hash_hex)?;
        }
    }
    if args.quarantine && !invalid.is_empty() { io::write_quarantine(&legacy_dir, &invalid)?; }

    println!("epoch {}: providers={}, receipts={}, root=0x{}", epoch, per_provider.len(), total_receipts, hex::encode(root));

    Ok(())
}

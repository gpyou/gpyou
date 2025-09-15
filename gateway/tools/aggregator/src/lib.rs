use anyhow::{Context, Result};
use ethers_core::types::{Address, U256, H256};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::BufRead;

pub mod merkle;
pub mod quarantine;
pub mod storage;
pub mod chain;
pub mod signing;

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
    pub chain: ChainCfg,
    pub contracts: ContractsCfg,
    pub wallet: WalletCfg,
    pub storage: StorageCfg,
    pub policy: PolicyCfg,
    pub inputs: InputCfg,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ChainCfg { pub rpc_url: String, pub chain_id: u64 }
#[derive(Debug, Clone, Deserialize)]
pub struct ContractsCfg { pub merkle_payouts_addr: String }
#[derive(Debug, Clone, Deserialize)]
pub struct WalletCfg { pub submitter_key: Option<String> }
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind")]
pub enum StorageCfg {
    #[serde(rename = "s3")]
    S3 { bucket: String, region: String, base_url: Option<String>, prefix: Option<String> },
    #[serde(rename = "ipfs")]
    IPFS { api: String, gateway: String, prefix: Option<String> },
    #[serde(other)]
    Local,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PolicyCfg {
    pub rounding: Option<String>,
    pub min_payout_wei: Option<String>,
    pub max_zscore: Option<f64>,
    pub max_receipt_age_days: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct InputCfg { pub receipts_glob: String }

#[derive(Debug, Clone, Deserialize)]
pub struct Receipt {
    pub job_id: String,
    pub provider_id: Option<String>,
    pub account: String,
    pub usage: Option<u64>,
    pub amount_wei: String,
    pub sig: Option<String>,
    pub ts: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuarantineItem {
    pub job_id: String,
    pub provider_id: Option<String>,
    pub account: String,
    pub amount_wei: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AggregatedAccount {
    pub account: String,
    pub amount_wei: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BuildTotals {
    pub n_accounts: usize,
    pub gross_wei: String,
    pub quarantine_wei: String,
    pub net_wei: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub epochId: String,
    pub merkleRoot: String,
    pub algo: String,
    pub leaf: String,
    pub from: String,
    pub to: String,
    pub generatedAt: String,
    pub generatorVersion: String,
    pub counts: ManifestCounts,
    pub totalsWei: ManifestTotals,
    pub proofsBaseURI: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManifestCounts { pub accounts: usize, pub receipts: usize, pub quarantined: usize }
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManifestTotals { pub gross: String, pub quarantined: String, pub net: String }

#[derive(Debug, Clone, Serialize)]
pub struct SummaryArtifact {
    pub epochId: String,
    pub merkleRoot: String,
    pub submitter: String,
    pub sha256: std::collections::BTreeMap<String, String>,
    pub signature: String,
}

pub struct BuildResult {
    pub epoch_id: String,
    pub root: H256,
    pub leaves: Vec<(Address, U256, [u8; 32])>, // sorted by leaf hash
    pub proofs: HashMap<Address, Vec<[u8; 32]>>,
    pub totals: BuildTotals,
    pub manifest: Manifest,
    pub quarantine: Vec<QuarantineItem>,
}

pub fn parse_config(path: &std::path::Path) -> Result<Config> {
    let s = std::fs::read_to_string(path).with_context(|| format!("read {}", path.display()))?;
    let cfg: Config = toml::from_str(&s).with_context(|| format!("parse {}", path.display()))?;
    Ok(cfg)
}

pub fn parse_u256_dec(s: &str) -> Result<U256> {
    if let Some(stripped) = s.strip_prefix("0x") { Ok(U256::from_str_radix(stripped, 16).context("hex parse")?) }
    else { U256::from_dec_str(s).context("dec parse") }
}

pub struct BuildParams<'a> {
    pub epoch_id: &'a str,
    pub from: chrono::DateTime<chrono::Utc>,
    pub to: chrono::DateTime<chrono::Utc>,
    pub receipts: Vec<Receipt>,
    pub min_payout_wei: U256,
    pub max_zscore: Option<f64>,
}

pub fn build_epoch(params: BuildParams<'_>) -> Result<BuildResult> {
    use tracing::info;
    let mut receipts = params.receipts;
    // Deterministic ordering of inputs
    receipts.sort_by(|a, b| a.job_id.cmp(&b.job_id).then(a.account.cmp(&b.account)));

    let mut seen: HashSet<(String, String)> = HashSet::new();
    let mut quarantine: Vec<QuarantineItem> = Vec::new();
    let mut valid: Vec<(Address, U256)> = Vec::new();

    let mut gross_total = U256::zero();
    let mut quarantine_total = U256::zero();

    let from = params.from;
    let to = params.to;

    for r in receipts.iter() {
        // Parse fields
        let account: Address = r.account.parse().unwrap_or_else(|_| Address::zero());
        let amount = match parse_u256_dec(&r.amount_wei) { Ok(v) => v, Err(_) => U256::zero() };
        let ts = chrono::DateTime::parse_from_rfc3339(&r.ts).ok().map(|d| d.with_timezone(&chrono::Utc));
        let key = (r.job_id.clone(), r.account.clone());
        let mut reason: Option<String> = None;

        // Validation rules
        if r.sig.is_none() { reason = Some("missing_sig".into()); }
        if seen.contains(&key) { reason = Some("duplicate_job_account".into()); }
        if amount < U256::zero() { reason = Some("negative_amount".into()); }
        if let Some(t) = ts { if t < from || t > to { reason = Some("timestamp_out_of_window".into()); } } else { reason = Some("bad_timestamp".into()); }
        if account == Address::zero() { reason = Some("bad_account".into()); }

        gross_total = gross_total.saturating_add(amount);

        if let Some(reas) = reason {
            quarantine_total = quarantine_total.saturating_add(amount);
            quarantine.push(QuarantineItem { job_id: r.job_id.clone(), provider_id: r.provider_id.clone(), account: r.account.clone(), amount_wei: r.amount_wei.clone(), reason: reas });
        } else {
            seen.insert(key);
            valid.push((account, amount));
        }
    }

    // z-score quarantine (amount-wise) if configured
    if let Some(thr) = params.max_zscore {
        // compute mean and std on log10(amount+1) to reduce skew
        let vals: Vec<f64> = valid.iter().map(|(_, a)| {
            let mut bytes = [0u8; 32]; a.to_big_endian(&mut bytes);
            // convert to f64 using decimal string to avoid precision, but approximate is ok
            let s = U256::from_big_endian(&bytes).to_string();
            let fv = s.parse::<f64>().unwrap_or(0.0);
            (fv + 1.0).log10()
        }).collect();
        let n = vals.len() as f64;
        if n > 1.0 {
            let mean: f64 = vals.iter().sum::<f64>() / n;
            let var: f64 = vals.iter().map(|v| (v - mean).powi(2)).sum::<f64>() / (n - 1.0);
            let std = var.sqrt();
            let mut keep: Vec<(Address, U256)> = Vec::with_capacity(valid.len());
            for (i, (addr, amt)) in valid.into_iter().enumerate() {
                let z = if std == 0.0 { 0.0 } else { (vals[i] - mean) / std };
                if z.abs() > thr {
                    quarantine_total = quarantine_total.saturating_add(amt);
                    quarantine.push(QuarantineItem { job_id: "".into(), provider_id: None, account: format!("0x{:x}", addr), amount_wei: amt.to_string(), reason: format!("zscore>{:.2}", thr) });
                } else { keep.push((addr, amt)); }
            }
            valid = keep;
        }
    }

    // Aggregate by account
    let mut by_account: BTreeMap<Address, U256> = BTreeMap::new();
    for (addr, amt) in valid.into_iter() {
        let e = by_account.entry(addr).or_insert(U256::zero());
        *e = e.saturating_add(amt);
    }

    // Apply min payout threshold (dust quarantine)
    let min = params.min_payout_wei;
    let mut elig: Vec<(Address, U256)> = Vec::new();
    for (addr, amt) in by_account.into_iter() {
        if amt < min {
            quarantine_total = quarantine_total.saturating_add(amt);
            quarantine.push(QuarantineItem { job_id: "".into(), provider_id: None, account: format!("0x{:x}", addr), amount_wei: amt.to_string(), reason: "dust".into() });
        } else { elig.push((addr, amt)); }
    }

    // Build leaves: hash(account, amount)
    let mut leaves: Vec<(Address, U256, [u8; 32])> = elig
        .into_iter()
        .map(|(addr, amt)| {
            let leaf = merkle::hash_leaf(addr, amt);
            (addr, amt, leaf)
        })
        .collect();

    // Sort by leaf hash ascending (lexicographic)
    leaves.sort_by(|a, b| a.2.cmp(&b.2));

    // Compute proofs and root
    let leaf_hashes: Vec<[u8; 32]> = leaves.iter().map(|(_, _, h)| *h).collect();
    let root = merkle::build_merkle(&leaf_hashes);

    let mut proofs: HashMap<Address, Vec<[u8; 32]>> = HashMap::new();
    for (idx, (addr, _amt, _)) in leaves.iter().enumerate() {
        let p = merkle::build_proof(&leaf_hashes, idx);
        proofs.insert(*addr, p);
    }

    let net_total = leaves.iter().fold(U256::zero(), |acc, (_, amt, _)| acc.saturating_add(*amt));

    let totals = BuildTotals {
        n_accounts: leaves.len(),
        gross_wei: gross_total.to_string(),
        quarantine_wei: quarantine_total.to_string(),
        net_wei: net_total.to_string(),
    };

    let generated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);

    let manifest = Manifest {
        epochId: params.epoch_id.to_string(),
        merkleRoot: format!("0x{}", hex::encode(root)),
        algo: "keccak256-packed".into(),
        leaf: "account+uint256".into(),
        from: params.from.to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        to: params.to.to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        generatedAt: generated_at,
        generatorVersion: env!("CARGO_PKG_VERSION").to_string(),
        counts: ManifestCounts { accounts: totals.n_accounts, receipts: 0, quarantined: quarantine.len() },
        totalsWei: ManifestTotals { gross: totals.gross_wei.clone(), quarantined: totals.quarantine_wei.clone(), net: totals.net_wei.clone() },
        proofsBaseURI: "".into(),
    };

    Ok(BuildResult { epoch_id: params.epoch_id.to_string(), root: H256::from(root), leaves, proofs, totals, manifest, quarantine })
}

pub fn read_receipts_from_glob(pattern: &str) -> Result<Vec<Receipt>> {
    let mut out = Vec::new();
    for entry in glob::glob(pattern).context("glob")? {
        let path = entry?;
        let f = std::fs::File::open(&path).with_context(|| format!("open {}", path.display()))?;
        let reader = std::io::BufReader::new(f);
        for line in reader.lines().flatten() {
            if line.trim().is_empty() { continue; }
            match serde_json::from_str::<Receipt>(&line) {
                Ok(r) => out.push(r),
                Err(e) => {
                    tracing::warn!("bad receipt line in {}: {e}", path.display());
                }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dust_quarantined() {
        let receipts = vec![
            Receipt { job_id: "j1".into(), provider_id: None, account: "0x1111111111111111111111111111111111111111".into(), usage: None, amount_wei: "9".into(), sig: Some("x".into()), ts: "2025-01-01T00:00:00Z".into() },
            Receipt { job_id: "j2".into(), provider_id: None, account: "0x1111111111111111111111111111111111111111".into(), usage: None, amount_wei: "1".into(), sig: Some("x".into()), ts: "2025-01-01T00:00:01Z".into() },
        ];
        let from = chrono::DateTime::parse_from_rfc3339("2024-12-31T23:00:00Z").unwrap().with_timezone(&chrono::Utc);
        let to = chrono::DateTime::parse_from_rfc3339("2025-01-02T00:00:00Z").unwrap().with_timezone(&chrono::Utc);
        let br = build_epoch(BuildParams { epoch_id: "e1", from, to, receipts, min_payout_wei: U256::from(100u64), max_zscore: None }).unwrap();
        assert_eq!(br.leaves.len(), 0);
        assert!(!br.quarantine.is_empty());
    }
}

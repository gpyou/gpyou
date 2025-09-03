use anyhow::{Context, Result};
use crate::merkle::LeafWithHash;
use serde::Serialize;

#[derive(Serialize)]
pub struct EpochMeta {
    pub epoch: u64,
    pub window: EpochWindow,
    pub merkle_root: String,
    pub rho_usd_per_gpy: String,
    pub rho_source: String,
    pub payout_share: String,
    pub provider_count: usize,
    pub total_receipts: u64,
    pub total_usd: String,
    pub total_gpy: String,
    pub generated_at: String,
    pub signer_kid: i32,
}

#[derive(Serialize)]
pub struct EpochWindow { pub start: i64, pub end: i64 }

pub fn ensure_dir(path: &std::path::Path) -> Result<()> {
    std::fs::create_dir_all(path).with_context(|| format!("mkdir -p {}", path.display()))
}

pub fn write_epoch_root(dir: &std::path::Path, root: &[u8; 32]) -> Result<()> {
    let p = dir.join("epoch.root");
    std::fs::write(&p, format!("0x{}\n", hex::encode(root))).with_context(|| format!("write {}", p.display()))
}

pub fn write_leaves_jsonl(dir: &std::path::Path, leaves: &[LeafWithHash]) -> Result<()> {
    let p = dir.join("leaves.jsonl");
    let mut f = std::fs::File::create(&p).with_context(|| format!("open {}", p.display()))?;
    for l in leaves {
        let line = serde_json::to_string(l)?;
        use std::io::Write as _;
        writeln!(f, "{}", line).with_context(|| format!("write {}", p.display()))?;
    }
    Ok(())
}

pub fn write_epoch_json(dir: &std::path::Path, meta: &EpochMeta) -> Result<()> {
    let p = dir.join("epoch.json");
    let s = serde_json::to_string_pretty(meta)?;
    std::fs::write(&p, s).with_context(|| format!("write {}", p.display()))
}

#[derive(Serialize)]
pub struct ProofFile { pub leaf_hash: String, pub proof: Vec<String> }

pub fn write_proof(dir: &std::path::Path, provider_hex: &str, proof: &[[u8; 32]], leaf_hash_hex: &str) -> Result<()> {
    let proofs_dir = dir.join("proofs");
    ensure_dir(&proofs_dir)?;
    let p = proofs_dir.join(format!("{}.json", provider_hex));
    let pf = ProofFile { leaf_hash: leaf_hash_hex.to_string(), proof: proof.iter().map(|h| format!("0x{}", hex::encode(h))).collect() };
    let s = serde_json::to_string_pretty(&pf)?;
    std::fs::write(&p, s).with_context(|| format!("write {}", p.display()))
}

#[derive(serde::Serialize)]
pub struct InvalidReceipt { pub receipt_id: String, pub reason: String }

pub fn write_quarantine(dir: &std::path::Path, invalid: &[InvalidReceipt]) -> Result<()> {
    let p = dir.join("epoch_invalid.json");
    let s = serde_json::to_string_pretty(invalid)?;
    std::fs::write(&p, s).with_context(|| format!("write {}", p.display()))
}


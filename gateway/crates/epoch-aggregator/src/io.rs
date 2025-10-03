use crate::merkle::LeafWithHash;
use anyhow::{Context, Result};
use serde::Serialize;
use std::collections::BTreeMap;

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
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub exclusions: Vec<EpochExclusion>,
}

#[derive(Serialize)]
pub struct EpochWindow {
    pub start: i64,
    pub end: i64,
}

#[derive(Clone, Debug, Serialize)]
pub struct EpochExclusion {
    pub provider: String,
    pub reasons: Vec<String>,
}

pub fn ensure_dir(path: &std::path::Path) -> Result<()> {
    std::fs::create_dir_all(path).with_context(|| format!("mkdir -p {}", path.display()))
}

pub fn write_epoch_root(dir: &std::path::Path, root: &[u8; 32]) -> Result<()> {
    let p = dir.join("epoch.root");
    std::fs::write(&p, format!("0x{}\n", hex::encode(root)))
        .with_context(|| format!("write {}", p.display()))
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
pub struct ProofFile {
    pub leaf_hash: String,
    pub proof: Vec<String>,
}

pub fn write_proof(
    dir: &std::path::Path,
    provider_hex: &str,
    proof: &[[u8; 32]],
    leaf_hash_hex: &str,
) -> Result<()> {
    let proofs_dir = dir.join("proofs");
    ensure_dir(&proofs_dir)?;
    let p = proofs_dir.join(format!("{}.json", provider_hex));
    let pf = ProofFile {
        leaf_hash: leaf_hash_hex.to_string(),
        proof: proof
            .iter()
            .map(|h| format!("0x{}", hex::encode(h)))
            .collect(),
    };
    let s = serde_json::to_string_pretty(&pf)?;
    std::fs::write(&p, s).with_context(|| format!("write {}", p.display()))
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct InvalidReceipt {
    pub receipt_id: String,
    pub reason: String,
}

pub fn write_quarantine(dir: &std::path::Path, invalid: &[InvalidReceipt]) -> Result<()> {
    let p = dir.join("epoch_invalid.json");
    let s = serde_json::to_string_pretty(invalid)?;
    std::fs::write(&p, s).with_context(|| format!("write {}", p.display()))
}

// New: acceptance-format writers

#[derive(serde::Serialize)]
pub struct MerkleFile {
    pub epoch: u64,
    pub root: String,
    pub leaves: Vec<LeafEntry>,
    pub proofs: BTreeMap<String, Vec<String>>, // provider -> hex siblings
}

#[derive(serde::Serialize)]
pub struct LeafEntry {
    pub provider: String,
    pub leaf_hash: String,
}

pub fn write_acceptance_merkle(
    out_dir: &std::path::Path,
    epoch: u64,
    root_hex: &str,
    leaves: &[LeafWithHash],
    proofs: &BTreeMap<String, Vec<String>>,
) -> Result<()> {
    ensure_dir(out_dir)?;
    let mf = MerkleFile {
        epoch,
        root: root_hex.to_string(),
        leaves: leaves
            .iter()
            .map(|l| LeafEntry {
                provider: l.provider.clone(),
                leaf_hash: l.leaf_hash.clone(),
            })
            .collect(),
        proofs: proofs.clone(),
    };
    let path = out_dir.join(format!("merkle-{}.json", epoch));
    let s = serde_json::to_string_pretty(&mf)?;
    std::fs::write(&path, s).with_context(|| format!("write {}", path.display()))
}

pub fn write_acceptance_epoch(out_dir: &std::path::Path, meta: &EpochMeta) -> Result<()> {
    ensure_dir(out_dir)?;
    let path = out_dir.join(format!("epoch-{}.json", meta.epoch));
    let s = serde_json::to_string_pretty(meta)?;
    std::fs::write(&path, s).with_context(|| format!("write {}", path.display()))
}

pub fn write_acceptance_root(out_dir: &std::path::Path, epoch: u64, root_hex: &str) -> Result<()> {
    ensure_dir(out_dir)?;
    let path = out_dir.join(format!("root-{}.txt", epoch));
    std::fs::write(&path, format!("{}\n", root_hex))
        .with_context(|| format!("write {}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exclusions_serialize_when_present() {
        let meta = EpochMeta {
            epoch: 1234,
            window: EpochWindow { start: 0, end: 1 },
            merkle_root: "0x00".into(),
            rho_usd_per_gpy: "0.5".into(),
            rho_source: "test".into(),
            payout_share: "0.6".into(),
            provider_count: 2,
            total_receipts: 10,
            total_usd: "1.23".into(),
            total_gpy: "4.56".into(),
            generated_at: "2025-01-01T00:00:00Z".into(),
            signer_kid: 1,
            exclusions: vec![EpochExclusion {
                provider: "0xabc".into(),
                reasons: vec!["unregistered".into()],
            }],
        };
        let s = serde_json::to_string(&meta).unwrap();
        assert!(s.contains("exclusions"));
        assert!(s.contains("unregistered"));
    }
}

use ethers_core::{types::U256, utils::keccak256};
use rust_decimal::Decimal;

#[derive(Clone, Debug)]
pub struct LeafNoHash {
    pub epoch: u64,
    pub provider: String,
    pub usd_total: Decimal,
    pub rho_usd_per_gpy: Decimal,
    pub payout_share: Decimal,
    pub gpy: U256,
    pub gpy_work: U256,
    pub gpy_hb: U256,
    pub receipt_count: u64,
    pub provider_uuid: Option<uuid::Uuid>,
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct LeafWithHash {
    pub epoch: u64,
    pub provider: String,
    pub provider_uuid: Option<uuid::Uuid>,
    pub usd_total: String,
    pub rho_usd_per_gpy: String,
    pub payout_share: String,
    pub gpy: String,
    pub gpy_work: String,
    pub gpy_hb: String,
    pub receipt_count: u64,
    pub leaf_hash: String,
}

fn to_decimal_str(d: &Decimal) -> String {
    d.normalize().to_string()
}

pub fn canonical_json_without_hash(leaf: &LeafNoHash) -> String {
    // Fixed field order, numbers stringified as decimals
    let mut s = String::new();
    use std::fmt::Write as _;
    let _ = write!(
        s,
        "{{\"epoch\":{},\"provider\":\"{}\",\"provider_uuid\":\"{}\",\"usd_total\":\"{}\",\"rho_usd_per_gpy\":\"{}\",\"payout_share\":\"{}\",\"gpy\":\"{}\",\"gpy_work\":\"{}\",\"gpy_hb\":\"{}\",\"receipt_count\":{}}}",
        leaf.epoch,
        leaf.provider,
        leaf.provider_uuid.as_ref().map(|u| u.to_string()).unwrap_or_default(),
        to_decimal_str(&leaf.usd_total),
        to_decimal_str(&leaf.rho_usd_per_gpy),
        to_decimal_str(&leaf.payout_share),
        leaf.gpy.to_string(),
        leaf.gpy_work.to_string(),
        leaf.gpy_hb.to_string(),
        leaf.receipt_count
    );
    s
}

pub fn compute_leaf_hash(json_without_hash: &str) -> [u8; 32] {
    keccak256(json_without_hash.as_bytes())
}

pub fn attach_hash(leaf: LeafNoHash) -> LeafWithHash {
    let cj = canonical_json_without_hash(&leaf);
    let h = compute_leaf_hash(&cj);
    LeafWithHash {
        epoch: leaf.epoch,
        provider: leaf.provider,
        provider_uuid: leaf.provider_uuid,
        usd_total: to_decimal_str(&leaf.usd_total),
        rho_usd_per_gpy: to_decimal_str(&leaf.rho_usd_per_gpy),
        payout_share: to_decimal_str(&leaf.payout_share),
        gpy: leaf.gpy.to_string(),
        gpy_work: leaf.gpy_work.to_string(),
        gpy_hb: leaf.gpy_hb.to_string(),
        receipt_count: leaf.receipt_count,
        leaf_hash: format!("0x{}", hex::encode(h)),
    }
}

pub fn build_merkle(leaves: &[[u8; 32]]) -> [u8; 32] {
    if leaves.is_empty() {
        return [0u8; 32];
    }
    let mut level: Vec<[u8; 32]> = leaves.to_vec();
    while level.len() > 1 {
        let mut next: Vec<[u8; 32]> = Vec::with_capacity((level.len() + 1) / 2);
        for chunk in level.chunks(2) {
            let node = if chunk.len() == 2 {
                let mut data = Vec::with_capacity(64);
                data.extend_from_slice(&chunk[0]);
                data.extend_from_slice(&chunk[1]);
                keccak256(&data)
            } else {
                // odd → carry up
                chunk[0]
            };
            next.push(node);
        }
        level = next;
    }
    level[0]
}

pub fn build_proof(leaves: &[[u8; 32]], index: usize) -> Vec<[u8; 32]> {
    // Standard binary Merkle proof (sibling per level)
    let mut proof = Vec::new();
    if leaves.is_empty() || index >= leaves.len() {
        return proof;
    }
    let mut idx = index;
    let mut level: Vec<[u8; 32]> = leaves.to_vec();
    while level.len() > 1 {
        let is_right = idx % 2 == 1;
        let sib_idx = if is_right { idx - 1 } else { idx + 1 };
        if sib_idx < level.len() {
            proof.push(level[sib_idx]);
        }
        // ascend
        let mut next = Vec::with_capacity((level.len() + 1) / 2);
        for pair in level.chunks(2) {
            let node = if pair.len() == 2 {
                let mut data = Vec::with_capacity(64);
                data.extend_from_slice(&pair[0]);
                data.extend_from_slice(&pair[1]);
                keccak256(&data)
            } else {
                pair[0]
            };
            next.push(node);
        }
        level = next;
        idx /= 2;
    }
    proof
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn merkle_small_set_golden() {
        let l1 = keccak256(b"leaf1");
        let l2 = keccak256(b"leaf2");
        let l3 = keccak256(b"leaf3");
        let leaves = vec![l1, l2, l3];
        let root = build_merkle(&leaves);
        // Compute expected root manually
        let n12 = keccak256([l1, l2].concat());
        let n3 = l3;
        let expected = keccak256([n12, n3].concat());
        assert_eq!(root, expected);
    }
}

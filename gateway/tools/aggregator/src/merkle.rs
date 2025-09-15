use ethers_core::types::{Address, U256};
use ethers_core::utils::keccak256;

pub fn hash_leaf(account: Address, amount: U256) -> [u8; 32] {
    // abi.encodePacked(address, uint256)
    let mut buf = Vec::with_capacity(52);
    buf.extend_from_slice(account.as_bytes());
    let mut amt_be = [0u8; 32];
    amount.to_big_endian(&mut amt_be);
    buf.extend_from_slice(&amt_be);
    keccak256(&buf)
}

pub fn build_merkle(leaves: &[[u8; 32]]) -> [u8; 32] {
    if leaves.is_empty() { return [0u8; 32]; }
    let mut level: Vec<[u8; 32]> = leaves.to_vec();
    while level.len() > 1 {
        let mut next: Vec<[u8; 32]> = Vec::with_capacity((level.len() + 1)/2);
        for pair in level.chunks(2) {
            let h = if pair.len() == 2 {
                let mut data = [0u8; 64];
                data[0..32].copy_from_slice(&pair[0]);
                data[32..64].copy_from_slice(&pair[1]);
                keccak256(data)
            } else { pair[0] };
            next.push(h);
        }
        level = next;
    }
    level[0]
}

pub fn build_proof(leaves: &[[u8; 32]], index: usize) -> Vec<[u8; 32]> {
    let mut proof = Vec::new();
    if leaves.is_empty() || index >= leaves.len() { return proof; }
    let mut idx = index;
    let mut level: Vec<[u8; 32]> = leaves.to_vec();
    while level.len() > 1 {
        let sib = if idx % 2 == 0 { idx + 1 } else { idx - 1 };
        if sib < level.len() { proof.push(level[sib]); }
        // ascend
        let mut next = Vec::with_capacity((level.len()+1)/2);
        for pair in level.chunks(2) {
            let h = if pair.len() == 2 {
                let mut data = [0u8; 64];
                data[0..32].copy_from_slice(&pair[0]);
                data[32..64].copy_from_slice(&pair[1]);
                keccak256(data)
            } else { pair[0] };
            next.push(h);
        }
        level = next;
        idx /= 2;
    }
    proof
}

pub fn verify_proof(leaf: [u8; 32], proof: &[[u8; 32]], index: usize, leaf_count: usize, root: [u8; 32]) -> bool {
    if leaf_count == 0 || index >= leaf_count { return false; }
    let mut idx = index;
    let mut acc = leaf;
    for sib in proof.iter() {
        let mut data = [0u8; 64];
        if idx % 2 == 0 {
            data[0..32].copy_from_slice(&acc);
            data[32..64].copy_from_slice(sib);
        } else {
            data[0..32].copy_from_slice(sib);
            data[32..64].copy_from_slice(&acc);
        }
        acc = keccak256(data);
        idx /= 2;
    }
    acc == root
}

#[cfg(test)]
mod tests {
    use super::*;
    use ethers_core::types::Address;

    #[test]
    fn odd_promotion_and_root() {
        let a: Address = "0x1111111111111111111111111111111111111111".parse().unwrap();
        let b: Address = "0x2222222222222222222222222222222222222222".parse().unwrap();
        let c: Address = "0x3333333333333333333333333333333333333333".parse().unwrap();
        let l1 = hash_leaf(a, U256::from(1u64));
        let l2 = hash_leaf(b, U256::from(2u64));
        let l3 = hash_leaf(c, U256::from(3u64));
        let mut leaves = vec![l1, l2, l3];
        leaves.sort();
        let root = build_merkle(&leaves);
        // manual
        let n12 = keccak256([leaves[0], leaves[1]].concat());
        let expected = keccak256([n12, leaves[2]].concat());
        assert_eq!(root, expected);
        let p0 = build_proof(&leaves, 0);
        assert!(verify_proof(leaves[0], &p0, 0, leaves.len(), root));
    }
}


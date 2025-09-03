use anyhow::{anyhow, Result};
use ethers_core::{
    types::{transaction::eip712::{TypedData, Eip712}, H256, U256},
    utils::keccak256,
};
use ethers_signers::{LocalWallet, Signer};
use serde::Serialize;

// GPYReceipt typed-data fields (used to build a TypedData payload)
#[derive(Debug, Clone, Serialize)]
pub struct GPYReceiptFields<'a> {
    pub receiptId: [u8; 32],
    pub projectId: [u8; 32],
    pub provider: [u8; 20],
    pub modelHash: [u8; 32],
    pub usage: U256,
    pub startedAt: u64,
    pub finishedAt: u64,
    pub bodyHash: [u8; 32],
    pub epoch: u32,
    pub kid: u16,
    #[serde(skip_serializing)]
    pub _phantom: core::marker::PhantomData<&'a ()>,
}

#[derive(Debug, Clone)]
pub struct Eip712Signer {
    pub kid: u16,
    wallet: LocalWallet,
    pub address: [u8; 20],
}

impl Eip712Signer {
    pub fn from_hex_privkey(kid: u16, priv_hex: &str) -> Result<Self> {
        let wallet: LocalWallet = priv_hex.parse().map_err(|e| anyhow!("invalid privkey: {e}"))?;
        let addr_bytes = wallet.address().0;
        let mut addr = [0u8; 20];
        addr.copy_from_slice(&addr_bytes);
        Ok(Self { kid, wallet, address: addr })
    }

    pub fn sign_digest(&self, digest: H256) -> Result<[u8; 65]> {
        let sig = self.wallet.sign_hash(digest).map_err(|e| anyhow!("sign: {e}"))?;
        let mut out = [0u8; 65];
        let r = sig.r;
        let s = sig.s;
        let v = sig.v as u8; // already 27/28 per ethers
        let mut rb = [0u8; 32];
        let mut sb = [0u8; 32];
        r.to_big_endian(&mut rb);
        s.to_big_endian(&mut sb);
        out[0..32].copy_from_slice(&rb);
        out[32..64].copy_from_slice(&sb);
        out[64] = v;
        Ok(out)
    }
}

pub fn uuid_to_bytes32(u: &uuid::Uuid) -> [u8; 32] {
    let mut out = [0u8; 32];
    out[0..16].copy_from_slice(u.as_bytes());
    out
}

pub fn uuid_to_bytes32_from_project(u: &uuid::Uuid) -> [u8; 32] {
    // For now, pad 16-byte UUID into 32 bytes. Future: keccak(project_id) if desired.
    uuid_to_bytes32(u)
}

pub fn zero_address() -> [u8; 20] { [0u8; 20] }

pub fn keccak32(data: &[u8]) -> [u8; 32] { keccak256(data) }

pub fn model_hash(model_id: &str) -> [u8; 32] { keccak256(model_id.as_bytes()) }

pub fn epoch_week(unix_secs: i64) -> u32 { (unix_secs.max(0) as u64 / 604_800) as u32 }

pub fn build_message(
    receipt_id: uuid::Uuid,
    project_id: uuid::Uuid,
    provider_addr: Option<[u8; 20]>,
    model_id: &str,
    usage_total_tokens: u64,
    started_at: chrono::DateTime<chrono::Utc>,
    finished_at: chrono::DateTime<chrono::Utc>,
    body_json_bytes: &[u8],
    kid: u16,
) -> GPYReceiptFields<'static> {
    let receiptId = uuid_to_bytes32(&receipt_id);
    let projectId = uuid_to_bytes32_from_project(&project_id);
    let provider = provider_addr.unwrap_or_else(zero_address);
    let modelHash = model_hash(model_id);
    let usage = U256::from(usage_total_tokens);
    let startedAt = started_at.timestamp() as u64;
    let finishedAt = finished_at.timestamp() as u64;
    let bodyHash = keccak32(body_json_bytes);
    let epoch = epoch_week(finished_at.timestamp());
    GPYReceiptFields { receiptId, projectId, provider, modelHash, usage, startedAt, finishedAt, bodyHash, epoch, kid, _phantom: core::marker::PhantomData }
}

pub fn build_message_from_parts(
    receipt_id: uuid::Uuid,
    project_id: uuid::Uuid,
    provider_addr: Option<[u8; 20]>,
    model_id: &str,
    usage_total_tokens: u64,
    started_at: u64,
    finished_at: u64,
    body_hash: [u8; 32],
    kid: u16,
) -> GPYReceiptFields<'static> {
    let receiptId = uuid_to_bytes32(&receipt_id);
    let projectId = uuid_to_bytes32_from_project(&project_id);
    let provider = provider_addr.unwrap_or_else(zero_address);
    let modelHash = model_hash(model_id);
    let usage = U256::from(usage_total_tokens);
    let epoch = (finished_at as u64 / 604_800) as u32;
    GPYReceiptFields {
        receiptId,
        projectId,
        provider,
        modelHash,
        usage,
        startedAt: started_at,
        finishedAt: finished_at,
        bodyHash: body_hash,
        epoch,
        kid,
        _phantom: core::marker::PhantomData,
    }
}

pub fn eip712_digest(msg: &GPYReceiptFields<'_>) -> Result<H256> {
    use serde_json::json;
    use std::collections::BTreeMap;

    // Types declaration
    let types_json = json!({
        "GPYReceipt": [
            {"name":"receiptId","type":"bytes32"},
            {"name":"projectId","type":"bytes32"},
            {"name":"provider","type":"bytes20"},
            {"name":"modelHash","type":"bytes32"},
            {"name":"usage","type":"uint256"},
            {"name":"startedAt","type":"uint64"},
            {"name":"finishedAt","type":"uint64"},
            {"name":"bodyHash","type":"bytes32"},
            {"name":"epoch","type":"uint32"},
            {"name":"kid","type":"uint16"}
        ]
    });

    // Domain as JSON
    let domain = json!({
        "name": "GPYou Receipts",
        "version": "1"
    });

    // Message as JSON values
    let message_json = json!({
        "receiptId":  format!("0x{}", hex::encode(msg.receiptId)),
        "projectId":  format!("0x{}", hex::encode(msg.projectId)),
        "provider":   format!("0x{}", hex::encode(msg.provider)),
        "modelHash":  format!("0x{}", hex::encode(msg.modelHash)),
        "usage":      msg.usage.to_string(),
        "startedAt":  msg.startedAt,
        "finishedAt": msg.finishedAt,
        "bodyHash":   format!("0x{}", hex::encode(msg.bodyHash)),
        "epoch":      msg.epoch,
        "kid":        msg.kid,
    });

    // Build TypedData
    let td_val = serde_json::json!({
        "types": types_json,
        "domain": domain,
        "primaryType": "GPYReceipt",
        "message": message_json,
    });
    let td: TypedData = serde_json::from_value(td_val)
        .map_err(|e| anyhow!("typed data build: {e}"))?;
    let digest_bytes = td.encode_eip712().map_err(|e| anyhow!("typed data digest: {e}"))?;
    Ok(H256::from(digest_bytes))
}

pub fn hex_encode_lower(bytes: &[u8]) -> String { format!("0x{}", hex::encode(bytes)) }

#[cfg(test)]
mod tests {
    use super::*;
    use ethers_core::types::{Signature as EthSig, Address};

    #[test]
    fn eip712_sign_and_recover() {
        let rid = uuid::Uuid::parse_str("00112233-4455-6677-8899-aabbccddeeff").unwrap();
        let pid = uuid::Uuid::parse_str("11223344-5566-7788-99aa-bbccddeeff00").unwrap();
        let msg = build_message(
            rid,
            pid,
            None,
            "gpt-4o-mini",
            12345,
            chrono::DateTime::from_timestamp(1_700_000_000, 0).unwrap(),
            chrono::DateTime::from_timestamp(1_700_000_123, 0).unwrap(),
            br#"{"ok":true}"#,
            1,
        );
        let digest = eip712_digest(&msg).unwrap();
        let signer = Eip712Signer::from_hex_privkey(1, "0x59c6995e998f97a5a004497e5f618207f27bd8df6e7923f2d2d0e6c3c6d8e0a8").unwrap();
        let sig = signer.sign_digest(digest).unwrap();
        assert_eq!(sig.len(), 65);
        let mut r32 = [0u8; 32]; r32.copy_from_slice(&sig[0..32]);
        let mut s32 = [0u8; 32]; s32.copy_from_slice(&sig[32..64]);
        let v = sig[64] as u64;
        let eth_sig = EthSig { r: U256::from_big_endian(&r32), s: U256::from_big_endian(&s32), v };
        let addr = eth_sig.recover(digest).unwrap();
        assert_eq!(addr.0, signer.address);
    }
}

use anyhow::Result;
use base64::Engine as _;
use ethers_core::types::transaction::eip712::Eip712;
use ethers_core::types::{Signature, H256, U256};
use ethers_core::utils::keccak256;
use ring::hmac;
use serde::Deserialize;

#[derive(Clone, Debug, Default)]
pub struct SignerRegistry {
    active: std::collections::HashMap<u16, ethers_core::types::Address>,
}

#[derive(Deserialize)]
struct RegistryDoc {
    #[allow(dead_code)]
    version: u32,
    signers: Vec<RegSigner>,
}
#[derive(Deserialize)]
struct RegSigner {
    kid: u16,
    address: String,
    status: String,
}

impl SignerRegistry {
    pub async fn fetch(url: &str) -> Result<Self> {
        let reg: RegistryDoc = reqwest::get(url).await?.json().await?;
        let mut active = std::collections::HashMap::new();
        for s in reg.signers.into_iter().filter(|s| s.status == "active") {
            if let Ok(addr) = s.address.parse::<ethers_core::types::Address>() {
                active.insert(s.kid, addr);
            }
        }
        Ok(Self { active })
    }

    pub fn get(&self, kid: u16) -> Option<&ethers_core::types::Address> {
        self.active.get(&kid)
    }
}

pub struct Eip712Parts<'a> {
    pub receipt_id: uuid::Uuid,
    pub project_id: uuid::Uuid,
    pub model_id: &'a str,
    pub total_tokens: u64,
    pub started_at: u64,
    pub finished_at: u64,
    pub body_hash: [u8; 32],
    pub kid: u16,
}

fn uuid_to_bytes32(u: &uuid::Uuid) -> [u8; 32] {
    let mut out = [0u8; 32];
    out[0..16].copy_from_slice(u.as_bytes());
    out
}

fn model_hash(model_id: &str) -> [u8; 32] {
    keccak256(model_id.as_bytes())
}

fn eip712_digest(parts: &Eip712Parts<'_>) -> Result<H256> {
    use serde_json::json;
    // types and domain must match gateway crate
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
    let domain = json!({
        "name": "GPYou Receipts",
        "version": "1"
    });
    let receipt_id = uuid_to_bytes32(&parts.receipt_id);
    let project_id = uuid_to_bytes32(&parts.project_id);
    let provider = [0u8; 20]; // provider not set in current gateway receipts
    let model_hash = model_hash(parts.model_id);
    let usage = U256::from(parts.total_tokens);
    let started_at = parts.started_at;
    let finished_at = parts.finished_at;
    let body_hash = parts.body_hash;
    let epoch = (finished_at / 604_800) as u32;

    let msg_json = json!({
        "receiptId":  format!("0x{}", hex::encode(receipt_id)),
        "projectId":  format!("0x{}", hex::encode(project_id)),
        "provider":   format!("0x{}", hex::encode(provider)),
        "modelHash":  format!("0x{}", hex::encode(model_hash)),
        "usage":      usage.to_string(),
        "startedAt":  started_at,
        "finishedAt": finished_at,
        "bodyHash":   format!("0x{}", hex::encode(body_hash)),
        "epoch":      epoch,
        "kid":        parts.kid,
    });
    let td_val = serde_json::json!({
        "types": types_json,
        "domain": domain,
        "primaryType": "GPYReceipt",
        "message": msg_json,
    });
    let td: ethers_core::types::transaction::eip712::TypedData =
        serde_json::from_value(td_val).map_err(|e| anyhow::anyhow!("typed data build: {e}"))?;
    let digest_bytes = td
        .encode_eip712()
        .map_err(|e| anyhow::anyhow!("typed data digest: {e}"))?;
    Ok(H256::from(digest_bytes))
}

pub enum VerifyResult {
    Valid,
    Invalid(String),
}

pub fn verify_hmac(body_sha256: &[u8], sig_mac_b64: &str, key_bytes: &[u8]) -> VerifyResult {
    let key = hmac::Key::new(hmac::HMAC_SHA256, key_bytes);
    match base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(sig_mac_b64) {
        Ok(mac) => {
            let tag = hmac::sign(&key, body_sha256);
            if tag.as_ref() == mac.as_slice() {
                VerifyResult::Valid
            } else {
                VerifyResult::Invalid("hmac mismatch".to_string())
            }
        }
        Err(e) => VerifyResult::Invalid(format!("invalid base64: {e}")),
    }
}

pub fn verify_eip712(
    parts: &Eip712Parts<'_>,
    sig_bytes: &[u8],
    expected_addr: &ethers_core::types::Address,
) -> VerifyResult {
    if sig_bytes.len() != 65 {
        return VerifyResult::Invalid("bad sig length".into());
    }
    let mut r32 = [0u8; 32];
    let mut s32 = [0u8; 32];
    r32.copy_from_slice(&sig_bytes[0..32]);
    s32.copy_from_slice(&sig_bytes[32..64]);
    let v = sig_bytes[64] as u64;
    let r_u = U256::from_big_endian(&r32);
    let s_u = U256::from_big_endian(&s32);
    let signature = Signature { r: r_u, s: s_u, v };
    let digest = match eip712_digest(parts) {
        Ok(d) => d,
        Err(e) => return VerifyResult::Invalid(format!("digest error: {e}")),
    };
    match signature.recover(digest) {
        Ok(addr) => {
            if &addr == expected_addr {
                VerifyResult::Valid
            } else {
                VerifyResult::Invalid(format!(
                    "recovered {} != expected {}",
                    hex::encode(addr.0),
                    hex::encode(expected_addr.0)
                ))
            }
        }
        Err(e) => VerifyResult::Invalid(format!("recover error: {e}")),
    }
}

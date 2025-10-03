use aggregator_core::Manifest;
use axum::{
    extract::{Query, State},
    Json,
};
use serde::{Deserialize, Serialize};

use super::AppState;
use crate::{errors::ApiError, provider_auth::ProviderAuth, storage::s3};

#[derive(Deserialize)]
pub struct ListQuery {
    #[serde(default = "default_limit")]
    pub limit: usize,
}
fn default_limit() -> usize {
    10
}

#[derive(Serialize)]
pub struct EpochItem {
    pub epoch: u64,
    pub root: String,
    pub from: String,
    pub to: String,
}

#[derive(Serialize)]
pub struct EpochsList {
    pub data: Vec<EpochItem>,
}

pub async fn list_epochs(
    State(state): State<AppState>,
    ProviderAuth(_p): ProviderAuth,
    Query(q): Query<ListQuery>,
) -> Result<Json<EpochsList>, ApiError> {
    let storage = state
        .epoch_storage
        .clone()
        .ok_or_else(|| ApiError::BadRequest("epoch storage not configured".into()))?;

    let mut s3_cfg = state.cfg.clone();
    s3_cfg.s3_endpoint = storage.endpoint.clone();
    s3_cfg.s3_region = storage.region.clone();
    let bucket = storage.bucket.clone();
    let prefix = storage.prefix.clone();
    let mut keys = s3::list_keys_with_suffix(&s3_cfg, &bucket, &prefix, "/manifest.json")
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    // Extract epochs from keys like <prefix>/<epoch>/manifest.json and sort desc
    fn parse_epoch_from_key(k: &str) -> Option<u64> {
        let parts: Vec<&str> = k.split('/').collect();
        if parts.len() < 2 {
            return None;
        }
        parts.get(parts.len() - 2)?.parse::<u64>().ok()
    }
    keys.sort_by(|a, b| parse_epoch_from_key(b).cmp(&parse_epoch_from_key(a)));
    let mut out: Vec<EpochItem> = Vec::new();
    for k in keys.into_iter().take(q.limit.max(1).min(50)) {
        let bytes = s3::get_object_bytes(&s3_cfg, &bucket, &k)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        let manifest: Manifest = serde_json::from_slice(&bytes)
            .map_err(|e| ApiError::BadRequest(format!("invalid manifest.json: {e}")))?;
        let epoch =
            parse_epoch_from_key(&k).ok_or_else(|| ApiError::BadRequest("bad epoch key".into()))?;
        out.push(EpochItem {
            epoch,
            root: manifest.merkle_root,
            from: manifest.from,
            to: manifest.to,
        });
    }
    Ok(Json(EpochsList { data: out }))
}

#[derive(Deserialize)]
pub struct ProofQuery {
    pub epoch: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LeafRecord {
    pub epoch: u64,
    pub provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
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

#[derive(Serialize)]
pub struct ProofResp {
    pub root: String,
    pub provider: String,
    pub amount_wei: String,
    pub leaf_hash: String,
    pub proof: Vec<String>,
    pub verified: bool,
    pub leaf: LeafRecord,
}

fn verify_merkle_from_index(
    leaf_hash_hex: &str,
    proof: &[String],
    mut index: usize,
) -> anyhow::Result<String> {
    fn hex32_to_arr(s: &str) -> Option<[u8; 32]> {
        let s = s.trim_start_matches("0x");
        let bytes = hex::decode(s).ok()?;
        if bytes.len() != 32 {
            return None;
        }
        let mut arr = [0u8; 32];
        arr.copy_from_slice(&bytes);
        Some(arr)
    }
    let mut cur = hex32_to_arr(leaf_hash_hex).ok_or_else(|| anyhow::anyhow!("bad leaf_hash"))?;
    for sib_hex in proof {
        let sib = hex32_to_arr(sib_hex).ok_or_else(|| anyhow::anyhow!("bad proof element"))?;
        let parent = if index % 2 == 0 {
            ethers_core::utils::keccak256([cur, sib].concat())
        } else {
            ethers_core::utils::keccak256([sib, cur].concat())
        };
        cur = parent;
        index /= 2;
    }
    Ok(format!("0x{}", hex::encode(cur)))
}

pub async fn get_proof(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Query(q): Query<ProofQuery>,
) -> Result<Json<ProofResp>, ApiError> {
    let storage = state
        .epoch_storage
        .clone()
        .ok_or_else(|| ApiError::BadRequest("epoch storage not configured".into()))?;
    let mut s3_cfg = state.cfg.clone();
    s3_cfg.s3_endpoint = storage.endpoint.clone();
    s3_cfg.s3_region = storage.region.clone();
    let bucket = storage.bucket.clone();

    // Load provider payout address
    let payout: String = sqlx::query_scalar("SELECT payout_address FROM providers WHERE id=$1")
        .bind(p.provider_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if payout.trim().is_empty() {
        return Err(ApiError::BadRequest("missing payout_address".into()));
    }
    let addr = payout.to_lowercase();

    // Manifest for root
    let manifest_key = storage.object_key(q.epoch, "manifest.json");
    let manifest_bytes = s3::get_object_bytes(&s3_cfg, &bucket, &manifest_key)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| ApiError::BadRequest(format!("invalid manifest.json: {e}")))?;

    // Proof file
    let proof_key = storage.object_key(q.epoch, &format!("proofs/{}.json", addr));
    let proof_bytes = s3::get_object_bytes(&s3_cfg, &bucket, &proof_key)
        .await
        .map_err(|_| ApiError::NotFound("proof not found".into()))?;
    let value: serde_json::Value = serde_json::from_slice(&proof_bytes)
        .map_err(|e| ApiError::BadRequest(format!("invalid proof json: {e}")))?;
    let amount_wei = value
        .get("amountWei")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::BadRequest("missing amountWei".into()))?
        .to_string();
    let leaf_hash = value
        .get("leafHash")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ApiError::BadRequest("missing leafHash".into()))?
        .to_string();
    let proof = value
        .get("proof")
        .and_then(|v| v.as_array())
        .ok_or_else(|| ApiError::BadRequest("missing proof".into()))?
        .iter()
        .filter_map(|x| x.as_str().map(|s| s.to_string()))
        .collect::<Vec<String>>();

    // Load legacy/leaves.jsonl and find leaf for provider
    let leaves_key = storage.object_key(q.epoch, "legacy/leaves.jsonl");
    let leaves_bytes = s3::get_object_bytes(&s3_cfg, &bucket, &leaves_key)
        .await
        .map_err(|_| ApiError::NotFound("leaves.jsonl not found".into()))?;
    let text = String::from_utf8(leaves_bytes.to_vec())
        .map_err(|e| ApiError::BadRequest(format!("invalid UTF-8 leaves.jsonl: {e}")))?;
    let mut found_leaf: Option<(usize, LeafRecord)> = None;
    for (i, line) in text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        if let Ok(rec) = serde_json::from_str::<LeafRecord>(line) {
            if rec.provider.to_lowercase() == addr {
                found_leaf = Some((i, rec));
                break;
            }
        }
    }
    let (index, leaf_rec) =
        found_leaf.ok_or_else(|| ApiError::NotFound("leaf not found for provider".into()))?;

    // Verify merkle proof using index and sibling hashes
    let computed_root_hex = verify_merkle_from_index(&leaf_rec.leaf_hash, &proof, index)
        .map_err(|e| ApiError::BadRequest(e.to_string()))?;
    let verified = computed_root_hex.eq_ignore_ascii_case(&manifest.merkle_root);

    Ok(Json(ProofResp {
        root: manifest.merkle_root,
        provider: addr,
        amount_wei,
        leaf_hash,
        proof,
        verified,
        leaf: leaf_rec,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_merkle_two_leaves() {
        // Build tiny merkle with two leaves (hashes of 'a' and 'b')
        let l1 = ethers_core::utils::keccak256(b"a");
        let l2 = ethers_core::utils::keccak256(b"b");
        let root = ethers_core::utils::keccak256([l1, l2].concat());
        let l1_hex = format!("0x{}", hex::encode(l1));
        let l2_hex = format!("0x{}", hex::encode(l2));
        let sib2 = format!("0x{}", hex::encode(l2));
        let sib1 = format!("0x{}", hex::encode(l1));
        let computed1 = verify_merkle_from_index(&l1_hex, &[sib2.clone()], 0).expect("ok");
        let computed2 = verify_merkle_from_index(&l2_hex, &[sib1.clone()], 1).expect("ok");
        let root_hex = format!("0x{}", hex::encode(root));
        assert_eq!(computed1, root_hex);
        assert_eq!(computed2, root_hex);
    }
}

#[derive(Deserialize)]
pub struct SumQuery {
    #[serde(default = "default_limit")]
    pub limit: usize,
}

#[derive(Serialize)]
pub struct SumItem {
    pub epoch: u64,
    pub amount_wei: String,
}
#[derive(Serialize)]
pub struct SumResp {
    pub data: Vec<SumItem>,
}

pub async fn summary(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Query(q): Query<SumQuery>,
) -> Result<Json<SumResp>, ApiError> {
    // List recent epochs
    let storage = state
        .epoch_storage
        .clone()
        .ok_or_else(|| ApiError::BadRequest("epoch storage not configured".into()))?;
    let mut s3_cfg = state.cfg.clone();
    s3_cfg.s3_endpoint = storage.endpoint.clone();
    s3_cfg.s3_region = storage.region.clone();
    let bucket = storage.bucket.clone();
    let prefix = storage.prefix.clone();
    let mut keys = s3::list_keys_with_suffix(&s3_cfg, &bucket, &prefix, "/manifest.json")
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    fn parse_epoch_from_key(k: &str) -> Option<u64> {
        let parts: Vec<&str> = k.split('/').collect();
        parts.get(parts.len() - 2)?.parse::<u64>().ok()
    }
    keys.sort_by(|a, b| parse_epoch_from_key(b).cmp(&parse_epoch_from_key(a)));

    // Provider address
    let payout: String = sqlx::query_scalar("SELECT payout_address FROM providers WHERE id=$1")
        .bind(p.provider_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let addr = payout.to_lowercase();

    let mut out: Vec<SumItem> = Vec::new();
    for k in keys.into_iter().take(q.limit.max(1).min(50)) {
        if let Some(epoch) = parse_epoch_from_key(&k) {
            let proof_key = storage.object_key(epoch, &format!("proofs/{}.json", addr));
            if let Ok(bytes) = s3::get_object_bytes(&s3_cfg, &bucket, &proof_key).await {
                if let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    if let Some(amount) = value.get("amountWei").and_then(|v| v.as_str()) {
                        out.push(SumItem {
                            epoch,
                            amount_wei: amount.to_string(),
                        });
                    }
                }
            }
        }
    }
    Ok(Json(SumResp { data: out }))
}

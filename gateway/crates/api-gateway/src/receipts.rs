// crates/api-gateway/src/receipts.rs
use crate::{db::Db, types::ids::ReceiptId};
use anyhow::Result;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use ring::hmac;
use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::Row;
use uuid::Uuid;

#[derive(Debug, Serialize)]
pub struct UsageReceiptBody<'a> {
    pub id: ReceiptId,
    pub project_id: Uuid,
    pub api_key_id: Uuid,
    pub model_id: &'a str,
    pub region: Option<&'a str>,
    pub started_at: chrono::DateTime<chrono::Utc>,
    pub ended_at: chrono::DateTime<chrono::Utc>,
    pub latency_ms: i64,
    pub prompt_tokens: i32,
    pub output_tokens: i32,
}

pub struct HmacKey {
    pub kid: String,
    pub key: hmac::Key,
}

/// Additional metering fields (aligns with 0002 migration)
pub struct ReceiptExtras<'a> {
    pub endpoint: &'a str,
    pub request_id: Uuid,
    pub input_bytes: i32,
    pub output_bytes: i32,
    pub status_code: i32,
    pub request_sha256: Option<Vec<u8>>,
    pub response_sha256: Option<Vec<u8>>,
    pub studio_json: Option<serde_json::Value>,
    pub hedge_group: Option<&'a str>,
}

/// Optional billing metrics written alongside the receipt row.
pub struct BillingFields {
    pub price_usd: Option<f64>,
    pub wu: Option<f64>,
    pub multiplier: f64,
    pub price_usd_per_1k_prompt: f64,
    pub price_usd_per_1k_output: f64,
    pub price_usd_per_wu: f64,
    pub quote_id: Option<Uuid>,
}

/// Decode URL-safe base64 (no padding), returning a recoverable error on failure.
pub fn decode_b64_urlsafe(s: &str) -> anyhow::Result<Vec<u8>> {
    URL_SAFE_NO_PAD
        .decode(s)
        .map_err(|e| anyhow::anyhow!("invalid b64: {e}"))
}

/// Load active HMAC key by KID from DB
pub async fn load_hmac_key(db: &Db, kid: &str) -> Result<HmacKey> {
    let row =
        sqlx::query("SELECT key_b64, alg FROM hmac_keys WHERE kid = $1 AND disabled_at IS NULL")
            .bind(kid)
            .fetch_one(db)
            .await?;
    let key_b64: String = row.get("key_b64");
    let raw = decode_b64_urlsafe(&key_b64).map_err(|e| anyhow::anyhow!("invalid b64 key: {e}"))?;
    let key = hmac::Key::new(hmac::HMAC_SHA256, &raw);
    Ok(HmacKey {
        kid: kid.to_string(),
        key,
    })
}

pub struct SignedReceipt {
    #[allow(dead_code)]
    pub body_json: String,
    pub body_sha256: Vec<u8>,
    pub sig_kid: String,
    pub sig_mac_b64: String,
    // EIP-712 additions (optional if signer not configured)
    pub body_keccak256: Option<Vec<u8>>, // bytes32
    pub eip712_kid: Option<u16>,
    pub eip712_sig: Option<Vec<u8>>,    // 65 bytes r||s||v
    pub eip712_signer: Option<Vec<u8>>, // 20 bytes address
}

/// Sign the canonical body json and return wire fields.
pub fn sign_receipt_body(body: &UsageReceiptBody<'_>, hkey: &HmacKey) -> SignedReceipt {
    // serde_json::to_string for a plain struct should not fail; if it ever does,
    // fall back to an empty object to avoid panicking in runtime paths.
    let body_json = serde_json::to_string(body).unwrap_or_else(|_| "{}".to_string());
    let mut hasher = Sha256::new();
    hasher.update(body_json.as_bytes());
    let body_sha256 = hasher.finalize().to_vec();

    let tag = hmac::sign(&hkey.key, &body_sha256);
    let sig_mac_b64 = URL_SAFE_NO_PAD.encode(tag.as_ref());

    SignedReceipt {
        body_json,
        body_sha256,
        sig_kid: hkey.kid.clone(),
        sig_mac_b64,
        body_keccak256: None,
        eip712_kid: None,
        eip712_sig: None,
        eip712_signer: None,
    }
}

/// Compute EIP-712 message + signature and attach to SignedReceipt.
pub fn attach_eip712_signature(
    signed: &mut SignedReceipt,
    signer: &crate::crypto::eip712::Eip712Signer,
    receipt_id: Uuid,
    project_id: Uuid,
    model_id: &str,
    total_tokens: u64,
    started_at: chrono::DateTime<chrono::Utc>,
    finished_at: chrono::DateTime<chrono::Utc>,
) -> anyhow::Result<()> {
    use crate::crypto::eip712 as e712;
    let body_keccak = e712::keccak32(signed.body_json.as_bytes());
    let msg = e712::build_message(
        receipt_id,
        project_id,
        None,
        model_id,
        total_tokens,
        started_at,
        finished_at,
        signed.body_json.as_bytes(),
        signer.kid,
    );
    let digest = e712::eip712_digest(&msg)?;
    let sig = signer.sign_digest(digest)?;
    signed.body_keccak256 = Some(body_keccak.to_vec());
    signed.eip712_kid = Some(signer.kid);
    signed.eip712_sig = Some(sig.to_vec());
    signed.eip712_signer = Some(signer.address.to_vec());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_b64_urlsafe_invalid_returns_error() {
        let bad = "not_base64!!";
        let res = decode_b64_urlsafe(bad);
        assert!(res.is_err());
    }
}

/// Insert a signed receipt with extras (legacy path without billing fields).
#[allow(dead_code)]
pub async fn insert_signed_receipt(
    db: &Db,
    signed: &SignedReceipt,
    body: &UsageReceiptBody<'_>,
    extras: &ReceiptExtras<'_>,
) -> Result<()> {
    insert_signed_receipt_billed(
        db,
        signed,
        body,
        extras,
        &BillingFields {
            price_usd: None,
            wu: None,
            multiplier: 1.0,
            price_usd_per_1k_prompt: 0.0,
            price_usd_per_1k_output: 0.0,
            price_usd_per_wu: 0.0,
            quote_id: None,
        },
    )
    .await
}

/// Insert a signed receipt with optional price_usd and wu filled.
pub async fn insert_signed_receipt_billed(
    db: &Db,
    signed: &SignedReceipt,
    body: &UsageReceiptBody<'_>,
    extras: &ReceiptExtras<'_>,
    bill: &BillingFields,
) -> Result<()> {
    sqlx::query(
        r#"
        INSERT INTO usage_receipts (
            id, project_id, api_key_id, model_id, region, started_at, ended_at, latency_ms,
            prompt_tokens, output_tokens, body_sha256, sig_kid, sig_mac_b64,
            body_keccak256, eip712_kid, eip712_sig, eip712_signer,
            endpoint, request_id, input_bytes, output_bytes, status_code,
            request_sha256, response_sha256, studio_json,
            price_usd, wu, multiplier,
            price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, quote_id,
            hedge_group
        ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
            $14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,
            $25,$26,$27,$28,$29,$30,$31,$32,$33
        )
        "#,
    )
    .bind(body.id)
    .bind(body.project_id)
    .bind(body.api_key_id)
    .bind(body.model_id)
    .bind(body.region)
    .bind(body.started_at)
    .bind(body.ended_at)
    .bind(body.latency_ms)
    .bind(body.prompt_tokens)
    .bind(body.output_tokens)
    .bind(&signed.body_sha256)
    .bind(&signed.sig_kid)
    .bind(&signed.sig_mac_b64)
    .bind(&signed.body_keccak256)
    .bind(signed.eip712_kid.map(|v| v as i16))
    .bind(&signed.eip712_sig)
    .bind(&signed.eip712_signer)
    .bind(extras.endpoint)
    .bind(extras.request_id)
    .bind(extras.input_bytes)
    .bind(extras.output_bytes)
    .bind(extras.status_code)
    .bind(&extras.request_sha256)
    .bind(&extras.response_sha256)
    .bind(&extras.studio_json)
    .bind(bill.price_usd)
    .bind(bill.wu)
    .bind(bill.multiplier)
    .bind(bill.price_usd_per_1k_prompt)
    .bind(bill.price_usd_per_1k_output)
    .bind(bill.price_usd_per_wu)
    .bind(bill.quote_id)
    .bind(extras.hedge_group)
    .execute(db)
    .await?;
    Ok(())
}

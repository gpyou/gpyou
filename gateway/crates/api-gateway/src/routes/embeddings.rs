// crates/api-gateway/src/routes/embeddings.rs
use axum::{
    extract::State,
    http::{HeaderMap, Response},
    response::IntoResponse,
    Json,
};
use tracing::{error, info};
use uuid::Uuid;

use crate::idempotency::{compute_dedup_sha, get as idem_get, put as idem_put};
use crate::pricing::price_and_wu;
use crate::receipts::{
    insert_signed_receipt_billed, load_hmac_key, sign_receipt_body, BillingFields, ReceiptExtras,
    UsageReceiptBody,
};
use crate::routes::AppState;
use crate::tokenization::count_prompt_tokens;
use crate::types::openai::EmbeddingsRequest;
use crate::{auth::ApiAuth, errors::ApiError};

#[tracing::instrument(skip_all, fields(model = %payload.model))]
pub async fn embeddings(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    headers: HeaderMap,
    Json(payload): Json<EmbeddingsRequest>,
) -> Result<impl IntoResponse, ApiError> {
    // ——— Idempotency setup ———
    let idem_key = headers
        .get("Idempotency-Key")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_owned());

    let upstream = serde_json::to_value(&payload).unwrap_or_default();
    let canonical_req = serde_json::to_vec(&upstream).unwrap_or_default();
    let dedup_sha = compute_dedup_sha(
        "POST",
        "/v1/embeddings",
        principal.project_id,
        &canonical_req,
    );

    if let Some(k) = idem_key.as_deref() {
        if let Ok(Some(cached)) = idem_get(&state.db, principal.project_id, k, &dedup_sha).await {
            let bytes = serde_json::to_vec(&cached).unwrap_or_else(|_| b"{}".to_vec());
            let resp = Response::builder()
                .status(200)
                .header("content-type", "application/json")
                .body(axum::body::Body::from(bytes))
                .map_err(|e| ApiError::Anyhow(e.into()))?;
            return Ok(resp);
        }
    }

    let started_wall = std::time::Instant::now();
    let started_at = chrono::Utc::now();

    // Forward to vLLM
    let url = format!(
        "{}/embeddings",
        state.cfg.vllm_base_url.trim_end_matches('/')
    );
    let upstream_res = state
        .http
        .post(&url)
        .header("Content-Type", "application/json")
        .body(canonical_req.clone())
        .send()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let status = upstream_res.status();
    let bytes = upstream_res
        .bytes()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let body_vec = bytes.to_vec();

    // Try to pull usage.prompt_tokens; if missing/zero, estimate from `input`
    let mut prompt_tokens: i32 = {
        let v = serde_json::from_slice::<serde_json::Value>(&body_vec).unwrap_or_default();
        v.get("usage")
            .and_then(|u| u.get("prompt_tokens"))
            .and_then(|n| n.as_i64())
            .unwrap_or(0) as i32
    };
    if prompt_tokens == 0 {
        // crude but consistent with your local tokenization util
        let input_str = match &payload.input {
            serde_json::Value::String(s) => s.clone(),
            _ => payload.input.to_string(),
        };
        prompt_tokens = count_prompt_tokens(&payload.model, &input_str).unwrap_or(0) as i32;
    }

    // ——— Receipt write (with extras + billing) ———
    let db = state.db.clone();
    let cfg = state.cfg.clone();
    let model = payload.model.clone();
    let project_id = principal.project_id;
    let api_key_id = principal.api_key_id;

    let request_id = Uuid::now_v7();
    let request_sha = {
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        h.update(&canonical_req);
        Some(h.finalize().to_vec())
    };
    let response_sha = {
        use sha2::{Digest, Sha256};
        let mut h = Sha256::new();
        h.update(&body_vec);
        Some(h.finalize().to_vec())
    };

    // idempotency cache (only for 2xx)
    if status.is_success() {
        if let Some(k) = idem_key.as_deref() {
            let response_json: serde_json::Value =
                serde_json::from_slice(&body_vec).unwrap_or(serde_json::json!({}));
            let _ = idem_put(&state.db, project_id, k, &dedup_sha, &response_json).await;
        }
    }

    let output_bytes = body_vec.len() as i32;
    let pricing = price_and_wu(
        &state.db,
        &state.redis,
        &state.cfg,
        &model,
        prompt_tokens,
        0,
        state.cfg.region.as_deref(),
        None,
        None,
        None,
    )
    .await;
    let price_usd = pricing.price_usd;
    let wu = pricing.wu;
    let multiplier = pricing.multiplier;
    let rate_prompt = pricing.price_usd_per_1k_prompt;
    let rate_output = pricing.price_usd_per_1k_output;
    let rate_wu = pricing.price_usd_per_wu;
    let quote_id = pricing.quote_id;

    tokio::spawn(async move {
        let ended_at = chrono::Utc::now();
        let latency_ms = started_wall.elapsed().as_millis() as i64;
        let id = Uuid::now_v7();

        let body = UsageReceiptBody {
            id,
            project_id,
            api_key_id,
            model_id: &model,
            region: None,
            started_at,
            ended_at,
            latency_ms,
            prompt_tokens,
            output_tokens: 0,
        };

        match load_hmac_key(&db, &cfg.hmac_active_kid).await {
            Ok(hkey) => {
                let signed = sign_receipt_body(&body, &hkey);
                let extras = ReceiptExtras {
                    endpoint: "embeddings",
                    request_id,
                    input_bytes: canonical_req.len() as i32,
                    output_bytes,
                    status_code: status.as_u16() as i32,
                    request_sha256: request_sha,
                    response_sha256: response_sha,
                    studio_json: None,
                    hedge_group: None,
                };
                let bill = BillingFields {
                    price_usd,
                    wu,
                    multiplier,
                    price_usd_per_1k_prompt: rate_prompt,
                    price_usd_per_1k_output: rate_output,
                    price_usd_per_wu: rate_wu,
                    quote_id,
                };
                if let Err(e) =
                    insert_signed_receipt_billed(&db, &signed, &body, &extras, &bill).await
                {
                    error!(error=?e, "failed to insert receipt");
                } else {
                    info!(prompt_tokens, latency_ms, price_usd=?price_usd, wu=?wu, "embeddings receipt stored");
                    // Queue webhook
                    let _ = crate::webhooks::enqueue_receipt(&db, id).await;
                }
            }
            Err(e) => error!(error=?e, "no active HMAC key"),
        }
    });

    // Attach canonical EIP-712 + optional HMAC headers
    let mut resp_builder = Response::builder()
        .status(status)
        .header("content-type", "application/json")
        .header("X-Request-ID", request_id.to_string());

    // Compute a synthetic receipt for header signing
    let ended_at_now = chrono::Utc::now();
    let receipt_id = Uuid::new_v4();
    if let Ok(hkey) = load_hmac_key(&state.db, &state.cfg.hmac_active_kid).await {
        let body_struct = UsageReceiptBody {
            id: receipt_id,
            project_id: principal.project_id,
            api_key_id: principal.api_key_id,
            model_id: &payload.model,
            region: state.cfg.region.as_deref(),
            started_at,
            ended_at: ended_at_now,
            latency_ms: started_wall.elapsed().as_millis() as i64,
            prompt_tokens,
            output_tokens: 0,
        };
        let signed = sign_receipt_body(&body_struct, &hkey);
        let mac_header = format!("hmac-sha256:{}:{}", signed.sig_kid, signed.sig_mac_b64);
        resp_builder = resp_builder.header("GPY-MAC", mac_header);
    }
    if let (Some(kid), Some(ref sk_hex)) =
        (&state.cfg.gpy_eip712_kid, &state.cfg.gpy_eip712_privkey)
    {
        if let Ok(signer) = crate::crypto::eip712::Eip712Signer::from_hex_privkey(*kid, sk_hex) {
            let body_json_bytes = match serde_json::to_vec(
                &serde_json::from_slice::<serde_json::Value>(&body_vec)
                    .unwrap_or(serde_json::json!({})),
            ) {
                Ok(v) => v,
                Err(_) => body_vec.clone(),
            };
            let msg = crate::crypto::eip712::build_message(
                receipt_id,
                principal.project_id,
                None,
                &payload.model,
                prompt_tokens as u64, // usage for embeddings = prompt tokens
                started_at,
                ended_at_now,
                &body_json_bytes,
                signer.kid,
            );
            if let Ok(digest) = crate::crypto::eip712::eip712_digest(&msg) {
                if let Ok(sig65) = signer.sign_digest(digest) {
                    let sig_hex = crate::crypto::eip712::hex_encode_lower(&sig65);
                    let hdr = format!("eip712:{}:{}", signer.kid, sig_hex);
                    let signer_hex = crate::crypto::eip712::hex_encode_lower(&signer.address);
                    resp_builder = resp_builder
                        .header("GPY-EIP712-Signature", hdr.as_str())
                        .header("GPY-EIP712-Signer", signer_hex.as_str())
                        .header("GPY-Signature", hdr)
                        .header("GPY-Signer", signer_hex);
                }
            }
        }
    }

    let resp = resp_builder
        .body(axum::body::Body::from(body_vec))
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(resp)
}

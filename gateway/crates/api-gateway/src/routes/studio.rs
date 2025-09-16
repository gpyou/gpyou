// crates/api-gateway/src/routes/studio.rs
use axum::{extract::{Path, State}, http::HeaderMap, Json};
use axum::response::Response;
use bytes::Bytes;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use serde::{Serialize, Deserialize};
use tracing::{error, info};
use uuid::Uuid;
use sqlx::Row;

use super::AppState;
use crate::{auth::{ApiAuth}, errors::ApiError};
use crate::idempotency::{compute_dedup_sha, get as idem_get, put as idem_put};
use crate::receipts::{UsageReceiptBody, load_hmac_key, sign_receipt_body, insert_signed_receipt_billed, ReceiptExtras, BillingFields};
use crate::types::studio::{StudioJobSpec, StudioEstimate, CreateStudioJobResp};
use crate::studio::wu::estimate_wu;
use crate::studio::moderation::{precheck_input, ModerationDecision, ModerationRecord};

#[derive(Serialize)]
pub struct JobStatusResp {
    job_id: Uuid,
    status: String,
    wu_estimate: Option<f64>,
    wu_final: Option<f64>,
    error: Option<String>,
}

pub async fn estimate_studio(
    State(_state): State<AppState>,
    ApiAuth(_p): ApiAuth,
    Json(spec): Json<StudioJobSpec>,
) -> Result<Json<StudioEstimate>, ApiError> {
    let wu = estimate_wu(&spec);
    let price = wu * crate::pricing::usd_per_wu();
    Ok(Json(StudioEstimate { wu_estimate: wu, price_usd: Some(price) }))
}

pub async fn create_job(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    headers: HeaderMap,
    Json(spec): Json<StudioJobSpec>,
) -> Result<Json<CreateStudioJobResp>, ApiError> {
    // ——— Idempotency (optional) ———
    let idem_key = headers.get("Idempotency-Key").and_then(|v| v.to_str().ok());
    let canonical = serde_json::to_vec(&spec).unwrap_or_default();
    let dedup_sha = compute_dedup_sha("POST", "/v1/studio/jobs", principal.project_id, &canonical);

    if let Some(k) = idem_key {
        if let Ok(Some(cached)) = idem_get(&state.db, principal.project_id, k, &dedup_sha).await {
            let v: CreateStudioJobResp = serde_json::from_value(cached).unwrap_or_else(|_| CreateStudioJobResp {
                job_id: Uuid::nil(), status: "unknown".into(),
                estimate: StudioEstimate { wu_estimate: 0.0, price_usd: Some(0.0) }
            });
            return Ok(Json(v));
        }
    }

    // ——— Moderation precheck on input prompt ———
    let (mod_decision, mod_reason, mod_forced_wm) = precheck_input(&state.cfg, spec.prompt.as_deref());
    if matches!(mod_decision, ModerationDecision::HardFail)
        && state.cfg.studio_moderation_mode.to_lowercase() == "block"
    {
        return Err(ApiError::BadRequest("blocked_by_moderation".into()));
    }

    let wu = estimate_wu(&spec);
    let price = wu * crate::pricing::usd_per_wu();
    let job_id = Uuid::now_v7();

    // Insert job row (queued)
    let spec_val = serde_json::to_value(&spec).map_err(|e| ApiError::Anyhow(e.into()))?;
    sqlx::query(
        r#"
        INSERT INTO studio_jobs (id, project_id, api_key_id, kind, model, spec, status, wu_est, created_at, queued_at)
        VALUES ($1,$2,$3,$4,$5,$6,'PENDING',$7, now(), now())
        "#,
    )
    .bind(job_id)
    .bind(principal.project_id)
    .bind(principal.api_key_id)
    .bind(match spec.kind { crate::types::studio::StudioKind::ImageGenerate => "image.generate",
                            crate::types::studio::StudioKind::ImageUpscale   => "image.upscale",
                            crate::types::studio::StudioKind::VideoGenerate  => "video.generate", })
    .bind(&spec.model)
    .bind(spec_val)
    .bind(wu)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Persist moderation record for inputs (idempotent best-effort)
    let mod_record = ModerationRecord {
        job_id,
        mode: state.cfg.studio_moderation_mode.to_lowercase(),
        decision: mod_decision,
        reason: mod_reason,
        forced_watermark: mod_forced_wm,
        ts: chrono::Utc::now(),
    };
    let _ = sqlx::query("UPDATE studio_jobs SET moderation=$2 WHERE id=$1")
        .bind(job_id)
        .bind(serde_json::to_value(&mod_record).unwrap_or(serde_json::json!({})))
        .execute(&state.db)
        .await;

    // If a session cookie is present and valid, reserve estimated credits and store reservation tx id.
    if let Some(cookie) = headers.get(axum::http::header::COOKIE).and_then(|v| v.to_str().ok()) {
        if let Some(token) = cookie.split(';').find_map(|s| s.trim().strip_prefix("session=")) {
            if let Ok(Some(sess)) = crate::auth::session::verify_session(&state.db, &state.redis, token).await {
                let credits_est = crate::billing::usd_to_credits_ceil(price, state.cfg.usd_per_credit);
                match crate::billing::ledger::reserve_for_job(&state.db, sess.user_id, job_id, credits_est).await {
                    Ok(res_tx) => {
                        let _ = sqlx::query("UPDATE studio_jobs SET reservation_tx_id=$2 WHERE id=$1")
                            .bind(job_id)
                            .bind(res_tx)
                            .execute(&state.db)
                            .await;
                    }
                    Err(e) => {
                        return Err(ApiError::Anyhow(anyhow::anyhow!(format!("insufficient credits: {e}"))));
                    }
                }
            }
        }
    }

    // Optional DEV direct-run against a single ComfyUI (for local testing)
    // Clone owned values so the spawned task has 'static captures.
    if let Some(base) = state.cfg.comfy_direct_url.clone() {
        if let Some(graph) = spec.graph_json.clone() {
            let http = state.http.clone();
            let db = state.db.clone();
            let cfg = state.cfg.clone();
            let model = spec.model.clone();
            let project_id = principal.project_id;
            let api_key_id = principal.api_key_id;
            let canonical_req = canonical.clone();

            tokio::spawn(async move {
                // Mark RUNNING
                let _ = sqlx::query("UPDATE studio_jobs SET status='RUNNING', started_at=now() WHERE id=$1")
                    .bind(job_id).execute(&db).await;

                // Submit to Comfy
                let prompt_id = match crate::studio::comfy::submit_graph(&http, &base, &graph).await {
                    Ok(pid) => pid,
                    Err(e) => {
                        error!(error=?e, "comfy submit failed");
                        let _ = sqlx::query("UPDATE studio_jobs SET status='FAILED', error=$2 WHERE id=$1")
                            .bind(job_id).bind(format!("{e:?}")).execute(&db).await;
                        return;
                    }
                };

                info!(?prompt_id, ?job_id, "studio job submitted (dev-direct)");

                // v0: we don't poll results; mark COMPLETED immediately with wu_final = wu_est
                let _ = sqlx::query(
                    "UPDATE studio_jobs SET status='COMPLETED', ended_at=now(), wu_final=wu_est WHERE id=$1",
                )
                .bind(job_id)
                .execute(&db)
                .await;

                // ——— Write a usage receipt (endpoint = 'studio') ———
                let started_at = chrono::Utc::now(); // best-effort
                let ended_at = chrono::Utc::now();
                let latency_ms = 0i64;

                let body = UsageReceiptBody {
                    id: Uuid::now_v7(),
                    project_id,
                    api_key_id,
                    model_id: &model,
                    region: None,
                    started_at,
                    ended_at,
                    latency_ms,
                    prompt_tokens: 0,
                    output_tokens: 0,
                };

                // Hashes of request/response (no response body here)
                let request_sha = {
                    use sha2::{Digest, Sha256};
                    let mut h = Sha256::new();
                    h.update(&canonical_req);
                    Some(h.finalize().to_vec())
                };
                let response_sha = None::<Vec<u8>>;

                match load_hmac_key(&db, &cfg.hmac_active_kid).await {
                    Ok(hkey) => {
                        let signed = sign_receipt_body(&body, &hkey);
                        let extras = ReceiptExtras {
                            endpoint: "studio",
                            request_id: job_id, // reuse job_id as logical request id
                            input_bytes: canonical_req.len() as i32,
                            output_bytes: 0,
                            status_code: 200,
                            request_sha256: request_sha,
                            response_sha256: response_sha,
                            studio_json: {
                                let row = sqlx::query("SELECT moderation FROM studio_jobs WHERE id=$1")
                                    .bind(job_id)
                                    .fetch_optional(&db)
                                    .await
                                    .ok()
                                    .flatten();
                                row.and_then(|r| r.try_get::<serde_json::Value, _>("moderation").ok())
                            },
                            hedge_group: None,
                        };
                        let base_pricing = crate::pricing::for_model(&model);
                        let bill = BillingFields {
                            price_usd: Some(price),
                            wu: Some(wu),
                            multiplier: 1.0,
                            price_usd_per_1k_prompt: base_pricing.usd_per_1k_prompt,
                            price_usd_per_1k_output: base_pricing.usd_per_1k_output,
                            price_usd_per_wu: crate::pricing::usd_per_wu(),
                            quote_id: None,
                        };

                        if let Err(e) = insert_signed_receipt_billed(&db, &signed, &body, &extras, &bill).await {
                            error!(error=?e, "studio receipt insert failed");
                        } else {
                            let _ = crate::webhooks::enqueue_receipt(&db, body.id).await;
                            info!(?job_id, ?wu, "studio receipt stored");
                        }
                    }
                    Err(e) => error!(error=?e, "no active HMAC key for studio receipt"),
                }
            });
        }
    }

    let resp = CreateStudioJobResp {
        job_id,
        status: "PENDING".into(),
        estimate: StudioEstimate { wu_estimate: wu, price_usd: Some(price) },
    };

    // Notify SSE listeners (early)
    crate::studio::events::publish_status(job_id, "PENDING");

    // Notify connected providers over WebSocket (hybrid push/pull)
    {
        let kind = match spec.kind { crate::types::studio::StudioKind::ImageGenerate => "image.generate",
                                      crate::types::studio::StudioKind::ImageUpscale   => "image.upscale",
                                      crate::types::studio::StudioKind::VideoGenerate  => "video.generate", };
        let payload = serde_json::json!({
            "type": "job_available",
            "job_id": job_id, // informational: providers still call heartbeat for assignment
            "kind": kind,
            "model": spec.model,
        }).to_string();
        // Fire-and-forget broadcast; providers will self-filter and then call heartbeat
        let _ = state.ws.broadcast_text(&payload).await;
    }

    // idempotency store
    if let Some(k) = idem_key {
        match serde_json::to_value(&resp) {
            Ok(v) => { let _ = idem_put(&state.db, principal.project_id, k, &dedup_sha, &v).await; }
            Err(e) => { tracing::error!(error=?e, "failed to serialize studio idempotency response"); }
        }
    }

    Ok(Json(resp))
}

// Convenience endpoint: POST /v1/studio/image.generate — accepts minimal payload with prompt
#[derive(Deserialize)]
pub struct ImageGenerateReq {
    pub prompt: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub steps: Option<u32>,
}

pub async fn image_generate(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    headers: HeaderMap,
    Json(req): Json<ImageGenerateReq>,
) -> Result<Json<CreateStudioJobResp>, ApiError> {
    // Map to StudioJobSpec
    let spec = StudioJobSpec {
        kind: crate::types::studio::StudioKind::ImageGenerate,
        model: req.model.unwrap_or_else(|| "sdxl-1.0".to_string()),
        prompt: Some(req.prompt),
        width: req.width.unwrap_or(1024),
        height: req.height.unwrap_or(1024),
        steps: req.steps,
        batch: None,
        upscale_factor: None,
        graph_json: None,
    };
    // reuse create handler
    create_job(State(state), ApiAuth(principal), headers, Json(spec)).await
}

/// Server-sent events: live job updates (status/progress) with heartbeats.
pub async fn job_events(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Path(job_id): Path<Uuid>,
    ) -> Result<Response, ApiError> {
    // Authorize job belongs to project
    let row = sqlx::query("SELECT id, status::text AS status FROM studio_jobs WHERE id=$1 AND project_id=$2")
        .bind(job_id)
        .bind(principal.project_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    if row.is_none() {
        // Not found or forbidden
        return Err(ApiError::Anyhow(anyhow::anyhow!("not found")));
    }

    let (tx, rx) = mpsc::channel::<Result<Bytes, reqwest::Error>>(32);

    // Spawn bridge task: subscribe to hub + periodically ping + initial status
    tokio::spawn({
        let db = state.db.clone();
        async move {
            let mut first = true;
            let mut last_status: Option<String> = None;
            // Initial status emit
            if let Ok(Some(r)) = sqlx::query("SELECT status::text AS status FROM studio_jobs WHERE id=$1")
                .bind(job_id)
                .fetch_optional(&db)
                .await
            {
                let status: String = r.get("status");
                last_status = Some(status.clone());
                let payload = serde_json::json!({"job_id": job_id, "status": status, "ts": chrono::Utc::now()});
                let _ = tx.send(Ok(Bytes::from(format!("event: status\ndata: {}\n\n", payload.to_string())))).await;
            }

            let mut rx_b = crate::studio::events::subscribe(job_id);
            let mut hb = tokio::time::interval(std::time::Duration::from_secs(3));
            hb.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

            loop {
                tokio::select! {
                    _ = hb.tick() => {
                        let _ = tx.send(Ok(Bytes::from("event: ping\ndata: {}\n\n")) ).await;
                        // Also poll job status until terminal state as a fallback in case of missed events
                        if let Ok(Some(r)) = sqlx::query("SELECT status::text AS status, ended_at FROM studio_jobs WHERE id=$1")
                            .bind(job_id).fetch_optional(&db).await
                        {
                            let status: String = r.get("status");
                            if first || last_status.as_deref() != Some(&status) {
                                let payload = serde_json::json!({"job_id": job_id, "status": status, "ts": chrono::Utc::now()});
                                let _ = tx.send(Ok(Bytes::from(format!("event: status\ndata: {}\n\n", payload.to_string())))).await;
                                last_status = Some(status);
                                first = false;
                            }
                            let ended_at: Option<chrono::DateTime<chrono::Utc>> = r.try_get("ended_at").ok().flatten();
                            if ended_at.is_some() { break; }
                        }
                    }
                    msg = rx_b.recv() => {
                        match msg {
                            Ok(b) => { let _ = tx.send(Ok(b)).await; }
                            Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => { /* drop lagged */ }
                            Err(tokio::sync::broadcast::error::RecvError::Closed) => { break; }
                        }
                    }
                }
            }
        }
    });

    let body = axum::body::Body::from_stream(ReceiverStream::new(rx));
    let response = Response::builder()
        .status(200)
        .header("content-type", "text/event-stream")
        .header("cache-control", "no-cache")
        .header("x-accel-buffering", "no")
        .body(body)
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(response)
}

pub async fn job_status(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Path(job_id): Path<Uuid>,
) -> Result<Json<JobStatusResp>, ApiError> {
    let row = sqlx::query(
        r#"
        SELECT status, wu_est, wu_final, error
        FROM studio_jobs
        WHERE id = $1 AND project_id = $2
        "#,
    )
    .bind(job_id)
    .bind(principal.project_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Some(r) = row {
        Ok(Json(JobStatusResp {
            job_id,
            status: r.get::<String, _>("status"),
            wu_estimate: r.try_get::<Option<f64>, _>("wu_est").ok().flatten(),
            wu_final: r.try_get::<Option<f64>, _>("wu_final").ok().flatten(),
            error: r.try_get::<Option<String>, _>("error").ok().flatten(),
        }))
    } else {
        Err(ApiError::Anyhow(anyhow::anyhow!("not found")))
    }
}

// —— Storage: presigned upload URL ——
#[derive(Deserialize)]
pub struct UploadUrlReq {
    pub job_id: Uuid,
    pub kind: String,                 // 'input' | 'output'
    pub content_type: String,
    #[serde(default)]
    pub size_hint: Option<i64>,
    #[serde(default)]
    pub sha256: Option<String>,       // optional integrity metadata
}

#[derive(Serialize)]
pub struct UploadUrlResp {
    pub url: String,
    pub headers: std::collections::HashMap<String, String>,
    pub object_key: String,
    pub bucket: String,
    pub expires_at: chrono::DateTime<chrono::Utc>,
}

pub async fn upload_url(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Json(req): Json<UploadUrlReq>,
) -> Result<Json<UploadUrlResp>, ApiError> {
    // Authorize: job must belong to caller's project
    let row = sqlx::query("SELECT project_id FROM studio_jobs WHERE id=$1")
        .bind(req.job_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if row.as_ref().map(|r| r.get::<Uuid, _>("project_id")) != Some(principal.project_id) {
        return Err(ApiError::Anyhow(anyhow::anyhow!("forbidden")));
    }

    let (bucket, ttl_days) = if req.kind.to_lowercase() == "input" {
        (state.cfg.s3_bucket_inputs.clone(), state.cfg.studio_input_ttl_days)
    } else {
        (state.cfg.s3_bucket_outputs.clone(), state.cfg.studio_output_ttl_days)
    };
    let bucket = bucket.ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("missing bucket config")))?;

    // Derive object key
    let object_key = format!("studio/{}/{}", req.job_id, Uuid::now_v7());
    let presigned = crate::storage::s3::presign_put(&state.cfg, &bucket, &object_key, &req.content_type, req.sha256.as_deref()).await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let expires_at = chrono::Utc::now() + chrono::Duration::days(ttl_days as i64);

    // Insert/Upsert asset row
    sqlx::query(
        r#"INSERT INTO studio_assets (id, job_id, kind, bucket, object_key, bytes, content_type, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (id) DO NOTHING
        "#)
        .bind(Uuid::now_v7())
        .bind(req.job_id)
        .bind(req.kind.to_lowercase())
        .bind(&bucket)
        .bind(&object_key)
        .bind(req.size_hint.unwrap_or(0))
        .bind(&req.content_type)
        .bind(expires_at)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(UploadUrlResp { url: presigned.url, headers: presigned.headers, object_key, bucket, expires_at }))
}

// —— Storage: presigned download URL ——
#[derive(Deserialize)]
pub struct DownloadUrlQuery { pub job_id: Uuid, pub file: String }

#[derive(Serialize)]
pub struct DownloadUrlResp { pub url: String }

pub async fn download_url(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    axum::extract::Query(q): axum::extract::Query<DownloadUrlQuery>,
) -> Result<Json<DownloadUrlResp>, ApiError> {
    // AuthZ: job must belong to caller's project
    let row = sqlx::query(
        "SELECT a.bucket, a.object_key, a.content_type, a.bytes, j.project_id FROM studio_assets a JOIN studio_jobs j ON j.id = a.job_id WHERE a.job_id=$1 AND a.object_key=$2",
    )
    .bind(q.job_id)
    .bind(&q.file)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let Some(r) = row else { return Err(ApiError::Anyhow(anyhow::anyhow!("not found"))); };
    let project_id: Uuid = r.get("project_id");
    if project_id != principal.project_id { return Err(ApiError::Anyhow(anyhow::anyhow!("forbidden"))); }
    let bucket: String = r.get("bucket");
    let key: String = r.get("object_key");
    let content_type: Option<String> = r.try_get("content_type").ok();
    let size_bytes: Option<i64> = r.try_get("bytes").ok();

    // Moderation gate: compute if missing, then enforce
    let rec = crate::studio::moderation::moderate_outputs(&state.db, &state.cfg, q.job_id).await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if matches!(rec.decision, crate::studio::moderation::ModerationDecision::HardFail) {
        return Err(ApiError::BadRequest("blocked_by_moderation".into()));
    }

    let mut target_bucket = bucket.clone();
    let mut target_key = key.clone();
    // Watermark policy
    let require_wm = state.cfg.studio_require_watermark || rec.forced_watermark;
    if require_wm {
        if let Some(ct) = content_type.as_deref() {
            // Derive a wm key near original
            let wm_key = if let Some(dot) = key.rfind('.') { format!("{}-wm{}", &key[..dot], &key[dot..]) } else { format!("{}-wm", key) };
            // Check if already exists in DB
            let exists = sqlx::query("SELECT 1 FROM studio_assets WHERE job_id=$1 AND object_key=$2")
                .bind(q.job_id)
                .bind(&wm_key)
                .fetch_optional(&state.db)
                .await
                .map_err(|e| ApiError::Anyhow(e.into()))?
                .is_some();
            if !exists {
                // Try to generate and upload watermark variant
                use crate::studio::watermark::{detect_media_kind, MediaKind};
                let kind = detect_media_kind(ct);
                match crate::storage::s3::get_object_bytes(&state.cfg, &bucket, &key).await {
                    Ok(bytes) => {
                        let wm_bytes: Vec<u8> = match kind {
                            MediaKind::Image => crate::studio::watermark::watermark_image_bytes(&bytes, ct, q.job_id).unwrap_or_else(|_| bytes.to_vec()),
                            MediaKind::Video => crate::studio::watermark::watermark_video_bytes(&state.cfg, &bytes, ct, q.job_id).unwrap_or_else(|_| bytes.to_vec()),
                            MediaKind::Other => bytes.to_vec(),
                        };
                        let ctype = if matches!(kind, MediaKind::Video) { "video/mp4" } else { ct };
                        if let Err(e) = crate::storage::s3::put_object_bytes(&state.cfg, &bucket, &wm_key, ctype, bytes::Bytes::from(wm_bytes.clone())).await {
                            tracing::error!(error=?e, ?q.job_id, "failed to upload watermarked variant");
                        } else {
                            // Insert new asset row best-effort (with same expiry policy)
                            let expires_at = chrono::Utc::now() + chrono::Duration::days(state.cfg.studio_output_ttl_days as i64);
                            let _ = sqlx::query(
                                r#"INSERT INTO studio_assets (id, job_id, kind, bucket, object_key, bytes, content_type, expires_at, watermarked)
                                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)
                                   ON CONFLICT (id) DO NOTHING"#
                            )
                            .bind(Uuid::now_v7())
                            .bind(q.job_id)
                            .bind("output")
                            .bind(&bucket)
                            .bind(&wm_key)
                            .bind(wm_bytes.len() as i64)
                            .bind(ctype)
                            .bind(expires_at)
                            .execute(&state.db)
                            .await;
                            target_key = wm_key;
                        }
                    }
                    Err(e) => {
                        tracing::error!(error=?e, ?q.job_id, "failed to fetch original for watermark");
                    }
                }
            } else {
                target_key = wm_key;
            }
        }
    }

    let presigned = crate::storage::s3::presign_get(&state.cfg, &target_bucket, &target_key).await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(DownloadUrlResp { url: presigned.url }))
}

pub async fn job_cancel(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Path(job_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let mut tx = state.db.begin().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    // Ensure ownership
    let row = sqlx::query("SELECT 1 FROM studio_jobs WHERE id=$1 AND project_id=$2")
        .bind(job_id)
        .bind(principal.project_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if row.is_none() { return Err(ApiError::Anyhow(anyhow::anyhow!("not found"))); }

    sqlx::query("UPDATE studio_jobs SET status='CANCELED', ended_at=now() WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')")
        .bind(job_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    sqlx::query("UPDATE studio_leases SET status='CANCELED', completed_at=now() WHERE job_id=$1 AND status IN ('ASSIGNED','RUNNING')")
        .bind(job_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;

    // Fan out status update
    crate::studio::events::publish_status(job_id, "CANCELED");

    Ok(Json(serde_json::json!({"status":"ok"})))
}

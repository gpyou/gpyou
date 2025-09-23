// crates/api-gateway/src/routes/studio.rs
use axum::response::Response;
use axum::{
    extract::{Path, State},
    http::HeaderMap,
    Json,
};
use bytes::Bytes;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use tracing::{error, info};
use uuid::Uuid;

use super::AppState;
use crate::idempotency::{compute_dedup_sha, get as idem_get, put as idem_put};
use crate::receipts::{
    insert_signed_receipt_billed, load_hmac_key, sign_receipt_body, BillingFields, ReceiptExtras,
    UsageReceiptBody,
};
use crate::studio::wu::estimate_wu;
use crate::types::studio::{CreateStudioJobResp, StudioEstimate, StudioJobSpec};
use crate::{auth::ApiAuth, errors::ApiError};

const DEFAULT_VAULT_QUOTA_BYTES: i64 = 10_000_000_000; // 10 GB baseline quota

#[derive(Serialize)]
pub struct JobStatusResp {
    pub id: Uuid,
    pub status: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub updated_at: chrono::DateTime<chrono::Utc>,
    pub meta: serde_json::Value,
}

pub async fn estimate_studio(
    State(_state): State<AppState>,
    ApiAuth(_p): ApiAuth,
    Json(spec): Json<StudioJobSpec>,
) -> Result<Json<StudioEstimate>, ApiError> {
    let wu = estimate_wu(&spec);
    let price = wu * crate::pricing::usd_per_wu();
    Ok(Json(StudioEstimate {
        wu_estimate: wu,
        price_usd: Some(price),
    }))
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
            let v: CreateStudioJobResp =
                serde_json::from_value(cached).unwrap_or_else(|_| CreateStudioJobResp {
                    job_id: Uuid::nil(),
                    status: "unknown".into(),
                    estimate: StudioEstimate {
                        wu_estimate: 0.0,
                        price_usd: Some(0.0),
                    },
                });
            return Ok(Json(v));
        }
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

    // If a session cookie is present and valid, reserve estimated credits and store reservation tx id.
    if let Some(cookie) = headers
        .get(axum::http::header::COOKIE)
        .and_then(|v| v.to_str().ok())
    {
        if let Some(token) = cookie
            .split(';')
            .find_map(|s| s.trim().strip_prefix("session="))
        {
            if let Ok(Some(sess)) =
                crate::auth::session::verify_session(&state.db, &state.redis, token).await
            {
                let credits_est =
                    crate::billing::usd_to_credits_ceil(price, state.cfg.usd_per_credit);
                match crate::billing::ledger::reserve_for_job(
                    &state.db,
                    sess.user_id,
                    job_id,
                    credits_est,
                )
                .await
                {
                    Ok(res_tx) => {
                        let _ =
                            sqlx::query("UPDATE studio_jobs SET reservation_tx_id=$2 WHERE id=$1")
                                .bind(job_id)
                                .bind(res_tx)
                                .execute(&state.db)
                                .await;
                    }
                    Err(e) => {
                        return Err(ApiError::Anyhow(anyhow::anyhow!(format!(
                            "insufficient credits: {e}"
                        ))));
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
                let _ = sqlx::query(
                    "UPDATE studio_jobs SET status='RUNNING', started_at=now() WHERE id=$1",
                )
                .bind(job_id)
                .execute(&db)
                .await;

                // Submit to Comfy
                let prompt_id = match crate::studio::comfy::submit_graph(&http, &base, &graph).await
                {
                    Ok(pid) => pid,
                    Err(e) => {
                        error!(error=?e, "comfy submit failed");
                        if sqlx::query(
                            "UPDATE studio_jobs SET status='FAILED', error=$2 WHERE id=$1",
                        )
                        .bind(job_id)
                        .bind(format!("{e:?}"))
                        .execute(&db)
                        .await
                        .is_ok()
                        {
                            crate::studio::events::close(job_id);
                        }
                        return;
                    }
                };

                info!(?prompt_id, ?job_id, "studio job submitted (dev-direct)");

                // v0: we don't poll results; mark COMPLETED immediately with wu_final = wu_est
                if sqlx::query(
                    "UPDATE studio_jobs SET status='COMPLETED', ended_at=now(), wu_final=wu_est WHERE id=$1",
                )
                .bind(job_id)
                .execute(&db)
                .await
                .is_ok()
                {
                    crate::studio::events::close(job_id);
                }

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
                                let row =
                                    sqlx::query("SELECT moderation FROM studio_jobs WHERE id=$1")
                                        .bind(job_id)
                                        .fetch_optional(&db)
                                        .await
                                        .ok()
                                        .flatten();
                                row.and_then(|r| {
                                    r.try_get::<serde_json::Value, _>("moderation").ok()
                                })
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

                        if let Err(e) =
                            insert_signed_receipt_billed(&db, &signed, &body, &extras, &bill).await
                        {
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
        estimate: StudioEstimate {
            wu_estimate: wu,
            price_usd: Some(price),
        },
    };

    // Notify SSE listeners (early)
    crate::studio::events::publish_status(job_id, "PENDING");

    // Notify connected providers over WebSocket (hybrid push/pull)
    {
        let kind = match spec.kind {
            crate::types::studio::StudioKind::ImageGenerate => "image.generate",
            crate::types::studio::StudioKind::ImageUpscale => "image.upscale",
            crate::types::studio::StudioKind::VideoGenerate => "video.generate",
        };
        let payload = serde_json::json!({
            "type": "job_available",
            "job_id": job_id, // informational: providers still call heartbeat for assignment
            "kind": kind,
            "model": spec.model,
        })
        .to_string();
        // Fire-and-forget broadcast; providers will self-filter and then call heartbeat
        let _ = state.ws.broadcast_text(&payload).await;
    }

    // idempotency store
    if let Some(k) = idem_key {
        match serde_json::to_value(&resp) {
            Ok(v) => {
                let _ = idem_put(&state.db, principal.project_id, k, &dedup_sha, &v).await;
            }
            Err(e) => {
                tracing::error!(error=?e, "failed to serialize studio idempotency response");
            }
        }
    }

    Ok(Json(resp))
}

/// Server-sent events: live job updates (status/progress) with heartbeats.
pub async fn job_events(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Path(job_id): Path<Uuid>,
) -> Result<Response, ApiError> {
    // Authorize job belongs to project
    let row = sqlx::query(
        "SELECT id, status::text AS status FROM studio_jobs WHERE id=$1 AND project_id=$2",
    )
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
            if let Ok(Some(r)) =
                sqlx::query("SELECT status::text AS status FROM studio_jobs WHERE id=$1")
                    .bind(job_id)
                    .fetch_optional(&db)
                    .await
            {
                let status: String = r.get("status");
                last_status = Some(status.clone());
                let payload = serde_json::json!({"job_id": job_id, "status": status, "ts": chrono::Utc::now()});
                let _ = tx
                    .send(Ok(Bytes::from(format!(
                        "event: status\ndata: {}\n\n",
                        payload.to_string()
                    ))))
                    .await;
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

fn map_status(s: &str) -> String {
    match s.to_ascii_uppercase().as_str() {
        "PENDING" => "queued".into(),
        "ASSIGNED" => "assigned".into(),
        "RUNNING" => "running".into(),
        "COMPLETED" => "completed".into(),
        "FAILED" | "CANCELED" => "failed".into(),
        other => other.to_lowercase(),
    }
}

pub async fn job_status(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Path(job_id): Path<Uuid>,
) -> Result<Json<JobStatusResp>, ApiError> {
    let row = sqlx::query(
        r#"
        SELECT status::text AS status, created_at, COALESCE(ended_at, started_at, queued_at, created_at) AS updated_at,
               wu_est, wu_final, error, model, kind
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
        let status = map_status(&r.get::<String, _>("status"));
        let created_at = r.get::<chrono::DateTime<chrono::Utc>, _>("created_at");
        let updated_at = r.get::<chrono::DateTime<chrono::Utc>, _>("updated_at");
        let meta = serde_json::json!({
            "wu_estimate": r.try_get::<Option<f64>, _>("wu_est").ok().flatten(),
            "wu_final": r.try_get::<Option<f64>, _>("wu_final").ok().flatten(),
            "error": r.try_get::<Option<String>, _>("error").ok().flatten(),
            "model": r.try_get::<Option<String>, _>("model").ok().flatten(),
            "kind": r.try_get::<Option<String>, _>("kind").ok().flatten(),
        });
        Ok(Json(JobStatusResp {
            id: job_id,
            status,
            created_at,
            updated_at,
            meta,
        }))
    } else {
        Err(ApiError::Anyhow(anyhow::anyhow!("not found")))
    }
}

// —— Storage: presigned upload URL ——
#[derive(Deserialize)]
pub struct UploadUrlReq {
    pub job_id: Uuid,
    pub kind: String, // 'input' | 'output'
    pub content_type: String,
    #[serde(default)]
    pub size_hint: Option<i64>,
    #[serde(default)]
    pub sha256: Option<String>, // optional integrity metadata
}

#[derive(Serialize)]
pub struct UploadUrlResp {
    pub url: String,
    pub headers: std::collections::HashMap<String, String>,
    pub object_key: String,
    pub bucket: String,
    pub expires_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Deserialize)]
pub struct UploadVerifyReq {
    pub job_id: Uuid,
    pub object_key: String,
    pub size_bytes: i64,
}

#[derive(Debug, Serialize)]
pub struct UploadVerifyResp {
    pub status: String,
    pub usage_bytes: i64,
    pub quota_bytes: i64,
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
        (
            state.cfg.s3_bucket_inputs.clone(),
            state.cfg.studio_input_ttl_days,
        )
    } else {
        (
            state.cfg.s3_bucket_outputs.clone(),
            state.cfg.studio_output_ttl_days,
        )
    };
    let bucket =
        bucket.ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("missing bucket config")))?;

    // Derive object key
    let object_key = format!("studio/{}/{}", req.job_id, Uuid::now_v7());
    let presigned = crate::storage::s3::presign_put(
        &state.cfg,
        &bucket,
        &object_key,
        &req.content_type,
        req.sha256.as_deref(),
    )
    .await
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

    Ok(Json(UploadUrlResp {
        url: presigned.url,
        headers: presigned.headers,
        object_key,
        bucket,
        expires_at,
    }))
}

pub async fn upload_verify(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Json(req): Json<UploadVerifyReq>,
) -> Result<Json<UploadVerifyResp>, ApiError> {
    if req.size_bytes < 0 {
        return Err(ApiError::BadRequest(
            "size_bytes must be non-negative".into(),
        ));
    }

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let row = sqlx::query(
        "SELECT a.kind, j.project_id FROM studio_assets a JOIN studio_jobs j ON j.id = a.job_id WHERE a.job_id=$1 AND a.object_key=$2 FOR UPDATE",
    )
    .bind(req.job_id)
    .bind(&req.object_key)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let Some(row) = row else {
        let _ = tx.rollback().await;
        return Err(ApiError::NotFound("asset not found".into()));
    };

    let project_id: Uuid = row.get("project_id");
    if project_id != principal.project_id {
        let _ = tx.rollback().await;
        return Err(ApiError::Forbidden);
    }
    let asset_kind: String = row.get("kind");

    sqlx::query("UPDATE studio_assets SET bytes=$3 WHERE job_id=$1 AND object_key=$2")
        .bind(req.job_id)
        .bind(&req.object_key)
        .bind(req.size_bytes)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let usage: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(a.bytes), 0) FROM studio_assets a JOIN studio_jobs j ON j.id = a.job_id WHERE j.project_id = $1 AND a.kind = 'output'",
    )
    .bind(project_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if asset_kind == "output" && usage > DEFAULT_VAULT_QUOTA_BYTES {
        let _ = tx.rollback().await;
        return Err(ApiError::PayloadTooLarge("vault_quota_exceeded".into()));
    }

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(UploadVerifyResp {
        status: "ok".into(),
        usage_bytes: usage,
        quota_bytes: DEFAULT_VAULT_QUOTA_BYTES,
    }))
}

// —— Storage: presigned download URL ——
#[derive(Deserialize)]
pub struct DownloadUrlQuery {
    pub job_id: Uuid,
    pub file: String,
}

#[derive(Serialize)]
pub struct DownloadUrlResp {
    pub url: String,
}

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

    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("not found")));
    };
    let project_id: Uuid = r.get("project_id");
    if project_id != principal.project_id {
        return Err(ApiError::Anyhow(anyhow::anyhow!("forbidden")));
    }
    let bucket: String = r.get("bucket");
    let key: String = r.get("object_key");
    let content_type: Option<String> = r.try_get("content_type").ok();

    // Moderation gate: compute if missing, then enforce
    let rec = crate::studio::moderation::moderate_outputs(&state.db, &state.cfg, q.job_id)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if matches!(
        rec.decision,
        crate::studio::moderation::ModerationDecision::HardFail
    ) {
        return Err(ApiError::BadRequest("blocked_by_moderation".into()));
    }

    let target_bucket = bucket.clone();
    let mut target_key = key.clone();
    // Watermark policy
    let require_wm = state.cfg.studio_require_watermark || rec.forced_watermark;
    if require_wm {
        if let Some(ct) = content_type.as_deref() {
            // Derive a wm key near original
            let wm_key = if let Some(dot) = key.rfind('.') {
                format!("{}-wm{}", &key[..dot], &key[dot..])
            } else {
                format!("{}-wm", key)
            };
            // Check if already exists in DB
            let exists =
                sqlx::query("SELECT 1 FROM studio_assets WHERE job_id=$1 AND object_key=$2")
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
                            MediaKind::Image => crate::studio::watermark::watermark_image_bytes(
                                &bytes, ct, q.job_id,
                            )
                            .unwrap_or_else(|_| bytes.to_vec()),
                            MediaKind::Video => crate::studio::watermark::watermark_video_bytes(
                                &state.cfg, &bytes, ct, q.job_id,
                            )
                            .unwrap_or_else(|_| bytes.to_vec()),
                            MediaKind::Other => bytes.to_vec(),
                        };
                        let ctype = if matches!(kind, MediaKind::Video) {
                            "video/mp4"
                        } else {
                            ct
                        };
                        if let Err(e) = crate::storage::s3::put_object_bytes(
                            &state.cfg,
                            &bucket,
                            &wm_key,
                            ctype,
                            bytes::Bytes::from(wm_bytes.clone()),
                        )
                        .await
                        {
                            tracing::error!(error=?e, ?q.job_id, "failed to upload watermarked variant");
                        } else {
                            // Insert new asset row best-effort (with same expiry policy)
                            let expires_at = chrono::Utc::now()
                                + chrono::Duration::days(state.cfg.studio_output_ttl_days as i64);
                            let _ = sqlx::query(
                                r#"INSERT INTO studio_assets (id, job_id, kind, bucket, object_key, bytes, content_type, expires_at)
                                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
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

    let presigned = crate::storage::s3::presign_get(&state.cfg, &target_bucket, &target_key)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(DownloadUrlResp { url: presigned.url }))
}

pub async fn job_cancel(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Path(job_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    // Ensure ownership
    let row = sqlx::query("SELECT 1 FROM studio_jobs WHERE id=$1 AND project_id=$2")
        .bind(job_id)
        .bind(principal.project_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if row.is_none() {
        return Err(ApiError::Anyhow(anyhow::anyhow!("not found")));
    }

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
    crate::studio::events::close(job_id);

    Ok(Json(serde_json::json!({"status":"ok"})))
}

pub async fn job_asset_bytes(db: &crate::db::Db, job_id: Uuid) -> Result<(i64, i64), sqlx::Error> {
    let row = sqlx::query(
        "SELECT \
            COALESCE(SUM(CASE WHEN kind = 'input' THEN bytes ELSE 0 END), 0) AS input_bytes, \
            COALESCE(SUM(CASE WHEN kind = 'output' THEN bytes ELSE 0 END), 0) AS output_bytes \
         FROM studio_assets \
         WHERE job_id = $1",
    )
    .bind(job_id)
    .fetch_one(db)
    .await?;

    let input_bytes: i64 = row.get("input_bytes");
    let output_bytes: i64 = row.get("output_bytes");
    Ok((input_bytes, output_bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{extract::State, Json};
    use sqlx::postgres::PgPoolOptions;

    use crate::{
        auth::api::{ApiAuth, ApiPrincipal},
        config::Config,
        routes::AppState,
    };

    async fn setup_state() -> Option<(AppState, ApiPrincipal)> {
        let db_url = match std::env::var("TEST_DATABASE_URL") {
            Ok(url) => url,
            Err(_) => return None,
        };

        let db = PgPoolOptions::new()
            .max_connections(5)
            .connect(&db_url)
            .await
            .expect("connect test database");

        sqlx::migrate!("../../migrations")
            .run(&db)
            .await
            .expect("run migrations");

        let project_id = Uuid::now_v7();
        sqlx::query("INSERT INTO projects (id, name) VALUES ($1,$2)")
            .bind(project_id)
            .bind(format!("test-{project_id}"))
            .execute(&db)
            .await
            .expect("insert project");

        let mut cfg = Config::default();
        cfg.database_url = db_url.clone();
        cfg.redis_url = "redis://127.0.0.1:65535".into();
        cfg.dev_override_api_key = Some("override".into());

        let http = reqwest::Client::builder()
            .build()
            .expect("build reqwest client");
        let redis = crate::redis::connect(&cfg.redis_url)
            .await
            .expect("create redis pool");
        let redis_client = redis::Client::open(cfg.redis_url.clone()).expect("build redis client");
        let ws = crate::ws::ProviderHub::new(redis.clone(), redis_client);

        let state = AppState {
            db: db.clone(),
            cfg,
            http,
            redis,
            ws,
            epoch_storage: None,
        };

        let principal = ApiPrincipal {
            project_id,
            api_key_id: Uuid::now_v7(),
            rl_refill: 1,
            rl_burst: 60,
            prefix: "testkey".into(),
        };

        Some((state, principal))
    }

    async fn insert_job(state: &AppState, principal: &ApiPrincipal) -> Uuid {
        let job_id = Uuid::now_v7();
        sqlx::query(
            "INSERT INTO studio_jobs (id, project_id, kind, model, spec, status, created_at) \
             VALUES ($1,$2,$3,$4,$5,'PENDING', now())",
        )
        .bind(job_id)
        .bind(principal.project_id)
        .bind("image.generate")
        .bind("test-model")
        .bind(serde_json::json!({}))
        .execute(&state.db)
        .await
        .expect("insert studio job");
        job_id
    }

    async fn insert_asset(
        db: &crate::db::Db,
        job_id: Uuid,
        kind: &str,
        object_key: &str,
        bytes: i64,
    ) {
        let expires_at = chrono::Utc::now() + chrono::Duration::days(1);
        sqlx::query(
            "INSERT INTO studio_assets (id, job_id, kind, bucket, object_key, bytes, content_type, expires_at) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        )
        .bind(Uuid::now_v7())
        .bind(job_id)
        .bind(kind)
        .bind("bucket")
        .bind(object_key)
        .bind(bytes)
        .bind("application/octet-stream")
        .bind(expires_at)
        .execute(db)
        .await
        .expect("insert studio asset");
    }

    async fn cleanup(state: &AppState, principal: &ApiPrincipal, job_id: Uuid) {
        let _ = sqlx::query("DELETE FROM studio_jobs WHERE id=$1")
            .bind(job_id)
            .execute(&state.db)
            .await;
        let _ = sqlx::query("DELETE FROM projects WHERE id=$1")
            .bind(principal.project_id)
            .execute(&state.db)
            .await;
    }

    #[tokio::test]
    async fn upload_verify_updates_usage_and_quota_response() {
        let Some((state, principal)) = setup_state().await else {
            eprintln!("skipping upload_verify_updates_usage_and_quota_response; TEST_DATABASE_URL not set");
            return;
        };

        let job_id = insert_job(&state, &principal).await;

        let existing_key = format!("studio/{}/{}", job_id, Uuid::now_v7());
        let verify_key = format!("studio/{}/{}", job_id, Uuid::now_v7());
        insert_asset(&state.db, job_id, "output", &existing_key, 50).await;
        insert_asset(&state.db, job_id, "output", &verify_key, 0).await;

        let req = UploadVerifyReq {
            job_id,
            object_key: verify_key.clone(),
            size_bytes: 150,
        };

        let Json(resp) = upload_verify(State(state.clone()), ApiAuth(principal.clone()), Json(req))
            .await
            .expect("upload_verify response");

        assert_eq!(resp.status, "ok");
        assert_eq!(resp.usage_bytes, 200);
        assert_eq!(resp.quota_bytes, DEFAULT_VAULT_QUOTA_BYTES);

        let stored: i64 =
            sqlx::query_scalar("SELECT bytes FROM studio_assets WHERE job_id=$1 AND object_key=$2")
                .bind(job_id)
                .bind(&verify_key)
                .fetch_one(&state.db)
                .await
                .expect("fetch stored bytes");
        assert_eq!(stored, 150);

        cleanup(&state, &principal, job_id).await;
    }

    #[tokio::test]
    async fn upload_verify_enforces_vault_quota() {
        let Some((state, principal)) = setup_state().await else {
            eprintln!("skipping upload_verify_enforces_vault_quota; TEST_DATABASE_URL not set");
            return;
        };

        let job_id = insert_job(&state, &principal).await;

        let existing_key = format!("studio/{}/{}", job_id, Uuid::now_v7());
        let verify_key = format!("studio/{}/{}", job_id, Uuid::now_v7());
        insert_asset(
            &state.db,
            job_id,
            "output",
            &existing_key,
            DEFAULT_VAULT_QUOTA_BYTES - 10,
        )
        .await;
        insert_asset(&state.db, job_id, "output", &verify_key, 0).await;

        let req = UploadVerifyReq {
            job_id,
            object_key: verify_key.clone(),
            size_bytes: 20,
        };

        let result =
            upload_verify(State(state.clone()), ApiAuth(principal.clone()), Json(req)).await;

        match result {
            Err(ApiError::PayloadTooLarge(msg)) => assert_eq!(msg, "vault_quota_exceeded"),
            other => panic!("expected PayloadTooLarge, got {other:?}"),
        }

        let stored: i64 =
            sqlx::query_scalar("SELECT bytes FROM studio_assets WHERE job_id=$1 AND object_key=$2")
                .bind(job_id)
                .bind(&verify_key)
                .fetch_one(&state.db)
                .await
                .expect("fetch stored bytes after quota");
        assert_eq!(stored, 0);

        cleanup(&state, &principal, job_id).await;
    }

    #[tokio::test]
    async fn job_asset_bytes_reports_totals() {
        let Some((state, principal)) = setup_state().await else {
            eprintln!("skipping job_asset_bytes_reports_totals; TEST_DATABASE_URL not set");
            return;
        };

        let job_id = insert_job(&state, &principal).await;
        let prefix = format!("studio/{}/{}", job_id, Uuid::now_v7());
        insert_asset(&state.db, job_id, "input", &format!("{prefix}-in1"), 11).await;
        insert_asset(&state.db, job_id, "input", &format!("{prefix}-in2"), 4).await;
        insert_asset(&state.db, job_id, "output", &format!("{prefix}-out1"), 7).await;
        insert_asset(&state.db, job_id, "output", &format!("{prefix}-out2"), 3).await;

        let (input_bytes, output_bytes) = job_asset_bytes(&state.db, job_id)
            .await
            .expect("job_asset_bytes result");

        assert_eq!(input_bytes, 15);
        assert_eq!(output_bytes, 10);

        cleanup(&state, &principal, job_id).await;
    }
}

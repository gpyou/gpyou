use std::future::Future;
use std::pin::Pin;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::{Duration, Instant};

use axum::extract::Query;
use axum::{extract::State, http::HeaderMap, response::Response, Json};
use bytes::Bytes;
use futures::StreamExt;
use sqlx::{PgPool, Row};
use tokio::sync::{mpsc, Mutex};
use tokio_stream::wrappers::ReceiverStream;
use tracing::{error, info, instrument, warn};
use uuid::Uuid;

use super::AppState;
use crate::dispatch::hedge::{self, HedgePolicy};
use crate::relay;
use crate::{
    auth::ApiAuth,
    idempotency::{compute_dedup_sha, get as idem_get, put as idem_put},
    pricing::price_and_wu,
    receipts::{
        insert_signed_receipt_billed, load_hmac_key, sign_receipt_body, BillingFields,
        ReceiptExtras, UsageReceiptBody,
    },
    tokenization::{count_output_tokens, count_prompt_tokens},
    types::openai::ChatCompletionRequest,
};

const AUTO_MODEL_ID: &str = "gpy/auto";

#[derive(serde::Deserialize)]
pub struct ListJobsQuery {
    pub limit: Option<i64>,
}

#[derive(serde::Serialize)]
pub struct LlmJobItem {
    pub id: Uuid,
    pub model: String,
    pub status: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub completed_at: Option<chrono::DateTime<chrono::Utc>>,
    pub spec: serde_json::Value,
}

/// GET /v1/llm/jobs — recent jobs for the caller's project (for basic chat history)
pub async fn llm_jobs_list(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    Query(q): Query<ListJobsQuery>,
) -> Result<Json<Vec<LlmJobItem>>, crate::errors::ApiError> {
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let rows = sqlx::query(
        r#"SELECT id, model, status::text, created_at, completed_at, spec
            FROM llm_jobs
            WHERE project_id=$1
            ORDER BY created_at DESC
            LIMIT $2"#,
    )
    .bind(principal.project_id)
    .bind(limit)
    .fetch_all(&state.db)
    .await
    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let items = rows
        .into_iter()
        .map(|r| LlmJobItem {
            id: r.get("id"),
            model: r.get("model"),
            status: r.get("status"),
            created_at: r.get("created_at"),
            completed_at: r.try_get("completed_at").ok(),
            spec: r.get("spec"),
        })
        .collect();
    Ok(Json(items))
}

#[instrument(skip_all, fields(model = %payload.model))]
pub async fn chat_completions(
    State(state): State<AppState>,
    ApiAuth(principal): ApiAuth,
    headers: HeaderMap,
    Json(payload): Json<ChatCompletionRequest>,
) -> Result<Response, crate::errors::ApiError> {
    let started_wall = Instant::now();
    let started_at = chrono::Utc::now();
    let request_id = Uuid::new_v4();
    let is_auto_model = payload.model == AUTO_MODEL_ID;

    // Prepare upstream JSON; default to stream=true unless provided
    let mut upstream = serde_json::to_value(&payload).unwrap_or_default();
    if upstream.get("stream").is_none() {
        upstream["stream"] = serde_json::json!(true);
    }
    let want_stream = upstream
        .get("stream")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let canonical_req = serde_json::to_vec(&upstream).unwrap_or_default();

    // Token estimates
    let prompt_text = payload
        .messages
        .iter()
        .map(|m| m.content.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let prompt_tokens = count_prompt_tokens(&payload.model, &prompt_text).unwrap_or(0) as i32;

    // Prefer incoming Idempotency-Key header
    let idem_key = headers
        .get("Idempotency-Key")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_owned());
    // Compute a bucketed fallback idempotency key (10s window) to avoid accidental dupes
    let bucketed_idem = {
        let bucket = (started_at.timestamp() / 10) * 10; // 10s floor
        let mut s = sha2::Sha256::new();
        use sha2::Digest;
        s.update(principal.api_key_id.as_bytes());
        s.update(b"|");
        s.update(payload.model.as_bytes());
        s.update(b"|");
        s.update(&serde_json::to_vec(&payload).unwrap_or_default());
        s.update(b"|");
        s.update(bucket.to_be_bytes());
        let digest = s.finalize();
        format!("auto:{}", hex::encode(digest))
    };
    if !want_stream {
        let dedup_sha = compute_dedup_sha(
            "POST",
            "/v1/chat/completions",
            principal.project_id,
            &canonical_req,
        );
        if let Some(k) = idem_key.as_deref() {
            if let Ok(Some(cached)) = idem_get(&state.db, principal.project_id, k, &dedup_sha).await
            {
                let bytes = serde_json::to_vec(&cached).unwrap_or_else(|_| b"{}".to_vec());
                let resp = Response::builder()
                    .status(200)
                    .header("content-type", "application/json")
                    .body(axum::body::Body::from(bytes))
                    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
                return Ok(resp);
            }
        }
    }

    // Resolve idempotent job if an active/completed one exists
    let chosen_idem = idem_key.clone().unwrap_or(bucketed_idem);
    let prior_job_opt = sqlx::query(
        r#"SELECT id FROM llm_jobs
            WHERE project_id=$1 AND idempotency_key=$2
              AND status IN ('COMPLETED','RUNNING','ASSIGNED')
            ORDER BY created_at DESC LIMIT 1"#,
    )
    .bind(principal.project_id)
    .bind(&chosen_idem)
    .fetch_optional(&state.db)
    .await
    .ok()
    .and_then(|r| r.map(|row| row.get::<Uuid, _>("id")));

    // Persist LLM job lifecycle: insert PENDING (or reuse existing)
    let job_id = prior_job_opt.unwrap_or_else(Uuid::now_v7);
    let job_id_str = job_id.to_string();
    let spec_val = upstream.clone();
    let mut job_region = state.cfg.region.clone();
    // Derive params subset (temperature, max_tokens, etc.)
    let mut params = serde_json::Map::new();
    if let Some(t) = payload.temperature {
        params.insert("temperature".into(), serde_json::json!(t));
    }
    if let Some(mt) = payload.max_tokens {
        params.insert("max_tokens".into(), serde_json::json!(mt));
    }
    if let Some(tp) = payload.top_p {
        params.insert("top_p".into(), serde_json::json!(tp));
    }
    let params_val = serde_json::Value::Object(params);
    let _ = sqlx::query(
        r#"
        INSERT INTO llm_jobs (id, project_id, api_key_id, model, region, spec, params, status, created_at, queued_at, scheduled_at, idempotency_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING', now(), now(), now(), $8)
        ON CONFLICT (id) DO NOTHING
        "#,
    )
    .bind(job_id)
    .bind(principal.project_id)
    .bind(principal.api_key_id)
    .bind(&payload.model)
    .bind(job_region.as_deref())
    .bind(spec_val)
    .bind(params_val)
    .bind(&chosen_idem)
    .execute(&state.db)
    .await;

    // Scheduler step (optional)
    let mut schedule: Option<relay::ScheduleChatResp> = None;
    let mut sched_base: Option<String> = None;
    let mut scheduled_provider_id: Option<String> = None;
    let mut primary_model_hint: Option<String> = None;
    let mut backup_model_hint: Option<String> = None;
    if !state.cfg.scheduler_base_urls.is_empty() {
        let region = job_region.as_deref();
        let cache_keys: Vec<&str> = if is_auto_model {
            Vec::new()
        } else {
            vec![payload.model.as_str()]
        };
        let schedule_model = if is_auto_model {
            "auto"
        } else {
            payload.model.as_str()
        };
        // Sticky lease: prefer same provider for subsequent turns (best-effort)
        let mut sticky_lease: Option<String> = None;
        if !state.cfg.scheduler_base_urls.is_empty() {
            let key = format!(
                "sticky:llm:{}:{}",
                principal.project_id,
                if is_auto_model { "auto" } else { payload.model.as_str() }
            );
            if let Ok(mut conn) = state.redis.get().await {
                if let Ok(v) = redis::cmd("GET")
                    .arg(&key)
                    .query_async::<Option<String>>(&mut *conn)
                    .await
                {
                    sticky_lease = v;
                }
            }
        }

        match relay::schedule_chat_any(
            &state.http,
            &state.cfg.scheduler_base_urls,
            &job_id_str,
            schedule_model,
            region,
            state.cfg.hedge_enabled,
            payload.gpu_count.map(|g| g as i32),
            &cache_keys,
            sticky_lease.as_deref(),
        )
        .await
        {
            Ok((s, base)) => {
                let schedule_region = s.primary.region.clone();
                job_region = Some(schedule_region.clone());
                schedule = Some(s);
                sched_base = Some(base);
                if let Some(ref sched) = schedule {
                    scheduled_provider_id = Some(sched.primary.provider_id.clone());
                    primary_model_hint = provider_target_model(&sched.primary);
                    backup_model_hint =
                        sched.backup.as_ref().and_then(|b| provider_target_model(b));
                    persist_job_routing_metadata(
                        &state.db,
                        job_id,
                        is_auto_model,
                        scheduled_provider_id.as_deref(),
                        primary_model_hint.as_deref(),
                        "scheduled",
                        false,
                    )
                    .await;
                }
                let _ = sqlx::query("UPDATE llm_jobs SET region=$2 WHERE id=$1")
                    .bind(job_id)
                    .bind(&schedule_region)
                    .execute(&state.db)
                    .await;
                // Mark ASSIGNED; best-effort. Also insert a lease if UUIDs parse.
                let _ = sqlx::query("UPDATE llm_jobs SET status='ASSIGNED', dequeued_at=now(), updated_at=now() WHERE id=$1")
                    .bind(job_id)
                    .execute(&state.db)
                    .await;
                if let Some(s) = &schedule {
                    if let (Ok(lease_id), Ok(provider_uuid)) = (
                        Uuid::parse_str(&s.lease_id),
                        Uuid::parse_str(&s.primary.provider_id),
                    ) {
                        // Set ASSIGNED TTL using scheduler expiry with config fallback
                        let ttl_secs = lease_ttl_secs(s, state.cfg.lease_assigned_ttl_ms);
                        let _ = sqlx::query(
                            r#"INSERT INTO llm_leases (id, job_id, provider_id, status, leased_at, lease_expires_at)
                            VALUES ($1,$2,$3,'ASSIGNED', now(), now() + make_interval(secs => $4))
                            ON CONFLICT (id) DO NOTHING"#,
                        )
                        .bind(lease_id)
                        .bind(job_id)
                        .bind(provider_uuid)
                        .bind(ttl_secs)
                        .execute(&state.db)
                        .await;
                        // Record sticky lease for this project/model for next turn (best-effort)
                        let sticky_key = format!(
                            "sticky:llm:{}:{}",
                            principal.project_id,
                            if is_auto_model { "auto" } else { payload.model.as_str() }
                        );
                        if let Ok(mut conn) = state.redis.get().await {
                            let _ : Result<String, _> = redis::cmd("SETEX")
                                .arg(&sticky_key)
                                .arg(ttl_secs)
                                .arg(&s.lease_id)
                                .query_async(&mut *conn)
                                .await;
                        }
                    }
                }
            }
            Err(e) => {
                warn!(error=?e, "scheduler unavailable; fall back to VLLM_BASE_URL");
            }
        }
    }

    // Helper to build URL
    let build_url = |base: &str| format!("{}/chat/completions", base.trim_end_matches('/'));
    let http = state.http.clone();

    // Non-stream or no scheduler: single upstream
    if !want_stream || schedule.is_none() {
        let url = schedule
            .as_ref()
            .map(|s| build_url(&s.primary.base_url))
            .unwrap_or_else(|| {
                format!(
                    "{}/chat/completions",
                    state.cfg.vllm_base_url.trim_end_matches('/')
                )
            });

        // Mark RUNNING just before contacting provider (best-effort)
        let _ = sqlx::query(
            "UPDATE llm_jobs SET status='RUNNING', started_at=now(), updated_at=now() WHERE id=$1",
        )
        .bind(job_id)
        .execute(&state.db)
        .await;

        // When scheduler selected a provider and AUTO model was requested, rewrite model to provider hint
        let single_body = if is_auto_model {
            if let Some(ref m) = primary_model_hint {
                let mut v = upstream.clone();
                v["model"] = serde_json::Value::String(m.clone());
                serde_json::to_vec(&v).unwrap_or_else(|_| canonical_req.clone())
            } else {
                canonical_req.clone()
            }
        } else {
            canonical_req.clone()
        };

        let upstream_res = http
            .post(&url)
            .header("Content-Type", "application/json")
            .body(single_body)
            .send()
            .await;

        let upstream_res = match upstream_res {
            Ok(r) => r,
            Err(e) => {
                // Mark FAILED
                let _ = sqlx::query(
                    "UPDATE llm_jobs SET status='FAILED', ended_at=now(), completed_at=now(), updated_at=now(), error=$2, error_code='UPSTREAM' WHERE id=$1",
                )
                .bind(job_id)
                .bind(format!("{e:?}"))
                .execute(&state.db)
                .await;
                // Leave lease status to be driven by provider ACK/COMPLETED
                error!(error=?e, "upstream error");
                return Err(crate::errors::ApiError::Anyhow(e.into()));
            }
        };

        let status = upstream_res.status();
        let body_vec = match upstream_res.bytes().await {
            Ok(b) => b.to_vec(),
            Err(e) => {
                let _ = sqlx::query(
                    "UPDATE llm_jobs SET status='FAILED', ended_at=now(), completed_at=now(), updated_at=now(), error=$2, error_code='UPSTREAM' WHERE id=$1",
                )
                .bind(job_id)
                .bind(format!("{e:?}"))
                .execute(&state.db)
                .await;
                // Leave lease status to be driven by provider ACK/COMPLETED
                return Err(crate::errors::ApiError::Anyhow(e.into()));
            }
        };

        let provider_for_headers = scheduled_provider_id.clone();
        let final_model_hint = primary_model_hint.clone();
        persist_job_routing_metadata(
            &state.db,
            job_id,
            is_auto_model,
            provider_for_headers.as_deref(),
            final_model_hint.as_deref(),
            "winner",
            true,
        )
        .await;

        // Output tokens best-effort
        let output_tokens = serde_json::from_slice::<serde_json::Value>(&body_vec)
            .ok()
            .and_then(|v| {
                v.get("usage")
                    .and_then(|u| u.get("completion_tokens"))
                    .and_then(|n| n.as_i64())
            })
            .unwrap_or(0) as i32;

        // Idempotency store on success
        if status.is_success() {
            if let Some(k) = idem_key.as_deref() {
                let dedup_sha = compute_dedup_sha(
                    "POST",
                    "/v1/chat/completions",
                    principal.project_id,
                    &canonical_req,
                );
                let response_json: serde_json::Value =
                    serde_json::from_slice(&body_vec).unwrap_or(serde_json::json!({}));
                let _ = idem_put(
                    &state.db,
                    principal.project_id,
                    k,
                    &dedup_sha,
                    &response_json,
                )
                .await;
            }
        }

        // Receipt
        write_receipt_background(
            &state,
            &payload.model,
            principal.project_id,
            principal.api_key_id,
            started_wall,
            started_at,
            prompt_tokens,
            output_tokens,
            &canonical_req,
            &body_vec,
            status.as_u16() as i32,
            "chat.completions",
            job_region.clone(),
            provider_for_headers.clone(),
            schedule.as_ref().and_then(|s| s.quote_id),
            schedule.as_ref().map(|s| {
                s.hedge_group_id
                    .clone()
                    .unwrap_or_else(|| s.decision_id.clone())
            }),
            request_id,
        )
        .await;

        // Mark COMPLETED and record tokens (best-effort)
        let _ = sqlx::query("UPDATE llm_jobs SET status='COMPLETED', ended_at=now(), completed_at=now(), updated_at=now(), output_tokens = COALESCE($2, output_tokens) WHERE id=$1")
            .bind(job_id)
            .bind(Some(output_tokens))
            .execute(&state.db)
            .await;
        // Metrics: job completed
        let region_label = job_region.as_deref().unwrap_or("");
        crate::metrics::GPY_LLM_JOBS_TOTAL
            .with_label_values(&["COMPLETED", &payload.model, region_label])
            .inc();
        // Mark lease COMPLETE if we have a lease id (best-effort)
        if let Some(s) = &schedule {
            if let Ok(lease_id) = Uuid::parse_str(&s.lease_id) {
                let _ = sqlx::query(
                    "UPDATE llm_leases SET status='COMPLETED', completed_at=now() WHERE id=$1",
                )
                .bind(lease_id)
                .execute(&state.db)
                .await;
            }
        }

        // Build EIP-712 + HMAC headers (non-stream path)
        let mut resp_builder = Response::builder()
            .status(status)
            .header("content-type", "application/json")
            .header("GPY-Job-ID", job_id.to_string());
        resp_builder = resp_builder.header("X-Request-ID", request_id.to_string());
        if let Some(ref provider_id) = provider_for_headers {
            resp_builder = resp_builder.header("GPY-Provider-ID", provider_id.as_str());
        }
        if let Some(ref model_id) = final_model_hint {
            resp_builder = resp_builder.header("GPY-Model-ID", model_id.as_str());
        }

        // Compute receipt fields for signing
        let ended_at_now = chrono::Utc::now();
        let receipt_id = Uuid::new_v4();
        let total_tokens = (prompt_tokens as i64 + output_tokens as i64).max(0) as u64;

        // HMAC header (existing, internal)
        if let Ok(hkey) = load_hmac_key(&state.db, &state.cfg.hmac_active_kid).await {
            let body_struct = UsageReceiptBody {
                id: receipt_id,
                project_id: principal.project_id,
                api_key_id: principal.api_key_id,
                model_id: &payload.model,
                region: job_region.as_deref(),
                started_at,
                ended_at: ended_at_now,
                latency_ms: started_wall.elapsed().as_millis() as i64,
                prompt_tokens,
                output_tokens,
            };
            let signed = sign_receipt_body(&body_struct, &hkey);
            let mac_header = format!("hmac-sha256:{}:{}", signed.sig_kid, signed.sig_mac_b64);
            resp_builder = resp_builder.header("GPY-MAC", mac_header);
        }

        // EIP-712 header (canonical)
        if let (Some(kid), Some(ref sk_hex)) =
            (&state.cfg.gpy_eip712_kid, &state.cfg.gpy_eip712_privkey)
        {
            if let Ok(signer) = crate::crypto::eip712::Eip712Signer::from_hex_privkey(*kid, sk_hex)
            {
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
                    total_tokens,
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
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
        return Ok(resp);
    }

    // Streaming + hedging (gateway-side)
    let sched = match schedule {
        Some(s) => s,
        None => {
            return Err(crate::errors::ApiError::Anyhow(anyhow::anyhow!(
                "scheduler required for streaming path"
            )));
        }
    };
    // Base upstream JSON for provider calls; when using AUTO model, rewrite per-target model id
    let base_upstream = upstream.clone();
    // Prepare lease ids per provider: ensure an ASSIGNED lease exists for each planned provider
    // Primary uses scheduler-provided lease_id; backup gets a new id we insert here.
    let mut lease_ids_by_provider: std::collections::HashMap<String, Uuid> =
        std::collections::HashMap::new();
    // Hedge group id used to correlate hedged attempts across leases and receipts
    let hedge_group: String = sched
        .hedge_group_id
        .clone()
        .unwrap_or_else(|| sched.decision_id.clone());
    // TTL seconds hint for assigned leases
    let ttl_secs_hint = lease_ttl_secs(&sched, state.cfg.lease_assigned_ttl_ms);
    // Insert/ensure primary lease
    if let (Ok(primary_lease), Ok(primary_pid)) = (
        Uuid::parse_str(&sched.lease_id),
        Uuid::parse_str(&sched.primary.provider_id),
    ) {
        lease_ids_by_provider.insert(sched.primary.provider_id.clone(), primary_lease);
        // Update/ensure ASSIGNED row with TTL
        let ttl_secs = ttl_secs_hint;
        let _ = sqlx::query(
            r#"INSERT INTO llm_leases (id, job_id, provider_id, status, leased_at, lease_expires_at, hedge_group)
               VALUES ($1,$2,$3,'ASSIGNED', now(), now() + make_interval(secs => $4), $5)
               ON CONFLICT (id) DO UPDATE SET lease_expires_at = EXCLUDED.lease_expires_at, hedge_group = EXCLUDED.hedge_group"#,
        )
        .bind(primary_lease)
        .bind(job_id)
        .bind(primary_pid)
        .bind(ttl_secs)
        .bind(&hedge_group)
        .execute(&state.db)
        .await;
    }
    // Insert backup lease if a backup provider exists
    if let Some(b) = sched.backup.as_ref() {
        if let Ok(backup_pid) = Uuid::parse_str(&b.provider_id) {
            let backup_lease = Uuid::now_v7();
            lease_ids_by_provider.insert(b.provider_id.clone(), backup_lease);
            let ttl_secs = ttl_secs_hint;
            let _ = sqlx::query(
                r#"INSERT INTO llm_leases (id, job_id, provider_id, status, leased_at, lease_expires_at, hedge_group)
                   VALUES ($1,$2,$3,'ASSIGNED', now(), now() + make_interval(secs => $4), $5)
                   ON CONFLICT (id) DO NOTHING"#,
            )
            .bind(backup_lease)
            .bind(job_id)
            .bind(backup_pid)
            .bind(ttl_secs)
            .bind(&hedge_group)
            .execute(&state.db)
            .await;
        }
    }
    let policy = HedgePolicy::for_model_region(&state.cfg, &payload.model, job_region.as_deref());
    let plan = hedge::build_plan(&sched, &policy);
    let fanout_count = plan.fanout as i64;
    let fanout_label = fanout_count.to_string();
    let model_label = payload.model.clone();
    let region_label = job_region.clone().unwrap_or_else(|| "".to_string());
    crate::metrics::GPY_HEDGE_FANOUT
        .with_label_values(&[&model_label])
        .set(fanout_count);
    crate::metrics::GPY_HEDGE_FANOUT_TOTAL
        .with_label_values(&[&model_label, &fanout_label])
        .inc();
    if fanout_count > 1 {
        crate::metrics::HEDGE_ATTEMPTS_TOTAL
            .with_label_values(&[&model_label, &region_label])
            .inc();
        // GPY metric: hedge attempts
        crate::metrics::GPY_HEDGE_ATTEMPTS_TOTAL
            .with_label_values(&[&model_label, &region_label])
            .inc();
    }

    let (tx, rx) = mpsc::channel::<Result<Bytes, reqwest::Error>>(64);
    let output_primary = Arc::new(Mutex::new(String::new()));
    let output_backup = Arc::new(Mutex::new(String::new()));
    let winner: Arc<Mutex<Option<&'static str>>> = Arc::new(Mutex::new(None));
    let winner_provider: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let winner_committed = Arc::new(AtomicBool::new(false));
    let primary_started = Arc::new(Mutex::new(false));
    let backup_started = Arc::new(Mutex::new(false));
    let ttft_recorded = Arc::new(Mutex::new(false));
    let client_canceled = Arc::new(Mutex::new(false));
    let winner_notify = Arc::new(tokio::sync::Notify::new());
    // Expedite-hedge notifier (stall detection)
    let hedge_expedite = Arc::new(tokio::sync::Notify::new());

    // Mark RUNNING as we are about to contact the primary provider (job only; lease will flip via provider ACK)
    {
        let _ = sqlx::query("UPDATE llm_jobs SET status='RUNNING', started_at=now() WHERE id=$1")
            .bind(job_id)
            .execute(&state.db)
            .await;
    }

    // Stall detection: if TTFT exceeds p95 threshold and no winner yet, prompt backups to start immediately
    {
        let ttft_rec = ttft_recorded.clone();
        let winner_ref = winner.clone();
        let notify = hedge_expedite.clone();
        let winner_commit = winner_committed.clone();
        let ttfb_ms = policy.ttfb_p95_ms.max(100) as u64;
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(ttfb_ms)).await;
            let got_ttft = { *ttft_rec.lock().await };
            let has_winner = { winner_ref.lock().await.is_some() };
            if !got_ttft && !has_winner && !winner_commit.load(Ordering::SeqCst) {
                notify.notify_waiters();
            }
        });
    }

    // PRIMARY (first plan entry)
    if let Some(first_entry) = plan.entries.get(0).cloned() {
        let state2 = state.clone();
        // ensure each spawned task gets its own copy of the data it needs
        let http = http.clone();
        let base_upstream_cl = base_upstream.clone();
        let body = canonical_req.clone();
        let tx = tx.clone();
        let out_accum = output_primary.clone();
        let winner = winner.clone();
        let winner_pid = winner_provider.clone();
        let pid = first_entry.target.provider_id.clone();
        let primary_started_flag = primary_started.clone();
        let backup_started_flag = backup_started.clone();
        let ttft_recorded_flag = ttft_recorded.clone();
        let started_wall = started_wall.clone();
        let client_canceled_flag = client_canceled.clone();
        let model_label = model_label.clone();
        let region_label = region_label.clone();
        let winner_notify_cl = winner_notify.clone();
        let decision_id_cl = sched.decision_id.clone();
        let sched_base_cl = sched_base.clone();
        let backup_provider_id = sched.backup.as_ref().map(|b| b.provider_id.clone());
        let lease_ids = lease_ids_by_provider.clone();
        let lease_id_for_this = lease_ids.get(&pid).cloned();
        let winner_committed_cl = winner_committed.clone();
        tokio::spawn(async move {
            if first_entry.delay_ms > 0 {
                tokio::time::sleep(Duration::from_millis(first_entry.delay_ms as u64)).await;
            }
            {
                let mut ps = primary_started_flag.lock().await;
                *ps = true;
            }
            // For AUTO model, prefer provider-target model id for upstream
            let body_override = if is_auto_model {
                let mut v = base_upstream_cl.clone();
                if let Some(hint) = provider_target_model(&first_entry.target) {
                    v["model"] = serde_json::Value::String(hint);
                }
                serde_json::to_vec(&v).unwrap_or_else(|_| body.clone())
            } else {
                body.clone()
            };

            let mut rb = http
                .post(build_url(&first_entry.target.base_url))
                .header("Content-Type", "application/json")
                .body(body_override);
            if let Some(ref lid) = lease_id_for_this {
                rb = rb.header("X-GPY-Lease-ID", lid.to_string());
            }
            let mut lease_id_for_ack = lease_id_for_this.clone();
            let mut lease_id_for_chunk = lease_id_for_this.clone();
            let res = rb.send().await;
            match res {
                Ok(up) if up.status().is_success() => {
                    if let Some(lid) = lease_id_for_ack.take() {
                        let _ = sqlx::query(
                            "UPDATE llm_leases SET status='RUNNING', acked_at=now() WHERE id=$1",
                        )
                        .bind(lid)
                        .execute(&state2.db)
                        .await;
                    }
                    let mut stream = up.bytes_stream();
                    while let Some(chunk) = stream.next().await {
                        // If backup already won, stop streaming and drop upstream to cancel.
                        if winner_committed_cl.load(Ordering::SeqCst) {
                            let committed = { winner_pid.lock().await.clone() };
                            if committed.as_deref() != Some(&pid) {
                                break;
                            }
                        } else {
                            let w = winner.lock().await.clone();
                            if let Some(who) = w {
                                if who != "primary" {
                                    break;
                                }
                            }
                        }
                        if let Ok(ref b) = chunk {
                            if let Ok(s) = std::str::from_utf8(b) {
                                let mut buf = out_accum.lock().await;
                                buf.push_str(s);
                            }
                        }
                        let mut mark_now = false;
                        let mut mark_lid = None;
                        {
                            let mut w = winner.lock().await;
                            if w.is_none() {
                                *w = Some("primary");
                                {
                                    let mut wp = winner_pid.lock().await;
                                    *wp = Some(pid.clone());
                                }
                                if winner_committed_cl
                                    .compare_exchange(
                                        false,
                                        true,
                                        Ordering::SeqCst,
                                        Ordering::SeqCst,
                                    )
                                    .is_ok()
                                {
                                    mark_now = true;
                                    mark_lid = lease_id_for_chunk.take();
                                }
                                // Record TTFT once when the winner first produces output
                                let mut ttft_do = ttft_recorded_flag.lock().await;
                                if !*ttft_do {
                                    *ttft_do = true;
                                    let ttft_ms = started_wall.elapsed().as_millis() as i64;
                                    info!(provider_id = %pid, ttft_ms, hedge="maybe", winner="primary", "first token/byte from winner");
                                    crate::metrics::TTFT_MS
                                        .with_label_values(&[&pid, &model_label, &region_label])
                                        .observe(ttft_ms as f64);
                                    let provider_label = pid.clone();
                                    let relay_label = region_label.clone();
                                    crate::metrics::GPY_FIRST_TOKEN_LATENCY_MS
                                        .with_label_values(&[
                                            &model_label,
                                            &region_label,
                                            &provider_label,
                                            &relay_label,
                                        ])
                                        .observe(ttft_ms as f64);
                                    crate::metrics::HEDGE_WINS_TOTAL
                                        .with_label_values(&["primary"])
                                        .inc();
                                    winner_notify_cl.notify_waiters();
                                    // Optimistic winner finish telemetry to relay
                                    if let Some(base) = sched_base_cl.as_deref() {
                                        let _ = relay::decision_finish(
                                            &http,
                                            base,
                                            &decision_id_cl,
                                            &relay::DecisionFinish {
                                                provider_id: &pid,
                                                ok: true,
                                                latency_ms: ttft_ms,
                                                prompt_tokens: 0,
                                                output_tokens: 0,
                                            },
                                        )
                                        .await;
                                        // If backup already started, also post loser finish for backup
                                        let backup_started_now =
                                            { *backup_started_flag.lock().await };
                                        if backup_started_now {
                                            if let Some(bpid) = backup_provider_id.as_deref() {
                                                let _ = relay::decision_finish(
                                                    &http,
                                                    base,
                                                    &decision_id_cl,
                                                    &relay::DecisionFinish {
                                                        provider_id: bpid,
                                                        ok: false,
                                                        latency_ms: ttft_ms,
                                                        prompt_tokens: 0,
                                                        output_tokens: 0,
                                                    },
                                                )
                                                .await;
                                                crate::metrics::HEDGE_CANCELS_TOTAL
                                                    .with_label_values(&["hedge_loser"])
                                                    .inc();
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if mark_now {
                            if let Some(lid) = mark_lid {
                                if let Err(e) =
                                    hedge::mark_winner_and_cancel_others(&state2, lid).await
                                {
                                    warn!(error=?e, provider_id=%pid, lease_id=%lid, "failed to commit hedge winner");
                                }
                            }
                        }
                        // Only forward if primary is the winner
                        if let Some("primary") = *winner.lock().await {
                            if tx.send(chunk).await.is_err() {
                                // downstream went away; note cancel and stop
                                let mut cc = client_canceled_flag.lock().await;
                                *cc = true;
                                break;
                            }
                        } else {
                            // Someone else won; stop sending
                            break;
                        }
                    }
                }
                Ok(up) => {
                    let _ = tx
                        .send(Ok(Bytes::from(format!(
                            "data: [error {}]\\n\\n",
                            up.status()
                        ))))
                        .await;
                }
                Err(e) => {
                    let _ = tx
                        .send(Ok(Bytes::from(format!("data: [error {:?}]\\n\\n", e))))
                        .await;
                }
            }
        });
    }

    // Additional hedges based on plan
    let primary_provider_id = sched.primary.provider_id.clone();
    let ack_ttl_ms_val = policy.ack_ttl_ms.max(0) as u64;
    for (idx, entry) in plan.entries.iter().cloned().enumerate().skip(1) {
        let state2 = state.clone();
        // ensure each spawned task gets its own copy of the data it needs
        let http = http.clone();
        let base_upstream_cl = base_upstream.clone();
        let body = canonical_req.clone();
        let tx = tx.clone();
        let out_accum = output_backup.clone();
        let winner = winner.clone();
        let winner_pid = winner_provider.clone();
        let pid = entry.target.provider_id.clone();
        let backup_started_flag = backup_started.clone();
        let ttft_recorded_flag = ttft_recorded.clone();
        let started_wall = started_wall.clone();
        let client_canceled_flag = client_canceled.clone();
        let model_label = model_label.clone();
        let region_label = region_label.clone();
        let winner_notify_cl = winner_notify.clone();
        let decision_id_cl = sched.decision_id.clone();
        let sched_base_cl = sched_base.clone();
        let primary_pid_cl = primary_provider_id.clone();
        let lease_ids = lease_ids_by_provider.clone();
        let lease_id_for_this = lease_ids.get(&pid).cloned();
        let primary_lease_opt = lease_ids.get(&primary_pid_cl).cloned();
        let hedge_expedite_cl = hedge_expedite.clone();
        let winner_committed_cl = winner_committed.clone();
        tokio::spawn(async move {
            let delay_ms = entry.delay_ms.max(0) as u64;
            let ack_ttl_ms = ack_ttl_ms_val;
            let mut start_now = delay_ms == 0;
            let mut delay_sleep = if delay_ms > 0 {
                Some(Box::pin(tokio::time::sleep(Duration::from_millis(
                    delay_ms,
                ))))
            } else {
                None
            };
            let mut expedite_wait = Box::pin(hedge_expedite_cl.notified());
            let db_for_ack = state2.db.clone();
            let mut ack_future = if ack_ttl_ms > 0 {
                if let Some(primary_lease) = primary_lease_opt {
                    let winner_check = winner_committed_cl.clone();
                    Some(Box::pin(async move {
                        tokio::time::sleep(Duration::from_millis(ack_ttl_ms)).await;
                        if winner_check.load(Ordering::SeqCst) {
                            return false;
                        }
                        match sqlx::query("SELECT acked_at FROM llm_leases WHERE id=$1")
                            .bind(primary_lease)
                            .fetch_optional(&db_for_ack)
                            .await
                        {
                            Ok(Some(row)) => {
                                let acked: Option<chrono::DateTime<chrono::Utc>> =
                                    row.try_get("acked_at").ok();
                                acked.is_none()
                            }
                            Ok(None) => true,
                            Err(_) => true,
                        }
                    })
                        as Pin<Box<dyn Future<Output = bool> + Send>>)
                } else {
                    None
                }
            } else {
                None
            };
            while !start_now {
                if winner_committed_cl.load(Ordering::SeqCst) {
                    return;
                }
                tokio::select! {
                    _ = delay_sleep.as_mut().unwrap(), if delay_sleep.is_some() => {
                        start_now = true;
                        delay_sleep = None;
                    },
                    _ = expedite_wait.as_mut() => {
                        start_now = true;
                    },
                    ack_needed = ack_future.as_mut().unwrap(), if ack_future.is_some() => {
                        if ack_needed { start_now = true; }
                        ack_future = None;
                    },
                }
                if delay_sleep.is_none() && ack_future.is_none() {
                    if !start_now {
                        start_now = true;
                    }
                }
            }
            if winner_committed_cl.load(Ordering::SeqCst) {
                return;
            }
            {
                let mut bs = backup_started_flag.lock().await;
                *bs = true;
            }
            // For AUTO model, prefer provider-target model id per entry
            let body_override = if is_auto_model {
                let mut v = base_upstream_cl.clone();
                if let Some(hint) = provider_target_model(&entry.target) {
                    v["model"] = serde_json::Value::String(hint);
                }
                serde_json::to_vec(&v).unwrap_or_else(|_| body.clone())
            } else {
                body.clone()
            };

            let mut rb = http
                .post(build_url(&entry.target.base_url))
                .header("Content-Type", "application/json")
                .body(body_override);
            if let Some(ref lid) = lease_id_for_this {
                rb = rb.header("X-GPY-Lease-ID", lid.to_string());
            }
            let mut lease_id_for_ack = lease_id_for_this.clone();
            let mut lease_id_for_chunk = lease_id_for_this.clone();
            let res = rb.send().await;
            match res {
                Ok(up) if up.status().is_success() => {
                    if let Some(lid) = lease_id_for_ack.take() {
                        let _ = sqlx::query(
                            "UPDATE llm_leases SET status='RUNNING', acked_at=now() WHERE id=$1",
                        )
                        .bind(lid)
                        .execute(&state2.db)
                        .await;
                    }
                    let mut stream = up.bytes_stream();
                    while let Some(chunk) = stream.next().await {
                        if winner_committed_cl.load(Ordering::SeqCst) {
                            let committed = { winner_pid.lock().await.clone() };
                            if committed.as_deref() != Some(&pid) {
                                break;
                            }
                        } else {
                            let w = winner.lock().await.clone();
                            if let Some(who) = w {
                                if who != "backup" {
                                    break;
                                }
                            }
                        }
                        if let Ok(ref b) = chunk {
                            if let Ok(s) = std::str::from_utf8(b) {
                                let mut buf = out_accum.lock().await;
                                buf.push_str(s);
                            }
                        }
                        let mut mark_now = false;
                        let mut mark_lid = None;
                        {
                            let mut w = winner.lock().await;
                            if w.is_none() {
                                *w = Some("backup");
                                {
                                    let mut wp = winner_pid.lock().await;
                                    *wp = Some(pid.clone());
                                }
                                if winner_committed_cl
                                    .compare_exchange(
                                        false,
                                        true,
                                        Ordering::SeqCst,
                                        Ordering::SeqCst,
                                    )
                                    .is_ok()
                                {
                                    mark_now = true;
                                    mark_lid = lease_id_for_chunk.take();
                                }
                                let mut ttft_do = ttft_recorded_flag.lock().await;
                                if !*ttft_do {
                                    *ttft_do = true;
                                    let ttft_ms = started_wall.elapsed().as_millis() as i64;
                                    info!(provider_id = %pid, ttft_ms, hedge="used", winner="backup", "first token/byte from winner");
                                    crate::metrics::TTFT_MS
                                        .with_label_values(&[&pid, &model_label, &region_label])
                                        .observe(ttft_ms as f64);
                                    let provider_label = pid.clone();
                                    let relay_label = region_label.clone();
                                    crate::metrics::GPY_FIRST_TOKEN_LATENCY_MS
                                        .with_label_values(&[
                                            &model_label,
                                            &region_label,
                                            &provider_label,
                                            &relay_label,
                                        ])
                                        .observe(ttft_ms as f64);
                                    crate::metrics::HEDGE_WINS_TOTAL
                                        .with_label_values(&["backup"])
                                        .inc();
                                    winner_notify_cl.notify_waiters();
                                    if let Some(base) = sched_base_cl.as_deref() {
                                        let _ = relay::decision_finish(
                                            &http,
                                            base,
                                            &decision_id_cl,
                                            &relay::DecisionFinish {
                                                provider_id: &pid,
                                                ok: true,
                                                latency_ms: ttft_ms,
                                                prompt_tokens: 0,
                                                output_tokens: 0,
                                            },
                                        )
                                        .await;
                                        let _ = relay::decision_finish(
                                            &http,
                                            base,
                                            &decision_id_cl,
                                            &relay::DecisionFinish {
                                                provider_id: &primary_pid_cl,
                                                ok: false,
                                                latency_ms: ttft_ms,
                                                prompt_tokens: 0,
                                                output_tokens: 0,
                                            },
                                        )
                                        .await;
                                        crate::metrics::HEDGE_CANCELS_TOTAL
                                            .with_label_values(&["hedge_loser"])
                                            .inc();
                                    }
                                }
                            }
                        }
                        if mark_now {
                            if let Some(lid) = mark_lid {
                                if let Err(e) =
                                    hedge::mark_winner_and_cancel_others(&state2, lid).await
                                {
                                    warn!(error=?e, provider_id=%pid, lease_id=%lid, "failed to commit hedge winner");
                                }
                            }
                        }
                        if let Some("backup") = *winner.lock().await {
                            if tx.send(chunk).await.is_err() {
                                let mut cc = client_canceled_flag.lock().await;
                                *cc = true;
                                break;
                            }
                        } else {
                            break;
                        }
                    }
                }
                _ => {}
            }
        });
        // tweak labels if more than one backup in future
        let _ = idx;
    }

    // Best-effort: if downstream client disconnects mid-stream, proactively cancel
    // any active leases to avoid wasted compute on providers.
    {
        let state_cancel = state.clone();
        let leases_map = lease_ids_by_provider.clone();
        let client_canceled_flag = client_canceled.clone();
        tokio::spawn(async move {
            // Busy-wait with small sleeps until cancel flag is set
            loop {
                let canceled = { *client_canceled_flag.lock().await };
                if canceled {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            for (_pid, lid) in leases_map.iter() {
                let _ = crate::dispatch::hedge::cancel_lease(&state_cancel, *lid, "client_abort").await;
            }
        });
    }

    // Wait up to 30s for a winner; if none, mark EXPIRED and return 504
    let winner_res = tokio::time::timeout(Duration::from_secs(30), winner_notify.notified()).await;
    if winner_res.is_err() {
        let _ = sqlx::query("UPDATE llm_jobs SET status='EXPIRED', ended_at=now(), completed_at=now(), updated_at=now(), error_code='TIMEOUT' WHERE id=$1")
            .bind(job_id)
            .execute(&state.db).await;
        // Best-effort expire active leases
        let _ = sqlx::query("UPDATE llm_leases SET status='EXPIRED', ended_at=now() WHERE job_id=$1 AND status IN ('ASSIGNED','RUNNING')")
            .bind(job_id).execute(&state.db).await;
        // Drop rx sender side by letting scope end; respond 504
        let resp = Response::builder()
            .status(504)
            .header("content-type", "application/json")
            .header("GPY-Job-ID", job_id.to_string())
            .header("X-Request-ID", request_id.to_string())
            .body(axum::body::Body::from("{\"error\":\"gateway_timeout\"}"))
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
        return Ok(resp);
    }

    // Downstream response to client (winner determined)
    let body = axum::body::Body::from_stream(ReceiverStream::new(rx));
    let mut response_builder = Response::builder()
        .status(200)
        .header("content-type", "text/event-stream")
        .header("GPY-Job-ID", job_id.to_string());
    if let Some(ref provider_id) = scheduled_provider_id {
        response_builder = response_builder.header("GPY-Provider-ID", provider_id.as_str());
    }
    if let Some(ref model_id) = primary_model_hint {
        response_builder = response_builder.header("GPY-Model-ID", model_id.as_str());
    }
    let response = response_builder
        .header("X-Request-ID", request_id.to_string())
        .body(body)
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;

    // Finalize: receipt + telemetry
    {
        let db = state.db.clone();
        let cfg = state.cfg.clone();
        let http = state.http.clone();
        let redis = state.redis.clone();
        let model = payload.model.clone();
        let project_id = principal.project_id;
        let api_key_id = principal.api_key_id;
        let canonical_req = canonical_req.clone();
        let sched = sched.clone();
        let sched_base = sched_base.clone();
        let output_primary = output_primary.clone();
        let output_backup = output_backup.clone();
        let winner = winner.clone();
        let primary_started = primary_started.clone();
        let backup_started = backup_started.clone();
        let lease_ids_map_fin = lease_ids_by_provider.clone();
        let job_region_final = job_region.clone();
        let primary_model_hint = primary_model_hint.clone();
        let backup_model_hint = backup_model_hint.clone();
        let is_auto_model_cl = is_auto_model;
        let job_id_cl = job_id;
        let request_id_cl = request_id;

        tokio::spawn(async move {
            // Wait until a winner produces output, with a soft fallback delay
            // to avoid hanging in pathological cases.
            let _ = tokio::time::timeout(Duration::from_secs(2), winner_notify.notified()).await;

            let ended_at = chrono::Utc::now();
            let latency_ms = started_wall.elapsed().as_millis() as i64;
            // Winner output and tokens
            let (winner_side, output_text_s) = {
                let w = winner.lock().await.clone();
                if let Some("backup") = w {
                    ("backup", output_backup.lock().await.clone())
                } else {
                    ("primary", output_primary.lock().await.clone())
                }
            };
            let output_tokens = count_output_tokens(&model, &output_text_s).unwrap_or(0) as i32;
            let body_vec = output_text_s.as_bytes().to_vec();
            // Determine winner provider before pricing
            let winner_provider_id = match winner_side {
                "backup" => sched
                    .backup
                    .as_ref()
                    .map(|b| b.provider_id.clone())
                    .unwrap_or_else(|| sched.primary.provider_id.clone()),
                _ => sched.primary.provider_id.clone(),
            };
            let winner_model_id = match winner_side {
                "backup" => backup_model_hint.clone().unwrap_or_else(|| model.clone()),
                _ => primary_model_hint.clone().unwrap_or_else(|| model.clone()),
            };
            persist_job_routing_metadata(
                &db,
                job_id_cl,
                is_auto_model_cl,
                Some(winner_provider_id.as_str()),
                Some(winner_model_id.as_str()),
                "winner",
                true,
            )
            .await;
            let pricing = price_and_wu(
                &db,
                &redis,
                &cfg,
                &model,
                prompt_tokens,
                output_tokens,
                job_region_final
                    .as_deref()
                    .or_else(|| cfg.region.as_deref()),
                None,
                Some(&winner_provider_id),
                sched.quote_id,
            )
            .await;
            let price_usd = pricing.price_usd;
            let wu = pricing.wu;
            let multiplier = pricing.multiplier;
            let rate_prompt = pricing.price_usd_per_1k_prompt;
            let rate_output = pricing.price_usd_per_1k_output;
            let rate_wu = pricing.price_usd_per_wu;
            let quote_id = pricing.quote_id;
            let tokens_per_sec = if latency_ms > 0 {
                (output_tokens as f64) / ((latency_ms as f64) / 1000.0)
            } else {
                0.0
            };
            let request_id_cl = request_id_cl;
            info!(request_id=%request_id_cl, job_id=%job_id_cl, winner=%winner_side, hedge_used = %matches!(winner_side, "backup"), output_tokens, latency_ms, tokens_per_sec, "stream summary");
            // winner metrics (derive provider from winner_side)
            crate::metrics::TOKENS_PER_SEC
                .with_label_values(&[&winner_provider_id, &model, &region_label])
                .observe(tokens_per_sec.max(0.0));

            // Receipt
            let id = Uuid::new_v4();
            let body = UsageReceiptBody {
                id,
                project_id,
                api_key_id,
                model_id: &model,
                region: job_region_final
                    .as_deref()
                    .or_else(|| cfg.region.as_deref()),
                started_at,
                ended_at,
                latency_ms,
                prompt_tokens,
                output_tokens,
            };
            match load_hmac_key(&db, &cfg.hmac_active_kid).await {
                Ok(hkey) => {
                    let mut signed = sign_receipt_body(&body, &hkey);
                    if let (Some(kid), Some(ref sk_hex)) =
                        (&cfg.gpy_eip712_kid, &cfg.gpy_eip712_privkey)
                    {
                        if let Ok(signer) =
                            crate::crypto::eip712::Eip712Signer::from_hex_privkey(*kid, sk_hex)
                        {
                            let total_tokens =
                                (prompt_tokens as i64 + output_tokens as i64).max(0) as u64;
                            let _ = crate::receipts::attach_eip712_signature(
                                &mut signed,
                                &signer,
                                id,
                                project_id,
                                &model,
                                total_tokens,
                                started_at,
                                ended_at,
                            );
                        }
                    }
                    let extras = ReceiptExtras {
                        endpoint: "chat.completions",
                        request_id: request_id_cl,
                        input_bytes: canonical_req.len() as i32,
                        output_bytes: body_vec.len() as i32,
                        status_code: 200,
                        request_sha256: None,
                        response_sha256: None,
                        studio_json: None,
                        hedge_group: Some(hedge_group.as_str()),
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
                        error!(request_id=%request_id_cl, error=?e, "failed to insert receipt");
                    } else {
                        info!(request_id=%request_id_cl, prompt_tokens, output_tokens, latency_ms, price_usd=?price_usd, wu=?wu, "receipt stored");
                        let _ = crate::webhooks::enqueue_receipt(&db, id).await;
                    }
                }
                Err(e) => error!(error=?e, "no active HMAC key"),
            }

            // Mark COMPLETED (best-effort)
            let _ = sqlx::query(
                "UPDATE llm_jobs SET status='COMPLETED', ended_at=now(), completed_at=now(), updated_at=now(), output_tokens = COALESCE($2, output_tokens) WHERE id=$1",
            )
            .bind(job_id)
            .bind(Some(output_tokens))
            .execute(&db)
            .await;
            // Metrics: job completed
            let job_region_label = job_region_final
                .as_deref()
                .or_else(|| cfg.region.as_deref())
                .unwrap_or("");
            crate::metrics::GPY_LLM_JOBS_TOTAL
                .with_label_values(&["COMPLETED", &model, job_region_label])
                .inc();
            // Mark the winner lease COMPLETED (best-effort)
            {
                let lease_map = lease_ids_map_fin.clone();
                if let Some(lid) = lease_map.get(&winner_provider_id).cloned() {
                    let _ = sqlx::query(
                        "UPDATE llm_leases SET status='COMPLETED', completed_at=now() WHERE id=$1",
                    )
                    .bind(lid)
                    .execute(&db)
                    .await;
                }
            }

            // Telemetry back to relay (winner OK=true unless client canceled)
            if let Some(sched_base) = sched_base.as_deref() {
                // Winner provider id from winner_side
                let provider_id = winner_provider_id.clone();
                let ok_flag = {
                    let cc = client_canceled.lock().await;
                    !*cc
                };
                let _ = relay::decision_finish(
                    &http,
                    sched_base,
                    &sched.decision_id,
                    &relay::DecisionFinish {
                        provider_id: &provider_id,
                        ok: ok_flag,
                        latency_ms,
                        prompt_tokens,
                        output_tokens,
                    },
                )
                .await;

                // Loser telemetry (if that path started)
                if let Some(backup) = sched.backup.as_ref() {
                    // Determine loser provider and whether it actually started
                    let (loser_id, loser_started, loser_output_tokens) = match winner_side {
                        "primary" => {
                            let started = { *backup_started.lock().await };
                            let los_out = if started {
                                let s = output_backup.lock().await.clone();
                                count_output_tokens(&model, &s).unwrap_or(0) as i32
                            } else {
                                0
                            };
                            (backup.provider_id.as_str(), started, los_out)
                        }
                        _ => {
                            let started = { *primary_started.lock().await };
                            let los_out = if started {
                                let s = output_primary.lock().await.clone();
                                count_output_tokens(&model, &s).unwrap_or(0) as i32
                            } else {
                                0
                            };
                            (sched.primary.provider_id.as_str(), started, los_out)
                        }
                    };
                    if loser_started {
                        let _ = relay::decision_finish(
                            &http,
                            sched_base,
                            &sched.decision_id,
                            &relay::DecisionFinish {
                                provider_id: loser_id,
                                ok: false,
                                latency_ms, // time until cancel; approximate with total elapsed
                                prompt_tokens,
                                output_tokens: loser_output_tokens,
                            },
                        )
                        .await;
                        crate::metrics::HEDGE_CANCELS_TOTAL
                            .with_label_values(&["hedge_loser"])
                            .inc();
                    }
                }
            }
        });
    }

    Ok(response)
}

fn provider_target_model(target: &relay::ProviderTarget) -> Option<String> {
    target.model.clone().or_else(|| target.model_id.clone())
}

async fn persist_job_routing_metadata(
    db: &PgPool,
    job_id: Uuid,
    is_auto: bool,
    provider_id: Option<&str>,
    model_id: Option<&str>,
    prefix: &str,
    update_model_column: bool,
) {
    if provider_id.is_none() && model_id.is_none() {
        return;
    }
    let mut map = serde_json::Map::new();
    if let Some(pid) = provider_id {
        map.insert(
            format!("{}_provider_id", prefix),
            serde_json::Value::String(pid.to_string()),
        );
    }
    if let Some(mid) = model_id {
        map.insert(
            format!("{}_model", prefix),
            serde_json::Value::String(mid.to_string()),
        );
    }
    if map.is_empty() {
        return;
    }
    let value = serde_json::Value::Object(map);
    if update_model_column && is_auto {
        if let Some(mid) = model_id {
            let _ = sqlx::query(
                "UPDATE llm_jobs SET model=$2, params = COALESCE(params, '{}'::jsonb) || $3::jsonb WHERE id=$1",
            )
            .bind(job_id)
            .bind(mid)
            .bind(&value)
            .execute(db)
            .await;
            return;
        }
    }
    let _ = sqlx::query(
        "UPDATE llm_jobs SET params = COALESCE(params, '{}'::jsonb) || $2::jsonb WHERE id=$1",
    )
    .bind(job_id)
    .bind(&value)
    .execute(db)
    .await;
}

fn lease_ttl_secs(schedule: &relay::ScheduleChatResp, default_ttl_ms: i64) -> i64 {
    let remaining = schedule
        .expires_at
        .signed_duration_since(chrono::Utc::now());

    if remaining.num_milliseconds() > 0 {
        remaining.num_seconds().max(1)
    } else if let Some(ttl) = schedule.ttl_seconds {
        (ttl as i64).max(1)
    } else {
        (default_ttl_ms / 1000).max(1)
    }
}

// Spawn a background task to write a receipt for non-streaming responses.
async fn write_receipt_background(
    state: &AppState,
    model: &str,
    project_id: Uuid,
    api_key_id: Uuid,
    started_wall: Instant,
    started_at: chrono::DateTime<chrono::Utc>,
    prompt_tokens: i32,
    output_tokens: i32,
    canonical_req: &[u8],
    body_vec: &[u8],
    status_code: i32,
    endpoint: &'static str,
    job_region: Option<String>,
    provider_id: Option<String>,
    quote_id: Option<Uuid>,
    hedge_group: Option<String>,
    request_id: Uuid,
) {
    let db = state.db.clone();
    let cfg = state.cfg.clone();
    let redis = state.redis.clone();
    let model = model.to_string();
    let canonical_req = canonical_req.to_vec();
    let body_vec = body_vec.to_vec();
    let job_region = job_region.clone();
    let provider_id = provider_id.clone();

    tokio::spawn(async move {
        let ended_at = chrono::Utc::now();
        let latency_ms = started_wall.elapsed().as_millis() as i64;
        let id = Uuid::new_v4();

        let pricing = price_and_wu(
            &db,
            &redis,
            &cfg,
            &model,
            prompt_tokens,
            output_tokens,
            job_region.as_deref().or_else(|| cfg.region.as_deref()),
            None,
            provider_id.as_deref(),
            quote_id,
        )
        .await;
        let price_usd = pricing.price_usd;
        let wu = pricing.wu;
        let multiplier = pricing.multiplier;
        let rate_prompt = pricing.price_usd_per_1k_prompt;
        let rate_output = pricing.price_usd_per_1k_output;
        let rate_wu = pricing.price_usd_per_wu;
        let quote_id = pricing.quote_id;

        // Hashes of request/response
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

        let body = UsageReceiptBody {
            id,
            project_id,
            api_key_id,
            model_id: &model,
            region: job_region.as_deref().or_else(|| cfg.region.as_deref()),
            started_at,
            ended_at,
            latency_ms,
            prompt_tokens,
            output_tokens,
        };

        match load_hmac_key(&db, &cfg.hmac_active_kid).await {
            Ok(hkey) => {
                let mut signed = sign_receipt_body(&body, &hkey);
                if let (Some(kid), Some(ref sk_hex)) =
                    (&cfg.gpy_eip712_kid, &cfg.gpy_eip712_privkey)
                {
                    if let Ok(signer) =
                        crate::crypto::eip712::Eip712Signer::from_hex_privkey(*kid, sk_hex)
                    {
                        let total_tokens =
                            (prompt_tokens as i64 + output_tokens as i64).max(0) as u64;
                        let _ = crate::receipts::attach_eip712_signature(
                            &mut signed,
                            &signer,
                            id,
                            project_id,
                            &model,
                            total_tokens,
                            started_at,
                            ended_at,
                        );
                    }
                }
                let extras = ReceiptExtras {
                    endpoint,
                    request_id,
                    input_bytes: canonical_req.len() as i32,
                    output_bytes: body_vec.len() as i32,
                    status_code,
                    request_sha256: request_sha,
                    response_sha256: response_sha,
                    studio_json: None,
                    hedge_group: hedge_group.as_deref(),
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
                    error!(request_id=%request_id, error=?e, "failed to insert receipt");
                } else {
                    info!(request_id=%request_id, prompt_tokens, output_tokens, latency_ms, price_usd=?price_usd, wu=?wu, "receipt stored");
                    let _ = crate::webhooks::enqueue_receipt(&db, id).await;
                }
            }
            Err(e) => error!(error=?e, "no active HMAC key"),
        }
    });
}

// crates/api-gateway/src/routes/providers.rs
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::response::IntoResponse;
use axum::{
    extract::{Path, State},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use tracing::{error, info};
use uuid::Uuid;

use super::AppState;
use crate::errors::ApiError;
use crate::provider_auth::ProviderAuth;
use crate::ws::run_provider_ws;

fn clamp_i64_to_i32(v: i64) -> i32 {
    if v <= 0 { 0 } else if v >= i64::from(i32::MAX) { i32::MAX } else { v as i32 }
}

#[cfg(test)]
mod tests {
    use super::clamp_i64_to_i32;

    #[test]
    fn clamp_handles_lower_boundaries() {
        assert_eq!(clamp_i64_to_i32(-5), 0);
        assert_eq!(clamp_i64_to_i32(0), 0);
        assert_eq!(clamp_i64_to_i32(12), 12);
    }

    #[test]
    fn clamp_caps_at_i32_max() {
        let above_max = i64::from(i32::MAX) + 500;
        assert_eq!(clamp_i64_to_i32(above_max), i32::MAX);
    }
}

/// ——— Heartbeat payload & response ———
#[derive(Deserialize)]
pub struct Heartbeat {
    pub name: Option<String>,
    pub version: Option<String>,
    pub comfy_base_url: Option<String>,
    pub capacity: Capacity,
    #[serde(default)]
    pub gpus: Vec<GPUBrief>,
    // Back-compat: accept legacy single `gpu` field
    pub gpu: Option<GPUBrief>,
    pub supports: Supports,
    pub min_multiplier: Option<f64>,
}

#[derive(Deserialize, Serialize, Clone)]
pub struct GPUBrief {
    pub name: Option<String>,
    pub vram_gb: Option<i32>,
    pub perf_norm: Option<f32>,
}

#[derive(Deserialize)]
pub struct Capacity {
    pub max_parallel: i32,
    pub in_use: i32,
}

#[derive(Deserialize, Serialize)]
pub struct Supports {
    pub kinds: Vec<String>, // "image.generate" | "image.upscale" | "video.generate"
    pub models: Vec<String>, // freeform tags, e.g. "sdxl", "flux", "svd", etc.
}

#[derive(Serialize)]
pub struct Assignment {
    pub lease_id: Uuid,
    pub job_id: Uuid,
    pub spec: serde_json::Value, // StudioJobSpec JSON
}

#[derive(Serialize)]
pub struct HeartbeatResp {
    pub assigned: Vec<Assignment>,
}

pub async fn heartbeat(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Json(hb): Json<Heartbeat>,
) -> Result<Json<HeartbeatResp>, ApiError> {
    // Pre-compute perf and VRAM from incoming payload (by reference) before we move fields into SQL JSON below
    let (perf_norm_avg_hb, vram_gb_sum_hb) = {
        let mut count = 0i32;
        let mut perf_sum = 0.0f64;
        let mut vram_sum = 0i32;
        if !hb.gpus.is_empty() {
            for g in hb.gpus.iter() {
                if let Some(p) = g.perf_norm { perf_sum += p as f64; count += 1; }
                if let Some(v) = g.vram_gb { vram_sum += v; }
            }
        } else if let Some(ref g) = hb.gpu {
            if let Some(p) = g.perf_norm { perf_sum += p as f64; count += 1; }
            if let Some(v) = g.vram_gb { vram_sum += v; }
        }
        let avg = if count > 0 { perf_sum / (count as f64) } else { 1.0 };
        (avg, vram_sum.max(0))
    };
    // upsert providers row
    sqlx::query(
        r#"
        INSERT INTO providers (id, name, comfy_base_url, capabilities, gpus, last_seen_at, max_parallel, in_use, min_multiplier)
        VALUES ($1, $2, $3, $4, $5, now(), $6, $7, $8)
        ON CONFLICT (id)
        DO UPDATE SET
          name = COALESCE($2, providers.name),
          comfy_base_url = COALESCE($3, providers.comfy_base_url),
          capabilities = $4,
          gpus = $5,
          last_seen_at = now(),
          max_parallel = $6,
          in_use = $7,
          min_multiplier = COALESCE($8, providers.min_multiplier)
        "#,
    )
    .bind(p.provider_id)
    .bind(hb.name.as_deref())
    .bind(hb.comfy_base_url.as_deref())
    .bind(serde_json::json!({"version": hb.version, "supports": hb.supports}))
    .bind({
        let gpus: Vec<GPUBrief> = if !hb.gpus.is_empty() {
            hb.gpus
        } else if let Some(g) = hb.gpu {
            vec![g]
        } else {
            vec![]
        };
        serde_json::json!(gpus)
    })
    .bind(hb.capacity.max_parallel.max(0))
    .bind(hb.capacity.in_use.max(0))
    .bind(hb.min_multiplier)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Log a heartbeat sample for emissions (best-effort)
    let _ = sqlx::query(
        "INSERT INTO provider_heartbeats (provider_id, ts, online, readiness_ok, perf_norm, vram_gb) VALUES ($1, now(), true, true, $2, $3)",
    )
    .bind(p.provider_id)
    .bind(perf_norm_avg_hb)
    .bind(vram_gb_sum_hb)
    .execute(&state.db)
    .await;

    let mut assigned: Vec<Assignment> = Vec::new();

    // how many can we take now?
    let available = (hb.capacity.max_parallel - hb.capacity.in_use).max(0);
    if available == 0 {
        return Ok(Json(HeartbeatResp { assigned }));
    }

    // Match models by substring against spec->>'model'
    let models = hb
        .supports
        .models
        .into_iter()
        .map(|s| s.to_lowercase())
        .collect::<Vec<_>>();
    let kinds = hb.supports.kinds;

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    for _ in 0..available {
        // Atomically pick one PENDING job matching any of the provider kinds/models
        let row = sqlx::query(
            r#"
            SELECT j.id, j.spec
            FROM studio_jobs j
            WHERE j.status = 'PENDING'
              AND (j.kind = ANY($1))
              AND (LOWER(j.spec->>'model')) = ANY($2)
            ORDER BY j.created_at
            FOR UPDATE SKIP LOCKED
            LIMIT 1
            "#,
        )
        .bind(&kinds[..])
        .bind(&models[..])
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        let Some(job_row) = row else {
            break;
        };

        let job_id: Uuid = job_row.get("id");
        let spec: serde_json::Value = job_row.get("spec");
        let lease_id = Uuid::now_v7();

        // Create lease + advance status
        // Perform INSERT and UPDATE as separate statements; Postgres prepared statements
        // cannot include multiple commands at once.
        sqlx::query(
            r#"INSERT INTO studio_leases (id, job_id, provider_id, status, leased_at, lease_expires_at)
               VALUES ($1, $2, $3, 'ASSIGNED', now(), now() + interval '10 minutes')"#,
        )
        .bind(lease_id)
        .bind(job_id)
        .bind(p.provider_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        sqlx::query(
            r#"UPDATE studio_jobs SET status='ASSIGNED', started_at = COALESCE(started_at, now()) WHERE id=$1"#,
        )
        .bind(job_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        assigned.push(Assignment {
            lease_id,
            job_id,
            spec,
        });

        // Fan out status change to SSE listeners
        crate::studio::events::publish_status(job_id, "ASSIGNED");
    }
    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(HeartbeatResp { assigned }))
}

/// Provider-authenticated WebSocket for instant notifications.
pub async fn ws_upgrade(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket: WebSocket| async move {
        run_provider_ws(state.ws.clone(), state.clone(), p.provider_id, socket).await;
    })
}

/// Optional progress pings (store last_progress & keepalive)
#[derive(Deserialize)]
pub struct ProgressPing {
    #[allow(dead_code)]
    pub stage: Option<String>,
    pub note: Option<String>,
}

pub async fn lease_progress(
    State(state): State<AppState>,
    ProviderAuth(_p): ProviderAuth,
    Path(lease_id): Path<Uuid>,
    Json(pg): Json<ProgressPing>,
) -> Result<String, ApiError> {
    // Update last_progress and opportunistically mark winner on first progress.
    let mut tx = state.db.begin().await.map_err(|e| ApiError::Anyhow(e.into()))?;

    // Resolve context
    let row = sqlx::query("SELECT job_id, is_winner FROM studio_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(r) = row else { return Err(ApiError::Anyhow(anyhow::anyhow!("lease not found"))); };
    let job_id: Uuid = r.get("job_id");
    let already_winner: bool = r.get("is_winner");

    // Always bump progress metadata
    sqlx::query(
        r#"
        UPDATE studio_leases
        SET last_progress = now(), progress_note = $2
        WHERE id = $1
        "#,
    )
    .bind(lease_id)
    .bind(pg.note.as_deref())
    .execute(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if !already_winner {
        // Try to claim winner for this job on first progress.
        // Partial unique index on (job_id) WHERE is_winner=true ensures single winner.
        let res = sqlx::query("UPDATE studio_leases SET is_winner=true, winner_at=now(), status='RUNNING' WHERE id=$1 AND is_winner=false")
            .bind(lease_id)
            .execute(&mut *tx)
            .await;
        match res {
            Ok(done) if done.rows_affected() > 0 => {
                // We became the winner. Cancel other active leases and mark job RUNNING.
                let _ = sqlx::query(
                    "UPDATE studio_leases SET status='CANCELED', completed_at=now(), error_code=COALESCE(error_code,'lose_hedge') WHERE job_id=$1 AND id<>$2 AND status IN ('ASSIGNED','RUNNING')"
                )
                .bind(job_id)
                .bind(lease_id)
                .execute(&mut *tx)
                .await;
                let _ = sqlx::query(
                    "UPDATE studio_jobs SET status='RUNNING', started_at=COALESCE(started_at, now()) WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')"
                )
                .bind(job_id)
                .execute(&mut *tx)
                .await;
                // Fan out status change
                crate::studio::events::publish_status(job_id, "RUNNING");
            }
            Err(e) => {
                // Unique violation means some other lease already won. Ignore.
                if let Some(db_err) = e.as_database_error() {
                    let is_unique = db_err.code().map(|code| code == "23505").unwrap_or(false);
                    if !is_unique { return Err(ApiError::Anyhow(e.into())); }
                } else { return Err(ApiError::Anyhow(e.into())); }
            }
            _ => {}
        }
    }

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;

    // Fan out SSE progress (best effort)
    crate::studio::events::publish_progress(job_id, None, pg.stage.as_deref(), pg.note.as_deref(), None);
    Ok("ok".into())
}

/// Provider marks completion and (optionally) uploads assets later.
/// We finalize job + write a usage receipt now.
#[derive(Deserialize)]
pub struct CompleteReq {
    pub ok: bool,
    pub wu_final: Option<f64>,
    pub assets: Option<Vec<AssetIn>>,
    pub model: Option<String>, // allow provider to echo resolved model tag
}

#[derive(Deserialize)]
pub struct AssetIn {
    pub url: String,
    pub kind: Option<String>, // "image"|"video"|"thumb"|...
    pub bytes: Option<i64>,
}

pub async fn lease_complete(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Path(lease_id): Path<Uuid>,
    Json(done): Json<CompleteReq>,
) -> Result<String, ApiError> {
    // Resolve lease → job
    let row = sqlx::query(
        r#"
        SELECT l.job_id, j.project_id, j.api_key_id, j.model, j.wu_est, j.reservation_tx_id
        FROM studio_leases l
        JOIN studio_jobs j ON j.id = l.job_id
        WHERE l.id = $1 AND l.provider_id = $2
        "#,
    )
    .bind(lease_id)
    .bind(p.provider_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("lease not found")));
    };

    let job_id: Uuid = r.get("job_id");
    let project_id: Uuid = r.get("project_id");
    let api_key_id: Uuid = r.get("api_key_id");
    let model: String = done
        .model
        .or_else(|| r.try_get::<String, _>("model").ok())
        .unwrap_or_else(|| "studio".into());
    let wu_est: f64 = r.get::<Option<f64>, _>("wu_est").unwrap_or(6.0);
    let reservation_tx_id: Option<Uuid> = r.try_get("reservation_tx_id").ok();

    let wu_final = done.wu_final.unwrap_or(wu_est);

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Determine if this lease is the winner. Non-winners should be canceled and not finalize the job/receipt.
    let is_winner: bool = {
        let row = sqlx::query("SELECT is_winner FROM studio_leases WHERE id=$1")
            .bind(lease_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        row.get("is_winner")
    };

    if !is_winner {
        // Mark loser lease ended/canceled and exit early.
        let _ = sqlx::query("UPDATE studio_leases SET status='CANCELED', completed_at=now(), error_code=COALESCE(error_code,'lose_hedge') WHERE id=$1")
            .bind(lease_id)
            .execute(&mut *tx)
            .await;
        tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
        return Ok("ok".into());
    }

    // Winner path: update lease status and finalize job
    sqlx::query("UPDATE studio_leases SET status=$2, completed_at=now() WHERE id=$1")
        .bind(lease_id)
        .bind(if done.ok { "COMPLETED" } else { "FAILED" })
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    sqlx::query("UPDATE studio_jobs SET status=$2, ended_at=now(), completed_at=now(), wu_final=$3 WHERE id=$1")
        .bind(job_id)
        .bind(if done.ok { "COMPLETED" } else { "FAILED" })
        .bind(wu_final)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Persist assets (if provided)
    if let Some(list) = done.assets {
        for a in list {
            sqlx::query(
                r#"INSERT INTO studio_assets (job_id, provider_id, kind, url, bytes) VALUES ($1,$2,$3,$4,$5)"#,
            )
            .bind(job_id)
            .bind(p.provider_id)
            .bind(a.kind.as_deref().unwrap_or("unknown"))
            .bind(a.url)
            .bind(a.bytes.unwrap_or(0))
            .execute(&mut *tx)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        }
    }

    // Moderation pass after outputs recorded
    let moderation = match crate::studio::moderation::moderate_outputs(&state.db, &state.cfg, job_id).await {
        Ok(rec) => Some(rec),
        Err(e) => { tracing::error!(error=?e, ?job_id, "moderation failed"); None }
    };

    // On hard-fail: mark job FAILED and refund any reservation.
    if let Some(rec) = &moderation {
        if matches!(rec.decision, crate::studio::moderation::ModerationDecision::HardFail) {
            let _ = sqlx::query("UPDATE studio_jobs SET status='FAILED', error=COALESCE(error,'blocked_by_moderation') WHERE id=$1")
                .bind(job_id)
                .execute(&mut *tx)
                .await;
            if let Some(res_tx) = reservation_tx_id {
                let _ = crate::billing::ledger::refund_reservation(&state.db, res_tx, job_id).await;
            }
        }
    }

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;

    // Ledger finalize/refund based on reservation
    if let Some(res_tx) = reservation_tx_id {
        let usd = wu_final * crate::pricing::usd_per_wu();
        let credits_final = crate::billing::usd_to_credits_ceil(usd, state.cfg.usd_per_credit);
        if done.ok {
            let _ = crate::billing::ledger::finalize_for_job(&state.db, res_tx, credits_final, job_id).await;
        } else {
            let _ = crate::billing::ledger::refund_reservation(&state.db, res_tx, job_id).await;
        }
    }

    // ——— Write usage receipt (same pipeline as chat/embeddings) ———
    let started_at = chrono::Utc::now();
    let ended_at = chrono::Utc::now();
    let latency_ms = 0i64;

    let body = crate::receipts::UsageReceiptBody {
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

    let request_sha = None::<Vec<u8>>;
    let response_sha = None::<Vec<u8>>;

    match crate::receipts::load_hmac_key(&state.db, &state.cfg.hmac_active_kid).await {
        Ok(hkey) => {
            let signed = crate::receipts::sign_receipt_body(&body, &hkey);
            let (input_bytes_i64, output_bytes_i64) = match crate::routes::studio::job_asset_bytes(&state.db, job_id).await {
                Ok(bytes) => bytes,
                Err(e) => {
                    error!(error=?e, ?job_id, "failed to load studio asset bytes");
                    (0, 0)
                }
            };
            let input_bytes = clamp_i64_to_i32(input_bytes_i64);
            let output_bytes = clamp_i64_to_i32(output_bytes_i64);
            let extras = crate::receipts::ReceiptExtras {
                endpoint: "studio",
                request_id: job_id,
                input_bytes,
                output_bytes,
                status_code: if done.ok { 200 } else { 500 },
                request_sha256: request_sha,
                response_sha256: response_sha,
                studio_json: {
                    // Attach moderation decision if present
                    let row = sqlx::query("SELECT moderation FROM studio_jobs WHERE id=$1")
                        .bind(job_id)
                        .fetch_optional(&state.db)
                        .await
                        .ok()
                        .flatten();
                    row.and_then(|r| r.try_get::<serde_json::Value, _>("moderation").ok())
                },
                hedge_group: None,
            };
            let base_pricing = crate::pricing::for_model(&model);
            let bill = crate::receipts::BillingFields {
                price_usd: None,
                wu: Some(wu_final),
                multiplier: 1.0,
                price_usd_per_1k_prompt: base_pricing.usd_per_1k_prompt,
                price_usd_per_1k_output: base_pricing.usd_per_1k_output,
                price_usd_per_wu: crate::pricing::usd_per_wu(),
                quote_id: None,
            };

            if let Err(e) = crate::receipts::insert_signed_receipt_billed(
                &state.db, &signed, &body, &extras, &bill,
            )
            .await
            {
                error!(error=?e, "studio receipt insert failed");
            } else {
                let _ = crate::webhooks::enqueue_receipt(&state.db, body.id).await;
                info!(?job_id, ?wu_final, "studio receipt stored (provider)");
            }
        }
        Err(e) => error!(error=?e, "no active HMAC key for studio receipt"),
    }

    Ok("ok".into())
}

#[derive(Serialize)]
pub struct LeaseStatusResp { pub lease_id: Uuid, pub status: String, pub job_status: String }

/// Provider can poll lease/job status to react to cancel promptly.
pub async fn lease_get(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Path(lease_id): Path<Uuid>,
) -> Result<Json<LeaseStatusResp>, ApiError> {
    let row = sqlx::query(
        r#"
        SELECT l.status::text AS lease_status, j.status::text AS job_status
        FROM studio_leases l
        JOIN studio_jobs j ON j.id = l.job_id
        WHERE l.id=$1 AND l.provider_id=$2
        "#,
    )
    .bind(lease_id)
    .bind(p.provider_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Some(r) = row {
        let lease_status: String = r.get("lease_status");
        let job_status: String = r.get("job_status");
        Ok(Json(LeaseStatusResp { lease_id, status: lease_status, job_status }))
    } else {
        Err(ApiError::Anyhow(anyhow::anyhow!("not found")))
    }
}

// —— LLM: provider ACK start — marks job RUNNING and flips/creates lease to RUNNING for this provider
pub async fn llm_job_start(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Path(job_id): Path<Uuid>,
) -> Result<String, ApiError> {
    // Best-effort: advance job to RUNNING
    let _ = sqlx::query(
        "UPDATE llm_jobs SET status='RUNNING', started_at=COALESCE(started_at, now()), updated_at=now() WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')",
    )
    .bind(job_id)
    .execute(&state.db)
    .await;

    // Flip existing lease for this provider or create one
    let lease_row = sqlx::query(
        "SELECT id FROM llm_leases WHERE job_id=$1 AND provider_id=$2 ORDER BY leased_at LIMIT 1",
    )
    .bind(job_id)
    .bind(p.provider_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Some(r) = lease_row {
        let lease_id: Uuid = r.get("id");
        let _ = sqlx::query("UPDATE llm_leases SET status='RUNNING', acked_at=now() WHERE id=$1")
            .bind(lease_id)
            .execute(&state.db)
            .await;
    } else {
        // Create an on-the-fly lease and mark RUNNING
        let lease_id = Uuid::now_v7();
        let _ = sqlx::query("INSERT INTO llm_leases (id, job_id, provider_id, status, leased_at, acked_at) VALUES ($1,$2,$3,'RUNNING', now(), now())")
            .bind(lease_id)
            .bind(job_id)
            .bind(p.provider_id)
            .execute(&state.db)
            .await;
    }

    Ok("ok".into())
}

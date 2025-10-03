use axum::{
    extract::{Path, State},
    Json,
};
use serde::Deserialize;
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::errors::ApiError;
use crate::studio::events as studio_events;

// POST /internal/gateway/lease/create
#[derive(Deserialize)]
pub struct LeaseCreateReq {
    pub job_id: Uuid,
    pub relay_id: Option<String>,
    pub leases: Vec<LeaseSpec>,
}

#[derive(Deserialize, Clone)]
pub struct LeaseSpec {
    pub provider_id: Uuid,
    pub ttl_seconds: Option<i32>,
}

#[derive(serde::Serialize)]
pub struct LeaseCreateResp {
    pub lease_ids: Vec<Uuid>,
}

pub async fn lease_create(
    State(state): State<AppState>,
    Json(req): Json<LeaseCreateReq>,
) -> Result<Json<LeaseCreateResp>, ApiError> {
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Mark job ASSIGNED and dequeued_at
    sqlx::query(
        "UPDATE llm_jobs SET status='ASSIGNED', dequeued_at=now(), updated_at=now() WHERE id=$1",
    )
    .bind(req.job_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let mut ids = Vec::with_capacity(req.leases.len());
    for ls in req.leases.iter().cloned() {
        let id = Uuid::now_v7();
        let ttl = ls.ttl_seconds.unwrap_or(5).max(1) as i64;
        sqlx::query(
            r#"
            INSERT INTO llm_leases (id, job_id, provider_id, relay_id, status, leased_at, lease_expires_at)
            VALUES ($1,$2,$3,$4,'ASSIGNED', now(), now() + make_interval(secs => $5))
            ON CONFLICT (id) DO NOTHING
            "#,
        )
        .bind(id)
        .bind(req.job_id)
        .bind(ls.provider_id)
        .bind(req.relay_id.as_deref())
        .bind(ttl)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
        ids.push(id);
    }

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(LeaseCreateResp { lease_ids: ids }))
}

// POST /internal/gateway/lease/:id/ack
#[derive(Deserialize)]
pub struct LeaseAckReq {
    pub extend_ttl_seconds: Option<i32>,
}

pub async fn lease_ack(
    State(state): State<AppState>,
    Path(lease_id): Path<Uuid>,
    Json(req): Json<LeaseAckReq>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    // Fetch lease context including leased_at and job model/region to record ack latency
    let row = sqlx::query(
        "SELECT l.job_id, l.leased_at, l.provider_id, l.relay_id, j.model, j.region FROM llm_leases l LEFT JOIN llm_jobs j ON j.id=l.job_id WHERE l.id=$1"
    )
    .bind(lease_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("not found")));
    };
    let job_id: Uuid = r.get("job_id");
    let leased_at: Option<chrono::DateTime<chrono::Utc>> =
        r.get::<Option<chrono::DateTime<chrono::Utc>>, _>("leased_at");
    let model: Option<String> = r.get::<Option<String>, _>("model");
    let region: Option<String> = r.get::<Option<String>, _>("region");
    let provider_id_opt: Option<Uuid> = r.get::<Option<Uuid>, _>("provider_id");
    let relay_id_opt: Option<String> = r.get::<Option<String>, _>("relay_id");

    // Mark lease RUNNING; optionally extend TTL
    if let Some(s) = req.extend_ttl_seconds {
        sqlx::query("UPDATE llm_leases SET status='RUNNING', acked_at=now(), lease_expires_at = now() + make_interval(secs => $2) WHERE id=$1")
            .bind(lease_id).bind(s.max(1) as i64)
            .execute(&mut *tx).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    } else {
        sqlx::query("UPDATE llm_leases SET status='RUNNING', acked_at=now() WHERE id=$1")
            .bind(lease_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
    }

    // Observe ACK latency if we have leased_at
    if let Some(la) = leased_at {
        let ack_lat_ms = (chrono::Utc::now() - la).num_milliseconds();
        let model_label = model.as_deref().unwrap_or("");
        let region_label = region.as_deref().unwrap_or("");
        let provider_label = provider_id_opt
            .map(|p| p.to_string())
            .unwrap_or_else(|| "".to_string());
        let relay_label = relay_id_opt.unwrap_or_else(|| "".to_string());
        crate::metrics::GPY_ACK_LATENCY_MS
            .with_label_values(&[model_label, region_label, &provider_label, &relay_label])
            .observe(ack_lat_ms as f64);
    }

    // Mark job RUNNING (best effort)
    let _ = sqlx::query("UPDATE llm_jobs SET status='RUNNING', started_at=COALESCE(started_at, now()), updated_at=now() WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')")
        .bind(job_id).execute(&mut *tx).await;

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(serde_json::json!({"status":"ok"})))
}

// POST /internal/gateway/lease/:id/winner
pub async fn lease_winner(
    State(state): State<AppState>,
    Path(lease_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Resolve job
    let row = sqlx::query("SELECT job_id FROM llm_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("not found")));
    };
    let job_id: Uuid = r.get("job_id");

    // Set winner and cancel others (best effort). Unique partial index enforces one winner.
    let _ = sqlx::query(
        "UPDATE llm_leases SET is_winner=true, status='WINNER', winner_at=now() WHERE id=$1",
    )
    .bind(lease_id)
    .execute(&mut *tx)
    .await;
    // Attempt to cancel other active leases and record how many were affected
    if let Ok(res) = sqlx::query("UPDATE llm_leases SET status='CANCELED', ended_at=now() WHERE job_id=$1 AND id<>$2 AND status IN ('ASSIGNED','RUNNING')")
        .bind(job_id).bind(lease_id)
        .execute(&mut *tx).await
    {
        let affected = res.rows_affected();
        if affected > 0 {
            eprintln!("internal_gateway: canceled {} leases (bulk)", affected);
            // best-effort: increment GPY cancellation counter with unknown provider/relay
            crate::metrics::GPY_HEDGE_CANCELLATIONS_TOTAL
                .with_label_values(&["lose_hedge", "", ""])
                .inc_by(affected as u64);
        }
    }
    // Emit GPY cancellation metrics per canceled lease (best-effort)
    if let Ok(rows) = sqlx::query("SELECT provider_id, relay_id FROM llm_leases WHERE job_id=$1 AND id<>$2 AND status='CANCELED'")
        .bind(job_id).bind(lease_id)
        .fetch_all(&mut *tx).await
    {
        eprintln!("internal_gateway: canceled leases found: {}", rows.len());
        for r in rows {
            let provider_opt: Option<uuid::Uuid> = r.get::<Option<uuid::Uuid>, _>("provider_id");
            let relay_opt: Option<String> = r.get::<Option<String>, _>("relay_id");
            let provider_label = provider_opt.map(|p| p.to_string()).unwrap_or_else(|| "".to_string());
            let relay_label = relay_opt.unwrap_or_else(|| "".to_string());
            eprintln!("internal_gateway: cancel metric -> provider={} relay={}", provider_label, relay_label);
            crate::metrics::GPY_HEDGE_CANCELLATIONS_TOTAL
                .with_label_values(&["lose_hedge", &provider_label, &relay_label])
                .inc();
        }
    }

    // Ensure job RUNNING
    let _ = sqlx::query("UPDATE llm_jobs SET status='RUNNING', started_at=COALESCE(started_at, now()), updated_at=now() WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')")
        .bind(job_id).execute(&mut *tx).await;

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(serde_json::json!({"status":"ok"})))
}

// POST /internal/gateway/lease/:id/end
#[derive(Deserialize)]
pub struct LeaseEndReq {
    pub status: String, // COMPLETED|FAILED|CANCELED|EXPIRED
    pub latency_ms: Option<i32>,
    pub input_tokens: Option<i32>,
    pub output_tokens: Option<i32>,
    pub cost_credits: Option<i64>,
    pub error_code: Option<String>,
    pub error_detail: Option<String>,
}

pub async fn lease_end(
    State(state): State<AppState>,
    Path(lease_id): Path<Uuid>,
    Json(body): Json<LeaseEndReq>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Load lease context
    let row = sqlx::query("SELECT job_id, is_winner FROM llm_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("not found")));
    };
    let job_id: Uuid = r.get("job_id");
    let is_winner: bool = r.get("is_winner");

    // Fetch job metadata for metrics (model and created_at)
    let job_row_opt = sqlx::query("SELECT model, created_at FROM llm_jobs WHERE id=$1")
        .bind(job_id)
        .fetch_optional(&mut *tx)
        .await
        .ok();
    let (job_model_opt, job_created_at_opt): (
        Option<String>,
        Option<chrono::DateTime<chrono::Utc>>,
    ) = match job_row_opt {
        Some(Some(jr)) => {
            let m: Option<String> = jr.try_get("model").ok();
            let c: Option<chrono::DateTime<chrono::Utc>> = jr.try_get("created_at").ok();
            (m, c)
        }
        _ => (None, None),
    };

    let st = body.status.to_uppercase();
    let end_stmt = if st == "COMPLETED" {
        "UPDATE llm_leases SET status=$2::llm_lease_status, completed_at=now(), ended_at=now(), latency_ms=COALESCE($3, latency_ms), input_tokens=COALESCE($4, input_tokens), output_tokens=COALESCE($5, output_tokens), cost_credits=COALESCE($6, cost_credits), error_code=COALESCE($7, error_code), error_detail=COALESCE($8, error_detail) WHERE id=$1"
    } else {
        "UPDATE llm_leases SET status=$2::llm_lease_status, ended_at=now(), latency_ms=COALESCE($3, latency_ms), input_tokens=COALESCE($4, input_tokens), output_tokens=COALESCE($5, output_tokens), cost_credits=COALESCE($6, cost_credits), error_code=COALESCE($7, error_code), error_detail=COALESCE($8, error_detail) WHERE id=$1"
    };
    sqlx::query(end_stmt)
        .bind(lease_id)
        .bind(&st)
        .bind(body.latency_ms)
        .bind(body.input_tokens)
        .bind(body.output_tokens)
        .bind(body.cost_credits)
        .bind(body.error_code.as_deref())
        .bind(body.error_detail.as_deref())
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Metrics: lease finalization
    crate::metrics::GPY_LLM_LEASES_TOTAL
        .with_label_values(&[&st])
        .inc();

    if is_winner {
        // Winner completed/failed → finalize job
        match st.as_str() {
            "COMPLETED" => {
                sqlx::query("UPDATE llm_jobs SET status='COMPLETED', ended_at=now(), completed_at=now(), updated_at=now(), output_tokens=COALESCE($2, output_tokens) WHERE id=$1")
                    .bind(job_id)
                    .bind(body.output_tokens)
                    .execute(&mut *tx)
                    .await
                    .ok();
                let region = state.cfg.region.as_deref().unwrap_or("");
                crate::metrics::GPY_LLM_JOBS_TOTAL
                    .with_label_values(&["COMPLETED", "", region])
                    .inc();
                // Observe end-to-end latency (created_at -> now) when available
                if let (Some(model), Some(created_at)) =
                    (job_model_opt.as_deref(), job_created_at_opt)
                {
                    let secs =
                        (chrono::Utc::now() - created_at).num_milliseconds().max(0) as f64 / 1000.0;
                    crate::metrics::GPY_LLM_JOB_LATENCY_SECONDS
                        .with_label_values(&[model, region])
                        .observe(secs);
                }
            }
            "FAILED" => {
                sqlx::query("UPDATE llm_jobs SET status='FAILED', ended_at=now(), completed_at=now(), updated_at=now(), error_code=COALESCE($2, error_code), error_detail=COALESCE($3, error_detail) WHERE id=$1")
                    .bind(job_id)
                    .bind(body.error_code.as_deref())
                    .bind(body.error_detail.as_deref())
                    .execute(&mut *tx)
                    .await
                    .ok();
                let region = state.cfg.region.as_deref().unwrap_or("");
                crate::metrics::GPY_LLM_JOBS_TOTAL
                    .with_label_values(&["FAILED", "", region])
                    .inc();
                if let (Some(model), Some(created_at)) =
                    (job_model_opt.as_deref(), job_created_at_opt)
                {
                    let secs =
                        (chrono::Utc::now() - created_at).num_milliseconds().max(0) as f64 / 1000.0;
                    crate::metrics::GPY_LLM_JOB_LATENCY_SECONDS
                        .with_label_values(&[model, region])
                        .observe(secs);
                }
            }
            "CANCELED" => {
                sqlx::query("UPDATE llm_jobs SET status='CANCELED', completed_at=now(), updated_at=now() WHERE id=$1")
                    .bind(job_id)
                    .execute(&mut *tx)
                    .await
                    .ok();
                let region = state.cfg.region.as_deref().unwrap_or("");
                crate::metrics::GPY_LLM_JOBS_TOTAL
                    .with_label_values(&["CANCELED", "", region])
                    .inc();
                if let (Some(model), Some(created_at)) =
                    (job_model_opt.as_deref(), job_created_at_opt)
                {
                    let secs =
                        (chrono::Utc::now() - created_at).num_milliseconds().max(0) as f64 / 1000.0;
                    crate::metrics::GPY_LLM_JOB_LATENCY_SECONDS
                        .with_label_values(&[model, region])
                        .observe(secs);
                }
            }
            "EXPIRED" => {
                sqlx::query("UPDATE llm_jobs SET status='EXPIRED', completed_at=now(), updated_at=now() WHERE id=$1")
                    .bind(job_id)
                    .execute(&mut *tx)
                    .await
                    .ok();
                let region = state.cfg.region.as_deref().unwrap_or("");
                crate::metrics::GPY_LLM_JOBS_TOTAL
                    .with_label_values(&["EXPIRED", "", region])
                    .inc();
                if let (Some(model), Some(created_at)) =
                    (job_model_opt.as_deref(), job_created_at_opt)
                {
                    let secs =
                        (chrono::Utc::now() - created_at).num_milliseconds().max(0) as f64 / 1000.0;
                    crate::metrics::GPY_LLM_JOB_LATENCY_SECONDS
                        .with_label_values(&[model, region])
                        .observe(secs);
                }
            }
            _ => {}
        }
    }

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(serde_json::json!({"status":"ok"})))
}

// POST /internal/gateway/studio/:lease_id/progress
#[derive(Deserialize)]
pub struct StudioProgressReq {
    pub pct: Option<f32>,
    pub stage: Option<String>,
    pub message: Option<String>,
    pub preview: Option<String>,
}

pub async fn studio_progress(
    State(state): State<AppState>,
    Path(lease_id): Path<Uuid>,
    Json(pg): Json<StudioProgressReq>,
) -> Result<Json<serde_json::Value>, ApiError> {
    // Resolve lease → job
    let row = sqlx::query("SELECT job_id FROM studio_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("lease not found")));
    };
    let job_id: Uuid = r.get("job_id");

    // Update last_progress + progress_note (best effort)
    let _ =
        sqlx::query("UPDATE studio_leases SET last_progress=now(), progress_note=$2 WHERE id=$1")
            .bind(lease_id)
            .bind(pg.message.as_deref())
            .execute(&state.db)
            .await;

    // Fan-out to SSE subscribers
    studio_events::publish_progress(
        job_id,
        pg.pct,
        pg.stage.as_deref(),
        pg.message.as_deref(),
        pg.preview.as_deref(),
    );

    Ok(Json(serde_json::json!({"status":"ok"})))
}

use axum::{extract::{Path, State}, Json};
use axum::response::Response;
use bytes::Bytes;
use serde::Serialize;
use sqlx::Row;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;

use super::AppState;
use crate::{auth::ApiAuth, errors::ApiError};

#[derive(Serialize)]
pub struct LlmJobStatusResp {
  job_id: Uuid,
  status: String,
  model: String,
  started_at: Option<chrono::DateTime<chrono::Utc>>,
  ended_at: Option<chrono::DateTime<chrono::Utc>>,
  error: Option<String>,
}

pub async fn job_events(
  State(state): State<AppState>,
  ApiAuth(principal): ApiAuth,
  Path(id): Path<Uuid>,
) -> Result<Response, ApiError> {
  let (tx, rx) = mpsc::channel::<Result<Bytes, reqwest::Error>>(16);

  tokio::spawn(async move {
    let mut last_status: Option<String> = None;
    let mut first = true;
    let mut attempts = 0u32;
    loop {
      attempts += 1;
      let row = sqlx::query(
        "SELECT id, status::text AS status, model, started_at, ended_at, error FROM llm_jobs WHERE id=$1 AND project_id=$2"
      )
      .bind(id)
      .bind(principal.project_id)
      .fetch_optional(&state.db)
      .await;

      match row {
        Ok(Some(r)) => {
          let status: String = r.get("status");
          let model: String = r.get("model");
          let ended_at: Option<chrono::DateTime<chrono::Utc>> = r.try_get("ended_at").ok().flatten();

          if first || last_status.as_deref() != Some(&status) {
            let payload = serde_json::json!({
              "job_id": id,
              "status": status,
              "model": model,
              "ts": chrono::Utc::now(),
            });
            let s = format!("event: status\ndata: {}\n\n", payload.to_string());
            let _ = tx.send(Ok(Bytes::from(s))).await;
            last_status = Some(payload["status"].as_str().unwrap_or_default().to_string());
            first = false;
          }

          if let Some(_e) = ended_at {
            break;
          }
        }
        _ => {
          let s = format!(
            "event: error\ndata: {}\n\n",
            serde_json::json!({"error":"not_found"}).to_string()
          );
          let _ = tx.send(Ok(Bytes::from(s))).await;
          break;
        }
      }

      if attempts > 60 { break; }
      tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    }
  });

  let body = axum::body::Body::from_stream(ReceiverStream::new(rx));
  let response = Response::builder()
      .status(200)
      .header("content-type", "text/event-stream")
      .body(body)
      .map_err(|e| ApiError::Anyhow(e.into()))?;
  Ok(response)
}

pub async fn job_status(
  State(state): State<AppState>,
  ApiAuth(principal): ApiAuth,
  Path(id): Path<Uuid>,
) -> Result<Json<LlmJobStatusResp>, ApiError> {
  let row = sqlx::query(
    "SELECT id, status::text AS status, model, started_at, ended_at, error FROM llm_jobs WHERE id=$1 AND project_id=$2"
  )
  .bind(id)
  .bind(principal.project_id)
  .fetch_optional(&state.db).await
  .map_err(|e| ApiError::Anyhow(e.into()))?;

  if let Some(row) = row {
    Ok(Json(LlmJobStatusResp {
      job_id: row.get::<Uuid,_>("id"),
      status: row.get::<String,_>("status"),
      model: row.get::<String,_>("model"),
      started_at: row.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("started_at").ok().flatten(),
      ended_at: row.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("ended_at").ok().flatten(),
      error: row.try_get::<Option<String>,_>("error").ok().flatten(),
    }))
  } else {
    Err(ApiError::Anyhow(anyhow::anyhow!("not found")))
  }
}

// Minimal public-safe status view for users/watchers
#[derive(Serialize)]
pub struct PublicJobStatusResp {
  pub id: Uuid,
  pub status: String,
  pub created_at: chrono::DateTime<chrono::Utc>,
  pub started_at: Option<chrono::DateTime<chrono::Utc>>,
  pub completed_at: Option<chrono::DateTime<chrono::Utc>>,
  pub model: String,
  pub region: Option<String>,
  pub output_tokens: Option<i32>,
  pub error_code: Option<String>,
}

pub async fn job_status_public(
  State(state): State<AppState>,
  ApiAuth(principal): ApiAuth,
  Path(id): Path<Uuid>,
) -> Result<Json<PublicJobStatusResp>, ApiError> {
  let row = sqlx::query(
    "SELECT id, status::text AS status, model, region, created_at, started_at, COALESCE(completed_at, ended_at) AS completed_at, output_tokens, error_code FROM llm_jobs WHERE id=$1 AND project_id=$2"
  )
  .bind(id)
  .bind(principal.project_id)
  .fetch_optional(&state.db)
  .await
  .map_err(|e| ApiError::Anyhow(e.into()))?;

  if let Some(r) = row {
    Ok(Json(PublicJobStatusResp {
      id: r.get("id"),
      status: r.get("status"),
      created_at: r.get("created_at"),
      started_at: r.try_get("started_at").ok().flatten(),
      completed_at: r.try_get("completed_at").ok().flatten(),
      model: r.get("model"),
      region: r.try_get("region").ok().flatten(),
      output_tokens: r.try_get("output_tokens").ok().flatten(),
      error_code: r.try_get("error_code").ok().flatten(),
    }))
  } else {
    Err(ApiError::Anyhow(anyhow::anyhow!("not found")))
  }
}

pub async fn job_cancel(
  State(state): State<AppState>,
  ApiAuth(principal): ApiAuth,
  Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
  let mut tx = state.db.begin().await.map_err(|e| ApiError::Anyhow(e.into()))?;
  let row = sqlx::query("SELECT 1 FROM llm_jobs WHERE id=$1 AND project_id=$2")
    .bind(id).bind(principal.project_id)
    .fetch_optional(&mut *tx).await.map_err(|e| ApiError::Anyhow(e.into()))?;
  if row.is_none() { return Err(ApiError::Anyhow(anyhow::anyhow!("not found"))); }
  sqlx::query("UPDATE llm_jobs SET status='CANCELED', updated_at=now(), completed_at=now() WHERE id=$1")
    .bind(id).execute(&mut *tx).await.map_err(|e| ApiError::Anyhow(e.into()))?;
  sqlx::query("UPDATE llm_leases SET status='CANCELED', ended_at=now() WHERE job_id=$1 AND status IN ('ASSIGNED','RUNNING')")
    .bind(id).execute(&mut *tx).await.map_err(|e| ApiError::Anyhow(e.into()))?;
  tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
  Ok(Json(serde_json::json!({"status":"ok"})))
}

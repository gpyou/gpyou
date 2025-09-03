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

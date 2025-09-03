use axum::{extract::{Path, State}, Json};
use serde::Serialize;
use sqlx::Row;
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


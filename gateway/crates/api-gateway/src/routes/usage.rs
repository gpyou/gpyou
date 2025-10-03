// crates/api-gateway/src/routes/usage.rs
use axum::{
    extract::{Query, State},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use super::AppState;
use crate::{auth::ApiAuth, errors::ApiError};

#[derive(Deserialize)]
pub struct DailyParams {
    /// Days back to include (default 30)
    pub days: Option<i32>,
}

#[derive(Serialize)]
pub struct DailyRow {
    pub day: String, // YYYY-MM-DD
    pub requests: i64,
    pub prompt_tokens: i64,
    pub output_tokens: i64,
    pub total_tokens: i64,
    pub price_usd: f64,
}

pub async fn daily(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Query(q): Query<DailyParams>,
) -> Result<Json<Vec<DailyRow>>, ApiError> {
    let days = q.days.unwrap_or(30).max(1).min(365);

    let rows = sqlx::query(
        r#"
        SELECT
          to_char(date_trunc('day', started_at), 'YYYY-MM-DD') AS day,
          COUNT(*)                                        AS requests,
          COALESCE(SUM(prompt_tokens), 0)                 AS prompt_tokens,
          COALESCE(SUM(output_tokens), 0)                 AS output_tokens,
          COALESCE(SUM(total_tokens), 0)                  AS total_tokens,
          COALESCE(SUM(price_usd), 0)::double precision   AS price_usd
        FROM usage_receipts
        WHERE project_id = $1
          AND started_at >= now() - ($2 || ' days')::interval
        GROUP BY 1
        ORDER BY 1 ASC
        "#,
    )
    .bind(p.project_id)
    .bind(days)
    .fetch_all(&state.db)
    .await
    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;

    let out = rows
        .into_iter()
        .map(|r| DailyRow {
            day: r.get::<String, _>("day"),
            requests: r.get::<i64, _>("requests"),
            prompt_tokens: r.get::<i64, _>("prompt_tokens"),
            output_tokens: r.get::<i64, _>("output_tokens"),
            total_tokens: r.get::<i64, _>("total_tokens"),
            price_usd: r.get::<f64, _>("price_usd"),
        })
        .collect();

    Ok(Json(out))
}

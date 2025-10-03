// crates/api-gateway/src/routes/models.rs
use crate::routes::AppState;
use axum::{extract::State, response::IntoResponse};

pub async fn models(
    State(state): State<AppState>,
) -> Result<impl IntoResponse, crate::errors::ApiError> {
    let url = format!("{}/models", state.cfg.vllm_base_url.trim_end_matches('/'));
    let res = state
        .http
        .get(&url)
        .send()
        .await
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let status = res.status();
    let bytes = res
        .bytes()
        .await
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let resp = axum::response::Response::builder()
        .status(status)
        .header("content-type", "application/json")
        .body(axum::body::Body::from(bytes))
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(resp)
}

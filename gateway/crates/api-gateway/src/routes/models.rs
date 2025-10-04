// crates/api-gateway/src/routes/models.rs
use crate::routes::AppState;
use axum::{extract::State, response::IntoResponse};
use chrono::Utc;
use serde_json::json;
use uuid::Uuid;

pub async fn models(
    State(state): State<AppState>,
) -> Result<impl IntoResponse, crate::errors::ApiError> {
    let request_id = Uuid::now_v7();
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
    let body_vec = match serde_json::from_slice::<serde_json::Value>(&bytes) {
        Ok(mut value) => {
            let inserted = value
                .get_mut("data")
                .and_then(|data| data.as_array_mut())
                .map(|arr| {
                    let has_auto = arr.iter().any(|item| {
                        item.get("id")
                            .and_then(|id| id.as_str())
                            .map(|id| id == "gpy/auto")
                            .unwrap_or(false)
                    });
                    if !has_auto {
                        arr.push(json!({
                            "id": "gpy/auto",
                            "object": "model",
                            "created": Utc::now().timestamp(),
                            "owned_by": "gpy",
                            "description": "GPY Auto (best value)",
                            "permission": [],
                        }));
                        true
                    } else {
                        false
                    }
                })
                .unwrap_or(false);
            if inserted {
                serde_json::to_vec(&value).unwrap_or_else(|_| bytes.to_vec())
            } else {
                bytes.to_vec()
            }
        }
        Err(_) => bytes.to_vec(),
    };
    let resp = axum::response::Response::builder()
        .status(status)
        .header("content-type", "application/json")
        .header("X-Request-ID", request_id.to_string())
        .body(axum::body::Body::from(body_vec))
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(resp)
}

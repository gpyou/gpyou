// crates/api-gateway/src/routes/billing.rs
use axum::{extract::State, Json};
use serde::Serialize;

use super::AppState;
use crate::types::openai::{ChatCompletionRequest, EmbeddingsRequest};
use crate::{
    auth::ApiAuth, errors::ApiError, pricing::price_and_wu, tokenization::count_prompt_tokens,
};

#[derive(Serialize)]
pub struct EstimateResp {
    model: String,
    prompt_tokens: i32,
    // we can’t reliably know output tokens before generation
    estimated_output_tokens: Option<i32>,
    price_usd: Option<f64>,
    wu: Option<f64>,
}

pub async fn estimate_chat(
    State(state): State<AppState>,
    ApiAuth(_p): ApiAuth,
    Json(payload): Json<ChatCompletionRequest>,
) -> Result<Json<EstimateResp>, ApiError> {
    let prompt_text = payload
        .messages
        .iter()
        .map(|m| m.content.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let pt = count_prompt_tokens(&payload.model, &prompt_text).unwrap_or(0) as i32;
    // output unknown → price/WU based solely on prompt for preview
    let pricing = price_and_wu(
        &state.db,
        &state.redis,
        &state.cfg,
        &payload.model,
        pt,
        0,
        state.cfg.region.as_deref(),
        None,
        None,
        None,
    )
    .await;
    let price_usd = pricing.price_usd;
    let wu = pricing.wu;
    Ok(Json(EstimateResp {
        model: payload.model,
        prompt_tokens: pt,
        estimated_output_tokens: None,
        price_usd,
        wu,
    }))
}

pub async fn estimate_embeddings(
    State(state): State<AppState>,
    ApiAuth(_p): ApiAuth,
    Json(payload): Json<EmbeddingsRequest>,
) -> Result<Json<EstimateResp>, ApiError> {
    let input_str = match &payload.input {
        serde_json::Value::String(s) => s.clone(),
        _ => payload.input.to_string(),
    };
    let pt =
        crate::tokenization::count_prompt_tokens(&payload.model, &input_str).unwrap_or(0) as i32;
    let pricing = price_and_wu(
        &state.db,
        &state.redis,
        &state.cfg,
        &payload.model,
        pt,
        0,
        state.cfg.region.as_deref(),
        None,
        None,
        None,
    )
    .await;
    let price_usd = pricing.price_usd;
    let wu = pricing.wu;
    Ok(Json(EstimateResp {
        model: payload.model,
        prompt_tokens: pt,
        estimated_output_tokens: Some(0),
        price_usd,
        wu,
    }))
}

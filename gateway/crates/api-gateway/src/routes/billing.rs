// crates/api-gateway/src/routes/billing.rs
use anyhow::anyhow;
use axum::{extract::State, Json};
use serde::{Deserialize, Serialize};
use stripe::Client as StripeClient;
use uuid::Uuid;
use sqlx::Row;

use super::AppState;
use crate::types::openai::{ChatCompletionRequest, EmbeddingsRequest};
use crate::{
    auth::{ApiAuth, SessionAuth},
    errors::ApiError,
    pricing::price_and_wu,
    tokenization::count_prompt_tokens,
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

#[derive(Deserialize)]
pub struct CheckoutReq {
    pub pack_id: String,
}

#[derive(Serialize)]
pub struct CheckoutResp {
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub client_secret: Option<String>,
}

#[derive(Serialize)]
pub struct BalanceResp {
    pub balance_credits: f64,
    pub balance_usd: f64,
}

#[derive(Serialize)]
pub struct TxItem {
    pub id: Uuid,
    pub kind: String,
    pub amount: i64,
    pub balance_after: i64,
    pub reference: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Serialize)]
pub struct CreditsSummaryResp {
    pub balance_credits: i64,
    pub balance_usd: f64,
    pub recent: Vec<TxItem>,
}

#[derive(Deserialize)]
pub struct StripeWebhookReq {
    pub stripe_session_id: String,
}

fn pack_details(id: &str) -> Option<(i64, i64)> {
    let packs = crate::billing::load_credit_packs();
    if let Some(p) = crate::billing::pack_by_id(&packs, id) {
        return Some((p.usd_cents, p.credits));
    }
    None
}

pub async fn credits_checkout(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Json(req): Json<CheckoutReq>,
) -> Result<Json<CheckoutResp>, ApiError> {
    let (usd_cents, credits) =
        pack_details(&req.pack_id).ok_or_else(|| anyhow::anyhow!("invalid pack"))?;

    let secret = state
        .cfg
        .stripe_secret_key
        .clone()
        .ok_or_else(|| anyhow::anyhow!("missing stripe secret"))?;
    let client = StripeClient::new(secret);

    #[derive(Serialize)]
    struct ProductData {
        name: String,
    }
    #[derive(Serialize)]
    struct PriceData {
        currency: String,
        product_data: ProductData,
        unit_amount: i64,
    }
    #[derive(Serialize)]
    struct LineItem {
        price_data: PriceData,
        quantity: u64,
    }
    #[derive(Serialize)]
    struct SessionParams {
        success_url: String,
        cancel_url: String,
        mode: String,
        line_items: Vec<LineItem>,
        client_reference_id: Option<String>,
    }

    // Resolve the website base origin for redirect targets.
    // Prefer WEB_ORIGIN, then CORS_ORIGINS (first entry), fallback to localhost.
    let web_base = std::env::var("WEB_ORIGIN")
        .ok()
        .or_else(|| std::env::var("CORS_ORIGINS").ok())
        .and_then(|v| v.split(',').map(|s| s.trim()).find(|s| !s.is_empty()).map(|s| s.to_string()))
        .unwrap_or_else(|| "http://localhost:3000".to_string());
    let web_base = web_base.trim_end_matches('/');
    let success_url = format!("{}/dashboard/billing/credits/success", web_base);
    let cancel_url = format!("{}/dashboard/billing/credits/cancel", web_base);

    let params = SessionParams {
        success_url,
        cancel_url,
        mode: "payment".to_string(),
        line_items: vec![LineItem {
            price_data: PriceData {
                currency: "usd".to_string(),
                product_data: ProductData {
                    name: req.pack_id.clone(),
                },
                unit_amount: usd_cents,
            },
            quantity: 1,
        }],
        client_reference_id: Some(sess.user_id.to_string()),
    };

    let session: stripe::CheckoutSession = client
        .post_form("/checkout/sessions", &params)
        .await
        .map_err(|e| anyhow::anyhow!(e.to_string()))?;

    sqlx::query(
        "INSERT INTO credit_purchases (user_id, stripe_session_id, usd_amount, credits, status) VALUES ($1,$2,$3,$4,'pending')",
    )
    .bind(sess.user_id)
    .bind(session.id.to_string())
    .bind((usd_cents as f64) / 100.0)
    .bind(credits as f64)
    .execute(&state.db)
    .await
    .map_err(|e| anyhow!(e))?;

    let url = format!("https://checkout.stripe.com/pay/{}", session.id);
    Ok(Json(CheckoutResp {
        url,
        client_secret: None,
    }))
}

pub async fn credit_balance(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<BalanceResp>, ApiError> {
    let bal_i = crate::billing::ledger::get_balance(&state.db, sess.user_id)
        .await
        .map_err(|e| anyhow!(e))?;
    let bal = bal_i as f64;
    let bal_usd = crate::billing::credits_to_usd(bal_i, state.cfg.usd_per_credit);
    Ok(Json(BalanceResp {
        balance_credits: bal,
        balance_usd: bal_usd,
    }))
}

/// GET /v1/billing/credits/summary → balance + recent transactions (session user)
pub async fn credits_summary(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<CreditsSummaryResp>, ApiError> {
    // Fetch balance
    let bal_i = crate::billing::ledger::get_balance(&state.db, sess.user_id)
        .await
        .map_err(|e| anyhow!(e))?;
    let bal_usd = crate::billing::credits_to_usd(bal_i, state.cfg.usd_per_credit);

    // Resolve account id → pull recent tx
    let row = sqlx::query("SELECT id FROM credit_accounts WHERE user_id=$1")
        .bind(sess.user_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| anyhow!(e))?;

    let mut recent: Vec<TxItem> = Vec::new();
    if let Some(r) = row {
        let account_id: Uuid = r.get("id");
        let rows = sqlx::query(
            r#"SELECT id, kind, amount, balance_after, ref, created_at
                FROM credit_tx WHERE account_id=$1
                ORDER BY created_at DESC
                LIMIT 25"#,
        )
        .bind(account_id)
        .fetch_all(&state.db)
        .await
        .map_err(|e| anyhow!(e))?;
        for r in rows {
            recent.push(TxItem {
                id: r.get("id"),
                kind: r.get::<String,_>("kind"),
                amount: r.get::<i64,_>("amount"),
                balance_after: r.get::<i64,_>("balance_after"),
                reference: r.try_get::<String,_>("ref").ok(),
                created_at: r.get("created_at"),
            });
        }
    }

    Ok(Json(CreditsSummaryResp { balance_credits: bal_i, balance_usd: bal_usd, recent }))
}

pub async fn stripe_webhook(
    State(state): State<AppState>,
    Json(payload): Json<StripeWebhookReq>,
) -> Result<(), ApiError> {
    if let Some((user_id, credits)) = sqlx::query_as::<_, (Uuid, f64)>(
        "UPDATE credit_purchases SET status='paid' WHERE stripe_session_id=$1 AND status='pending' RETURNING user_id, credits::float8",
    )
    .bind(&payload.stripe_session_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| anyhow!(e))?
    {
        // Credit via ledger (idempotent with stripe_session_id key)
        let credits_i = credits.round() as i64;
        let _ = crate::billing::ledger::tx_insert_idem(
            &state.db,
            user_id,
            "purchase",
            credits_i,
            Some(&format!("session:{}", payload.stripe_session_id)),
            Some(&format!("legacy:webhook:session:{}", payload.stripe_session_id)),
            true,
        )
        .await
        .map_err(|e| anyhow!(e))?;
    }
    Ok(())
}

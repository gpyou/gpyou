// crates/api-gateway/src/routes/billing.rs
use anyhow::anyhow;
use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use stripe::Client as StripeClient;
use uuid::Uuid;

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
        .and_then(|v| {
            v.split(',')
                .map(|s| s.trim())
                .find(|s| !s.is_empty())
                .map(|s| s.to_string())
        })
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
                kind: r.get::<String, _>("kind"),
                amount: r.get::<i64, _>("amount"),
                balance_after: r.get::<i64, _>("balance_after"),
                reference: r.try_get::<String, _>("ref").ok(),
                created_at: r.get("created_at"),
            });
        }
    }

    Ok(Json(CreditsSummaryResp {
        balance_credits: bal_i,
        balance_usd: bal_usd,
        recent,
    }))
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
        crate::billing::ledger::ensure_account(&state.db, user_id)
            .await
            .map_err(|e| anyhow!(e))?;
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

// ---------- Stripe: Invoices, Payment Methods, Customer Portal ----------

#[derive(Deserialize)]
pub struct ListQuery {
    #[serde(default = "default_limit")]
    pub limit: i64,
    pub starting_after: Option<String>,
}

fn default_limit() -> i64 {
    20
}

#[derive(Serialize)]
pub struct InvoiceItem {
    pub id: String,
    pub number: Option<String>,
    pub status: Option<String>,
    pub amount_due: Option<i64>,
    pub amount_paid: Option<i64>,
    pub currency: Option<String>,
    pub created: Option<i64>,
    pub hosted_invoice_url: Option<String>,
    pub invoice_pdf: Option<String>,
}

#[derive(Serialize)]
pub struct InvoiceListResp {
    pub object: String,
    pub data: Vec<InvoiceItem>,
    pub has_more: bool,
}

async fn stripe_client(state: &AppState) -> Result<StripeClient, ApiError> {
    let secret = state
        .cfg
        .stripe_secret_key
        .clone()
        .ok_or_else(|| anyhow::anyhow!("missing stripe secret"))?;
    Ok(StripeClient::new(secret))
}

async fn stripe_customer_for_user(
    state: &AppState,
    user_id: Uuid,
    client: &StripeClient,
) -> Result<String, ApiError> {
    // Get user email
    let email: String = sqlx::query_scalar("SELECT email FROM users WHERE id=$1")
        .bind(user_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| anyhow!(e))?;

    // Try to find existing customer by email
    // GET /customers?email=...&limit=1
    let list: serde_json::Value = client
        .get(&format!(
            "/customers?email={}&limit=1",
            urlencoding::encode(&email)
        ))
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    if let Some(c0) = list
        .get("data")
        .and_then(|d| d.as_array())
        .and_then(|a| a.get(0))
    {
        if let Some(id) = c0.get("id").and_then(|v| v.as_str()) {
            return Ok(id.to_string());
        }
    }

    // Create a new customer
    #[derive(Serialize)]
    struct CustCreateParams {
        email: String,
        metadata: std::collections::HashMap<String, String>,
    }
    let mut md = std::collections::HashMap::new();
    md.insert("user_id".to_string(), user_id.to_string());
    let created: serde_json::Value = client
        .post_form(
            "/customers",
            &CustCreateParams {
                email,
                metadata: md,
            },
        )
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    let id = created
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| anyhow!("missing id"))?;
    Ok(id.to_string())
}

/// GET /v1/billing/invoices?limit=20&starting_after=...
pub async fn invoices_list(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Query(q): Query<ListQuery>,
) -> Result<Json<InvoiceListResp>, ApiError> {
    let client = stripe_client(&state).await?;
    let customer_id = stripe_customer_for_user(&state, sess.user_id, &client).await?;

    let mut path = format!(
        "/invoices?customer={}&limit={}",
        urlencoding::encode(&customer_id),
        q.limit.max(1).min(100)
    );
    if let Some(sa) = q.starting_after.as_deref() {
        path.push_str(&format!("&starting_after={}", urlencoding::encode(sa)));
    }
    let list: serde_json::Value = client
        .get(&path)
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    let has_more = list
        .get("has_more")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let data: Vec<InvoiceItem> = list
        .get("data")
        .and_then(|d| d.as_array())
        .unwrap_or(&vec![])
        .iter()
        .map(|inv| InvoiceItem {
            id: inv
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
            number: inv
                .get("number")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            status: inv
                .get("status")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            amount_due: inv.get("amount_due").and_then(|v| v.as_i64()),
            amount_paid: inv.get("amount_paid").and_then(|v| v.as_i64()),
            currency: inv
                .get("currency")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            created: inv.get("created").and_then(|v| v.as_i64()),
            hosted_invoice_url: inv
                .get("hosted_invoice_url")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            invoice_pdf: inv
                .get("invoice_pdf")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
        })
        .collect();
    Ok(Json(InvoiceListResp {
        object: "list".to_string(),
        data,
        has_more,
    }))
}

#[derive(Serialize)]
pub struct PaymentMethodItem {
    pub id: String,
    pub brand: Option<String>,
    pub last4: Option<String>,
    pub exp_month: Option<i64>,
    pub exp_year: Option<i64>,
    #[serde(rename = "default")]
    pub is_default: bool,
}

#[derive(Serialize)]
pub struct PaymentMethodsResp {
    pub data: Vec<PaymentMethodItem>,
}

/// GET /v1/billing/payment_methods
pub async fn payment_methods_list(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<PaymentMethodsResp>, ApiError> {
    let client = stripe_client(&state).await?;
    let customer_id = stripe_customer_for_user(&state, sess.user_id, &client).await?;

    // Fetch customer to identify default_payment_method
    let cust: serde_json::Value = client
        .get(&format!("/customers/{}", customer_id))
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    let default_pm = cust
        .get("invoice_settings")
        .and_then(|s| s.get("default_payment_method"))
        .and_then(|pm| pm.get("id"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    // List card payment methods
    let list: serde_json::Value = client
        .get(&format!(
            "/customers/{}/payment_methods?type=card",
            customer_id
        ))
        .await
        .map_err(|e| anyhow!(e.to_string()))?;

    let data: Vec<PaymentMethodItem> = list
        .get("data")
        .and_then(|d| d.as_array())
        .unwrap_or(&vec![])
        .iter()
        .map(|pm| {
            let id = pm
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string();
            let card = pm.get("card").cloned().unwrap_or(serde_json::Value::Null);
            let brand = card
                .get("brand")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let last4 = card
                .get("last4")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let exp_month = card.get("exp_month").and_then(|v| v.as_i64());
            let exp_year = card.get("exp_year").and_then(|v| v.as_i64());
            PaymentMethodItem {
                id: id.clone(),
                brand,
                last4,
                exp_month,
                exp_year,
                is_default: default_pm.as_deref() == Some(id.as_str()),
            }
        })
        .collect();
    Ok(Json(PaymentMethodsResp { data }))
}

/// POST /v1/billing/payment_methods/{id}/default
pub async fn payment_method_set_default(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let client = stripe_client(&state).await?;
    let customer_id = stripe_customer_for_user(&state, sess.user_id, &client).await?;
    #[derive(Serialize)]
    struct Update {
        #[serde(rename = "invoice_settings[default_payment_method]")]
        default_pm: String,
    }
    let _cust: serde_json::Value = client
        .post_form(
            &format!("/customers/{}", customer_id),
            &Update { default_pm: id },
        )
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    Ok(Json(serde_json::json!({"status":"ok"})))
}

/// DELETE /v1/billing/payment_methods/{id}
pub async fn payment_method_detach(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let client = stripe_client(&state).await?;
    // Ensure customer exists for access-control (no-op result)
    let _ = stripe_customer_for_user(&state, sess.user_id, &client).await?;
    let _pm: serde_json::Value = client
        .post_form(&format!("/payment_methods/{}/detach", id), &())
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    Ok(Json(serde_json::json!({"status":"ok"})))
}

#[derive(Serialize)]
pub struct PortalResp {
    pub url: String,
}

/// POST /v1/billing/customer_portal → { url }
pub async fn customer_portal(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<PortalResp>, ApiError> {
    let client = stripe_client(&state).await?;
    let customer_id = stripe_customer_for_user(&state, sess.user_id, &client).await?;

    // Resolve website return URL
    let web_base = std::env::var("WEB_ORIGIN")
        .ok()
        .or_else(|| std::env::var("CORS_ORIGINS").ok())
        .and_then(|v| {
            v.split(',')
                .map(|s| s.trim())
                .find(|s| !s.is_empty())
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| "http://localhost:3000".to_string());
    let web_base = web_base.trim_end_matches('/').to_string();
    let return_url = format!("{}/dashboard/billing", web_base);

    #[derive(Serialize)]
    struct PortalParams<'a> {
        customer: &'a str,
        return_url: &'a str,
    }
    let out: serde_json::Value = client
        .post_form(
            "/billing_portal/sessions",
            &PortalParams {
                customer: &customer_id,
                return_url: &return_url,
            },
        )
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    let url = out
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| anyhow!("missing url"))?;
    Ok(Json(PortalResp {
        url: url.to_string(),
    }))
}

#[derive(Serialize)]
pub struct SetupIntentResp {
    pub client_secret: String,
}

/// POST /v1/billing/setup_intent → { client_secret }
pub async fn setup_intent(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<SetupIntentResp>, ApiError> {
    let client = stripe_client(&state).await?;
    let customer_id = stripe_customer_for_user(&state, sess.user_id, &client).await?;

    #[derive(Serialize)]
    struct Params<'a> {
        customer: &'a str,
        usage: &'a str,
        #[serde(rename = "payment_method_types[]")]
        payment_method_types: &'a str,
    }

    let out: serde_json::Value = client
        .post_form(
            "/setup_intents",
            &Params {
                customer: &customer_id,
                usage: "off_session",
                payment_method_types: "card",
            },
        )
        .await
        .map_err(|e| anyhow!(e.to_string()))?;
    let secret = out
        .get("client_secret")
        .and_then(|v| v.as_str())
        .ok_or_else(|| anyhow!("missing client_secret"))?;
    Ok(Json(SetupIntentResp {
        client_secret: secret.to_string(),
    }))
}

// ---------- Credits transactions feed ----------

#[derive(Deserialize)]
pub struct TxListQuery {
    #[serde(default = "default_limit")]
    pub limit: i64,
    pub cursor: Option<String>, // format: "<created_ms>:<uuid>"
}

#[derive(Serialize)]
pub struct TxListItem {
    pub id: Uuid,
    #[serde(rename = "type")]
    pub type_: String,
    pub amount_credits: i64,
    pub amount_usd: f64,
    pub balance_after: i64,
    pub reference: Option<String>,
    pub idempotency_key: Option<String>,
    pub created: i64, // epoch ms
}

#[derive(Serialize)]
pub struct TxListResp {
    pub object: String,
    pub data: Vec<TxListItem>,
    pub has_more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

fn map_kind_to_type(kind: &str, amount: i64) -> String {
    match kind {
        "purchase" => "checkout_credit".to_string(),
        "debit_studio" => "usage_debit".to_string(),
        "refund" => "refund".to_string(),
        "grant" => "rebate_credit".to_string(),
        "adjustment" => {
            if amount >= 0 {
                "rebate_credit".to_string()
            } else {
                "usage_debit".to_string()
            }
        }
        other => other.to_string(),
    }
}

/// GET /v1/billing/credits/transactions?limit&cursor
pub async fn credits_transactions(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Query(q): Query<TxListQuery>,
) -> Result<Json<TxListResp>, ApiError> {
    // Resolve account id
    let row = sqlx::query("SELECT id FROM credit_accounts WHERE user_id=$1")
        .bind(sess.user_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| anyhow!(e))?;
    let Some(account_id): Option<Uuid> = row.map(|r| r.get("id")) else {
        return Ok(Json(TxListResp {
            object: "list".into(),
            data: vec![],
            has_more: false,
            next_cursor: None,
        }));
    };

    // Parse cursor
    let (cursor_ts, cursor_id): (Option<chrono::DateTime<chrono::Utc>>, Option<Uuid>) =
        if let Some(cur) = q.cursor.as_ref() {
            let mut parts = cur.splitn(2, ':');
            let t_str = parts.next();
            let id_str = parts.next();
            match (
                t_str.and_then(|s| s.parse::<i64>().ok()),
                id_str.and_then(|s| Uuid::parse_str(s).ok()),
            ) {
                (Some(ms), Some(uid)) => {
                    let ts = chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ms)
                        .or_else(|| chrono::DateTime::<chrono::Utc>::from_timestamp(0, 0))
                        .unwrap();
                    (Some(ts), Some(uid))
                }
                _ => (None, None),
            }
        } else {
            (None, None)
        };

    let limit = q.limit.max(1).min(100) as i64;

    let rows = if let (Some(ts), Some(uid)) = (cursor_ts, cursor_id) {
        sqlx::query(
            r#"SELECT id, kind, amount, balance_after, ref, idempotency_key, created_at
               FROM credit_tx
               WHERE account_id=$1
                 AND (created_at < $2 OR (created_at = $2 AND id < $3))
               ORDER BY created_at DESC, id DESC
               LIMIT $4"#,
        )
        .bind(account_id)
        .bind(ts)
        .bind(uid)
        .bind(limit)
        .fetch_all(&state.db)
        .await
        .map_err(|e| anyhow!(e))?
    } else {
        sqlx::query(
            r#"SELECT id, kind, amount, balance_after, ref, idempotency_key, created_at
               FROM credit_tx
               WHERE account_id=$1
               ORDER BY created_at DESC, id DESC
               LIMIT $2"#,
        )
        .bind(account_id)
        .bind(limit)
        .fetch_all(&state.db)
        .await
        .map_err(|e| anyhow!(e))?
    };

    let mut data: Vec<TxListItem> = Vec::with_capacity(rows.len());
    for r in rows.iter() {
        let id: Uuid = r.get("id");
        let kind: String = r.get("kind");
        let amount: i64 = r.get("amount");
        let balance_after: i64 = r.get("balance_after");
        let reference: Option<String> = r.try_get("ref").ok();
        let idk: Option<String> = r.try_get("idempotency_key").ok();
        let created_at: chrono::DateTime<chrono::Utc> = r.get("created_at");
        let t_ms = created_at.timestamp_millis();
        let type_ = map_kind_to_type(&kind, amount);
        let amount_usd = crate::billing::credits_to_usd(amount, state.cfg.usd_per_credit);
        data.push(TxListItem {
            id,
            type_,
            amount_credits: amount,
            amount_usd,
            balance_after,
            reference,
            idempotency_key: idk,
            created: t_ms,
        });
    }

    let has_more = data.len() as i64 == limit;
    let next_cursor = data
        .last()
        .map(|last| format!("{}:{}", last.created, last.id));
    Ok(Json(TxListResp {
        object: "list".into(),
        data,
        has_more,
        next_cursor,
    }))
}

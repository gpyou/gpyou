use axum::{
    body::{Body, Bytes},
    extract::State,
    http::{HeaderMap, Request, StatusCode},
    middleware::Next,
    response::Response,
};
use sqlx::Row;
use stripe::{EventObject, EventType, Expandable, ListCheckoutSessions, Webhook};
use tracing::{error, info, warn};
use uuid::Uuid;

use super::AppState;
use crate::errors::ApiError;

pub const INTERNAL_STRIPE_WEBHOOK_SECRET_HEADER: &str = "X-Internal-Stripe-Secret";

pub async fn require_internal_stripe_secret(
    State(secret): State<Option<String>>,
    req: Request<Body>,
    next: Next,
) -> Result<Response, StatusCode> {
    let authorized = match secret.as_ref() {
        Some(expected) => req
            .headers()
            .get(INTERNAL_STRIPE_WEBHOOK_SECRET_HEADER)
            .and_then(|value| value.to_str().ok())
            .map(|value| value == expected)
            .unwrap_or(false),
        None => false,
    };

    if !authorized {
        warn!("rejecting internal stripe webhook: missing or invalid shared secret");
        return Err(StatusCode::FORBIDDEN);
    }

    Ok(next.run(req).await)
}

pub async fn stripe_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> StatusCode {
    let Some(secret) = state.cfg.stripe_webhook_secret.clone() else {
        error!("missing stripe webhook secret");
        return StatusCode::INTERNAL_SERVER_ERROR;
    };
    let Some(sig) = headers
        .get("Stripe-Signature")
        .and_then(|v| v.to_str().ok())
    else {
        return StatusCode::BAD_REQUEST;
    };
    let payload = match std::str::from_utf8(&body) {
        Ok(p) => p,
        Err(_) => return StatusCode::BAD_REQUEST,
    };
    let event = match Webhook::construct_event(payload, sig, &secret) {
        Ok(ev) => ev,
        Err(e) => {
            error!(error=?e, "stripe webhook signature verification failed");
            return StatusCode::BAD_REQUEST;
        }
    };

    match event.type_ {
        EventType::CheckoutSessionCompleted => {
            if let EventObject::CheckoutSession(session) = event.data.object {
                // Persist PaymentIntent -> CheckoutSession mapping to avoid lookups later
                if let Some(pi_ref) = session.payment_intent.as_ref() {
                    let pi_id = match pi_ref {
                        Expandable::Id(id) => id.to_string(),
                        Expandable::Object(pi) => pi.id.to_string(),
                    };
                    if let Err(e) =
                        upsert_payment_intent_mapping(&state, session.id.as_ref(), &pi_id).await
                    {
                        error!(error=?e, checkout_session=%session.id, payment_intent=%pi_id, "failed to persist PI mapping");
                    }
                }

                if let Err(e) =
                    credit_user_idempotent(&state, session.id.as_ref(), event.id.as_str()).await
                {
                    error!(error=?e, session_id=%session.id, "failed to credit user");
                    return StatusCode::INTERNAL_SERVER_ERROR;
                }
            }
        }
        EventType::PaymentIntentSucceeded => {
            if let EventObject::PaymentIntent(pi) = event.data.object {
                // Try resolve from DB first (if we saw checkout session already)
                match db_checkout_session_id_for_payment_intent(&state, &pi.id).await {
                    Ok(Some(cs_id)) => {
                        if let Err(e) =
                            credit_user_idempotent(&state, cs_id.as_str(), event.id.as_str()).await
                        {
                            error!(error=?e, payment_intent=%pi.id, checkout_session=%cs_id, "failed to credit user");
                            return StatusCode::INTERNAL_SERVER_ERROR;
                        }
                        return StatusCode::OK;
                    }
                    Ok(None) => { /* fall through to Stripe lookup */ }
                    Err(e) => {
                        error!(error=?e, payment_intent=%pi.id, "failed DB lookup for checkout session; falling back to Stripe");
                    }
                }

                match checkout_session_id_for_payment_intent(&state, &pi.id).await {
                    Ok(Some(cs_id)) => {
                        if let Err(e) =
                            credit_user_idempotent(&state, cs_id.as_str(), event.id.as_str()).await
                        {
                            error!(error=?e, payment_intent=%pi.id, checkout_session=%cs_id, "failed to credit user");
                            return StatusCode::INTERNAL_SERVER_ERROR;
                        }
                    }
                    Ok(None) => {
                        error!(payment_intent=%pi.id, "no checkout session found for payment intent");
                        return StatusCode::INTERNAL_SERVER_ERROR;
                    }
                    Err(e) => {
                        error!(error=?e, payment_intent=%pi.id, "failed to resolve checkout session for payment intent");
                        return StatusCode::INTERNAL_SERVER_ERROR;
                    }
                }
            }
        }
        EventType::PaymentIntentPaymentFailed => {
            match event.data.object {
                EventObject::PaymentIntent(pi) => {
                    // Try resolve from DB first
                    match db_checkout_session_id_for_payment_intent(&state, &pi.id).await {
                        Ok(Some(cs_id)) => {
                            error!(payment_intent=%pi.id, checkout_session=%cs_id, "payment failed");
                            if let Err(e) = mark_failed(&state, &cs_id).await {
                                error!(error=?e, checkout_session=%cs_id, "failed to mark purchase failed");
                            }
                            return StatusCode::OK;
                        }
                        Ok(None) => { /* fall through to Stripe lookup */ }
                        Err(e) => {
                            error!(error=?e, payment_intent=%pi.id, "failed DB lookup for checkout session; falling back to Stripe");
                        }
                    }

                    match checkout_session_id_for_payment_intent(&state, &pi.id).await {
                        Ok(Some(cs_id)) => {
                            error!(payment_intent=%pi.id, checkout_session=%cs_id, "payment failed");
                            if let Err(e) = mark_failed(&state, &cs_id).await {
                                error!(error=?e, checkout_session=%cs_id, "failed to mark purchase failed");
                            }
                        }
                        Ok(None) => {
                            error!(payment_intent=%pi.id, "payment failed but no checkout session found");
                        }
                        Err(e) => {
                            error!(error=?e, payment_intent=%pi.id, "failed to resolve checkout session for failed payment");
                        }
                    }
                }
                EventObject::CheckoutSession(cs) => {
                    // Persist mapping if available
                    if let Some(pi_ref) = cs.payment_intent.as_ref() {
                        let pi_id = match pi_ref {
                            Expandable::Id(id) => id.to_string(),
                            Expandable::Object(pi) => pi.id.to_string(),
                        };
                        if let Err(e) =
                            upsert_payment_intent_mapping(&state, cs.id.as_ref(), &pi_id).await
                        {
                            error!(error=?e, checkout_session=%cs.id, payment_intent=%pi_id, "failed to persist PI mapping (failed event)");
                        }
                    }

                    error!(checkout_session=%cs.id, "payment failed");
                    if let Err(e) = mark_failed(&state, cs.id.as_ref()).await {
                        error!(error=?e, checkout_session=%cs.id, "failed to mark purchase failed");
                    }
                }
                _ => {
                    error!("payment failed for unsupported stripe object");
                }
            }
        }
        EventType::ChargeRefunded => {
            if let EventObject::Charge(ch) = event.data.object {
                // Try resolve checkout session via payment_intent mapping
                if let Some(pi_exp) = &ch.payment_intent {
                    let pi_id = match pi_exp {
                        Expandable::Id(id) => id.clone(),
                        Expandable::Object(pi) => pi.id.clone(),
                    };
                    match db_checkout_session_id_for_payment_intent(&state, &pi_id).await {
                        Ok(Some(cs_id)) => {
                            if let Err(e) =
                                refund_user_idempotent(&state, cs_id.as_str(), event.id.as_str())
                                    .await
                            {
                                error!(error=?e, checkout_session=%cs_id, "failed to refund user");
                                return StatusCode::INTERNAL_SERVER_ERROR;
                            }
                        }
                        Ok(None) => {
                            // Fallback: best-effort via Stripe lookup
                            match checkout_session_id_for_payment_intent(&state, &pi_id).await {
                                Ok(Some(cs_id)) => {
                                    if let Err(e) = refund_user_idempotent(
                                        &state,
                                        cs_id.as_str(),
                                        event.id.as_str(),
                                    )
                                    .await
                                    {
                                        error!(error=?e, checkout_session=%cs_id, "failed to refund user (lookup)");
                                        return StatusCode::INTERNAL_SERVER_ERROR;
                                    }
                                }
                                Ok(None) => {
                                    error!(payment_intent=%pi_id, "refund with no checkout session found");
                                }
                                Err(e) => {
                                    error!(error=?e, payment_intent=%pi_id, "refund: failed to resolve checkout session");
                                    return StatusCode::INTERNAL_SERVER_ERROR;
                                }
                            }
                        }
                        Err(e) => {
                            error!(error=?e, payment_intent=%pi_id, "refund: DB mapping error");
                            return StatusCode::INTERNAL_SERVER_ERROR;
                        }
                    }
                }
            }
        }
        _ => {
            info!(event_type=?event.type_, "unhandled stripe webhook event");
        }
    }

    StatusCode::OK
}

/// Internal testing webhook shim: accepts either {"stripe_session_id": "cs_test_..."}
/// or a Stripe-like event JSON containing type "checkout.session.completed"
/// with data.object.id and optional event id for idempotency.
pub async fn internal_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: axum::Json<serde_json::Value>,
) -> Result<(), ApiError> {
    let env = std::env::var("ENV").ok();
    let is_production_env = matches!(env.as_deref(), Some("production"));

    if let Some(expected) = state.cfg.internal_stripe_webhook_secret.as_deref() {
        let provided = headers
            .get(INTERNAL_STRIPE_WEBHOOK_SECRET_HEADER)
            .and_then(|value| value.to_str().ok());
        if provided != Some(expected) {
            warn!("rejecting internal stripe webhook: shared secret mismatch");
            return Err(ApiError::Forbidden);
        }
    } else if is_production_env {
        warn!("rejecting internal stripe webhook: shared secret not configured");
        return Err(ApiError::Forbidden);
    }

    let v = body.0;
    // Direct grant for testing: {"user_id":"...","credits":123}
    if let (Some(uid), Some(credits)) = (
        v.get("user_id").and_then(|s| s.as_str()),
        v.get("credits").and_then(|n| n.as_i64()),
    ) {
        if let Ok(user_id) = Uuid::parse_str(uid) {
            crate::billing::ledger::ensure_account(&state.db, user_id)
                .await
                .map_err(|e| ApiError::Anyhow(e.into()))?;
            let _ = crate::billing::ledger::tx_insert_idem(
                &state.db,
                user_id,
                "grant",
                credits,
                Some("internal:grant"),
                Some(&format!("internal:grant:{}:{}", uid, credits)),
                true,
            )
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
            return Ok(());
        }
    }
    // If direct session id provided
    if let Some(cs_id) = v.get("stripe_session_id").and_then(|s| s.as_str()) {
        // Use idempotency key derived from session id (internal)
        credit_session_direct(&state, cs_id, &format!("internal:session:{}", cs_id))
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        return Ok(());
    }
    // Try Stripe-like event
    let event_id = v
        .get("id")
        .and_then(|s| s.as_str())
        .unwrap_or("internal_evt");
    let ty = v.get("type").and_then(|s| s.as_str()).unwrap_or("");
    if ty == "checkout.session.completed" {
        if let Some(cs_id) = v
            .get("data")
            .and_then(|d| d.get("object"))
            .and_then(|o| o.get("id"))
            .and_then(|s| s.as_str())
        {
            credit_session_direct(&state, cs_id, event_id)
                .await
                .map_err(|e| ApiError::Anyhow(e.into()))?;
            return Ok(());
        }
    }
    // Fallback: accept silently to keep tests simple
    Ok(())
}

async fn credit_session_direct(
    state: &AppState,
    stripe_session_id: &str,
    idem: &str,
) -> anyhow::Result<()> {
    if let Some((user_id, credits)) = sqlx::query_as::<_, (Uuid, f64)>(
        "UPDATE credit_purchases SET status='paid' WHERE stripe_session_id=$1 AND status='pending' RETURNING user_id, credits::float8",
    )
    .bind(stripe_session_id)
    .fetch_optional(&state.db)
    .await? {
        let credits_i = credits.round() as i64;
        crate::billing::ledger::ensure_account(&state.db, user_id).await?;
        let _ = crate::billing::ledger::tx_insert_idem(
            &state.db,
            user_id,
            "purchase",
            credits_i,
            Some(&format!("session:{}", stripe_session_id)),
            Some(idem),
            true,
        )
        .await?;
    }
    Ok(())
}

async fn credit_user_idempotent(
    state: &AppState,
    stripe_session_id: &str,
    event_id: &str,
) -> anyhow::Result<()> {
    if let Some((user_id, credits)) = sqlx::query_as::<_, (Uuid, f64)>(
        "UPDATE credit_purchases SET status='paid' WHERE stripe_session_id=$1 AND status='pending' RETURNING user_id, credits::float8",
    )
    .bind(stripe_session_id)
    .fetch_optional(&state.db)
    .await? {
        let credits_i = credits.round() as i64;
        crate::billing::ledger::ensure_account(&state.db, user_id).await?;
        let _ = crate::billing::ledger::tx_insert_idem(
            &state.db,
            user_id,
            "purchase",
            credits_i,
            Some(&format!("session:{}", stripe_session_id)),
            Some(event_id),
            true,
        )
        .await?;
    }
    Ok(())
}

async fn refund_user_idempotent(
    state: &AppState,
    stripe_session_id: &str,
    event_id: &str,
) -> anyhow::Result<()> {
    // Use original purchase record credits; treat refund as full reversal
    let row = sqlx::query(
        "SELECT user_id, credits::float8 FROM credit_purchases WHERE stripe_session_id=$1 LIMIT 1",
    )
    .bind(stripe_session_id)
    .fetch_optional(&state.db)
    .await?;
    if let Some(r) = row {
        let user_id: Uuid = r.get("user_id");
        let credits: f64 = r.get("credits");
        let credits_i = credits.round() as i64;
        crate::billing::ledger::ensure_account(&state.db, user_id).await?;
        let _ = crate::billing::ledger::tx_insert_idem(
            &state.db,
            user_id,
            "refund",
            -credits_i,
            Some(&format!("session:{}", stripe_session_id)),
            Some(event_id),
            true,
        )
        .await?;
    }
    Ok(())
}

async fn mark_failed(state: &AppState, stripe_id: &str) -> anyhow::Result<()> {
    sqlx::query("UPDATE credit_purchases SET status='failed' WHERE stripe_session_id=$1")
        .bind(stripe_id)
        .execute(&state.db)
        .await?;
    Ok(())
}

async fn checkout_session_id_for_payment_intent(
    state: &AppState,
    pi_id: &stripe::PaymentIntentId,
) -> anyhow::Result<Option<String>> {
    let Some(secret) = state.cfg.stripe_secret_key.clone() else {
        anyhow::bail!("missing stripe secret key for Stripe API lookup");
    };
    let client = stripe::Client::new(secret);

    let mut params = ListCheckoutSessions::new();
    params.payment_intent = Some(pi_id.clone());
    params.limit = Some(1);

    let list = stripe::CheckoutSession::list(&client, &params)
        .await
        .map_err(|e| anyhow::anyhow!(e.to_string()))?;

    Ok(list.data.into_iter().next().map(|cs| cs.id.to_string()))
}

async fn upsert_payment_intent_mapping(
    state: &AppState,
    cs_id: &str,
    pi_id: &str,
) -> anyhow::Result<()> {
    sqlx::query(
        "UPDATE credit_purchases SET stripe_payment_intent_id=$2 WHERE stripe_session_id=$1",
    )
    .bind(cs_id)
    .bind(pi_id)
    .execute(&state.db)
    .await?;
    Ok(())
}

async fn db_checkout_session_id_for_payment_intent(
    state: &AppState,
    pi_id: &stripe::PaymentIntentId,
) -> anyhow::Result<Option<String>> {
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT stripe_session_id FROM credit_purchases WHERE stripe_payment_intent_id=$1 LIMIT 1",
    )
    .bind(pi_id.to_string())
    .fetch_optional(&state.db)
    .await?;
    Ok(row.map(|r| r.0))
}

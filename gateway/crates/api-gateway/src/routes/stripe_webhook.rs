use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use stripe::{EventObject, EventType, ListCheckoutSessions, Webhook};
use tracing::{error, info};
use uuid::Uuid;

use super::AppState;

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
                if let Err(e) = credit_user(&state, session.id.as_ref()).await {
                    error!(error=?e, session_id=%session.id, "failed to credit user");
                    return StatusCode::INTERNAL_SERVER_ERROR;
                }
            }
        }
        EventType::PaymentIntentSucceeded => {
            if let EventObject::PaymentIntent(pi) = event.data.object {
                match checkout_session_id_for_payment_intent(&state, &pi.id).await {
                    Ok(Some(cs_id)) => {
                        if let Err(e) = credit_user(&state, cs_id.as_str()).await {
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
        _ => {
            info!(event_type=?event.type_, "unhandled stripe webhook event");
        }
    }

    StatusCode::OK
}

async fn credit_user(state: &AppState, stripe_id: &str) -> anyhow::Result<()> {
    if let Some((user_id, credits)) = sqlx::query_as::<_, (Uuid, f64)>(
        "UPDATE credit_purchases SET status='paid' WHERE stripe_session_id=$1 AND status='pending' RETURNING user_id, credits::float8",
    )
    .bind(stripe_id)
    .fetch_optional(&state.db)
    .await?
    {
        sqlx::query(
            "INSERT INTO credit_balances (user_id, balance_credits) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET balance_credits = credit_balances.balance_credits + EXCLUDED.balance_credits",
        )
        .bind(user_id)
        .bind(credits)
        .execute(&state.db)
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

    Ok(list
        .data
        .into_iter()
        .next()
        .map(|cs| cs.id.to_string()))
}

use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use stripe::{EventObject, EventType, Webhook};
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
                if let Err(e) = credit_user(&state, pi.id.as_ref()).await {
                    error!(error=?e, payment_intent=%pi.id, "failed to credit user");
                    return StatusCode::INTERNAL_SERVER_ERROR;
                }
            }
        }
        EventType::PaymentIntentPaymentFailed => {
            let id = match event.data.object {
                EventObject::PaymentIntent(pi) => pi.id.to_string(),
                EventObject::CheckoutSession(cs) => cs.id.to_string(),
                _ => String::new(),
            };
            error!(stripe_id=%id, "payment failed");
            if let Err(e) = mark_failed(&state, &id).await {
                error!(error=?e, stripe_id=%id, "failed to mark purchase failed");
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

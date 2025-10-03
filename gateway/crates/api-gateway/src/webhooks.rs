// crates/api-gateway/src/webhooks.rs
use anyhow::Result;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use sqlx::Row;
use std::time::Duration;
use tokio::time::sleep;
use tracing::{error, info};
use uuid::Uuid;

use crate::routes::AppState;

/// Queue a delivery row for a receipt
pub async fn enqueue_receipt(db: &crate::db::Db, receipt_id: Uuid) -> Result<()> {
    sqlx::query(
        r#"
        INSERT INTO webhook_deliveries (receipt_id, attempt, status)
        VALUES ($1, 0, 'pending')
        "#,
    )
    .bind(receipt_id)
    .execute(db)
    .await?;
    Ok(())
}

/// Dispatcher: polls pending deliveries and POSTs to project.webhook_url
pub async fn run_dispatcher(
    state: AppState,
    cancel: tokio_util::sync::CancellationToken,
) -> Result<()> {
    // small worker pool
    let concurrency = 4usize;

    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                info!("webhook dispatcher: shutdown");
                break;
            }
            _ = async {
                let batch = fetch_batch(&state).await.unwrap_or_default();
                if batch.is_empty() {
                    sleep(Duration::from_millis(600)).await;
                    return;
                }
                let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(concurrency));
                let mut tasks = Vec::new();
                for item in batch {
                    let permit = match sem.clone().acquire_owned().await {
                        Ok(p) => p,
                        Err(e) => {
                            // Semaphore closed; log and skip this item
                            error!(error=?e, "webhook dispatcher semaphore acquire failed");
                            continue;
                        }
                    };
                    let st = state.clone();
                    tasks.push(tokio::spawn(async move {
                        let _p = permit;
                        if let Err(e) = deliver_one(&st, item).await {
                            error!(error=?e, "webhook delivery error");
                        }
                    }));
                }
                for t in tasks { let _ = t.await; }
            } => {}
        }
    }
    Ok(())
}

#[derive(Clone)]
struct DeliveryItem {
    delivery_id: Uuid,
    receipt_id: Uuid,
    webhook_url: String,
    webhook_secret: Option<String>,
}

async fn fetch_batch(state: &AppState) -> Result<Vec<DeliveryItem>> {
    let rows = sqlx::query(
        r#"
        SELECT d.id as delivery_id, d.receipt_id, p.webhook_url, p.webhook_secret
        FROM webhook_deliveries d
        JOIN usage_receipts r ON r.id = d.receipt_id
        JOIN projects p ON p.id = r.project_id
        WHERE d.status = 'pending'
          AND (d.next_attempt_at IS NULL OR d.next_attempt_at <= now())
          AND p.webhook_url IS NOT NULL
        ORDER BY d.created_at
        LIMIT 50
        "#,
    )
    .fetch_all(&state.db)
    .await?;

    Ok(rows
        .into_iter()
        .map(|row| DeliveryItem {
            delivery_id: row.get("delivery_id"),
            receipt_id: row.get("receipt_id"),
            webhook_url: row.get::<String, _>("webhook_url"),
            webhook_secret: row.get::<Option<String>, _>("webhook_secret"),
        })
        .collect())
}

async fn deliver_one(state: &AppState, item: DeliveryItem) -> Result<()> {
    // Pull the receipt row as event payload (include signature & hashes for replayability)
    let payload = sqlx::query_as::<_, (serde_json::Value,)>(
        r#"
        SELECT jsonb_build_object(
          'type','usage.receipt.created',
          'id', u.id,
          'created_at', u.created_at,
          'data', jsonb_build_object(
              'id', u.id,
              'project_id', u.project_id,
              'api_key_id', u.api_key_id,
              'model_id', u.model_id,
              'endpoint', u.endpoint,
              'started_at', u.started_at,
              'ended_at', u.ended_at,
              'latency_ms', u.latency_ms,
              'prompt_tokens', u.prompt_tokens,
              'output_tokens', u.output_tokens,
              'total_tokens', u.total_tokens,
              'status_code', u.status_code,
              'request_id', u.request_id,
              'body_sha256', encode(u.body_sha256, 'base64'),
              'request_sha256', CASE WHEN u.request_sha256 IS NULL THEN NULL ELSE encode(u.request_sha256, 'base64') END,
              'response_sha256', CASE WHEN u.response_sha256 IS NULL THEN NULL ELSE encode(u.response_sha256, 'base64') END
          )
        )
        FROM usage_receipts u
        WHERE u.id = $1
        "#,
    )
    .bind(item.receipt_id)
    .fetch_one(&state.db)
    .await?
    .0;

    let body = serde_json::to_vec(&payload)?;
    let mut req = state
        .http
        .post(&item.webhook_url)
        .header("content-type", "application/json")
        .body(body.clone());

    // Optional HMAC over body using project webhook_secret
    if let Some(secret) = &item.webhook_secret {
        let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, secret.as_bytes());
        let tag = ring::hmac::sign(&key, &body);
        let mac_b64 = URL_SAFE_NO_PAD.encode(tag.as_ref());
        req = req.header("x-gpy-signature", format!("sha256={}", mac_b64));
    } else {
        // fallback unsigned; caller can still verify in-db MAC fields
    }

    let res = req.send().await;
    match res {
        Ok(resp) if resp.status().is_success() => {
            sqlx::query("UPDATE webhook_deliveries SET status='ok', http_code=$2, response_body=LEFT($3, 4096) WHERE id=$1")
                .bind(item.delivery_id)
                .bind(resp.status().as_u16() as i32)
                .bind(resp.text().await.unwrap_or_default())
                .execute(&state.db)
                .await?;
        }
        Ok(resp) => {
            backoff(
                &state.db,
                item.delivery_id,
                Some(resp.status().as_u16() as i32),
                "http error",
            )
            .await?;
        }
        Err(e) => {
            backoff(&state.db, item.delivery_id, None, &format!("reqwest: {e}")).await?;
        }
    }
    Ok(())
}

async fn backoff(
    db: &crate::db::Db,
    delivery_id: Uuid,
    http: Option<i32>,
    msg: &str,
) -> Result<()> {
    let (attempt,): (i32,) = sqlx::query_as(
        "UPDATE webhook_deliveries SET attempt = attempt + 1 WHERE id=$1 RETURNING attempt",
    )
    .bind(delivery_id)
    .fetch_one(db)
    .await?;
    // Exponential backoff: 2^attempt minutes, capped at 60
    let delay_min = (1 << attempt.min(5)) as i64; // 2,4,8,16,32 => cap at 32
    sqlx::query("UPDATE webhook_deliveries SET status='pending', http_code=$2, last_error=$3, next_attempt_at=now() + ($4 || ' minutes')::interval WHERE id=$1")
        .bind(delivery_id)
        .bind(http)
        .bind(msg)
        .bind(delay_min)
        .execute(db)
        .await?;
    Ok(())
}

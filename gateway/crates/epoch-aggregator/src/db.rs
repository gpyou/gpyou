use anyhow::{Context, Result};
use futures::Stream;
use sqlx::{Row, PgPool};
use tokio_stream::StreamExt;
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct ReceiptRow {
    pub id: Uuid,
    pub project_id: Uuid,
    pub model_id: String,
    pub started_at: chrono::DateTime<chrono::Utc>,
    pub ended_at: chrono::DateTime<chrono::Utc>,
    pub latency_ms: i64,
    pub status_code: i32,
    pub prompt_tokens: i32,
    pub output_tokens: i32,
    pub price_usd: Option<String>,
    pub eip712_kid: Option<i16>,
    pub eip712_sig: Option<Vec<u8>>, // 65 bytes
    pub body_keccak256: Option<Vec<u8>>, // 32 bytes
    pub body_sha256: Vec<u8>,
    pub sig_kid: String,
    pub sig_mac_b64: String,
}

pub struct Window {
    pub start: chrono::DateTime<chrono::Utc>,
    pub end: chrono::DateTime<chrono::Utc>,
}

pub async fn stream_receipts<'a>(
    pool: &'a PgPool,
    window: &'a Window,
) -> Result<impl Stream<Item = Result<ReceiptRow>> + 'a> {
    // Use a server-side cursor style stream to limit memory usage.
    let s = sqlx::query(
        r#"
        SELECT id, project_id, model_id, ended_at, latency_ms, status_code,
               started_at, prompt_tokens, output_tokens,
               price_usd::text, eip712_kid, eip712_sig, body_keccak256,
               body_sha256, sig_kid, sig_mac_b64
        FROM usage_receipts
        WHERE ended_at >= $1::timestamptz
          AND ended_at <  $2::timestamptz
        ORDER BY ended_at ASC
        "#,
    )
    .bind(window.start)
    .bind(window.end)
    .fetch(pool)
    .map(|row_res| {
        row_res
            .map_err(|e| anyhow::anyhow!(e))
            .and_then(|r| {
                Ok(ReceiptRow {
                    id: r.get("id"),
                    project_id: r.get("project_id"),
                    model_id: r.get("model_id"),
                    started_at: r.get("started_at"),
                    ended_at: r.get("ended_at"),
                    latency_ms: r.get("latency_ms"),
                    status_code: r.get("status_code"),
                    prompt_tokens: r.get("prompt_tokens"),
                    output_tokens: r.get("output_tokens"),
                    price_usd: r.try_get::<Option<String>, _>("price_usd").ok().flatten(),
                    eip712_kid: r.try_get("eip712_kid").ok(),
                    eip712_sig: r.try_get("eip712_sig").ok(),
                    body_keccak256: r.try_get("body_keccak256").ok(),
                    body_sha256: r.get("body_sha256"),
                    sig_kid: r.get("sig_kid"),
                    sig_mac_b64: r.get("sig_mac_b64"),
                })
            })
    });
    Ok(s)
}

pub async fn connect(database_url: &str) -> Result<PgPool> {
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(10)
        .connect(database_url)
        .await
        .context("connect db")?;
    Ok(pool)
}

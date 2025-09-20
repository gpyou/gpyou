use axum::extract::ws::{Message, WebSocket};
use futures::{SinkExt, StreamExt};
use redis::Client;
use tokio::sync::mpsc;
use tracing::{error, info};
use uuid::Uuid;

use crate::redis::RedisPool;
use crate::routes::AppState;

#[derive(Clone)]
pub struct ProviderHub {
    redis: RedisPool,
    client: Client,
}

impl ProviderHub {
    pub fn new(redis: RedisPool, client: Client) -> Self {
        Self { redis, client }
    }

    pub async fn register(&self, provider_id: Uuid) {
        let mut conn = match self.redis.get().await {
            Ok(c) => c,
            Err(e) => {
                error!(error = ?e, "redis unavailable during provider register");
                return;
            }
        };
        let _: Result<(), _> = redis::cmd("SADD")
            .arg("providers:ws")
            .arg(provider_id.to_string())
            .query_async(&mut *conn)
            .await;
        info!(%provider_id, "provider connected (ws)");
    }

    pub async fn unregister(&self, provider_id: &Uuid, reason: &str) {
        let mut conn = match self.redis.get().await {
            Ok(c) => c,
            Err(e) => {
                error!(error = ?e, "redis unavailable during provider unregister");
                return;
            }
        };
        let _: Result<(), _> = redis::cmd("SREM")
            .arg("providers:ws")
            .arg(provider_id.to_string())
            .query_async(&mut *conn)
            .await;
        info!(%provider_id, reason = %reason, "provider disconnected (ws)");
    }

    pub async fn send_text(&self, provider_id: &Uuid, payload: &str) -> bool {
        let mut conn = match self.redis.get().await {
            Ok(c) => c,
            Err(e) => {
                error!(error = ?e, "redis unavailable during send_text");
                return false;
            }
        };
        let channel = format!("provider:{}", provider_id);
        redis::cmd("PUBLISH")
            .arg(channel)
            .arg(payload)
            .query_async::<i64>(&mut *conn)
            .await
            .map(|n| n > 0)
            .unwrap_or(false)
    }

    pub async fn broadcast_text(&self, payload: &str) -> usize {
        let mut conn = match self.redis.get().await {
            Ok(c) => c,
            Err(e) => {
                error!(error = ?e, "redis unavailable during broadcast_text");
                return 0;
            }
        };
        redis::cmd("PUBLISH")
            .arg("providers:broadcast")
            .arg(payload)
            .query_async::<i64>(&mut *conn)
            .await
            .unwrap_or(0) as usize
    }
}

pub async fn run_provider_ws(
    hub: ProviderHub,
    state: AppState,
    provider_id: Uuid,
    socket: WebSocket,
) {
    // Outbound channel: Redis fanout -> WS sink
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

    // Register in hub
    hub.register(provider_id).await;

    // Keep sink in scope so we can respond to Ping
    let (mut sink, mut stream) = socket.split();

    // Greet
    let _ = sink
        .send(Message::Text(
            "{\"type\":\"hello\",\"role\":\"provider\"}".into(),
        ))
        .await;

    // Subscribe Redis → pump into tx (provider-specific + broadcast)
    let client = hub.client.clone();
    let redis_channel = format!("provider:{}", provider_id);
    let sub_task = tokio::spawn({
        let tx = tx.clone();
        async move {
            match client.get_async_pubsub().await {
                Ok(mut pubsub) => {
                    let _ = pubsub.subscribe(&redis_channel).await;
                    let _ = pubsub.subscribe("providers:broadcast").await;
                    let mut ps = pubsub.on_message();
                    while let Some(msg) = ps.next().await {
                        if let Ok(payload) = msg.get_payload::<String>() {
                            if tx.send(Message::Text(payload.into())).is_err() {
                                break;
                            }
                        }
                    }
                }
                Err(e) => {
                    error!(error = ?e, "pubsub connection failed");
                }
            }
        }
    });

    // Idle detection
    let idle = std::time::Duration::from_secs(state.cfg.ws_idle_seconds.max(1));
    let mut last_seen = std::time::Instant::now();
    let mut disconnect_reason: &'static str = "peer_close"; // default if stream ends

    // Unified loop: handle inbound/outbound and idle timeout
    loop {
        tokio::select! {
            // Provider -> Gateway
            maybe_msg = stream.next() => {
                match maybe_msg {
                    Some(Ok(Message::Ping(data))) => {
                        last_seen = std::time::Instant::now();
                        let _ = sink.send(Message::Pong(data)).await;
                    }
                    Some(Ok(Message::Pong(_))) => {
                        last_seen = std::time::Instant::now();
                    }
                    Some(Ok(Message::Text(_))) => {
                        last_seen = std::time::Instant::now();
                    }
                    Some(Ok(Message::Binary(_))) => {
                        last_seen = std::time::Instant::now();
                    }
                    Some(Ok(Message::Close(_))) => {
                        break;
                    }
                    Some(Err(e)) => {
                        error!(error = ?e, %provider_id, "provider ws stream error");
                        disconnect_reason = "error";
                        break;
                    }
                    None => {
                        break;
                    }
                }
            }
            // Gateway -> Provider (fanout)
            Some(out) = rx.recv() => {
                if let Err(e) = sink.send(out).await {
                    error!(error = ?e, %provider_id, "provider ws sink send failed");
                    disconnect_reason = "error";
                    break;
                }
            }
            // Idle timeout
            _ = tokio::time::sleep(idle) => {
                if last_seen.elapsed() >= idle {
                    disconnect_reason = if let Err(e) = sink.send(Message::Close(None)).await {
                        error!(error = ?e, %provider_id, "provider ws close send failed");
                        "error"
                    } else {
                        "timeout"
                    };
                    break;
                }
            }
        }
    }

    // Cleanup + recovery
    hub.unregister(&provider_id, disconnect_reason).await;
    sub_task.abort();
    recover_provider_leases(&state, provider_id, disconnect_reason).await;
}

async fn recover_provider_leases(state: &AppState, provider_id: Uuid, reason: &str) {
    use sqlx::Row;

    // 1) expire provider's active LLM leases
    let rows = sqlx::query(
        "UPDATE llm_leases SET status='EXPIRED', ended_at=now()\n         WHERE provider_id=$1 AND status IN ('ASSIGNED','RUNNING')\n         RETURNING job_id"
    )
    .bind(provider_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let affected_jobs = rows.len() as u64;

    // 2) requeue affected LLM jobs with no winner and no active leases
    let _ = sqlx::query(
        r#"
        WITH affected AS (
          SELECT DISTINCT job_id FROM llm_leases WHERE provider_id = $1
        )
        UPDATE llm_jobs j
        SET status='PENDING', scheduled_at=now(), updated_at=now()
        WHERE j.id IN (SELECT job_id FROM affected)
          AND NOT EXISTS (SELECT 1 FROM llm_leases l WHERE l.job_id=j.id AND l.is_winner=true)
          AND NOT EXISTS (SELECT 1 FROM llm_leases l WHERE l.job_id=j.id AND l.status IN ('ASSIGNED','RUNNING'))
        "#
    )
    .bind(provider_id)
    .execute(&state.db)
    .await;

    // 3) expire provider's active Studio leases (mark FAILED) and requeue Studio jobs without winner/active leases
    let _ = sqlx::query(
        "UPDATE studio_leases SET status='FAILED', completed_at=now(), error_code=COALESCE(error_code,'provider_disconnect')\n         WHERE provider_id=$1 AND status IN ('ASSIGNED','RUNNING')"
    )
    .bind(provider_id)
    .execute(&state.db)
    .await;

    let _ = sqlx::query(
        r#"
        WITH affected AS (
          SELECT DISTINCT job_id FROM studio_leases WHERE provider_id = $1
        )
        UPDATE studio_jobs j
        SET status='PENDING', queued_at=COALESCE(queued_at, now())
        WHERE j.id IN (SELECT job_id FROM affected)
          AND NOT EXISTS (SELECT 1 FROM studio_leases l WHERE l.job_id=j.id AND l.is_winner=true)
          AND NOT EXISTS (SELECT 1 FROM studio_leases l WHERE l.job_id=j.id AND l.status IN ('ASSIGNED','RUNNING'))
        "#
    )
    .bind(provider_id)
    .execute(&state.db)
    .await;

    // metrics
    crate::metrics::GPY_PROVIDER_WS_DISCONNECTS_TOTAL
        .with_label_values(&[reason])
        .inc();
    if affected_jobs > 0 {
        crate::metrics::GPY_REQUEUED_JOBS_TOTAL
            .with_label_values(&["provider_disconnect"])
            .inc_by(affected_jobs);
    }
}

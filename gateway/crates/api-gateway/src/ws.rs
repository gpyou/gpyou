use axum::extract::ws::{Message, WebSocket};
use futures::{SinkExt, StreamExt};
use redis::Client;
use tokio::sync::mpsc;
use tracing::{error, info};
use uuid::Uuid;

use crate::redis::RedisPool;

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

    pub async fn unregister(&self, provider_id: &Uuid) {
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
        info!(%provider_id, "provider disconnected (ws)");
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

pub async fn run_provider_ws(hub: ProviderHub, provider_id: Uuid, socket: WebSocket) {
    // Channel to send messages from hub -> socket
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

    // Register in hub
    hub.register(provider_id).await;

    // Split socket into sink/stream
    let (mut sink, mut stream) = socket.split();

    // Send a small hello/ack
    let _ = sink
        .send(Message::Text("{\"type\":\"hello\",\"role\":\"provider\"}".into()))
        .await;

    // Forwarding task: mpsc rx -> sink
    let forward = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if let Err(e) = sink.send(msg).await {
                error!(error = ?e, "ws send failed");
                break;
            }
        }
    });

    // Redis subscription task
    let client = hub.client.clone();
    let redis_channel = format!("provider:{}", provider_id);
    let tx_clone = tx.clone();
    let sub_task = tokio::spawn(async move {
        match client.get_async_pubsub().await {
            Ok(mut pubsub) => {
                let _ = pubsub.subscribe(&redis_channel).await;
                let _ = pubsub.subscribe("providers:broadcast").await;
                let mut stream = pubsub.on_message();
                while let Some(msg) = stream.next().await {
                    if let Ok(payload) = msg.get_payload::<String>() {
                        if tx_clone.send(Message::Text(payload.into())).is_err() {
                            break;
                        }
                    }
                }
            }
            Err(e) => {
                error!(error = ?e, "pubsub connection failed");
            }
        }
    });

    // Receive loop: read and ignore for now, just keepalive/close handling
    while let Some(Ok(msg)) = stream.next().await {
        match msg {
            Message::Close(_) => break,
            Message::Ping(d) => {
                let _ = forward::send_pong(&hub, provider_id, d).await;
            }
            Message::Text(txt) => {
                if txt == "ping" {
                    /* no-op; hello ack already sent */
                }
            }
            _ => {}
        }
    }

    // Cleanup
    hub.unregister(&provider_id).await;
    sub_task.abort();
    // drop sender -> forward task ends
    let _ = forward.await;
}

mod forward {
    use super::*;

    pub async fn send_pong(
        _hub: &ProviderHub,
        _provider_id: Uuid,
        data: bytes::Bytes,
    ) -> Result<(), ()> {
        let _ = data;
        Ok(())
    }
}


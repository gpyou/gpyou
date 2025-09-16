use std::collections::HashMap;
use std::sync::Arc;

use bytes::Bytes;
use once_cell::sync::Lazy;
use tokio::sync::{broadcast, RwLock};
use tracing::debug;
use uuid::Uuid;

static HUB: Lazy<RwLock<HashMap<Uuid, broadcast::Sender<Bytes>>>> =
    Lazy::new(|| RwLock::new(HashMap::new()));

fn ensure_channel(job_id: Uuid) -> broadcast::Sender<Bytes> {
    let mut_guard = HUB.try_read();
    if let Ok(map) = &mut_guard {
        if let Some(tx) = map.get(&job_id) {
            return tx.clone();
        }
    }
    drop(mut_guard);

    // Create lazily under write lock
    tokio::task::block_in_place(|| {
        // Synchronous section to satisfy borrow rules while holding write lock
        let rt = tokio::runtime::Handle::current();
        rt.block_on(async move {
            let mut map = HUB.write().await;
            match map.get(&job_id) {
                Some(tx) => tx.clone(),
                None => {
                    // Large-ish buffer to absorb brief bursts; lagging subscribers will drop.
                    let (tx, _rx) = broadcast::channel::<Bytes>(128);
                    map.insert(job_id, tx.clone());
                    tx
                }
            }
        })
    })
}

pub fn subscribe(job_id: Uuid) -> broadcast::Receiver<Bytes> {
    ensure_channel(job_id).subscribe()
}

pub fn publish_raw(job_id: Uuid, bytes: Bytes) {
    // Best-effort publish; drop if nobody is listening
    let tx = ensure_channel(job_id);
    let _ = tx.send(bytes);
}

fn sse_line(event: &str, payload: serde_json::Value) -> Bytes {
    let s = format!("event: {}\ndata: {}\n\n", event, payload.to_string());
    Bytes::from(s)
}

pub fn publish_status(job_id: Uuid, status: &str) {
    let payload = serde_json::json!({
        "job_id": job_id,
        "status": status,
        "ts": chrono::Utc::now(),
    });
    publish_raw(job_id, sse_line("status", payload));
}

pub fn publish_progress(
    job_id: Uuid,
    pct: Option<f32>,
    stage: Option<&str>,
    message: Option<&str>,
    preview: Option<&str>,
) {
    let payload = serde_json::json!({
        "job_id": job_id,
        "pct": pct,
        "stage": stage,
        "message": message,
        "preview": preview,
        "ts": chrono::Utc::now(),
    });
    publish_raw(job_id, sse_line("progress", payload));
}

pub fn close(job_id: Uuid) {
    // Optional: allow early cleanup. New subscribe() will re-create.
    tokio::spawn(async move {
        let mut map = HUB.write().await;
        map.remove(&job_id);
        debug!(?job_id, "studio events hub closed");
    });
}


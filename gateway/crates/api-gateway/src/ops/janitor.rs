use prometheus::{register_int_counter, IntCounter};
use sqlx::Row;
use tracing::{error, info};

use crate::routes::AppState;

static JANITOR_DELETED_OBJECTS: once_cell::sync::Lazy<IntCounter> =
    once_cell::sync::Lazy::new(|| {
        register_int_counter!(
            "janitor_deleted_objects_total",
            "Total S3 objects deleted by janitor"
        )
        .unwrap()
    });
static JANITOR_PURGED_ROWS: once_cell::sync::Lazy<IntCounter> = once_cell::sync::Lazy::new(|| {
    register_int_counter!(
        "janitor_purged_rows_total",
        "Total DB rows purged by janitor"
    )
    .unwrap()
});

pub async fn run_storage_janitor(state: AppState, cancel: tokio_util::sync::CancellationToken) {
    let mut interval = tokio::time::interval(std::time::Duration::from_secs(24 * 3600));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = interval.tick() => {
                if let Err(e) = sweep_once(&state).await {
                    error!(error=?e, "storage janitor sweep failed");
                }
            }
        }
    }
}

pub async fn sweep_once(state: &AppState) -> anyhow::Result<()> {
    // Find expired assets with S3 locations
    let rows = sqlx::query(
        "SELECT bucket, object_key, id FROM studio_assets WHERE expires_at IS NOT NULL AND expires_at < now() AND bucket IS NOT NULL AND object_key IS NOT NULL LIMIT 1000",
    )
    .fetch_all(&state.db)
    .await?;

    for r in &rows {
        let bucket: String = r.get("bucket");
        let key: String = r.get("object_key");
        let id: uuid::Uuid = r.get("id");
        match crate::storage::s3::delete_object(&state.cfg, &bucket, &key).await {
            Ok(_) => {
                JANITOR_DELETED_OBJECTS.inc();
                let _ = sqlx::query("DELETE FROM studio_assets WHERE id=$1")
                    .bind(id)
                    .execute(&state.db)
                    .await;
                JANITOR_PURGED_ROWS.inc();
            }
            Err(e) => {
                error!(error=?e, bucket=%bucket, key=%key, "failed to delete object");
            }
        }
    }
    info!(count = rows.len(), "janitor sweep completed");
    Ok(())
}

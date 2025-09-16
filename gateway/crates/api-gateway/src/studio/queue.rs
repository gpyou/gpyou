use std::time::Duration;

use tokio_util::sync::CancellationToken;
use sqlx::Row;
use tracing::info;

use crate::routes::AppState;

// Background janitor: expire Studio leases past TTL and reschedule jobs with no winner/active leases
pub async fn expire_studio_leases(state: AppState, cancel: CancellationToken) {
    let db = state.db.clone();
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = tokio::time::sleep(Duration::from_secs(2)) => {
                // Expire leases past lease_expires_at. Studio doesn't have EXPIRED status;
                // mark them as FAILED and tag error_code when possible.
                let _ = sqlx::query(
                    "UPDATE studio_leases SET status='FAILED', completed_at=now(), error_code=COALESCE(error_code,'EXPIRED')\n                     WHERE status IN ('ASSIGNED','RUNNING') AND lease_expires_at IS NOT NULL AND lease_expires_at <= now()"
                )
                .execute(&db).await;

                // Reschedule jobs that are stuck (no winner yet and no active leases)
                let _ = sqlx::query(
                    r#"
                    WITH candidates AS (
                      SELECT j.id
                      FROM studio_jobs j
                      WHERE j.status IN ('ASSIGNED','RUNNING')
                        AND NOT EXISTS (
                          SELECT 1 FROM studio_leases l WHERE l.job_id=j.id AND l.is_winner=true
                        )
                    )
                    UPDATE studio_jobs j
                    SET status='PENDING', queued_at=COALESCE(queued_at, now())
                    WHERE j.id IN (SELECT id FROM candidates)
                      AND NOT EXISTS (
                        SELECT 1 FROM studio_leases l WHERE l.job_id=j.id AND l.status IN ('ASSIGNED','RUNNING')
                      )
                    "#
                )
                .execute(&db).await;
            }
        }
    }
    info!("studio lease expiry task stopped");
}


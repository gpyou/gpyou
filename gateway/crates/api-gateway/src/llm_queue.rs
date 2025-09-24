use std::time::Duration;

use tokio_util::sync::CancellationToken;
use tracing::info;

use crate::{metrics, routes::AppState};
use sqlx::Row;

pub async fn run_llm_metrics(state: AppState, cancel: CancellationToken) {
    let db = state.db.clone();
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = tokio::time::sleep(Duration::from_secs(5)) => {
                // Depth per model/region
                if let Ok(rows) = sqlx::query("SELECT model, COALESCE(region,'') AS region, COUNT(*)::bigint AS depth FROM llm_jobs WHERE status='PENDING' GROUP BY model, region")
                    .fetch_all(&db).await {
                    for r in rows {
                        let model: String = r.get("model");
                        let region: String = r.get("region");
                        let depth: i64 = r.get::<i64,_>("depth");
                        metrics::GPY_LLM_QUEUE_DEPTH.with_label_values(&[&region, &model]).set(depth);
                    }
                }
                // Approx age histogram for pending jobs (sample up to 200)
                if let Ok(rows) = sqlx::query("SELECT EXTRACT(EPOCH FROM (now() - created_at))::double precision AS age_s FROM llm_jobs WHERE status='PENDING' ORDER BY created_at ASC LIMIT 200")
                    .fetch_all(&db).await {
                    for r in rows {
                        let age_s: f64 = r.get::<f64,_>("age_s");
                        metrics::GPY_LLM_QUEUE_AGE_SECONDS.with_label_values(&["all"]).observe(age_s);
                    }
                }
            }
        }
    }
    info!("llm metrics task stopped");
}

pub async fn expire_llm_leases(state: AppState, cancel: CancellationToken) {
    let db = state.db.clone();
    loop {
        tokio::select! {
            _ = cancel.cancelled() => break,
            _ = tokio::time::sleep(Duration::from_secs(2)) => {
                // Expire leases past lease_expires_at
                let _ = sqlx::query("UPDATE llm_leases SET status='EXPIRED', ended_at=now() WHERE status IN ('ASSIGNED','RUNNING') AND lease_expires_at IS NOT NULL AND lease_expires_at <= now()")
                    .execute(&db).await;
                // Optionally reschedule jobs with no winner and all leases terminal
                let _ = sqlx::query(
                    r#"
                    WITH candidates AS (
                      SELECT j.id
                      FROM llm_jobs j
                      WHERE j.status IN ('ASSIGNED','RUNNING')
                        AND NOT EXISTS (
                          SELECT 1 FROM llm_leases l WHERE l.job_id=j.id AND l.is_winner=true
                        )
                    )
                    UPDATE llm_jobs j
                    SET status='PENDING', scheduled_at=now(), updated_at=now()
                    WHERE j.id IN (SELECT id FROM candidates)
                      AND NOT EXISTS (
                        SELECT 1 FROM llm_leases l WHERE l.job_id=j.id AND l.status IN ('ASSIGNED','RUNNING')
                      )
                    "#
                ).execute(&db).await;
            }
        }
    }
}

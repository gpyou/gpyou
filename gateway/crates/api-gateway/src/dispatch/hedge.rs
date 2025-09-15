use anyhow::Context;
use chrono::Utc;
use sqlx::Row;
use uuid::Uuid;

use crate::routes::AppState;

/// Mark `lease_id` as the winner (attempts to set is_winner=true) and best-effort cancel
/// other active leases for the same job. Cancellation publishes a short control message
/// to the provider hub so providers/agents may stop work promptly.
///
/// This is best-effort: the DB unique partial index on `llm_leases(job_id) WHERE is_winner=true`
/// enforces exactly one winner; if our UPDATE conflicts, we treat the lease as a loser.
pub async fn mark_winner_and_cancel_others(state: &AppState, lease_id: Uuid) -> anyhow::Result<()> {
    let mut tx = state.db.begin().await.context("begin tx")?;

    // Resolve job_id and provider_id for this lease
    let row = sqlx::query("SELECT job_id, provider_id, is_winner FROM llm_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&mut *tx)
        .await
        .context("fetch lease")?;
    let Some(r) = row else { anyhow::bail!("lease not found") };
    let job_id: Uuid = r.get("job_id");
    let _provider_id: Option<uuid::Uuid> = r.get::<Option<Uuid>, _>("provider_id");
    let already_winner: bool = r.get("is_winner");

    if already_winner {
        // Another path already marked this one winner; nothing to do
        tx.commit().await.ok();
        return Ok(());
    }

    // Attempt to set this lease as winner. The unique partial index in DB will error if
    // another winner already exists — treat that as a lost race.
    let res = sqlx::query("UPDATE llm_leases SET is_winner=true, status='WINNER', winner_at=now() WHERE id=$1")
        .bind(lease_id)
        .execute(&mut *tx)
        .await;
    match res {
        Ok(_) => {
            // Collect other active leases to cancel (ids + provider_id)
            let rows = sqlx::query("SELECT id, provider_id FROM llm_leases WHERE job_id=$1 AND id<>$2 AND status IN ('ASSIGNED','RUNNING')")
                .bind(job_id)
                .bind(lease_id)
                .fetch_all(&mut *tx)
                .await
                .context("fetch other leases")?;

            let mut losers: Vec<(Uuid, Option<Uuid>)> = Vec::new();
            for r in rows {
                let lid: Uuid = r.get("id");
                let pid: Option<Uuid> = r.get::<Option<Uuid>, _>("provider_id");
                losers.push((lid, pid));
            }

            // Mark losers CANCELED
            let _ = sqlx::query("UPDATE llm_leases SET status='CANCELED', ended_at=now() WHERE job_id=$1 AND id<>$2 AND status IN ('ASSIGNED','RUNNING')")
                .bind(job_id)
                .bind(lease_id)
                .execute(&mut *tx)
                .await;

            // Ensure job is RUNNING
            let _ = sqlx::query("UPDATE llm_jobs SET status='RUNNING', started_at=COALESCE(started_at, now()), updated_at=now() WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')")
                .bind(job_id)
                .execute(&mut *tx)
                .await;

            tx.commit().await.context("commit")?;

            // Fire provider cancel notifications outside tx
            for (lid, pid_opt) in losers {
                if let Some(pid) = pid_opt {
                    let payload = serde_json::json!({
                        "type": "lease_cancel",
                        "job_id": job_id.to_string(),
                        "lease_id": lid.to_string(),
                        "reason": "lose_hedge",
                    });
                    let _ok = state.ws.send_text(&pid, &payload.to_string()).await;
                    // best-effort; log if you want
                }
                // increment gateway metric for cancel
                crate::metrics::HEDGE_CANCELS_TOTAL.with_label_values(&["lose_hedge"]).inc();
            }
            Ok(())
        }
        Err(e) => {
            // Likely unique constraint violation (another winner); treat as lost race
            tx.rollback().await.ok();
            Err(anyhow::anyhow!("mark winner failed: {e:?}"))
        }
    }
}

/// Best-effort cancel a single lease: mark DB and notify provider via WS channel.
pub async fn cancel_lease(state: &AppState, lease_id: Uuid, reason: &str) -> anyhow::Result<()> {
    let mut tx = state.db.begin().await.context("begin tx")?;
    let row = sqlx::query("SELECT job_id, provider_id, status FROM llm_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&mut *tx)
        .await
        .context("fetch lease")?;
    let Some(r) = row else { anyhow::bail!("lease not found") };
    let job_id: Uuid = r.get("job_id");
    let pid: Option<Uuid> = r.get::<Option<Uuid>, _>("provider_id");

    let _ = sqlx::query("UPDATE llm_leases SET status='CANCELED', ended_at=now() WHERE id=$1")
        .bind(lease_id)
        .execute(&mut *tx)
        .await;
    tx.commit().await.context("commit")?;

    if let Some(provider_id) = pid {
        let payload = serde_json::json!({
            "type": "lease_cancel",
            "job_id": job_id.to_string(),
            "lease_id": lease_id.to_string(),
            "reason": reason,
        });
        let _ = state.ws.send_text(&provider_id, &payload.to_string()).await;
    }
    crate::metrics::HEDGE_CANCELS_TOTAL.with_label_values(&[reason]).inc();
    Ok(())
}


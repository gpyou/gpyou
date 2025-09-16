use anyhow::Context;
use chrono::Utc;
use sqlx::Row;
use uuid::Uuid;

use crate::routes::AppState;
use crate::relay::ProviderTarget;

#[derive(Clone, Debug)]
pub struct HedgePolicy {
    pub enabled: bool,
    pub base_delay_ms: i64,
    pub ack_ttl_ms: i64,
    pub ttfb_p95_ms: i64, // effective p95 threshold for this model/region
    pub max_fanout: i32,
    pub jitter_pct: i32,
}

impl HedgePolicy {
    pub fn for_model_region(cfg: &crate::config::Config, model: &str, region: Option<&str>) -> Self {
        let key = if let Some(r) = region { format!("{}:{}", model, r) } else { model.to_string() };
        let ttfb = cfg
            .hedge_ttfb_p95_ms
            .get(&key)
            .copied()
            .unwrap_or(1500);
        Self {
            enabled: cfg.hedge_enabled,
            base_delay_ms: cfg.hedge_base_delay_ms.max(0),
            ack_ttl_ms: cfg.hedge_ack_ttl_ms.max(0),
            ttfb_p95_ms: ttfb.max(100),
            max_fanout: cfg.hedge_max_fanout.max(1),
            jitter_pct: cfg.hedge_jitter_pct.clamp(0, 90),
        }
    }
}

#[derive(Clone, Debug)]
pub struct PlanEntry {
    pub target: ProviderTarget,
    pub delay_ms: i64,
}

fn jitter_ms(base: i64, pct: i32, salt: i64) -> i64 {
    if pct <= 0 { return base.max(0); }
    let jitter = ((base as i128) * (pct as i128) / 100) as i64;
    let sign = if salt % 2 == 0 { 1 } else { -1 };
    (base + sign * (salt % (jitter.max(1)))).max(0)
}

/// Build a simple hedging plan with jitter based on scheduler hints and policy.
/// First entry (primary) has delay 0; subsequent entries are scheduled after
/// `max(hedge_after_ms, base_delay_ms)` with jitter. If more backups are provided,
/// each gets an incremental delay budget.
pub fn build_plan(
    sched: &crate::relay::ScheduleChatResp,
    policy: &HedgePolicy,
) -> Vec<PlanEntry> {
    let mut out = Vec::new();
    out.push(PlanEntry { target: sched.primary.clone(), delay_ms: 0 });
    if !policy.enabled { return out; }
    let mut fanout_used = 1;
    let hedge_after = (sched.hedge_after_ms as i64).max(policy.base_delay_ms);
    if let Some(ref b) = sched.backup {
        if fanout_used < policy.max_fanout {
            let d = jitter_ms(hedge_after, policy.jitter_pct, 17);
            out.push(PlanEntry { target: b.clone(), delay_ms: d });
            fanout_used += 1;
        }
    }
    out
}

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
            let rows = sqlx::query("SELECT id, provider_id, relay_id FROM llm_leases WHERE job_id=$1 AND id<>$2 AND status IN ('ASSIGNED','RUNNING')")
                .bind(job_id)
                .bind(lease_id)
                .fetch_all(&mut *tx)
                .await
                .context("fetch other leases")?;

            let mut losers: Vec<(Uuid, Option<Uuid>, Option<String>)> = Vec::new();
            for r in rows {
                let lid: Uuid = r.get("id");
                let pid: Option<Uuid> = r.get::<Option<Uuid>, _>("provider_id");
                let relay: Option<String> = r.get::<Option<String>, _>("relay_id");
                losers.push((lid, pid, relay));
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
            for (lid, pid_opt, relay_opt) in losers {
                // send provider/relay cancel if we have a provider id
                if let Some(pid) = pid_opt {
                    let payload = serde_json::json!({
                        "type": "lease_cancel",
                        "job_id": job_id.to_string(),
                        "lease_id": lid.to_string(),
                        "reason": "lose_hedge",
                    });
                    let _ok = state.ws.send_text(&pid, &payload.to_string()).await;
                    // best-effort; log if you want
                    // Also attempt HTTP cancel via configured scheduler/relay base URLs.
                    if !state.cfg.scheduler_base_urls.is_empty() {
                        let body = serde_json::json!({
                            "lease_id": lid.to_string(),
                            "provider_id": pid.to_string(),
                            "ok": false,
                        });
                        for base in &state.cfg.scheduler_base_urls {
                            let url = format!("{}/v1/jobs/release", base.trim_end_matches('/'));
                            let _ = state.http.post(&url).json(&body).send().await;
                        }
                    }
                }

                // increment gateway metric for cancel
                crate::metrics::HEDGE_CANCELS_TOTAL.with_label_values(&["lose_hedge"]).inc();
                // new gpy metric: include provider + relay labels (use empty provider if missing)
                let provider_label = pid_opt.map(|p| p.to_string()).unwrap_or_else(|| "".to_string());
                let relay_label = relay_opt.unwrap_or_else(|| "".to_string());
                crate::metrics::GPY_HEDGE_CANCELLATIONS_TOTAL
                    .with_label_values(&["lose_hedge", &provider_label, &relay_label])
                    .inc();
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
    let row = sqlx::query("SELECT job_id, provider_id, relay_id, status FROM llm_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&mut *tx)
        .await
        .context("fetch lease")?;
    let Some(r) = row else { anyhow::bail!("lease not found") };
    let job_id: Uuid = r.get("job_id");
    let pid: Option<Uuid> = r.get::<Option<Uuid>, _>("provider_id");
    let relay: Option<String> = r.get::<Option<String>, _>("relay_id");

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
        // also record gpy cancel metric
        let provider_label = provider_id.to_string();
        let relay_label = relay.unwrap_or_else(|| "".to_string());
        crate::metrics::GPY_HEDGE_CANCELLATIONS_TOTAL
            .with_label_values(&[reason, &provider_label, &relay_label])
            .inc();
    }
    crate::metrics::HEDGE_CANCELS_TOTAL.with_label_values(&[reason]).inc();
    Ok(())
}

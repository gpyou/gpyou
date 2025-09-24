use anyhow::Context;
use chrono::Utc;
use sqlx::Row;
use uuid::Uuid;

use crate::relay::ProviderTarget;
use crate::routes::AppState;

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
    pub fn for_model_region(
        cfg: &crate::config::Config,
        model: &str,
        region: Option<&str>,
    ) -> Self {
        let key = if let Some(r) = region {
            format!("{}:{}", model, r)
        } else {
            model.to_string()
        };
        let ttfb = cfg.hedge_ttfb_p95_ms.get(&key).copied().unwrap_or(1500);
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

#[derive(Clone, Debug)]
pub struct HedgePlan {
    pub entries: Vec<PlanEntry>,
    pub fanout: usize,
}

fn jitter_ms(base: i64, pct: i32, salt: i64) -> i64 {
    if pct <= 0 {
        return base.max(0);
    }
    let jitter = ((base as i128) * (pct as i128) / 100) as i64;
    let sign = if salt % 2 == 0 { 1 } else { -1 };
    (base + sign * (salt % (jitter.max(1)))).max(0)
}

/// Build a simple hedging plan with jitter based on scheduler hints and policy.
/// First entry (primary) has delay 0; subsequent entries are scheduled after
/// `max(hedge_after_ms, base_delay_ms)` with jitter. If more backups are provided,
/// each gets an incremental delay budget.
fn build_plan_with_salt(
    sched: &crate::relay::ScheduleChatResp,
    policy: &HedgePolicy,
    salt: i64,
) -> HedgePlan {
    let mut entries = Vec::new();
    entries.push(PlanEntry {
        target: sched.primary.clone(),
        delay_ms: 0,
    });
    let mut fanout_used: usize = 1;
    if !policy.enabled {
        return HedgePlan {
            entries,
            fanout: fanout_used,
        };
    }

    let max_fanout = policy.max_fanout.max(1) as usize;
    let hedge_after = (sched.hedge_after_ms as i64).max(policy.base_delay_ms);
    let incremental = policy.base_delay_ms.max(0);

    let mut backups: Vec<ProviderTarget> = Vec::new();
    if let Some(ref b) = sched.backup {
        backups.push(b.clone());
    }

    for (idx, backup) in backups.into_iter().enumerate() {
        if fanout_used >= max_fanout {
            break;
        }
        let base_delay = hedge_after + (idx as i64) * incremental;
        let salt_for_entry = salt.wrapping_add((idx as i64) + 1);
        let delay = jitter_ms(base_delay, policy.jitter_pct, salt_for_entry);
        entries.push(PlanEntry {
            target: backup,
            delay_ms: delay,
        });
        fanout_used += 1;
    }

    HedgePlan {
        entries,
        fanout: fanout_used,
    }
}

pub fn build_plan(sched: &crate::relay::ScheduleChatResp, policy: &HedgePolicy) -> HedgePlan {
    let salt = Utc::now().timestamp_millis();
    build_plan_with_salt(sched, policy, salt)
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
    let Some(r) = row else {
        anyhow::bail!("lease not found")
    };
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
    let res = sqlx::query(
        "UPDATE llm_leases SET is_winner=true, status='WINNER', winner_at=now() WHERE id=$1",
    )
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
                crate::metrics::HEDGE_CANCELS_TOTAL
                    .with_label_values(&["lose_hedge"])
                    .inc();
                // new gpy metric: include provider + relay labels (use empty provider if missing)
                let provider_label = pid_opt
                    .map(|p| p.to_string())
                    .unwrap_or_else(|| "".to_string());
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
    let row =
        sqlx::query("SELECT job_id, provider_id, relay_id, status FROM llm_leases WHERE id=$1")
            .bind(lease_id)
            .fetch_optional(&mut *tx)
            .await
            .context("fetch lease")?;
    let Some(r) = row else {
        anyhow::bail!("lease not found")
    };
    let status: String = r.get("status");
    if !matches!(status.as_str(), "ASSIGNED" | "RUNNING") {
        tx.rollback().await.ok();
        return Ok(());
    }

    let job_id: Uuid = r.get("job_id");
    let pid: Option<Uuid> = r.get::<Option<Uuid>, _>("provider_id");
    let relay: Option<String> = r.get::<Option<String>, _>("relay_id");

    let affected = sqlx::query(
        "UPDATE llm_leases SET status='CANCELED', ended_at=now() WHERE id=$1 AND status IN ('ASSIGNED','RUNNING')",
    )
    .bind(lease_id)
    .execute(&mut *tx)
    .await;
    let affected = match affected {
        Ok(res) => res.rows_affected(),
        Err(e) => {
            tx.rollback().await.ok();
            return Err(e.into());
        }
    };
    if affected == 0 {
        tx.rollback().await.ok();
        return Ok(());
    }
    tx.commit().await.context("commit")?;

    if let Some(provider_id) = pid {
        let payload = serde_json::json!({
            "type": "lease_cancel",
            "job_id": job_id.to_string(),
            "lease_id": lease_id.to_string(),
            "reason": reason,
        });
        let _ = state.ws.send_text(&provider_id, &payload.to_string()).await;
        if !state.cfg.scheduler_base_urls.is_empty() {
            let body = serde_json::json!({
                "lease_id": lease_id.to_string(),
                "provider_id": provider_id.to_string(),
                "ok": false,
                "latency_ms": 0,
                "prompt_tokens": 0,
                "output_tokens": 0,
            });
            for base in &state.cfg.scheduler_base_urls {
                let url = format!("{}/v1/jobs/release", base.trim_end_matches('/'));
                let _ = state.http.post(&url).json(&body).send().await;
            }
        }
        // also record gpy cancel metric
        let provider_label = provider_id.to_string();
        let relay_label = relay.unwrap_or_else(|| "".to_string());
        crate::metrics::GPY_HEDGE_CANCELLATIONS_TOTAL
            .with_label_values(&[reason, &provider_label, &relay_label])
            .inc();
    }
    crate::metrics::HEDGE_CANCELS_TOTAL
        .with_label_values(&[reason])
        .inc();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_sched() -> crate::relay::ScheduleChatResp {
        crate::relay::ScheduleChatResp {
            decision_id: "dec".into(),
            lease_id: Uuid::new_v4().to_string(),
            expires_at: chrono::Utc::now(),
            primary: ProviderTarget {
                provider_id: "primary".into(),
                base_url: "http://primary".into(),
                region: "us".into(),
            },
            hedge_after_ms: 300,
            backup: Some(ProviderTarget {
                provider_id: "backup".into(),
                base_url: "http://backup".into(),
                region: "us".into(),
            }),
            quote_id: None,
            ttl_seconds: Some(30),
            hedge_group_id: None,
        }
    }

    fn make_policy() -> HedgePolicy {
        HedgePolicy {
            enabled: true,
            base_delay_ms: 200,
            ack_ttl_ms: 500,
            ttfb_p95_ms: 900,
            max_fanout: 3,
            jitter_pct: 20,
        }
    }

    #[test]
    fn plan_uses_salt_for_jitter() {
        let sched = make_sched();
        let policy = make_policy();
        let base_delay = (sched.hedge_after_ms as i64).max(policy.base_delay_ms);
        let plan_a = build_plan_with_salt(&sched, &policy, 11);
        let plan_b = build_plan_with_salt(&sched, &policy, 12);
        assert_eq!(plan_a.entries.len(), 2);
        assert_eq!(plan_b.entries.len(), 2);
        assert_ne!(plan_a.entries[1].delay_ms, plan_b.entries[1].delay_ms);
        let expected_b = jitter_ms(base_delay, policy.jitter_pct, 13);
        assert_eq!(plan_b.entries[1].delay_ms, expected_b);
    }

    #[test]
    fn plan_respects_fanout_cap() {
        let sched = make_sched();
        let mut policy = make_policy();
        policy.max_fanout = 1;
        let plan_single = build_plan_with_salt(&sched, &policy, 5);
        assert_eq!(plan_single.entries.len(), 1);
        assert_eq!(plan_single.fanout, 1);

        policy.max_fanout = 2;
        let plan_dual = build_plan_with_salt(&sched, &policy, 5);
        assert_eq!(plan_dual.entries.len(), 2);
        assert_eq!(plan_dual.entries[0].target.provider_id, "primary");
        assert_eq!(plan_dual.entries[1].target.provider_id, "backup");
        assert!(plan_dual.entries[1].delay_ms >= 0);
    }
}

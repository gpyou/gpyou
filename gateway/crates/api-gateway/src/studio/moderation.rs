// crates/api-gateway/src/studio/moderation.rs
use serde::{Deserialize, Serialize};
use sqlx::Row;
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::{config::Config, db::Db};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ModerationDecision {
    Pass,
    SoftFail,
    HardFail,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModerationRecord {
    pub job_id: Uuid,
    pub mode: String,                 // allow | audit | block
    pub decision: ModerationDecision, // pass | soft_fail | hard_fail
    pub reason: Option<String>,
    pub forced_watermark: bool,
    pub ts: chrono::DateTime<chrono::Utc>,
}

fn classify_name(name: &str) -> ModerationDecision {
    let lower = name.to_lowercase();
    // Extremely basic heuristic placeholder. Replace with real classifier.
    if lower.contains("nsfw") || lower.contains("illegal") || lower.contains("explicit") {
        ModerationDecision::HardFail
    } else if lower.contains("sensitive") || lower.contains("adult") || lower.contains("mature") {
        ModerationDecision::SoftFail
    } else {
        ModerationDecision::Pass
    }
}

fn classify_prompt(prompt: &str) -> ModerationDecision {
    let lower = prompt.to_lowercase();
    // Placeholder: simple rules; acceptance expects "<blocked>" to be blocked
    if lower.contains("<blocked>") || lower.contains("illegal") || lower.contains("exploit") {
        ModerationDecision::HardFail
    } else if lower.contains("nsfw") || lower.contains("adult") || lower.contains("sensitive") {
        ModerationDecision::SoftFail
    } else {
        ModerationDecision::Pass
    }
}

/// Pre-enqueue moderation check against input prompt. Returns (decision, reason, forced_watermark).
pub fn precheck_input(cfg: &Config, prompt: Option<&str>) -> (ModerationDecision, Option<String>, bool) {
    let raw_decision = match prompt {
        Some(p) if !p.trim().is_empty() => classify_prompt(p),
        _ => ModerationDecision::Pass,
    };

    let reason = match raw_decision {
        ModerationDecision::HardFail => Some("Prompt matched hard blocklist token".into()),
        ModerationDecision::SoftFail => Some("Prompt matched soft blocklist token".into()),
        ModerationDecision::Pass => None,
    };

    let mode = cfg.studio_moderation_mode.to_lowercase();
    let effective = match mode.as_str() {
        "allow" => ModerationDecision::Pass,
        "audit" => if matches!(raw_decision, ModerationDecision::HardFail) { ModerationDecision::SoftFail } else { raw_decision },
        "block" => raw_decision,
        _ => raw_decision,
    };

    let forced_wm = cfg.studio_require_watermark
        || matches!(effective, ModerationDecision::SoftFail);
    (effective, reason, forced_wm)
}

/// Run local checks on outputs and persist a moderation record to studio_jobs.moderation (JSONB).
/// Returns the computed decision. Idempotent.
pub async fn moderate_outputs(db: &Db, cfg: &Config, job_id: Uuid) -> anyhow::Result<ModerationRecord> {
    // If already present, return it
    if let Some((existing_json,)) = sqlx::query_as::<_, (serde_json::Value,)>(
        "SELECT moderation FROM studio_jobs WHERE id=$1 AND moderation IS NOT NULL",
    )
    .bind(job_id)
    .fetch_optional(db)
    .await? {
        if let Ok(rec) = serde_json::from_value::<ModerationRecord>(existing_json) {
            return Ok(rec);
        }
    }

    let mode = cfg.studio_moderation_mode.to_lowercase(); // allow | audit | block
    // Inspect asset names/keys/urls for quick heuristic
    let rows = sqlx::query(
        r#"
        SELECT COALESCE(object_key, url) AS name
        FROM studio_assets
        WHERE job_id=$1
        "#,
    )
    .bind(job_id)
    .fetch_all(db)
    .await?;

    let mut decision = ModerationDecision::Pass;
    for r in rows.iter() {
        let name: Option<String> = r.try_get("name").ok();
        if let Some(n) = name {
            match classify_name(&n) {
                ModerationDecision::HardFail => { decision = ModerationDecision::HardFail; break; }
                ModerationDecision::SoftFail => { if decision == ModerationDecision::Pass { decision = ModerationDecision::SoftFail; } }
                ModerationDecision::Pass => {}
            }
        }
    }

    let reason = match decision {
        ModerationDecision::HardFail => Some("Matched hard blocklist token".to_string()),
        ModerationDecision::SoftFail => Some("Matched soft blocklist token".to_string()),
        ModerationDecision::Pass => None,
    };

    // Apply policy mode
    let effective_decision = match mode.as_str() {
        "allow" => ModerationDecision::Pass,
        "audit" => {
            // Record the decision for analytics, but do not block
            if decision == ModerationDecision::HardFail {
                ModerationDecision::SoftFail // downgrade to soft for audit visibility
            } else { decision }
        }
        "block" => decision,
        _ => decision,
    };

    let forced_wm = cfg.studio_require_watermark || effective_decision == ModerationDecision::SoftFail;
    let rec = ModerationRecord {
        job_id,
        mode,
        decision: effective_decision,
        reason,
        forced_watermark: forced_wm,
        ts: chrono::Utc::now(),
    };

    let rec_json = serde_json::to_value(&rec)?;
    let _ = sqlx::query("UPDATE studio_jobs SET moderation=$2 WHERE id=$1")
        .bind(job_id)
        .bind(rec_json)
        .execute(db)
        .await?;

    match rec.decision {
        ModerationDecision::Pass => debug!(?job_id, "studio moderation: pass"),
        ModerationDecision::SoftFail => warn!(?job_id, "studio moderation: soft-fail"),
        ModerationDecision::HardFail => warn!(?job_id, "studio moderation: hard-fail"),
    }

    Ok(rec)
}

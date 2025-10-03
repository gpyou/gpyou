use axum::{
    extract::{Query, State},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::auth::SessionAuth;
use crate::errors::ApiError;

fn weekly_epoch(unix: i64) -> u64 {
    (unix.max(0) as u64) / 604_800
}
fn epoch_bounds(epoch: u64) -> (i64, i64) {
    let start = (epoch * 604_800) as i64;
    let end = ((epoch + 1) * 604_800) as i64;
    (start, end)
}

fn env_parse_f64(key: &str, default: f64) -> f64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(default)
}

#[derive(Serialize)]
pub struct RebateSummaryResp {
    pub epoch: u64,
    pub r_cap_gpy_per_usd: f64,
    pub r_effective_gpy_per_usd: f64,
    pub usd_spend_usd: f64,
    pub rebate_pool_emitted_gpy: f64,
    pub lifetime_gpy: f64,
}

pub async fn rebates_summary(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
) -> Result<Json<RebateSummaryResp>, ApiError> {
    // Determine current epoch by wall clock
    let now = chrono::Utc::now().timestamp();
    let epoch = weekly_epoch(now);
    let (s, e) = epoch_bounds(epoch);
    let start_ts = chrono::DateTime::<chrono::Utc>::from_timestamp(s, 0)
        .ok_or_else(|| anyhow::anyhow!("bad start"))?;
    let end_ts = chrono::DateTime::<chrono::Utc>::from_timestamp(e, 0)
        .ok_or_else(|| anyhow::anyhow!("bad end"))?;

    // Try summary cache; else compute ad hoc
    let row_opt = sqlx::query(
        "SELECT rebate_pool_emitted_gpy::float8, usd_spend_usd::float8, r_cap_gpy_per_usd::float8, r_effective_gpy_per_usd::float8 FROM rebate_epoch_summaries WHERE epoch=$1",
    )
    .bind(epoch as i64)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let (rebate_pool_emitted_gpy, usd_spend_usd, r_cap, r_eff) = if let Some(r) = row_opt {
        (
            r.get::<f64, _>(0),
            r.get::<f64, _>(1),
            r.get::<f64, _>(2),
            r.get::<f64, _>(3),
        )
    } else {
        // Compute from receipts and emission schedule
        let usd_spend_usd: f64 = sqlx::query_scalar(
            "SELECT COALESCE(SUM(price_usd::float8), 0.0) FROM usage_receipts WHERE ended_at >= $1 AND ended_at < $2",
        )
        .bind(start_ts)
        .bind(end_ts)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0.0);

        // Emissions
        let r_pool = env_parse_f64("REBATE_POOL_GPY", 100_000_000.0);
        let hl_weeks = env_parse_f64("REBATE_HALFLIFE_WEEKS", 104.0);
        let d_r = (2.0f64).ln() / hl_weeks.max(1.0);
        let genesis = std::env::var("REBATE_GENESIS_EPOCH")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0);
        let t = epoch.saturating_sub(genesis) as f64;
        let e_rebate = r_pool * (1.0 - (-d_r).exp()) * (-(d_r * t)).exp();
        let r_cap = 2.0 * (-((2.0f64).ln() / 52.0 * t)).exp();
        let r_eff = if usd_spend_usd <= 0.0 {
            0.0
        } else {
            (e_rebate / usd_spend_usd).min(r_cap)
        };
        (e_rebate, usd_spend_usd, r_cap, r_eff)
    };

    // Lifetime earned from ledger
    let lifetime_gpy: f64 = sqlx::query_scalar(
        r#"SELECT COALESCE(SUM(amount_gpy::float8), 0.0)
            FROM rebate_tx t
            JOIN rebate_accounts a ON a.id = t.account_id
            WHERE a.user_id = $1 AND t.kind = 'grant'"#,
    )
    .bind(sess.user_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0.0);

    Ok(Json(RebateSummaryResp {
        epoch,
        r_cap_gpy_per_usd: r_cap,
        r_effective_gpy_per_usd: r_eff,
        usd_spend_usd,
        rebate_pool_emitted_gpy,
        lifetime_gpy,
    }))
}

#[derive(Deserialize)]
pub struct HistoryQuery {
    #[serde(default = "default_limit")]
    pub limit: i64,
    pub cursor: Option<String>,
}
fn default_limit() -> i64 {
    20
}

#[derive(Serialize)]
pub struct RebateTxItem {
    pub id: Uuid,
    pub epoch: i64,
    pub kind: String,
    pub amount_gpy: f64,
    pub usd_reference: Option<f64>,
    pub created: i64,
}
#[derive(Serialize)]
pub struct RebateHistoryResp {
    pub object: String,
    pub data: Vec<RebateTxItem>,
    pub has_more: bool,
    pub next_cursor: Option<String>,
}

pub async fn rebates_history(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Query(q): Query<HistoryQuery>,
) -> Result<Json<RebateHistoryResp>, ApiError> {
    // Resolve account id (ensure exists)
    let account_id: Uuid = match sqlx::query_scalar(
        "SELECT id FROM rebate_accounts WHERE user_id=$1",
    )
    .bind(sess.user_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?
    {
        Some(id) => id,
        None => {
            let _ = sqlx::query("INSERT INTO rebate_accounts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING")
                .bind(sess.user_id)
                .execute(&state.db)
                .await;
            sqlx::query_scalar("SELECT id FROM rebate_accounts WHERE user_id=$1")
                .bind(sess.user_id)
                .fetch_one(&state.db)
                .await
                .map_err(|e| ApiError::Anyhow(e.into()))?
        }
    };

    // Parse cursor
    let (cursor_ts, cursor_id): (Option<chrono::DateTime<chrono::Utc>>, Option<Uuid>) =
        if let Some(cur) = q.cursor.as_ref() {
            let mut parts = cur.splitn(2, ':');
            let t_str = parts.next();
            let id_str = parts.next();
            match (
                t_str.and_then(|s| s.parse::<i64>().ok()),
                id_str.and_then(|s| Uuid::parse_str(s).ok()),
            ) {
                (Some(ms), Some(uid)) => {
                    let ts = chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ms)
                        .or_else(|| chrono::DateTime::<chrono::Utc>::from_timestamp(0, 0))
                        .unwrap();
                    (Some(ts), Some(uid))
                }
                _ => (None, None),
            }
        } else {
            (None, None)
        };

    let limit = q.limit.max(1).min(100);
    let rows = if let (Some(ts), Some(uid)) = (cursor_ts, cursor_id) {
        sqlx::query(
            r#"SELECT id, epoch, kind, amount_gpy::float8, usd_reference::float8, created_at
               FROM rebate_tx
               WHERE account_id=$1 AND (created_at < $2 OR (created_at = $2 AND id < $3))
               ORDER BY created_at DESC, id DESC
               LIMIT $4"#,
        )
        .bind(account_id)
        .bind(ts)
        .bind(uid)
        .bind(limit)
        .fetch_all(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?
    } else {
        sqlx::query(
            r#"SELECT id, epoch, kind, amount_gpy::float8, usd_reference::float8, created_at
               FROM rebate_tx WHERE account_id=$1
               ORDER BY created_at DESC, id DESC
               LIMIT $2"#,
        )
        .bind(account_id)
        .bind(limit)
        .fetch_all(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?
    };

    let mut data: Vec<RebateTxItem> = Vec::with_capacity(rows.len());
    for r in rows.iter() {
        let id: Uuid = r.get("id");
        let epoch: i64 = r.get("epoch");
        let kind: String = r.get("kind");
        let amt: f64 = r.get::<f64, _>("amount_gpy");
        let usd_ref: Option<f64> = r.try_get("usd_reference").ok();
        let created_at: chrono::DateTime<chrono::Utc> = r.get("created_at");
        let created = created_at.timestamp_millis();
        data.push(RebateTxItem {
            id,
            epoch,
            kind,
            amount_gpy: amt,
            usd_reference: usd_ref,
            created,
        });
    }
    let has_more = data.len() as i64 == limit;
    let next_cursor = data
        .last()
        .map(|last| format!("{}:{}", last.created, last.id));
    Ok(Json(RebateHistoryResp {
        object: "list".into(),
        data,
        has_more,
        next_cursor,
    }))
}

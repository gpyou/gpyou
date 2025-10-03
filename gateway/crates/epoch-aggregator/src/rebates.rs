use anyhow::Result;
use sqlx::{PgPool, Row};

use crate::db::Window;

pub fn compute_rates(
    t_weeks: f64,
    total_usd: f64,
    r_pool_gpy: f64,
    hl_weeks: f64,
) -> (f64, f64, f64) {
    let d_r = (2.0f64).ln() / hl_weeks.max(1.0);
    let e_rebate = r_pool_gpy * (1.0 - (-d_r).exp()) * (-(d_r * t_weeks)).exp();
    let r_cap = 2.0 * (-((2.0f64).ln() / 52.0 * t_weeks)).exp();
    let r_eff = if total_usd <= 0.0 {
        0.0
    } else {
        (e_rebate / total_usd).min(r_cap)
    };
    (e_rebate, r_cap, r_eff)
}

fn env_f64(key: &str, default: f64) -> f64 {
    std::env::var(key)
        .ok()
        .and_then(|v| v.parse::<f64>().ok())
        .unwrap_or(default)
}

pub async fn compute_and_write(pool: &PgPool, epoch: u64, window: &Window) -> Result<()> {
    // Total USD spend from receipts in window
    let total_usd: f64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(price_usd::float8), 0.0) FROM usage_receipts WHERE ended_at >= $1 AND ended_at < $2",
    )
    .bind(window.start)
    .bind(window.end)
    .fetch_one(pool)
    .await
    .unwrap_or(0.0);

    // Emission schedule
    let r_pool = env_f64("REBATE_POOL_GPY", 100_000_000.0);
    let hl_weeks = env_f64("REBATE_HALFLIFE_WEEKS", 104.0);
    let genesis = std::env::var("REBATE_GENESIS_EPOCH")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    let t = epoch.saturating_sub(genesis) as f64;
    let (e_rebate, r_cap, r_eff) = compute_rates(t, total_usd, r_pool, hl_weeks);

    // Upsert epoch summary
    let _ = sqlx::query(
        r#"INSERT INTO rebate_epoch_summaries (epoch, rebate_pool_emitted_gpy, usd_spend_usd, r_cap_gpy_per_usd, r_effective_gpy_per_usd)
            VALUES ($1,$2,$3,$4,$5)
            ON CONFLICT (epoch) DO UPDATE SET
              rebate_pool_emitted_gpy=EXCLUDED.rebate_pool_emitted_gpy,
              usd_spend_usd=EXCLUDED.usd_spend_usd,
              r_cap_gpy_per_usd=EXCLUDED.r_cap_gpy_per_usd,
              r_effective_gpy_per_usd=EXCLUDED.r_effective_gpy_per_usd"#,
    )
    .bind(epoch as i64)
    .bind(e_rebate)
    .bind(total_usd)
    .bind(r_cap)
    .bind(r_eff)
    .execute(pool)
    .await;

    // Per-user spend: derive from credit debits in window, converted to USD
    let usd_per_credit = env_f64("USD_PER_CREDIT", 1.0);
    let rows = sqlx::query(
        r#"SELECT a.user_id, SUM(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END)::bigint AS credits
            FROM credit_tx t
            JOIN credit_accounts a ON a.id = t.account_id
            WHERE t.created_at >= $1 AND t.created_at < $2
              AND (t.kind = 'debit_studio' OR t.kind = 'adjustment')
            GROUP BY a.user_id"#,
    )
    .bind(window.start)
    .bind(window.end)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    for r in rows {
        let user_id: uuid::Uuid = r.get("user_id");
        let credits_i: i64 = r.get::<i64, _>("credits");
        if credits_i <= 0 {
            continue;
        }
        let usd_spend = (credits_i as f64) * usd_per_credit;
        if usd_spend <= 0.0 {
            continue;
        }
        let grant_gpy = r_eff * usd_spend;

        // Ensure rebate account
        let _ = sqlx::query(
            "INSERT INTO rebate_accounts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
        )
        .bind(user_id)
        .execute(pool)
        .await;
        let account_id: uuid::Uuid =
            sqlx::query_scalar("SELECT id FROM rebate_accounts WHERE user_id=$1")
                .bind(user_id)
                .fetch_one(pool)
                .await?;

        // Upsert grant for epoch
        let _ = sqlx::query(
            r#"INSERT INTO rebate_tx (account_id, epoch, kind, amount_gpy, usd_reference)
                VALUES ($1,$2,'grant',$3,$4)
                ON CONFLICT (account_id, epoch, kind)
                DO UPDATE SET amount_gpy=EXCLUDED.amount_gpy, usd_reference=EXCLUDED.usd_reference"#,
        )
        .bind(account_id)
        .bind(epoch as i64)
        .bind(grant_gpy)
        .bind(usd_spend)
        .execute(pool)
        .await;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rate_budget_vs_cap() {
        // Choose pool so that E_rebate(0) = 80k with HL=104
        let hl = 104.0;
        let e0_target = 80_000.0;
        let r_pool = e0_target / (1.0 - (-(2.0f64).ln() / hl).exp());
        // Case 1: budget/share < cap ⇒ r_eff = budget/share
        // t=0 ⇒ r_cap=2.0, USD=50k ⇒ E/USD=1.6 < 2.0
        let (e, cap, eff) = compute_rates(0.0, 50_000.0, r_pool, hl);
        assert!((e - e0_target).abs() < 1e-3);
        assert!((cap - 2.0).abs() < 1e-9);
        assert!((eff - 1.6).abs() < 1e-9);

        // Case 2: cap < budget/share ⇒ r_eff = cap (t=104 ⇒ r_cap≈0.5)
        let (_e2, cap2, eff2) = compute_rates(104.0, 50_000.0, r_pool, hl);
        assert!(cap2 < 1.0 && cap2 > 0.49);
        assert!((eff2 - cap2).abs() < 1e-9);
    }
}

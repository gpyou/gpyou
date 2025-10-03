use sqlx::{Postgres, Row, Transaction};
use uuid::Uuid;

use crate::db::Db;

const INSERT_ACCOUNT_SQL: &str =
    "INSERT INTO credit_accounts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING RETURNING id";

/// Ensure a credit account exists for the given user and return its id.
pub async fn ensure_account(db: &Db, user_id: Uuid) -> anyhow::Result<Uuid> {
    if let Some((id,)) = sqlx::query_as::<_, (Uuid,)>(INSERT_ACCOUNT_SQL)
        .bind(user_id)
        .fetch_optional(db)
        .await?
    {
        tracing::info!(%user_id, %id, "created credits wallet");
        return Ok(id);
    }
    let (id,) = sqlx::query_as::<_, (Uuid,)>("SELECT id FROM credit_accounts WHERE user_id=$1")
        .bind(user_id)
        .fetch_one(db)
        .await?;
    tracing::debug!(%user_id, %id, "credits wallet already exists");
    Ok(id)
}

/// Get integer credits balance for a user. Returns 0 if account missing.
pub async fn get_balance(db: &Db, user_id: Uuid) -> anyhow::Result<i64> {
    let row: Option<(i64,)> =
        sqlx::query_as("SELECT balance_credits FROM credit_accounts WHERE user_id=$1")
            .bind(user_id)
            .fetch_optional(db)
            .await?;
    Ok(row.map(|r| r.0).unwrap_or(0))
}

/// Insert a ledger transaction with idempotency key. Optionally enforce non-negative balance.
/// Returns the transaction id (existing if deduped).
pub async fn tx_insert_idem(
    db: &Db,
    user_id: Uuid,
    kind: &str,
    amount: i64,
    reference: Option<&str>,
    idempotency_key: Option<&str>,
    allow_negative: bool,
) -> anyhow::Result<Uuid> {
    // Quick path: if idempotency key exists, return its id
    if let Some(k) = idempotency_key {
        if let Some((existing_id,)) =
            sqlx::query_as::<_, (Uuid,)>("SELECT id FROM credit_tx WHERE idempotency_key=$1")
                .bind(k)
                .fetch_optional(db)
                .await?
        {
            return Ok(existing_id);
        }
    }

    let mut tx: Transaction<'_, Postgres> = db.begin().await?;

    // Upsert + lock account row
    sqlx::query(
        "INSERT INTO credit_accounts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await?;

    let row =
        sqlx::query("SELECT id, balance_credits FROM credit_accounts WHERE user_id=$1 FOR UPDATE")
            .bind(user_id)
            .fetch_one(&mut *tx)
            .await?;
    let account_id: Uuid = row.get("id");
    let balance: i64 = row.get::<i64, _>("balance_credits");

    let new_balance = balance.saturating_add(amount);
    if !allow_negative && new_balance < 0 {
        tx.rollback().await.ok();
        anyhow::bail!("insufficient_credits");
    }

    let tx_id = Uuid::now_v7();
    let res = sqlx::query(
        "INSERT INTO credit_tx (id, account_id, kind, amount, balance_after, ref, idempotency_key) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    )
    .bind(tx_id)
    .bind(account_id)
    .bind(kind)
    .bind(amount)
    .bind(new_balance)
    .bind(reference)
    .bind(idempotency_key)
    .execute(&mut *tx)
    .await;

    match res {
        Ok(_) => {
            sqlx::query(
                "UPDATE credit_accounts SET balance_credits=$2, updated_at=now() WHERE id=$1",
            )
            .bind(account_id)
            .bind(new_balance)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            Ok(tx_id)
        }
        Err(e) => {
            // If duplicate by idempotency key, fetch existing id and return it
            // On any insert error, try to dedupe by idempotency key before bailing
            if let Some(k) = idempotency_key {
                tx.rollback().await.ok();
                if let Some((existing_id,)) = sqlx::query_as::<_, (Uuid,)>(
                    "SELECT id FROM credit_tx WHERE idempotency_key=$1",
                )
                .bind(k)
                .fetch_optional(db)
                .await?
                {
                    return Ok(existing_id);
                }
            }
            Err(e.into())
        }
    }
}

/// Reserve credits for a Studio job (debit). Returns reservation tx id.
pub async fn reserve_for_job(
    db: &Db,
    user_id: Uuid,
    job_id: Uuid,
    amount_credits: i64,
) -> anyhow::Result<Uuid> {
    let idem = format!("studio.reserve:{}", job_id);
    tx_insert_idem(
        db,
        user_id,
        "debit_studio",
        -amount_credits,
        Some(&format!("job:{}", job_id)),
        Some(&idem),
        false,
    )
    .await
}

/// Finalize a Studio job against a prior reservation. If delta is zero, returns Ok(None).
pub async fn finalize_for_job(
    db: &Db,
    reservation_tx_id: Uuid,
    actual_credits: i64,
    job_id: Uuid,
) -> anyhow::Result<Option<Uuid>> {
    // Resolve reservation → account + amount
    let row_opt = sqlx::query("SELECT t.account_id, t.amount FROM credit_tx t WHERE t.id=$1")
        .bind(reservation_tx_id)
        .fetch_optional(db)
        .await?;
    let Some(row) = row_opt else {
        return Ok(None);
    };
    let account_id: Uuid = row.get("account_id");
    let reserved_amount: i64 = row.get("amount"); // negative
    let reserved = reserved_amount.abs();

    let delta = actual_credits - reserved;
    if delta == 0 {
        return Ok(None);
    }

    // Find owning user id for the account
    let (user_id,): (Uuid,) = sqlx::query_as("SELECT user_id FROM credit_accounts WHERE id=$1")
        .bind(account_id)
        .fetch_one(db)
        .await?;

    let idem = format!("studio.finalize:{}", job_id);
    let reference = Some(format!("job:{}", job_id));
    if delta > 0 {
        // Need to charge extra (additional debit)
        let tx_id = tx_insert_idem(
            db,
            user_id,
            "debit_studio",
            -delta,
            reference.as_deref(),
            Some(&idem),
            false,
        )
        .await?;
        Ok(Some(tx_id))
    } else {
        // Refund the surplus (positive adjustment)
        let tx_id = tx_insert_idem(
            db,
            user_id,
            "adjustment",
            -delta,
            reference.as_deref(),
            Some(&idem),
            true,
        )
        .await?;
        Ok(Some(tx_id))
    }
}

/// Refund a reservation fully (e.g., job failed). Returns Ok(None) if reservation missing.
pub async fn refund_reservation(
    db: &Db,
    reservation_tx_id: Uuid,
    job_id: Uuid,
) -> anyhow::Result<Option<Uuid>> {
    let row_opt = sqlx::query("SELECT t.account_id, t.amount FROM credit_tx t WHERE t.id=$1")
        .bind(reservation_tx_id)
        .fetch_optional(db)
        .await?;
    let Some(row) = row_opt else {
        return Ok(None);
    };
    let account_id: Uuid = row.get("account_id");
    let reserved_amount: i64 = row.get("amount"); // negative
    let refund_amount = reserved_amount.abs();

    // Find owning user id for the account
    let (user_id,): (Uuid,) = sqlx::query_as("SELECT user_id FROM credit_accounts WHERE id=$1")
        .bind(account_id)
        .fetch_one(db)
        .await?;

    let idem = format!("studio.refund:{}", job_id);
    let reference = Some(format!("job:{}", job_id));
    let tx_id = tx_insert_idem(
        db,
        user_id,
        "adjustment",
        refund_amount,
        reference.as_deref(),
        Some(&idem),
        true,
    )
    .await?;
    Ok(Some(tx_id))
}

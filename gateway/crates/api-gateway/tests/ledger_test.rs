use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

use api_gateway::billing;

#[tokio::test]
#[ignore]
async fn ensure_account_idempotent() {
    let db_url = std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL");
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    let user_id = Uuid::new_v4();
    sqlx::query("INSERT INTO users (id, email) VALUES ($1,$2)")
        .bind(user_id)
        .bind(format!("user+{}@test", &user_id.to_string()[..8]))
        .execute(&db)
        .await
        .unwrap();

    let account_id = billing::ledger::ensure_account(&db, user_id).await.unwrap();
    let second = billing::ledger::ensure_account(&db, user_id).await.unwrap();
    assert_eq!(account_id, second, "ensure_account must be idempotent");

    let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM credit_accounts WHERE user_id=$1")
        .bind(user_id)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(count, 1, "only one credit account row expected");
}

#[tokio::test]
#[ignore]
async fn ledger_idempotency_and_arithmetic() {
    let db_url = std::env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL");
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    // Create a user
    let user_id = Uuid::new_v4();
    sqlx::query("INSERT INTO users (id, email) VALUES ($1,$2)")
        .bind(user_id)
        .bind(format!("user+{}@test", &user_id.to_string()[..8]))
        .execute(&db)
        .await
        .unwrap();

    // Purchase 100 credits (idempotent)
    let idem = format!("evt_{}", Uuid::new_v4());
    let tx1 = billing::ledger::tx_insert_idem(
        &db,
        user_id,
        "purchase",
        100,
        Some("test"),
        Some(&idem),
        true,
    )
    .await
    .unwrap();
    let tx2 = billing::ledger::tx_insert_idem(
        &db,
        user_id,
        "purchase",
        100,
        Some("test"),
        Some(&idem),
        true,
    )
    .await
    .unwrap();
    assert_eq!(tx1, tx2, "idempotent insert must return same tx id");

    let bal = billing::ledger::get_balance(&db, user_id).await.unwrap();
    assert_eq!(bal, 100);

    // Reserve 60 for a job
    let job_id = Uuid::new_v4();
    let res_tx = billing::ledger::reserve_for_job(&db, user_id, job_id, 60)
        .await
        .unwrap();
    let bal = billing::ledger::get_balance(&db, user_id).await.unwrap();
    assert_eq!(bal, 40);

    // Duplicate reserve should be idempotent (no further debit)
    let res_tx2 = billing::ledger::reserve_for_job(&db, user_id, job_id, 60)
        .await
        .unwrap();
    assert_eq!(res_tx, res_tx2);
    let bal = billing::ledger::get_balance(&db, user_id).await.unwrap();
    assert_eq!(bal, 40);

    // Finalize to 50 (refund 10)
    let adj = billing::ledger::finalize_for_job(&db, res_tx, 50, job_id)
        .await
        .unwrap();
    assert!(adj.is_some());
    let bal = billing::ledger::get_balance(&db, user_id).await.unwrap();
    assert_eq!(bal, 50);

    // Reserve then refund path
    let job2 = Uuid::new_v4();
    let res2 = billing::ledger::reserve_for_job(&db, user_id, job2, 30)
        .await
        .unwrap();
    let bal = billing::ledger::get_balance(&db, user_id).await.unwrap();
    assert_eq!(bal, 20);
    let _ = billing::ledger::refund_reservation(&db, res2, job2)
        .await
        .unwrap();
    let bal = billing::ledger::get_balance(&db, user_id).await.unwrap();
    assert_eq!(bal, 50);
}

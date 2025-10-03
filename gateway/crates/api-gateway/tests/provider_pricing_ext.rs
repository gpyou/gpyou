use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

#[tokio::test]
async fn override_precedence_latest_wins() {
    let db_url = match std::env::var("TEST_DATABASE_URL") {
        Ok(url) => url,
        Err(_) => return,
    };
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    let provider_id = Uuid::new_v4();
    let _ = sqlx::query("INSERT INTO providers (id, name) VALUES ($1,$2)")
        .bind(provider_id)
        .bind("test")
        .execute(&db)
        .await;

    // Base ask: $1.00
    sqlx::query("INSERT INTO provider_pricing (provider, model, region, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, effective_from, ttl_secs, source) VALUES ($1,$2,$3,$4,$5,$6, now(), $7, 'provider')")
        .bind(provider_id.to_string()).bind("m").bind("*")
        .bind(1.0).bind(1.0).bind(1.0)
        .bind(3600_i32)
        .execute(&db).await.unwrap();

    // Older override +100%
    sqlx::query("INSERT INTO provider_pricing_overrides (provider_id, model_id, region, delta_pct, created_at) VALUES ($1,$2,$3,$4, now() - interval '10 minutes')")
        .bind(provider_id).bind("m").bind("*").bind(100.0)
        .execute(&db).await.unwrap();
    // Latest override 0%
    sqlx::query("INSERT INTO provider_pricing_overrides (provider_id, model_id, region, delta_pct, created_at) VALUES ($1,$2,$3,$4, now())")
        .bind(provider_id).bind("m").bind("*").bind(0.0)
        .execute(&db).await.unwrap();

    let snap = api_gateway::pricing::load_provider_pricing_snapshot(&db).await;
    let row = snap.bids.into_iter().find(|b| b.model == "m").unwrap();
    assert!((row.price_usd_per_1k_output - 1.0).abs() < 1e-9);
}

#[tokio::test]
async fn ttl_expiry_removes_rows() {
    let db_url = match std::env::var("TEST_DATABASE_URL") {
        Ok(url) => url,
        Err(_) => return,
    };
    let db = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await
        .unwrap();
    sqlx::migrate!("../../migrations").run(&db).await.unwrap();

    let provider_id = Uuid::new_v4();
    let _ = sqlx::query("INSERT INTO providers (id, name) VALUES ($1,$2)")
        .bind(provider_id)
        .bind("test")
        .execute(&db)
        .await;

    // Expired ask (effective_from is backdated, ttl 1s)
    sqlx::query("INSERT INTO provider_pricing (provider, model, region, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, effective_from, ttl_secs, source) VALUES ($1,$2,$3,$4,$5,$6, now() - interval '5 seconds', $7, 'provider')")
        .bind(provider_id.to_string()).bind("m2").bind("*")
        .bind(1.0).bind(1.0).bind(1.0)
        .bind(1_i32)
        .execute(&db).await.unwrap();

    // Maintenance delete (single-shot)
    let deleted = sqlx::query(
        r#"WITH expired AS (
                SELECT ctid FROM provider_pricing
                WHERE ttl_secs IS NOT NULL
                  AND (effective_from + make_interval(secs => ttl_secs)) <= now()
            )
            DELETE FROM provider_pricing p USING expired e WHERE p.ctid = e.ctid
            RETURNING 1"#,
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert!(deleted.len() > 0);

    // Ensure no active row in view
    let rows = sqlx::query("SELECT 1 FROM current_provider_pricing WHERE provider=$1 AND model=$2")
        .bind(provider_id.to_string())
        .bind("m2")
        .fetch_all(&db)
        .await
        .unwrap();
    assert!(rows.is_empty());
}

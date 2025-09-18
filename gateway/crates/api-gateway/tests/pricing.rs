use std::net::TcpListener;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use api_gateway::config::Config;
use api_gateway::pricing::price_and_wu;
use api_gateway::redis::{self as app_redis};
use redis::Client as RedisClient;
use sqlx::postgres::PgPoolOptions;
use std::env;
use uuid::Uuid;

fn spawn_redis() -> std::io::Result<(Child, String)> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    drop(listener);
    let child = Command::new("redis-server")
        .args([
            "--save",
            "",
            "--appendonly",
            "no",
            "--port",
            &port.to_string(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let url = format!("redis://127.0.0.1:{port}/");
    for _ in 0..50 {
        if RedisClient::open(url.clone())
            .unwrap()
            .get_connection()
            .is_ok()
        {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok((child, url))
}

#[tokio::test]
async fn price_and_wu_retains_quote_id_without_rates() {
    let (mut child, url) = match spawn_redis() {
        Ok(v) => v,
        Err(_) => {
            eprintln!("redis-server not available; skipping test");
            return;
        }
    };
    let redis_pool = app_redis::connect(&url).await.unwrap();
    let db = PgPoolOptions::new()
        .connect_lazy("postgres://unused@localhost/unused")
        .unwrap();
    env::set_var("DATABASE_URL", "postgres://unused@localhost/unused");
    env::set_var("REDIS_URL", &url);
    env::set_var("VLLM_BASE_URL", "http://vllm");
    env::set_var("HMAC_ACTIVE_KID", "kid");
    env::set_var("PRICING_DYNAMIC", "true");
    let cfg = Config::from_env().unwrap();

    let quote_id = Uuid::new_v4();
    let res = price_and_wu(
        &db,
        &redis_pool,
        &cfg,
        "test-model",
        1000,
        0,
        None,
        None,
        None,
        Some(quote_id),
    )
    .await;
    assert_eq!(res.quote_id, Some(quote_id));
    let base = pricing::for_model("test-model");
    assert_eq!(res.price_usd.unwrap_or(-1.0), base.usd_per_1k_prompt);
    assert_eq!(res.price_usd_per_1k_prompt, base.usd_per_1k_prompt);

    let _ = child.kill();
}

#[tokio::test]
async fn quote_override_yields_correct_totals() {
    use redis::AsyncCommands;

    let (mut child, url) = match spawn_redis() {
        Ok(v) => v,
        Err(_) => {
            eprintln!("redis-server not available; skipping test");
            return;
        }
    };
    let redis_pool = app_redis::connect(&url).await.unwrap();
    let db = PgPoolOptions::new()
        .connect_lazy("postgres://unused@localhost/unused")
        .unwrap();
    env::set_var("DATABASE_URL", "postgres://unused@localhost/unused");
    env::set_var("REDIS_URL", &url);
    env::set_var("VLLM_BASE_URL", "http://vllm");
    env::set_var("HMAC_ACTIVE_KID", "kid");
    env::set_var("PRICING_DYNAMIC", "true");
    let cfg = Config::from_env().unwrap();

    let quote_id = Uuid::new_v4();
    {
        let mut conn = redis_pool.get().await.unwrap();
        let key = format!("quote:{quote_id}");
        let val = serde_json::json!({
            "price_usd_per_1k_prompt": 0.03,
            "price_usd_per_1k_output": 0.06,
            "price_usd_per_wu": 0.01,
            "model": "test-model"
        });
        let _: () = redis::cmd("SET")
            .arg(&key)
            .arg(val.to_string())
            .query_async(&mut *conn)
            .await
            .unwrap();
    }

    let res = price_and_wu(
        &db,
        &redis_pool,
        &cfg,
        "test-model",
        2000,
        1000,
        None,
        None,
        None,
        Some(quote_id),
    )
    .await;

    assert_eq!(res.quote_id, Some(quote_id));
    assert!((res.price_usd.unwrap() - 0.12).abs() < 1e-6);
    assert!((res.wu.unwrap() - 3.5).abs() < 1e-6);
    assert!((res.price_usd_per_1k_prompt - 0.03).abs() < 1e-6);
    assert!((res.price_usd_per_1k_output - 0.06).abs() < 1e-6);
    assert!((res.price_usd_per_wu - 0.01).abs() < 1e-6);

    let _ = child.kill();
}

// The following tests exercise admin pricing overrides against a real Postgres with
// migrations applied. They are ignored by default. To run, set a real
// TEST_DATABASE_URL and remove `#[ignore]` or run with `--ignored`.

#[tokio::test]
#[ignore]
async fn admin_override_precedence_over_provider_bid() {
    use api_gateway::config::Config;
    use sqlx::PgPool;

    let database_url = std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL required");
    std::env::set_var("DATABASE_URL", &database_url);
    std::env::set_var("PRICING_DYNAMIC", "true");

    let db = PgPool::connect(&database_url).await.unwrap();
    let redis_pool = app_redis::connect("redis://127.0.0.1:6379").await.unwrap();
    let cfg = Config::from_env().unwrap();

    // Seed a provider bid
    let provider = "00000000-0000-0000-0000-000000000001".to_string();
    let model = "test-model".to_string();
    sqlx::query(
        r#"INSERT INTO provider_pricing (provider, model, region, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, effective_from, ttl_secs, source)
            VALUES ($1,$2,'*', 0.02, 0.04, 0.01, now(), 600, 'provider')"#,
    )
    .bind(&provider)
    .bind(&model)
    .execute(&db)
    .await
    .unwrap();

    // Add an override: +50%
    sqlx::query(
        r#"INSERT INTO provider_pricing_overrides (provider_id, model_id, region, delta_pct, created_at)
            VALUES ($1,$2,'*', 50.0, now())"#,
    )
    .bind(uuid::Uuid::parse_str(&provider).unwrap())
    .bind(&model)
    .execute(&db)
    .await
    .unwrap();

    // Price with provider context should reflect override
    let res = price_and_wu(
        &db,
        &redis_pool,
        &cfg,
        &model,
        1000,
        0,
        Some("*"),
        None,
        Some(&provider),
        None,
    )
    .await;
    assert!((res.price_usd_per_1k_prompt - 0.03).abs() < 1e-9); // 0.02 * 1.5
}

#[tokio::test]
#[ignore]
async fn admin_override_expiry_behavior() {
    use api_gateway::config::Config;
    use sqlx::PgPool;

    let database_url = std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL required");
    std::env::set_var("DATABASE_URL", &database_url);
    std::env::set_var("PRICING_DYNAMIC", "true");

    let db = PgPool::connect(&database_url).await.unwrap();
    let redis_pool = app_redis::connect("redis://127.0.0.1:6379").await.unwrap();
    let cfg = Config::from_env().unwrap();

    let provider = "00000000-0000-0000-0000-000000000002".to_string();
    let model = "test-model".to_string();
    sqlx::query(
        r#"INSERT INTO provider_pricing (provider, model, region, price_usd_per_1k_prompt, price_usd_per_1k_output, price_usd_per_wu, effective_from, ttl_secs, source)
            VALUES ($1,$2,'*', 0.02, 0.04, 0.01, now(), 600, 'provider')"#,
    )
    .bind(&provider)
    .bind(&model)
    .execute(&db)
    .await
    .unwrap();

    // Add an override that already expired
    sqlx::query(
        r#"INSERT INTO provider_pricing_overrides (provider_id, model_id, region, delta_pct, created_at, expires_at)
            VALUES ($1,$2,'*', 100.0, now() - interval '10 seconds', now() - interval '5 seconds')"#,
    )
    .bind(uuid::Uuid::parse_str(&provider).unwrap())
    .bind(&model)
    .execute(&db)
    .await
    .unwrap();

    let res = price_and_wu(
        &db,
        &redis_pool,
        &cfg,
        &model,
        1000,
        0,
        Some("*"),
        None,
        Some(&provider),
        None,
    )
    .await;
    // Should not double the price since override is expired
    assert!((res.price_usd_per_1k_prompt - 0.02).abs() < 1e-9);
}

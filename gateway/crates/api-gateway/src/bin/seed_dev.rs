// crates/api-gateway/src/bin/seed_dev.rs
use std::env;

use anyhow::{Context, Result};
use argon2::{Argon2, PasswordHasher};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use clap::Parser;
use password_hash::{
    rand_core::{OsRng, RngCore},
    SaltString,
};
use sqlx::{postgres::PgPoolOptions, PgPool};
use uuid::Uuid;

#[tokio::main]
async fn main() -> Result<()> {
    #[derive(Parser, Debug)]
    #[command(version, about = "Seed dev rows for projects/api_keys/hmac_keys")]
    struct Args {
        #[arg(long, default_value = "Dev Project")]
        project_name: String,
        #[arg(long, default_value = "sk_dev_ChangeMe")]
        api_key: String,
        #[arg(long, default_value = "dev-2025-08-27")]
        kid: String,
        #[arg(long, default_value = "us-central1")]
        region: String,
    }

    let args = Args::parse();
    let project_name = args.project_name;
    let api_key = args.api_key;
    let kid = args.kid;
    let _region = args.region;

    // Load .env if present so developers can run this binary with env vars
    // defined in the repo root .env file (e.g. DATABASE_URL).
    dotenvy::dotenv().ok();

    let db_url = env::var("DATABASE_URL").context("DATABASE_URL is required")?;
    let pool: PgPool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await?;

    // 1) Project (schema has no region_defaults → insert only name)
    let project_id: Uuid =
        sqlx::query_scalar::<_, Uuid>(r#"INSERT INTO projects (name) VALUES ($1) RETURNING id"#)
            .bind(&project_name)
            .fetch_one(&pool)
            .await?;

    // 2) API Key: Argon2 PHC string → store as bytes because column is BYTEA
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    let phc = argon2
        .hash_password(api_key.as_bytes(), &salt)
        .map_err(|e| anyhow::anyhow!("argon2 error: {:?}", e))?
        .to_string();
    let prefix = api_key.chars().take(8).collect::<String>();
    let scopes: Vec<String> = vec!["*".to_string()];

    let api_key_id: Uuid = sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO api_keys (project_id, prefix, hash, scopes)
        VALUES ($1, $2, $3, $4)
        RETURNING id
        "#,
    )
    .bind(project_id)
    .bind(&prefix)
    .bind(phc.as_bytes()) // BYTEA expects &[u8]
    .bind(&scopes[..]) // text[] expects &[String]
    .fetch_one(&pool)
    .await?;

    // 3) HMAC key (kid, alg, key_b64)
    let mut key = [0u8; 32];
    OsRng.fill_bytes(&mut key);
    let key_b64 = URL_SAFE_NO_PAD.encode(key);

    sqlx::query(
        r#"
        INSERT INTO hmac_keys (kid, alg, key_b64)
        VALUES ($1, 'HS256', $2)
        ON CONFLICT (kid) DO UPDATE SET key_b64 = EXCLUDED.key_b64, disabled_at = NULL
        "#,
    )
    .bind(&kid)
    .bind(&key_b64)
    .execute(&pool)
    .await?;

    println!("Seeded:");
    println!("  project_id = {project_id}");
    println!("  api_key_id = {api_key_id}");
    println!("  kid        = {}", kid);

    Ok(())
}

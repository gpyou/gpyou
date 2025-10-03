// cargo run -p api-gateway --bin seed_provider -- --name "Local GPU" --key pk_dev_ChangeMe
use anyhow::{Context, Result};
use argon2::{Argon2, PasswordHasher};
use clap::Parser;
use password_hash::{rand_core::OsRng, SaltString};
use sqlx::{postgres::PgPoolOptions, PgPool};
use uuid::Uuid;

#[derive(Parser, Debug)]
#[command(version, about = "Seed a provider + key")]
struct Args {
    #[arg(long, default_value = "Local Provider")]
    name: String,
    #[arg(long, default_value = "pk_dev_ChangeMe")]
    key: String,
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    let db_url = std::env::var("DATABASE_URL").context("DATABASE_URL is required")?;
    let pool: PgPool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await?;

    let provider_id: Uuid =
        sqlx::query_scalar("INSERT INTO providers (name) VALUES ($1) RETURNING id")
            .bind(&Args::parse().name)
            .fetch_one(&pool)
            .await?;

    let key = Args::parse().key;
    let prefix = key.chars().take(8).collect::<String>();
    let salt = SaltString::generate(&mut OsRng);
    let phc = Argon2::default()
        .hash_password(key.as_bytes(), &salt)
        .map_err(|e| anyhow::anyhow!("hash_password failed: {e}"))?
        .to_string();

    sqlx::query("INSERT INTO provider_keys (provider_id, prefix, hash) VALUES ($1,$2,$3)")
        .bind(provider_id)
        .bind(prefix)
        .bind(phc.as_bytes())
        .execute(&pool)
        .await?;

    println!("provider_id = {provider_id}");
    Ok(())
}

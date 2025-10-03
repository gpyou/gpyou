// crates/api-gateway/src/bin/verify_receipt.rs
// Verify a usage_receipts row by re-signing the stored body_sha256 with its HMAC key.
//
// Usage:
//   DATABASE_URL=postgres://... cargo run -p api-gateway --bin verify_receipt --id <uuid-v7>
use std::env;

use anyhow::{bail, Context, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use clap::Parser;
use ring::hmac;
use sqlx::{postgres::PgPoolOptions, PgPool};
use sqlx::{postgres::PgRow, Row};
use uuid::Uuid;

#[tokio::main]
async fn main() -> Result<()> {
    #[derive(Parser, Debug)]
    #[command(version, about = "Verify HMAC signature for a usage_receipts row")]
    struct Args {
        /// Receipt UUID (v7)
        #[arg(long, alias = "receipt-id")]
        id: Uuid,
    }

    let args = Args::parse();
    let args_id = args.id;

    // Ensure .env is loaded so DATABASE_URL from the repo root is available
    // when running this helper binary directly via `cargo run`.
    dotenvy::dotenv().ok();

    let db_url = env::var("DATABASE_URL").context("DATABASE_URL is required")?;
    let pool: PgPool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await?;

    // Pull everything needed to verify signature. Column names follow migration.
    let row: PgRow = sqlx::query(
        r#"
        SELECT
          u.id, u.body_sha256, u.sig_kid, u.sig_mac_b64,
          k.key_b64
        FROM usage_receipts u
        JOIN hmac_keys k ON k.kid = u.sig_kid
        WHERE u.id = $1
        "#,
    )
    .bind(args_id)
    .fetch_one(&pool)
    .await?;

    let body_sha256: Vec<u8> = row.try_get("body_sha256")?;
    let sig_kid: String = row.try_get("sig_kid")?;
    let mac_b64: String = row.try_get("sig_mac_b64")?;
    let key_b64: String = row.try_get("key_b64")?;

    let mac_stored = URL_SAFE_NO_PAD
        .decode(mac_b64.as_bytes())
        .context("bad base64 in sig_mac_b64")?;
    let key_raw = URL_SAFE_NO_PAD
        .decode(key_b64.as_bytes())
        .context("bad base64 in key_b64")?;

    let key = hmac::Key::new(hmac::HMAC_SHA256, &key_raw);
    let tag = hmac::sign(&key, &body_sha256);

    if tag.as_ref() == mac_stored.as_slice() {
        println!("OK: receipt {} verified with kid {}", args_id, sig_kid);
        Ok(())
    } else {
        bail!(
            "FAIL: HMAC mismatch for receipt {} (kid {})",
            args_id,
            sig_kid
        )
    }
}

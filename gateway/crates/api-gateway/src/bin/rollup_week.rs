// crates/api-gateway/src/bin/rollup_week.rs
// Compute weekly_project_summaries and weekly_roots for a given ISO week start (UTC Monday).
// Usage:
//   DATABASE_URL=... cargo run -p api-gateway --bin rollup_week -- --week-start 2025-08-25
use anyhow::{Context, Result};
use clap::Parser;
use sha2::{Digest, Sha256};
use sqlx::{postgres::PgPoolOptions, PgPool, Row};
use uuid::Uuid;

#[derive(Parser, Debug)]
#[command(version, about = "Compute weekly rollups and Merkle root")]
struct Args {
    /// Week start date (UTC Monday), e.g. 2025-08-25
    #[arg(long)]
    week_start: String,
}

#[tokio::main]
async fn main() -> Result<()> {
    let args = Args::parse();
    dotenvy::dotenv().ok();

    let db_url = std::env::var("DATABASE_URL").context("DATABASE_URL is required")?;
    let pool: PgPool = PgPoolOptions::new().max_connections(5).connect(&db_url).await?;

    let week_start = chrono::NaiveDate::parse_from_str(&args.week_start, "%Y-%m-%d")
        .context("invalid --week-start (YYYY-MM-DD)")?;
    let week_end = week_start + chrono::Duration::days(7);

    // Aggregate by project for the week (WU and USD are nullable in v1; coalesce)
    let rows = sqlx::query(
        r#"
        SELECT project_id,
               COALESCE(SUM(wu), 0)::text AS wu_sum,
               COALESCE(SUM(price_usd), 0)::text AS price_usd_sum
        FROM usage_receipts
        WHERE started_at >= $1::timestamptz
          AND started_at <  $2::timestamptz
        GROUP BY project_id
        ORDER BY project_id
        "#,
    )
    .bind(week_start.and_hms_opt(0, 0, 0).ok_or_else(|| anyhow::anyhow!("invalid week_start datetime"))?)
    .bind(week_end.and_hms_opt(0, 0, 0).ok_or_else(|| anyhow::anyhow!("invalid week_end datetime"))?)
    .fetch_all(&pool)
    .await?;

    // Upsert per-project weekly summaries
    for r in &rows {
        let project_id: Uuid = r.get("project_id");
        let wu_sum: String = r.get("wu_sum");
        let price_usd_sum: String = r.get("price_usd_sum");

        sqlx::query(
            r#"
            INSERT INTO weekly_project_summaries (week_start, project_id, wu_sum, price_usd_sum)
            VALUES ($1, $2, $3::numeric, $4::numeric)
            ON CONFLICT (week_start, project_id)
            DO UPDATE SET wu_sum = EXCLUDED.wu_sum, price_usd_sum = EXCLUDED.price_usd_sum
            "#,
        )
        .bind(week_start)
        .bind(project_id)
        .bind(wu_sum)
        .bind(price_usd_sum)
        .execute(&pool)
        .await?;
    }

    // Build Merkle root from leaves = sha256(project_id || wu_sum || price_usd_sum)
    let mut leaves: Vec<Vec<u8>> = Vec::new();
    for r in &rows {
        let project_id: Uuid = r.get("project_id");
        let wu_sum: String = r.get("wu_sum");
        let price_usd_sum: String = r.get("price_usd_sum");

        let mut h = Sha256::new();
        h.update(project_id.as_bytes());
        h.update(b"|");
        h.update(wu_sum.as_bytes());
        h.update(b"|");
        h.update(price_usd_sum.as_bytes());
        leaves.push(h.finalize().to_vec());
    }

    if leaves.is_empty() {
        // Still write an empty root for the week
        sqlx::query(
            r#"INSERT INTO weekly_roots (week_start, merkle_root)
               VALUES ($1, decode('','hex'))
               ON CONFLICT (week_start) DO UPDATE SET merkle_root = EXCLUDED.merkle_root"#,
        )
        .bind(week_start)
        .execute(&pool)
        .await?;
        println!("weekly_roots: empty root written for {}", week_start);
        return Ok(());
    }

    // Pairwise hash up the tree
    while leaves.len() > 1 {
        let mut next = Vec::with_capacity((leaves.len() + 1) / 2);
        for chunk in leaves.chunks(2) {
            let node = if chunk.len() == 2 {
                let mut h = Sha256::new();
                h.update(&chunk[0]);
                h.update(&chunk[1]);
                h.finalize().to_vec()
            } else {
                // odd → carry up
                chunk[0].clone()
            };
            next.push(node);
        }
        leaves = next;
    }
    let root = &leaves[0];

    sqlx::query(
        r#"INSERT INTO weekly_roots (week_start, merkle_root)
           VALUES ($1, $2)
           ON CONFLICT (week_start) DO UPDATE SET merkle_root = EXCLUDED.merkle_root"#,
    )
    .bind(week_start)
    .bind(root.as_slice())
    .execute(&pool)
    .await?;

    println!("weekly_roots: root={} for {}", hex::encode(root), week_start);
    Ok(())
}


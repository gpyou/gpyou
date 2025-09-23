// crates/api-gateway/src/bin/rollup_week.rs
// Compute weekly_project_summaries and weekly_roots for a given ISO week start (UTC Monday).
// Usage:
//   DATABASE_URL=... cargo run -p api-gateway --bin rollup_week -- --week-start 2025-08-25
use anyhow::{ensure, Context, Result};
use api_gateway::crypto::eip712;
use clap::Parser;
use ethers_core::types::{Address, U256};
use sha2::{Digest, Sha256};
use sqlx::{postgres::PgPoolOptions, PgPool, Row};
use uuid::Uuid;

fn build_message_from_parts(
    receipt_id: Uuid,
    project_id: Uuid,
    provider_addr: Option<[u8; 20]>,
    model_id: &str,
    usage_total_tokens: u64,
    started_at: u64,
    finished_at: u64,
    body_hash: [u8; 32],
    kid: u16,
) -> eip712::GPYReceiptFields<'static> {
    let receipt_id_bytes = eip712::uuid_to_bytes32(&receipt_id);
    let project_id_bytes = eip712::uuid_to_bytes32_from_project(&project_id);
    let provider = provider_addr.unwrap_or_else(eip712::zero_address);
    let model_hash_bytes = eip712::model_hash(model_id);
    let usage = U256::from(usage_total_tokens);
    let epoch = (finished_at / 604_800) as u32;
    eip712::GPYReceiptFields {
        receipt_id: receipt_id_bytes,
        project_id: project_id_bytes,
        provider,
        model_hash: model_hash_bytes,
        usage,
        started_at,
        finished_at,
        body_hash,
        epoch,
        kid,
        _phantom: core::marker::PhantomData,
    }
}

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
    let pool: PgPool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await?;

    let week_start = chrono::NaiveDate::parse_from_str(&args.week_start, "%Y-%m-%d")
        .context("invalid --week-start (YYYY-MM-DD)")?;
    let week_end = week_start + chrono::Duration::days(7);

    // Aggregate by project for the week (WU and USD are nullable in v1; coalesce)
    // Load signer registry for KID->address
    #[derive(serde::Deserialize)]
    struct Registry {
        version: u32,
        signers: Vec<RegSigner>,
    }
    #[derive(serde::Deserialize)]
    struct RegSigner {
        kid: u16,
        address: String,
        status: String,
    }
    let registry_url = std::env::var("SIGNER_REGISTRY_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:8080/.well-known/gpy-signers.json".to_string());
    let reg: Registry = reqwest::get(&registry_url).await?.json().await?;
    ensure!(
        reg.version == 1,
        "unsupported signer registry schema version {}",
        reg.version
    );
    let mut reg_map: std::collections::HashMap<u16, Address> = Default::default();
    for s in reg.signers.into_iter().filter(|s| s.status == "active") {
        if let Ok(addr) = s.address.parse::<ethers_core::types::Address>() {
            reg_map.insert(s.kid, addr);
        }
    }

    // Scan receipts for the week and verify EIP-712 where present
    let receipts = sqlx::query(
        r#"
        SELECT id, project_id, model_id, started_at, ended_at, prompt_tokens, output_tokens,
               wu::text, price_usd::text, eip712_kid, eip712_sig, body_keccak256
        FROM usage_receipts
        WHERE started_at >= $1::timestamptz
          AND started_at <  $2::timestamptz
        ORDER BY project_id
        "#,
    )
    .bind(
        week_start
            .and_hms_opt(0, 0, 0)
            .ok_or_else(|| anyhow::anyhow!("invalid week_start datetime"))?,
    )
    .bind(
        week_end
            .and_hms_opt(0, 0, 0)
            .ok_or_else(|| anyhow::anyhow!("invalid week_end datetime"))?,
    )
    .fetch_all(&pool)
    .await?;

    // Aggregate sums, rejecting invalid signatures
    let mut per_project: std::collections::BTreeMap<Uuid, (f64, f64)> = Default::default(); // (wu_sum, price_usd_sum)
    let mut invalid: Vec<(Uuid, String)> = Vec::new();
    for r in receipts {
        let id: Uuid = r.get("id");
        let project_id: Uuid = r.get("project_id");
        let model_id: String = r.get("model_id");
        let started_at: chrono::DateTime<chrono::Utc> = r.get("started_at");
        let ended_at: chrono::DateTime<chrono::Utc> = r.get("ended_at");
        let prompt_tokens: i32 = r.get("prompt_tokens");
        let output_tokens: i32 = r.get("output_tokens");
        let wu: Option<String> = r.try_get("wu").ok();
        let price_usd: Option<String> = r.try_get("price_usd").ok();
        let kid: Option<i16> = r.try_get("eip712_kid").ok();
        let sig: Option<Vec<u8>> = r.try_get("eip712_sig").ok();
        let body_keccak: Option<Vec<u8>> = r.try_get("body_keccak256").ok();

        let mut valid = true;
        if let (Some(kid), Some(sig), Some(bkh)) = (kid, sig.clone(), body_keccak.clone()) {
            // Build digest
            let mut bh = [0u8; 32];
            if bkh.len() == 32 {
                bh.copy_from_slice(&bkh);
            } else {
                valid = false;
            }
            if valid {
                let msg = build_message_from_parts(
                    id,
                    project_id,
                    None,
                    &model_id,
                    (prompt_tokens as i64 + output_tokens as i64).max(0) as u64,
                    started_at.timestamp() as u64,
                    ended_at.timestamp() as u64,
                    bh,
                    kid as u16,
                );
                let digest = eip712::eip712_digest(&msg)?;

                // Parse signature
                if sig.len() != 65 {
                    valid = false;
                } else {
                    let mut r32 = [0u8; 32];
                    let mut s32 = [0u8; 32];
                    r32.copy_from_slice(&sig[0..32]);
                    s32.copy_from_slice(&sig[32..64]);
                    let v = sig[64] as u64;
                    let r_u = U256::from_big_endian(&r32);
                    let s_u = U256::from_big_endian(&s32);
                    let signature = ethers_core::types::Signature { r: r_u, s: s_u, v };
                    match signature.recover(digest) {
                        Ok(addr) => {
                            let expected = reg_map.get(&(kid as u16));
                            if expected != Some(&addr) {
                                valid = false;
                            }
                        }
                        Err(_) => valid = false,
                    }
                }
            }
        }

        if !valid {
            invalid.push((id, format!("bad eip712 signature for receipt {}", id)));
            continue;
        }

        let entry = per_project.entry(project_id).or_insert((0.0, 0.0));
        let wu_v: f64 = wu
            .as_deref()
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        let usd_v: f64 = price_usd
            .as_deref()
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        entry.0 += wu_v;
        entry.1 += usd_v;
    }

    if !invalid.is_empty() {
        eprintln!(
            "{} invalid receipts detected; excluding from rollup:",
            invalid.len()
        );
        for (id, why) in &invalid {
            eprintln!("- {}: {}", id, why);
        }
    }

    // Upsert per-project weekly summaries
    for (project_id, (wu_sum, price_usd_sum)) in &per_project {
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
        .bind(format!("{}", wu_sum))
        .bind(format!("{}", price_usd_sum))
        .execute(&pool)
        .await?;
    }

    // Build Merkle root from leaves = sha256(project_id || wu_sum || price_usd_sum)
    let mut leaves: Vec<Vec<u8>> = Vec::new();
    for (project_id, (wu_sum, price_usd_sum)) in &per_project {
        let mut h = Sha256::new();
        h.update(project_id.as_bytes());
        h.update(b"|");
        h.update(format!("{}", wu_sum).as_bytes());
        h.update(b"|");
        h.update(format!("{}", price_usd_sum).as_bytes());
        leaves.push(h.finalize().to_vec());
    }

    if leaves.is_empty() {
        // Nothing to roll up; clear any existing entry so the on-chain submitter doesn't attempt a zero root.
        sqlx::query(r#"DELETE FROM weekly_roots WHERE week_start = $1"#)
            .bind(week_start)
            .execute(&pool)
            .await?;
        println!(
            "weekly_roots: no leaves for {}; cleared stored root (on-chain submission skipped)",
            week_start
        );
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

    println!(
        "weekly_roots: root={} for {}",
        hex::encode(root),
        week_start
    );
    Ok(())
}

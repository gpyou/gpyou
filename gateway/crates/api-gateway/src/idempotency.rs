// crates/api-gateway/src/idempotency.rs
use anyhow::Result;
use sha2::{Digest, Sha256};
use sqlx::Row;
use uuid::Uuid;

use crate::db::Db;

/// Compute canonical request dedup hash: method|path|project_id|canonical_json
pub fn compute_dedup_sha(method: &str, path: &str, project_id: Uuid, json_bytes: &[u8]) -> Vec<u8> {
    let mut hasher = Sha256::new();
    hasher.update(method.as_bytes());
    hasher.update(b"|");
    hasher.update(path.as_bytes());
    hasher.update(b"|");
    hasher.update(project_id.as_bytes());
    hasher.update(b"|");
    hasher.update(json_bytes);
    hasher.finalize().to_vec()
}

pub async fn get(
    db: &Db,
    project_id: Uuid,
    idem_key: &str,
    dedup_sha: &[u8],
) -> Result<Option<serde_json::Value>> {
    // Fast path: by (project_id, idem_key)
    if let Some(row) = sqlx::query(
        "SELECT response_json FROM idempotency_keys WHERE project_id=$1 AND idem_key=$2",
    )
    .bind(project_id)
    .bind(idem_key)
    .fetch_optional(db)
    .await?
    {
        let v: serde_json::Value = row.get("response_json");
        return Ok(Some(v));
    }
    // Secondary lookup: some clients re-send the same body with a different key
    if let Some(row) = sqlx::query(
        "SELECT response_json FROM idempotency_keys WHERE project_id=$1 AND dedup_sha=$2",
    )
    .bind(project_id)
    .bind(dedup_sha)
    .fetch_optional(db)
    .await?
    {
        let v: serde_json::Value = row.get("response_json");
        return Ok(Some(v));
    }
    Ok(None)
}

/// Store or upsert both PK(project,idempotency) and unique(dedup_sha)
pub async fn put(
    db: &Db,
    project_id: Uuid,
    idem_key: &str,
    dedup_sha: &[u8],
    response_json: &serde_json::Value,
) -> Result<()> {
    sqlx::query(
        r#"
        INSERT INTO idempotency_keys (project_id, idem_key, dedup_sha, response_json)
        VALUES ($1,$2,$3,$4)
        ON CONFLICT (project_id, idem_key)
        DO UPDATE SET dedup_sha = EXCLUDED.dedup_sha, response_json = EXCLUDED.response_json
        "#,
    )
    .bind(project_id)
    .bind(idem_key)
    .bind(dedup_sha)
    .bind(response_json)
    .execute(db)
    .await?;
    Ok(())
}

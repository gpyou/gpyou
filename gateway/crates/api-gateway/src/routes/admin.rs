// crates/api-gateway/src/routes/admin.rs
use argon2::{Argon2, PasswordHasher};
use axum::{extract::State, Json};
use password_hash::{
    rand_core::{OsRng, RngCore},
    SaltString,
};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use tracing::error;
use uuid::Uuid;

use super::AppState;
use crate::{
    auth::{Admin, ApiAuth},
    errors::ApiError,
};

#[derive(Serialize)]
pub struct ApiKeyMeta {
    pub id: Uuid,
    pub prefix: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub last_used_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(Serialize)]
pub struct CreatedKey {
    pub id: Uuid,
    pub prefix: String,
    /// The full secret; returned only once on creation
    pub secret: String,
}

#[derive(Deserialize)]
pub struct PricingUpdate {
    pub model: String,
    pub usd_per_1k_prompt: f64,
    pub usd_per_1k_output: f64,
    pub wu_per_1k_prompt: f64,
    pub wu_per_1k_output: f64,
    pub effective_from: Option<chrono::DateTime<chrono::Utc>>,
}

pub async fn list_api_keys(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(p): ApiAuth,
) -> Result<Json<Vec<ApiKeyMeta>>, ApiError> {
    let rows = sqlx::query(
        r#"SELECT id, prefix, created_at, last_used_at
           FROM api_keys
           WHERE project_id = $1
           ORDER BY created_at DESC"#,
    )
    .bind(p.project_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let out = rows
        .into_iter()
        .map(|r| ApiKeyMeta {
            id: r.get("id"),
            prefix: r.get("prefix"),
            created_at: r.get("created_at"),
            last_used_at: r.get("last_used_at"),
        })
        .collect();

    Ok(Json(out))
}

pub async fn create_api_key(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(p): ApiAuth,
) -> Result<Json<CreatedKey>, ApiError> {
    // sk_live_ + 32 bytes base64url (26–43 chars), we’ll just hex-ish for simplicity
    let mut raw = [0u8; 24];
    OsRng.fill_bytes(&mut raw);
    let secret = format!("sk_live_{}", hex::encode(raw));
    let prefix = secret.chars().take(8).collect::<String>();

    let salt = SaltString::generate(&mut OsRng);
    let phc = Argon2::default()
        .hash_password(secret.as_bytes(), &salt)
        .map_err(|e| ApiError::Anyhow(anyhow::anyhow!("argon2: {:?}", e)))?
        .to_string();

    let id: Uuid = sqlx::query_scalar(
        r#"INSERT INTO api_keys (project_id, prefix, hash, scopes)
           VALUES ($1, $2, $3, ARRAY['api'])
           RETURNING id"#,
    )
    .bind(p.project_id)
    .bind(&prefix)
    .bind(phc.as_bytes()) // BYTEA
    .fetch_one(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(CreatedKey { id, prefix, secret }))
}

pub async fn upsert_pricing_model(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(_): ApiAuth,
    Json(payload): Json<PricingUpdate>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let model = payload.model.to_lowercase();
    let effective_from = payload.effective_from.unwrap_or_else(chrono::Utc::now);

    sqlx::query(
        r#"INSERT INTO pricing_models
            (model, usd_per_1k_prompt, usd_per_1k_output, wu_per_1k_prompt, wu_per_1k_output, effective_from)
            VALUES ($1,$2,$3,$4,$5,$6)
            ON CONFLICT (model, effective_from) DO UPDATE SET
              usd_per_1k_prompt = EXCLUDED.usd_per_1k_prompt,
              usd_per_1k_output = EXCLUDED.usd_per_1k_output,
              wu_per_1k_prompt = EXCLUDED.wu_per_1k_prompt,
              wu_per_1k_output = EXCLUDED.wu_per_1k_output"#,
    )
    .bind(&model)
    .bind(payload.usd_per_1k_prompt)
    .bind(payload.usd_per_1k_output)
    .bind(payload.wu_per_1k_prompt)
    .bind(payload.wu_per_1k_output)
    .bind(effective_from)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let cache_key = format!("pricing_model:{}", model);
    if let Ok(mut conn) = state.redis.get().await {
        let _: Result<(), _> = conn.del(cache_key).await;
    }

    Ok(Json(serde_json::json!({"status": "ok"})))
}

// -------- LLM Jobs Admin --------

#[derive(Serialize)]
pub struct AdminJobRow {
    pub id: Uuid,
    pub project_id: Uuid,
    pub api_key_id: Option<Uuid>,
    pub model: String,
    pub region: Option<String>,
    pub status: String,
    pub priority: i16,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub scheduled_at: Option<chrono::DateTime<chrono::Utc>>,
    pub dequeued_at: Option<chrono::DateTime<chrono::Utc>>,
    pub started_at: Option<chrono::DateTime<chrono::Utc>>,
    pub completed_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(Deserialize, Default)]
pub struct Q {
    status: Option<String>,
    model: Option<String>,
    region: Option<String>,
    since: Option<chrono::DateTime<chrono::Utc>>,
}

pub async fn admin_list_llm_jobs(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(p): ApiAuth,
    axum::extract::Query(q): axum::extract::Query<Q>,
) -> Result<Json<Vec<AdminJobRow>>, ApiError> {
    // Optional filters via query string; latest 200 rows

    let mut base = String::from(
        "SELECT id, project_id, api_key_id, model, region, status::text AS status, priority, created_at, scheduled_at, dequeued_at, started_at, COALESCE(completed_at, ended_at) AS completed_at FROM llm_jobs WHERE project_id=$1",
    );
    enum Arg {
        Text(String),
        Timestamp(chrono::DateTime<chrono::Utc>),
    }

    let mut args: Vec<Arg> = vec![];
    let mut bind_count = 1usize;
    if let Some(ref s) = q.status {
        bind_count += 1;
        base.push_str(&format!(" AND status::text = ${}", bind_count));
        args.push(Arg::Text(s.clone()));
    }
    if let Some(ref m) = q.model {
        bind_count += 1;
        base.push_str(&format!(" AND model = ${}", bind_count));
        args.push(Arg::Text(m.clone()));
    }
    if let Some(ref r) = q.region {
        bind_count += 1;
        base.push_str(&format!(" AND region = ${}", bind_count));
        args.push(Arg::Text(r.clone()));
    }
    if let Some(since) = q.since {
        bind_count += 1;
        base.push_str(&format!(" AND created_at >= ${}", bind_count));
        args.push(Arg::Timestamp(since));
    }
    base.push_str(" ORDER BY created_at DESC LIMIT 200");

    let mut qx = sqlx::query(&base).bind(p.project_id);
    for arg in args {
        qx = match arg {
            Arg::Text(val) => qx.bind(val),
            Arg::Timestamp(val) => qx.bind(val),
        };
    }

    let rows = qx
        .fetch_all(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let out = rows
        .into_iter()
        .map(|r| AdminJobRow {
            id: r.get("id"),
            project_id: r.get("project_id"),
            api_key_id: r.try_get("api_key_id").ok().flatten(),
            model: r.get("model"),
            region: r.try_get("region").ok().flatten(),
            status: r.get("status"),
            priority: r.get("priority"),
            created_at: r.get("created_at"),
            scheduled_at: r.try_get("scheduled_at").ok().flatten(),
            dequeued_at: r.try_get("dequeued_at").ok().flatten(),
            started_at: r.try_get("started_at").ok().flatten(),
            completed_at: r.try_get("completed_at").ok().flatten(),
        })
        .collect();
    Ok(Json(out))
}

#[derive(Serialize)]
pub struct AdminJobDetail {
    pub job: serde_json::Value,
    pub leases: Vec<serde_json::Value>,
}

pub async fn admin_get_llm_job(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(p): ApiAuth,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
) -> Result<Json<AdminJobDetail>, ApiError> {
    let job =
        sqlx::query("SELECT to_jsonb(j) AS job FROM llm_jobs j WHERE j.id=$1 AND j.project_id=$2")
            .bind(id)
            .bind(p.project_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?
            .and_then(|r| r.try_get::<serde_json::Value, _>("job").ok())
            .ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("not found")))?;
    let leases_rows = sqlx::query(
        "SELECT to_jsonb(l) AS lease FROM llm_leases l WHERE l.job_id=$1 ORDER BY leased_at",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let leases = leases_rows
        .into_iter()
        .filter_map(|r| r.try_get::<serde_json::Value, _>("lease").ok())
        .collect();
    Ok(Json(AdminJobDetail { job, leases }))
}

pub async fn admin_cancel_llm_job(
    State(state): State<AppState>,
    _admin: Admin,
    ApiAuth(p): ApiAuth,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
) -> Result<Json<serde_json::Value>, ApiError> {
    // Soft cancel job and mark active leases canceled
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    // Verify belongs to project
    let row = sqlx::query("SELECT 1 FROM llm_jobs WHERE id=$1 AND project_id=$2")
        .bind(id)
        .bind(p.project_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if row.is_none() {
        return Err(ApiError::Anyhow(anyhow::anyhow!("not found")));
    }
    let lease_rows = sqlx::query(
        "SELECT id, provider_id FROM llm_leases WHERE job_id=$1 AND status IN ('ASSIGNED','RUNNING')",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let mut lease_targets: Vec<(Uuid, Option<Uuid>)> = Vec::new();
    for row in lease_rows {
        let lease_id: Uuid = row.get("id");
        let provider_id: Option<Uuid> = row.get("provider_id");
        lease_targets.push((lease_id, provider_id));
    }
    sqlx::query(
        "UPDATE llm_jobs SET status='CANCELED', completed_at=now(), updated_at=now() WHERE id=$1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    sqlx::query("UPDATE llm_leases SET status='CANCELED', ended_at=now() WHERE job_id=$1 AND status IN ('ASSIGNED','RUNNING')")
        .bind(id).execute(&mut *tx).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    for (lease_id, provider_id_opt) in lease_targets {
        if let Some(provider_id) = provider_id_opt {
            let payload = serde_json::json!({
                "type": "lease_cancel",
                "job_id": id.to_string(),
                "lease_id": lease_id.to_string(),
                "reason": "admin_cancel",
            });
            if !state.ws.send_text(&provider_id, &payload.to_string()).await {
                error!(%lease_id, %provider_id, "admin lease cancel push had no subscribers");
            }
            if !state.cfg.scheduler_base_urls.is_empty() {
                let body = serde_json::json!({
                    "lease_id": lease_id.to_string(),
                    "provider_id": provider_id.to_string(),
                    "ok": false,
                    "latency_ms": 0,
                    "prompt_tokens": 0,
                    "output_tokens": 0,
                });
                for base in &state.cfg.scheduler_base_urls {
                    let url = format!("{}/v1/jobs/release", base.trim_end_matches('/'));
                    let _ = state.http.post(&url).json(&body).send().await;
                }
            }
        }
    }
    Ok(Json(serde_json::json!({"status":"ok"})))
}

// -------- Emissions Admin --------

#[derive(Serialize, Deserialize, Clone)]
pub struct EmissionsConfigDto {
    pub prov_pool_gpy: Option<f64>,
    pub prov_halflife_weeks: Option<f64>,
    pub prov_genesis_epoch: Option<i64>,
    pub prov_h0: Option<f64>,
    pub prov_heart_halflife_weeks: Option<f64>,
    pub prov_beta: Option<f64>,
    pub prov_theta: Option<f64>,
    pub prov_vram_baseline_gb: Option<f64>,
    pub source: String,
}

async fn load_emissions_config(db: &crate::db::Db) -> EmissionsConfigDto {
    let row = sqlx::query(
        r#"SELECT prov_pool_gpy::float8, prov_halflife_weeks, prov_genesis_epoch,
                   prov_h0, prov_heart_halflife_weeks, prov_beta, prov_theta, prov_vram_baseline_gb
            FROM emissions_config WHERE singleton = true"#,
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten();

    let mut cfg = if let Some(r) = row {
        EmissionsConfigDto {
            prov_pool_gpy: r.try_get::<f64, _>(0).ok(),
            prov_halflife_weeks: r.try_get::<f64, _>(1).ok(),
            prov_genesis_epoch: r.try_get::<i64, _>(2).ok(),
            prov_h0: r.try_get::<f64, _>(3).ok(),
            prov_heart_halflife_weeks: r.try_get::<f64, _>(4).ok(),
            prov_beta: r.try_get::<f64, _>(5).ok(),
            prov_theta: r.try_get::<f64, _>(6).ok(),
            prov_vram_baseline_gb: r.try_get::<f64, _>(7).ok(),
            source: "db".into(),
        }
    } else {
        EmissionsConfigDto {
            prov_pool_gpy: std::env::var("PROV_POOL_GPY")
                .ok()
                .and_then(|v| v.parse::<f64>().ok()),
            prov_halflife_weeks: std::env::var("PROV_HALFLIFE_WEEKS")
                .ok()
                .and_then(|v| v.parse::<f64>().ok()),
            prov_genesis_epoch: std::env::var("PROV_GENESIS_EPOCH")
                .ok()
                .and_then(|v| v.parse::<i64>().ok()),
            prov_h0: std::env::var("PROV_H0")
                .ok()
                .and_then(|v| v.parse::<f64>().ok()),
            prov_heart_halflife_weeks: std::env::var("PROV_HEART_HALFLIFE_WEEKS")
                .ok()
                .and_then(|v| v.parse::<f64>().ok()),
            prov_beta: std::env::var("PROV_BETA")
                .ok()
                .and_then(|v| v.parse::<f64>().ok()),
            prov_theta: std::env::var("PROV_THETA")
                .ok()
                .and_then(|v| v.parse::<f64>().ok()),
            prov_vram_baseline_gb: std::env::var("PROV_VRAM_BASELINE_GB")
                .ok()
                .and_then(|v| v.parse::<f64>().ok()),
            source: "env".into(),
        }
    };

    if cfg.prov_theta.is_none() {
        cfg.prov_theta = std::env::var("PROV_THETA")
            .ok()
            .and_then(|v| v.parse::<f64>().ok());
    }

    cfg
}

pub async fn get_emissions_config(
    State(state): State<AppState>,
    _admin: Admin,
) -> Result<Json<EmissionsConfigDto>, ApiError> {
    let cfg = load_emissions_config(&state.db).await;
    Ok(Json(cfg))
}

#[derive(Deserialize)]
pub struct EmissionsUpdateDto {
    pub prov_pool_gpy: Option<f64>,
    pub prov_halflife_weeks: Option<f64>,
    pub prov_genesis_epoch: Option<i64>,
    pub prov_h0: Option<f64>,
    pub prov_heart_halflife_weeks: Option<f64>,
    pub prov_beta: Option<f64>,
    pub prov_theta: Option<f64>,
    pub prov_vram_baseline_gb: Option<f64>,
}

pub async fn update_emissions_config(
    State(state): State<AppState>,
    _admin: Admin,
    Json(upd): Json<EmissionsUpdateDto>,
) -> Result<Json<serde_json::Value>, ApiError> {
    // Upsert singleton row; set only provided fields, keep others
    // Simplify by inserting a row and then updating each field via COALESCE-like logic
    sqlx::query(
        "INSERT INTO emissions_config (singleton) VALUES (true) ON CONFLICT (singleton) DO NOTHING",
    )
    .execute(&state.db)
    .await
    .ok();

    let _ = sqlx::query(
        r#"UPDATE emissions_config SET
              prov_pool_gpy = COALESCE($1, prov_pool_gpy),
              prov_halflife_weeks = COALESCE($2, prov_halflife_weeks),
              prov_genesis_epoch = COALESCE($3, prov_genesis_epoch),
              prov_h0 = COALESCE($4, prov_h0),
              prov_heart_halflife_weeks = COALESCE($5, prov_heart_halflife_weeks),
              prov_beta = COALESCE($6, prov_beta),
              prov_theta = COALESCE($7, prov_theta),
              prov_vram_baseline_gb = COALESCE($8, prov_vram_baseline_gb),
              updated_at = now()
          WHERE singleton = true"#,
    )
    .bind(upd.prov_pool_gpy)
    .bind(upd.prov_halflife_weeks)
    .bind(upd.prov_genesis_epoch)
    .bind(upd.prov_h0)
    .bind(upd.prov_heart_halflife_weeks)
    .bind(upd.prov_beta)
    .bind(upd.prov_theta)
    .bind(upd.prov_vram_baseline_gb)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    Ok(Json(serde_json::json!({"status": "ok"})))
}

#[derive(Serialize)]
pub struct EmissionsEpochSummary {
    pub epoch: u64,
    pub start: i64,
    pub end: i64,
    pub utilization: f64,
    pub h_share: f64,
    pub w_share: f64,
    pub e_prov: f64,
    pub e_work: f64,
    pub e_hb: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root_hex: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rebate_effective_gpy_per_usd: Option<f64>,
}

// helpers already defined above

pub async fn get_emissions_recent(
    State(state): State<AppState>,
    _admin: Admin,
    axum::extract::Query(params): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Result<Json<Vec<EmissionsEpochSummary>>, ApiError> {
    let cfg = load_emissions_config(&state.db).await;
    let now = chrono::Utc::now().timestamp();
    let current = weekly_epoch(now);
    let count: u64 = params
        .get("count")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(8);

    // Resolve params: fall back to defaults when None
    let p_pool = cfg.prov_pool_gpy.unwrap_or(500_000_000.0);
    let hl_p = cfg.prov_halflife_weeks.unwrap_or(156.0);
    let h0 = cfg.prov_h0.unwrap_or(0.40);
    let hl_h = cfg.prov_heart_halflife_weeks.unwrap_or(26.0);
    let beta = cfg.prov_beta.unwrap_or(2.0);
    let theta = cfg.prov_theta.unwrap_or(0.5);
    let _v_baseline = cfg.prov_vram_baseline_gb.unwrap_or(24.0);
    let genesis = cfg.prov_genesis_epoch.unwrap_or(0).max(0) as u64;
    let d_p = (2f64).ln() / hl_p.max(1.0);
    let d_h = (2f64).ln() / hl_h.max(1.0);

    let mut out: Vec<EmissionsEpochSummary> = Vec::new();
    for i in 0..count {
        let ep = current.saturating_sub(i);
        let (s, e) = epoch_bounds(ep);
        let t_weeks = (ep.saturating_sub(genesis)) as f64;
        let e_prov = p_pool * (1.0 - (-d_p).exp()) * (-(d_p * t_weeks)).exp();

        // Utilization (global) for this window
        let billable_minutes: f64 = sqlx::query_scalar(
            r#"SELECT COALESCE(SUM(GREATEST(EXTRACT(EPOCH FROM (LEAST(COALESCE(l.ended_at,$2), $2) - GREATEST(l.leased_at, $1))) / 60.0, 0)), 0)
               FROM llm_leases l
               WHERE l.leased_at < $2 AND (l.ended_at IS NULL OR l.ended_at > $1) AND l.is_winner = true"#,
        )
        .bind(chrono::DateTime::<chrono::Utc>::from_timestamp(s, 0).ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("bad s")))?)
        .bind(chrono::DateTime::<chrono::Utc>::from_timestamp(e, 0).ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("bad e")))?)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0.0);
        let online_minutes: f64 = sqlx::query_scalar(
            r#"SELECT COALESCE(SUM(1.0),0.0) FROM provider_heartbeats WHERE ts >= $1 AND ts < $2"#,
        )
        .bind(
            chrono::DateTime::<chrono::Utc>::from_timestamp(s, 0)
                .ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("bad s")))?,
        )
        .bind(
            chrono::DateTime::<chrono::Utc>::from_timestamp(e, 0)
                .ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("bad e")))?,
        )
        .fetch_one(&state.db)
        .await
        .unwrap_or(0.0);
        let u = if online_minutes > 0.0 {
            (billable_minutes / online_minutes).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let h_share = (h0 * (-(d_h * t_weeks)).exp() * (1.0 - u).powf(beta)).clamp(0.0, 1.0);
        let w_share = (1.0 - h_share).clamp(0.0, 1.0);
        let e_work = e_prov * w_share;
        let e_hb = e_prov * h_share;
        // optional root from weekly_roots (by date) and rebate effective rate from summaries
        let root_hex: Option<String> = sqlx::query_scalar(
            "SELECT encode(merkle_root, 'hex') FROM weekly_roots WHERE week_start = to_timestamp($1)::date",
        )
        .bind(s)
        .fetch_optional(&state.db)
        .await
        .unwrap_or(None)
        .map(|h: String| format!("0x{}", h));
        let rebate_eff: Option<f64> = sqlx::query_scalar(
            "SELECT r_effective_gpy_per_usd::float8 FROM rebate_epoch_summaries WHERE epoch=$1",
        )
        .bind(ep as i64)
        .fetch_optional(&state.db)
        .await
        .unwrap_or(None);
        out.push(EmissionsEpochSummary {
            epoch: ep,
            start: s,
            end: e,
            utilization: u,
            h_share,
            w_share,
            e_prov,
            e_work,
            e_hb,
            root_hex,
            rebate_effective_gpy_per_usd: rebate_eff,
        });
    }
    Ok(Json(out))
}

// -------- Weekly runner (manual trigger) --------

#[derive(Deserialize)]
pub struct RunReq {
    pub epoch: Option<u64>,
    #[serde(default)]
    pub publish: Option<bool>,
    #[serde(default)]
    pub with_proofs: Option<bool>,
}

#[derive(Serialize)]
pub struct RunResp {
    pub epoch: u64,
    pub root: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manifest_uri: Option<String>,
    pub already_processed: bool,
}

fn weekly_epoch(unix: i64) -> u64 {
    (unix.max(0) as u64) / 604_800
}
fn epoch_bounds(epoch: u64) -> (i64, i64) {
    let s = (epoch * 604_800) as i64;
    (s, s + 604_800)
}

pub async fn run_weekly(
    State(state): State<AppState>,
    _admin: Admin,
    Json(req): Json<RunReq>,
) -> Result<Json<RunResp>, ApiError> {
    // Determine epoch: last completed if not provided
    let epoch = req
        .epoch
        .unwrap_or_else(|| weekly_epoch(chrono::Utc::now().timestamp()).saturating_sub(1));
    let (s, _e) = epoch_bounds(epoch);
    // Idempotency: if weekly_roots has this week_start, skip
    let exists: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM weekly_roots WHERE week_start = to_timestamp($1)::date")
            .bind(s)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
    if exists.is_some() {
        return Ok(Json(RunResp {
            epoch,
            root: String::new(),
            manifest_uri: None,
            already_processed: true,
        }));
    }

    // Build args for aggregator run
    let storage = state
        .cfg
        .epoch_storage()
        .ok_or_else(|| ApiError::BadRequest("epoch storage not configured".into()))?;
    let mut args = epoch_aggregator::Args {
        epoch: Some(epoch),
        epoch_week: None,
        start: None,
        end: None,
        rho: None,
        payout_share: None,
        out: "gateway/crates/epoch-aggregator/artifacts".to_string(),
        with_proofs: req.with_proofs.unwrap_or(true),
        quarantine: false,
        signer_registry: None,
        no_db: false,
        publish: req.publish.unwrap_or(true),
        submit: false,
        publish_s3_bucket: Some(storage.bucket.clone()),
        publish_s3_region: storage
            .region
            .clone()
            .or_else(|| state.cfg.s3_region.clone()),
        publish_s3_base_url: state.cfg.s3_epoch_cdn_base_url.clone(),
        publish_s3_prefix: Some(storage.prefix.clone()),
        publish_remote_prefix: None,
        rpc_url: None,
        chain_id: None,
        merkle_payouts: None,
        submitter_key: None,
    };
    // Run
    let result = epoch_aggregator::run_epoch(&args)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let build = result.build;
    let root_hex = build.root_hex.clone();
    // Insert into weekly_roots (date + root)
    let root_bytes = build.root.to_vec();
    sqlx::query("INSERT INTO weekly_roots (week_start, merkle_root) VALUES (to_timestamp($1)::date, $2) ON CONFLICT (week_start) DO NOTHING")
        .bind(s)
        .bind(root_bytes)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let manifest_uri = result.publish.as_ref().map(|p| p.manifest_uri.clone());
    Ok(Json(RunResp {
        epoch,
        root: root_hex,
        manifest_uri,
        already_processed: false,
    }))
}

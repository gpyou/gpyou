// crates/api-gateway/src/routes/providers.rs
use axum::extract::ws::{WebSocket, WebSocketUpgrade};
use axum::response::IntoResponse;
use axum::{
    extract::{Path, State},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::io;
use std::path::{Component, Path as FsPath, PathBuf};
use tokio::process::Command as TokioCommand;
use tracing::{error, info};
use uuid::Uuid;

use super::AppState;
use crate::errors::ApiError;
use crate::provider_auth::ProviderAuth;
use crate::ws::run_provider_ws;

fn clamp_i64_to_i32(v: i64) -> i32 {
    if v <= 0 {
        0
    } else if v >= i64::from(i32::MAX) {
        i32::MAX
    } else {
        v as i32
    }
}

#[cfg(test)]
mod tests {
    use super::{clamp_i64_to_i32, resolve_model_install_target};
    use crate::errors::ApiError;
    use tempfile::tempdir;

    #[test]
    fn clamp_handles_lower_boundaries() {
        assert_eq!(clamp_i64_to_i32(-5), 0);
        assert_eq!(clamp_i64_to_i32(0), 0);
        assert_eq!(clamp_i64_to_i32(12), 12);
    }

    #[test]
    fn clamp_caps_at_i32_max() {
        let above_max = i64::from(i32::MAX) + 500;
        assert_eq!(clamp_i64_to_i32(above_max), i32::MAX);
    }

    #[test]
    fn resolve_rejects_parent_components() {
        let tmp = tempdir().unwrap();
        let base = tmp.path().join("llm");
        std::fs::create_dir_all(&base).unwrap();

        let err = resolve_model_install_target(base.to_str().unwrap(), "../escape").unwrap_err();
        assert!(matches!(err, ApiError::BadRequest(_)));
    }

    #[test]
    fn resolve_accepts_relative_paths() {
        let tmp = tempdir().unwrap();
        let base = tmp.path().join("llm");
        std::fs::create_dir_all(&base).unwrap();

        let target = resolve_model_install_target(base.to_str().unwrap(), "models/foo").unwrap();
        let expected_base = std::fs::canonicalize(&base).unwrap();
        assert_eq!(target, expected_base.join("models/foo"));
    }

    #[cfg(unix)]
    #[test]
    fn resolve_rejects_symlink_escape() {
        use std::os::unix::fs::symlink;

        let tmp = tempdir().unwrap();
        let base = tmp.path().join("llm");
        std::fs::create_dir_all(&base).unwrap();

        let outside = tmp.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();

        let link = base.join("link");
        symlink(&outside, &link).unwrap();

        let err = resolve_model_install_target(base.to_str().unwrap(), "link/new").unwrap_err();
        assert!(matches!(err, ApiError::BadRequest(_)));
    }
}

/// ——— Heartbeat payload & response ———
#[derive(Deserialize)]
pub struct Heartbeat {
    pub name: Option<String>,
    pub version: Option<String>,
    pub comfy_base_url: Option<String>,
    pub capacity: Capacity,
    #[serde(default)]
    pub gpus: Vec<GPUBrief>,
    // Back-compat: accept legacy single `gpu` field
    pub gpu: Option<GPUBrief>,
    pub supports: Supports,
    pub min_multiplier: Option<f64>,
}

#[derive(Deserialize, Serialize, Clone)]
pub struct GPUBrief {
    pub name: Option<String>,
    pub vram_gb: Option<i32>,
    pub perf_norm: Option<f32>,
}

#[derive(Deserialize)]
pub struct Capacity {
    pub max_parallel: i32,
    pub in_use: i32,
}

#[derive(Deserialize, Serialize)]
pub struct Supports {
    pub kinds: Vec<String>, // "image.generate" | "image.upscale" | "video.generate"
    pub models: Vec<String>, // freeform tags, e.g. "sdxl", "flux", "svd", etc.
}

#[derive(Serialize)]
pub struct Assignment {
    pub lease_id: Uuid,
    pub job_id: Uuid,
    pub spec: serde_json::Value, // StudioJobSpec JSON
}

#[derive(Serialize)]
pub struct HeartbeatResp {
    pub assigned: Vec<Assignment>,
}

pub async fn heartbeat(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Json(hb): Json<Heartbeat>,
) -> Result<Json<HeartbeatResp>, ApiError> {
    // Pre-compute perf and VRAM from incoming payload (by reference) before we move fields into SQL JSON below
    let (perf_norm_avg_hb, vram_gb_sum_hb) = {
        let mut count = 0i32;
        let mut perf_sum = 0.0f64;
        let mut vram_sum = 0i32;
        if !hb.gpus.is_empty() {
            for g in hb.gpus.iter() {
                if let Some(p) = g.perf_norm {
                    perf_sum += p as f64;
                    count += 1;
                }
                if let Some(v) = g.vram_gb {
                    vram_sum += v;
                }
            }
        } else if let Some(ref g) = hb.gpu {
            if let Some(p) = g.perf_norm {
                perf_sum += p as f64;
                count += 1;
            }
            if let Some(v) = g.vram_gb {
                vram_sum += v;
            }
        }
        let avg = if count > 0 {
            perf_sum / (count as f64)
        } else {
            1.0
        };
        (avg, vram_sum.max(0))
    };
    // upsert providers row
    sqlx::query(
        r#"
        INSERT INTO providers (id, name, comfy_base_url, capabilities, gpus, last_seen_at, max_parallel, in_use, min_multiplier)
        VALUES ($1, $2, $3, $4, $5, now(), $6, $7, $8)
        ON CONFLICT (id)
        DO UPDATE SET
          name = COALESCE($2, providers.name),
          comfy_base_url = COALESCE($3, providers.comfy_base_url),
          capabilities = $4,
          gpus = $5,
          last_seen_at = now(),
          max_parallel = $6,
          in_use = $7,
          min_multiplier = COALESCE($8, providers.min_multiplier)
        "#,
    )
    .bind(p.provider_id)
    .bind(hb.name.as_deref())
    .bind(hb.comfy_base_url.as_deref())
    .bind(serde_json::json!({"version": hb.version, "supports": hb.supports}))
    .bind({
        let gpus: Vec<GPUBrief> = if !hb.gpus.is_empty() {
            hb.gpus
        } else if let Some(g) = hb.gpu {
            vec![g]
        } else {
            vec![]
        };
        serde_json::json!(gpus)
    })
    .bind(hb.capacity.max_parallel.max(0))
    .bind(hb.capacity.in_use.max(0))
    .bind(hb.min_multiplier)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Log a heartbeat sample for emissions (best-effort)
    let _ = sqlx::query(
        "INSERT INTO provider_heartbeats (provider_id, ts, online, readiness_ok, perf_norm, vram_gb) VALUES ($1, now(), true, true, $2, $3)",
    )
    .bind(p.provider_id)
    .bind(perf_norm_avg_hb)
    .bind(vram_gb_sum_hb)
    .execute(&state.db)
    .await;

    let mut assigned: Vec<Assignment> = Vec::new();

    // how many can we take now?
    let available = (hb.capacity.max_parallel - hb.capacity.in_use).max(0);
    if available == 0 {
        return Ok(Json(HeartbeatResp { assigned }));
    }

    // Match models by substring against spec->>'model'
    let models = hb
        .supports
        .models
        .into_iter()
        .map(|s| s.to_lowercase())
        .collect::<Vec<_>>();
    let kinds = hb.supports.kinds;

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    for _ in 0..available {
        // Atomically pick one PENDING job matching any of the provider kinds/models
        let row = sqlx::query(
            r#"
            SELECT j.id, j.spec
            FROM studio_jobs j
            WHERE j.status = 'PENDING'
              AND (j.kind = ANY($1))
              AND (LOWER(j.spec->>'model')) = ANY($2)
            ORDER BY j.created_at
            FOR UPDATE SKIP LOCKED
            LIMIT 1
            "#,
        )
        .bind(&kinds[..])
        .bind(&models[..])
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        let Some(job_row) = row else {
            break;
        };

        let job_id: Uuid = job_row.get("id");
        let spec: serde_json::Value = job_row.get("spec");
        let lease_id = Uuid::now_v7();

        // Create lease + advance status
        // Perform INSERT and UPDATE as separate statements; Postgres prepared statements
        // cannot include multiple commands at once.
        sqlx::query(
            r#"INSERT INTO studio_leases (id, job_id, provider_id, status, leased_at, lease_expires_at)
               VALUES ($1, $2, $3, 'ASSIGNED', now(), now() + interval '10 minutes')"#,
        )
        .bind(lease_id)
        .bind(job_id)
        .bind(p.provider_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        sqlx::query(
            r#"UPDATE studio_jobs SET status='ASSIGNED', started_at = COALESCE(started_at, now()) WHERE id=$1"#,
        )
        .bind(job_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

        assigned.push(Assignment {
            lease_id,
            job_id,
            spec,
        });

        // Fan out status change to SSE listeners
        crate::studio::events::publish_status(job_id, "ASSIGNED");
    }
    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(HeartbeatResp { assigned }))
}

/// Provider-authenticated WebSocket for instant notifications.
pub async fn ws_upgrade(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket: WebSocket| async move {
        run_provider_ws(state.ws.clone(), state.clone(), p.provider_id, socket).await;
    })
}

// ===== Provider settings: LOCAL_LLM_DIR
#[derive(Serialize)]
pub struct ProviderSettingsResp {
    pub local_llm_dir: Option<String>,
}

#[derive(Deserialize)]
pub struct ProviderSettingsSet {
    pub local_llm_dir: String,
}

pub async fn get_settings(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
) -> Result<Json<ProviderSettingsResp>, ApiError> {
    let row = sqlx::query("SELECT local_llm_dir FROM providers WHERE id=$1")
        .bind(p.provider_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let local_llm_dir: Option<String> = row.try_get("local_llm_dir").ok();
    Ok(Json(ProviderSettingsResp { local_llm_dir }))
}

pub async fn set_settings(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Json(req): Json<ProviderSettingsSet>,
) -> Result<Json<ProviderSettingsResp>, ApiError> {
    let dir = req.local_llm_dir.trim();
    if dir.is_empty() {
        return Err(ApiError::BadRequest("local_llm_dir is required".into()));
    }
    // Basic safety: require absolute path
    if !FsPath::new(dir).is_absolute() {
        return Err(ApiError::BadRequest(
            "local_llm_dir must be absolute".into(),
        ));
    }
    sqlx::query("UPDATE providers SET local_llm_dir=$2, updated_at=now() WHERE id=$1")
        .bind(p.provider_id)
        .bind(dir)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(ProviderSettingsResp {
        local_llm_dir: Some(dir.to_string()),
    }))
}

// ===== Storage info (free/total) for a base path
#[derive(Serialize)]
pub struct StorageInfo {
    pub base: String,
    pub mount: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

pub async fn storage_info(
    State(_state): State<AppState>,
    ProviderAuth(_p): ProviderAuth,
    axum::extract::Query(q): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Result<Json<StorageInfo>, ApiError> {
    let Some(base) = q.get("base").map(|s| s.to_string()) else {
        return Err(ApiError::BadRequest("missing base".into()));
    };
    let (mount, total, free) = disk_for_path(&base)
        .ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("failed to determine disk for path")))?;
    Ok(Json(StorageInfo {
        base,
        mount,
        total_bytes: total,
        free_bytes: free,
    }))
}

fn disk_for_path(path: &str) -> Option<(String, u64, u64)> {
    use sysinfo::Disks;
    let p = FsPath::new(path);
    let abs = std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
    let disks = Disks::new_with_refreshed_list();
    let mut best: Option<(PathBuf, u64, u64)> = None; // (mount_point, total, available)
    for d in disks.list() {
        let mp = d.mount_point();
        if abs.starts_with(mp) {
            let total = d.total_space();
            let avail = d.available_space();
            match &best {
                Some((b_mp, _, _)) if mp.as_os_str().len() <= b_mp.as_os_str().len() => {}
                _ => best = Some((mp.to_path_buf(), total, avail)),
            }
        }
    }
    best.map(|(mp, total, avail)| (mp.to_string_lossy().to_string(), total, avail))
}

// ===== Model install via Hugging Face CLI
#[derive(Deserialize)]
pub struct ModelInstallReq {
    pub repo_id: String,
    pub task: Option<String>, // "generate" | "embed"
    pub revision: Option<String>,
    pub format: Option<String>, // "hf" | "gguf"
    pub target_dir: String,
}

#[derive(Serialize)]
pub struct ModelInstallResp {
    pub ok: bool,
    pub repo_id: String,
    pub target_dir: String,
    pub bytes: u64,
}

pub async fn models_install(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Json(req): Json<ModelInstallReq>,
) -> Result<Json<ModelInstallResp>, ApiError> {
    // Load provider's configured base dir
    let row = sqlx::query("SELECT local_llm_dir FROM providers WHERE id=$1")
        .bind(p.provider_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let base_dir: Option<String> = row.try_get("local_llm_dir").ok();
    let base_dir = base_dir.ok_or_else(|| {
        ApiError::BadRequest("LOCAL_LLM_DIR not set; configure provider settings".into())
    })?;

    let canon_target = resolve_model_install_target(&base_dir, &req.target_dir)?;

    // Ensure parent exists (after validation)
    tokio::fs::create_dir_all(&canon_target)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Disk check: require at least 1 GiB free
    let (_mount, _total, free) = disk_for_path(&canon_target.to_string_lossy())
        .ok_or_else(|| ApiError::Anyhow(anyhow::anyhow!("disk not found for target")))?;
    let min_free: u64 = 1_000_000_000; // 1 GB
    if free < min_free {
        return Err(ApiError::BadRequest(
            "insufficient free disk space (need >= 1GB)".into(),
        ));
    }

    // Run huggingface-cli download
    let mut cmd = TokioCommand::new("huggingface-cli");
    cmd.arg("download")
        .arg(&req.repo_id)
        .arg("--local-dir")
        .arg(&canon_target)
        .arg("--local-dir-use-symlinks")
        .arg("False");
    if let Some(rev) = &req.revision {
        if !rev.trim().is_empty() {
            cmd.arg("--revision").arg(rev);
        }
    }

    let output = cmd.output().await.map_err(|e| ApiError::Anyhow(e.into()))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(ApiError::Anyhow(anyhow::anyhow!(format!(
            "huggingface-cli failed: {}",
            stderr
        ))));
    }

    // Compute directory size
    let bytes = dir_size(&canon_target).await.unwrap_or(0);

    // Write install metadata file for discovery
    let meta_path = canon_target.join(".gpy-model.json");
    let meta_json = serde_json::json!({
        "repo_id": req.repo_id,
        "task": req.task,
        "revision": req.revision,
        "format": req.format,
        "target_dir": canon_target.to_string_lossy(),
        "bytes": bytes,
        "installed_at": chrono::Utc::now().to_rfc3339(),
    });
    if let Err(e) = tokio::fs::write(
        &meta_path,
        serde_json::to_vec_pretty(&meta_json).unwrap_or_default(),
    )
    .await
    {
        tracing::warn!(error=?e, path=?meta_path, "failed to write model metadata file");
    }

    // TODO: For task=embed, orchestrate local embeddings server (vLLM/TEI) and advertise in heartbeat

    Ok(Json(ModelInstallResp {
        ok: true,
        repo_id: req.repo_id,
        target_dir: canon_target.to_string_lossy().to_string(),
        bytes,
    }))
}

fn resolve_model_install_target(base_dir: &str, target_dir: &str) -> Result<PathBuf, ApiError> {
    let canon_base = std::fs::canonicalize(base_dir)
        .map_err(|e| ApiError::BadRequest(format!("LOCAL_LLM_DIR not accessible: {e}")))?;

    let requested = FsPath::new(target_dir);
    if requested
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err(ApiError::BadRequest(
            "target_dir must not contain parent directory components".into(),
        ));
    }

    let rel_path = if requested.is_absolute() {
        if let Ok(stripped) = requested.strip_prefix(&canon_base) {
            stripped.to_path_buf()
        } else {
            let base_path = FsPath::new(base_dir);
            requested
                .strip_prefix(base_path)
                .map_err(|_| ApiError::BadRequest("target_dir must be under LOCAL_LLM_DIR".into()))?
                .to_path_buf()
        }
    } else {
        requested.to_path_buf()
    };

    let mut cleaned = PathBuf::new();
    for comp in rel_path.components() {
        match comp {
            Component::CurDir => {}
            Component::Normal(part) => cleaned.push(part),
            Component::ParentDir => {
                return Err(ApiError::BadRequest(
                    "target_dir must not contain parent directory components".into(),
                ));
            }
            Component::RootDir | Component::Prefix(_) => {
                return Err(ApiError::BadRequest(
                    "target_dir must be relative to LOCAL_LLM_DIR".into(),
                ));
            }
        }
    }

    let dest = canon_base.join(&cleaned);
    let canon_target = canonicalize_within_base(&canon_base, &dest)?;

    if !canon_target.starts_with(&canon_base) {
        return Err(ApiError::BadRequest(
            "target_dir must be under LOCAL_LLM_DIR".into(),
        ));
    }

    Ok(canon_target)
}

fn canonicalize_within_base(base: &FsPath, dest: &FsPath) -> Result<PathBuf, ApiError> {
    match std::fs::canonicalize(dest) {
        Ok(path) => Ok(path),
        Err(err) if err.kind() == io::ErrorKind::NotFound => {
            let mut missing = Vec::new();
            let mut current = dest;

            while !current.exists() {
                let parent = current.parent().ok_or_else(|| {
                    ApiError::BadRequest("target_dir must be under LOCAL_LLM_DIR".into())
                })?;
                let name = current.file_name().ok_or_else(|| {
                    ApiError::BadRequest("target_dir must be under LOCAL_LLM_DIR".into())
                })?;
                missing.push(name.to_os_string());
                current = parent;
            }

            let canon_existing =
                std::fs::canonicalize(current).map_err(|e| ApiError::Anyhow(e.into()))?;
            if !canon_existing.starts_with(base) {
                return Err(ApiError::BadRequest(
                    "target_dir must be under LOCAL_LLM_DIR".into(),
                ));
            }

            let mut rebuilt = canon_existing;
            for component in missing.into_iter().rev() {
                rebuilt.push(component);
            }
            if !rebuilt.starts_with(base) {
                return Err(ApiError::BadRequest(
                    "target_dir must be under LOCAL_LLM_DIR".into(),
                ));
            }

            Ok(rebuilt)
        }
        Err(err) => Err(ApiError::Anyhow(err.into())),
    }
}

async fn dir_size(path: &FsPath) -> Option<u64> {
    let mut total: u64 = 0;
    let mut dirs = vec![path.to_path_buf()];
    while let Some(d) = dirs.pop() {
        let mut rd = match tokio::fs::read_dir(&d).await {
            Ok(r) => r,
            Err(_) => continue,
        };
        while let Ok(Some(ent)) = rd.next_entry().await {
            let p = ent.path();
            match ent.file_type().await {
                Ok(ft) => {
                    if ft.is_dir() {
                        dirs.push(p);
                    } else if ft.is_file() {
                        if let Ok(meta) = ent.metadata().await {
                            total = total.saturating_add(meta.len());
                        }
                    }
                }
                Err(_) => continue,
            }
        }
    }
    Some(total)
}

// ===== List installed models under LOCAL_LLM_DIR
#[derive(Serialize)]
pub struct InstalledModelMeta {
    pub repo_id: Option<String>,
    pub task: Option<String>,
    pub revision: Option<String>,
    pub format: Option<String>,
    pub installed_at: Option<String>,
}

#[derive(Serialize)]
pub struct InstalledModelItem {
    pub name: String,
    pub path: String,
    pub bytes: u64,
    pub meta: Option<InstalledModelMeta>,
}

pub async fn models_list(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
) -> Result<Json<Vec<InstalledModelItem>>, ApiError> {
    // Load provider base dir
    let row = sqlx::query("SELECT local_llm_dir FROM providers WHERE id=$1")
        .bind(p.provider_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let base_dir: Option<String> = row.try_get("local_llm_dir").ok();
    let base_dir = base_dir.ok_or_else(|| {
        ApiError::BadRequest("LOCAL_LLM_DIR not set; configure provider settings".into())
    })?;

    let base = FsPath::new(&base_dir);
    let mut items: Vec<InstalledModelItem> = Vec::new();
    let mut rd = match tokio::fs::read_dir(base).await {
        Ok(r) => r,
        Err(e) => return Err(ApiError::Anyhow(e.into())),
    };
    while let Ok(Some(ent)) = rd.next_entry().await {
        let pth = ent.path();
        let Ok(ft) = ent.file_type().await else {
            continue;
        };
        if !ft.is_dir() {
            continue;
        }
        // Best-effort metadata
        let meta_file = pth.join(".gpy-model.json");
        let meta: Option<InstalledModelMeta> = match tokio::fs::read(&meta_file).await {
            Ok(buf) => match serde_json::from_slice::<serde_json::Value>(&buf) {
                Ok(v) => Some(InstalledModelMeta {
                    repo_id: v
                        .get("repo_id")
                        .and_then(|x| x.as_str())
                        .map(|s| s.to_string()),
                    task: v
                        .get("task")
                        .and_then(|x| x.as_str())
                        .map(|s| s.to_string()),
                    revision: v
                        .get("revision")
                        .and_then(|x| x.as_str())
                        .map(|s| s.to_string()),
                    format: v
                        .get("format")
                        .and_then(|x| x.as_str())
                        .map(|s| s.to_string()),
                    installed_at: v
                        .get("installed_at")
                        .and_then(|x| x.as_str())
                        .map(|s| s.to_string()),
                }),
                Err(_) => None,
            },
            Err(_) => None,
        };
        let bytes = dir_size(&pth).await.unwrap_or(0);
        let name = pth
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        items.push(InstalledModelItem {
            name,
            path: pth.to_string_lossy().to_string(),
            bytes,
            meta,
        });
    }
    // Sort by name for stable output
    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(Json(items))
}

// ===== Launch local vLLM with a selected model (DEV only)
#[derive(Deserialize)]
pub struct VllmLaunchReq {
    /// Absolute filesystem path to the installed model directory on the host
    pub model_path: Option<String>,
    /// Optional listen base (default http://127.0.0.1:8000/v1)
    pub base_url: Option<String>,
}

#[derive(Serialize)]
pub struct VllmLaunchResp {
    pub ok: bool,
    pub applied: bool,
    pub command: String,
    pub base_url: String,
}

/// Best-effort: for local development only, attempt to (re)create the vLLM service using docker compose,
/// pointing it at the requested model directory. Requires docker to be available on the host where the
/// Gateway process is running and docker-compose.simnet.yml present. In production builds or when not
/// allowed, this responds with the command the user should run manually.
pub async fn vllm_launch(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Json(req): Json<VllmLaunchReq>,
) -> Result<Json<VllmLaunchResp>, ApiError> {
    // Only permit in dev/debug environments
    let allow_dev = cfg!(debug_assertions)
        || std::env::var("ENV")
            .map(|v| v != "production")
            .unwrap_or(false);
    if !allow_dev {
        return Err(ApiError::BadRequest(
            "vLLM launch is only available in development".into(),
        ));
    }

    // Load provider base dir
    let row = sqlx::query("SELECT local_llm_dir FROM providers WHERE id=$1")
        .bind(p.provider_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let base_dir: Option<String> = row.try_get("local_llm_dir").ok();
    let base_dir = base_dir.ok_or_else(|| {
        ApiError::BadRequest("LOCAL_LLM_DIR not set; configure provider settings".into())
    })?;

    // Resolve requested path
    let model_path = req
        .model_path
        .ok_or_else(|| ApiError::BadRequest("model_path is required".into()))?;
    let target = FsPath::new(&model_path);
    if !target.is_absolute() {
        return Err(ApiError::BadRequest("model_path must be absolute".into()));
    }
    let canon_base =
        std::fs::canonicalize(&base_dir).unwrap_or_else(|_| FsPath::new(&base_dir).to_path_buf());
    let canon_tgt = std::fs::canonicalize(&model_path).unwrap_or_else(|_| target.to_path_buf());
    if !canon_tgt.starts_with(&canon_base) {
        return Err(ApiError::BadRequest(
            "model_path must be under LOCAL_LLM_DIR".into(),
        ));
    }
    if !canon_tgt.is_dir() {
        return Err(ApiError::BadRequest(
            "model_path must be a directory".into(),
        ));
    }

    // Compute in-container path (bind mounted as /models in simnet compose)
    let rel = canon_tgt
        .strip_prefix(&canon_base)
        .unwrap_or(&canon_tgt)
        .to_string_lossy()
        .trim_start_matches('/')
        .to_string();
    let vllm_model_path_in_container = format!("/models/{}", rel);

    // Choose compose file: prefer docker-compose.simnet.yml in CWD, fallback to docker-compose.yml
    let compose_file = if std::path::Path::new("docker-compose.simnet.yml").exists() {
        "docker-compose.simnet.yml"
    } else if std::path::Path::new("docker-compose.yml").exists() {
        "docker-compose.yml"
    } else {
        // Can't run automatically; return the command the user should run
        let command = format!(
            "LOCAL_LLM_DIR='{}' VLLM_MODEL_PATH='{}' docker compose -f docker-compose.simnet.yml up -d vllm",
            canon_base.to_string_lossy(),
            vllm_model_path_in_container
        );
        let base_url = req
            .base_url
            .unwrap_or_else(|| "http://127.0.0.1:8000/v1".to_string());
        return Ok(Json(VllmLaunchResp {
            ok: true,
            applied: false,
            command,
            base_url,
        }));
    };

    // Try docker compose plugin first; fallback to docker-compose binary
    let envs = [
        ("LOCAL_LLM_DIR", canon_base.to_string_lossy().to_string()),
        ("VLLM_MODEL_PATH", vllm_model_path_in_container.clone()),
    ];

    // docker compose -f <file> up -d vllm
    let mut cmd = TokioCommand::new("docker");
    cmd.arg("compose")
        .arg("-f")
        .arg(compose_file)
        .arg("up")
        .arg("-d")
        .arg("vllm");
    cmd.envs(envs.iter().cloned());
    let applied = match cmd.output().await {
        Ok(out) if out.status.success() => true,
        _ => {
            let mut cmd2 = TokioCommand::new("docker-compose");
            cmd2.arg("-f")
                .arg(compose_file)
                .arg("up")
                .arg("-d")
                .arg("vllm");
            cmd2.envs(envs.iter().cloned());
            let out2 = cmd2
                .output()
                .await
                .map_err(|e| ApiError::Anyhow(e.into()))?;
            out2.status.success()
        }
    };

    let base_url = req
        .base_url
        .unwrap_or_else(|| "http://127.0.0.1:8000/v1".to_string());
    let command = format!(
        "LOCAL_LLM_DIR='{}' VLLM_MODEL_PATH='{}' docker compose -f {} up -d vllm",
        canon_base.to_string_lossy(),
        vllm_model_path_in_container,
        compose_file
    );
    Ok(Json(VllmLaunchResp {
        ok: true,
        applied,
        command,
        base_url,
    }))
}

/// Optional progress pings (store last_progress & keepalive)
#[derive(Deserialize)]
pub struct ProgressPing {
    #[allow(dead_code)]
    pub stage: Option<String>,
    pub note: Option<String>,
}

pub async fn lease_progress(
    State(state): State<AppState>,
    ProviderAuth(_p): ProviderAuth,
    Path(lease_id): Path<Uuid>,
    Json(pg): Json<ProgressPing>,
) -> Result<String, ApiError> {
    // Update last_progress and opportunistically mark winner on first progress.
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Resolve context
    let row = sqlx::query("SELECT job_id, is_winner FROM studio_leases WHERE id=$1")
        .bind(lease_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("lease not found")));
    };
    let job_id: Uuid = r.get("job_id");
    let already_winner: bool = r.get("is_winner");

    // Always bump progress metadata
    sqlx::query(
        r#"
        UPDATE studio_leases
        SET last_progress = now(), progress_note = $2
        WHERE id = $1
        "#,
    )
    .bind(lease_id)
    .bind(pg.note.as_deref())
    .execute(&mut *tx)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if !already_winner {
        // Try to claim winner for this job on first progress.
        // Partial unique index on (job_id) WHERE is_winner=true ensures single winner.
        let res = sqlx::query("UPDATE studio_leases SET is_winner=true, winner_at=now(), status='RUNNING' WHERE id=$1 AND is_winner=false")
            .bind(lease_id)
            .execute(&mut *tx)
            .await;
        match res {
            Ok(done) if done.rows_affected() > 0 => {
                // We became the winner. Cancel other active leases and mark job RUNNING.
                let _ = sqlx::query(
                    "UPDATE studio_leases SET status='CANCELED', completed_at=now(), error_code=COALESCE(error_code,'lose_hedge') WHERE job_id=$1 AND id<>$2 AND status IN ('ASSIGNED','RUNNING')"
                )
                .bind(job_id)
                .bind(lease_id)
                .execute(&mut *tx)
                .await;
                let _ = sqlx::query(
                    "UPDATE studio_jobs SET status='RUNNING', started_at=COALESCE(started_at, now()) WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')"
                )
                .bind(job_id)
                .execute(&mut *tx)
                .await;
                // Fan out status change
                crate::studio::events::publish_status(job_id, "RUNNING");
            }
            Err(e) => {
                // Unique violation means some other lease already won. Ignore.
                if let Some(db_err) = e.as_database_error() {
                    let is_unique = db_err.code().map(|code| code == "23505").unwrap_or(false);
                    if !is_unique {
                        return Err(ApiError::Anyhow(e.into()));
                    }
                } else {
                    return Err(ApiError::Anyhow(e.into()));
                }
            }
            _ => {}
        }
    }

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;

    // Fan out SSE progress (best effort)
    crate::studio::events::publish_progress(
        job_id,
        None,
        pg.stage.as_deref(),
        pg.note.as_deref(),
        None,
    );
    Ok("ok".into())
}

/// Provider marks completion and (optionally) uploads assets later.
/// We finalize job + write a usage receipt now.
#[derive(Deserialize)]
pub struct CompleteReq {
    pub ok: bool,
    pub wu_final: Option<f64>,
    pub assets: Option<Vec<AssetIn>>,
    pub model: Option<String>, // allow provider to echo resolved model tag
}

#[derive(Deserialize)]
pub struct AssetIn {
    pub url: String,
    pub kind: Option<String>, // "image"|"video"|"thumb"|...
    pub bytes: Option<i64>,
}

pub async fn lease_complete(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Path(lease_id): Path<Uuid>,
    Json(done): Json<CompleteReq>,
) -> Result<String, ApiError> {
    // Resolve lease → job
    let row = sqlx::query(
        r#"
        SELECT l.job_id, j.project_id, j.api_key_id, j.model, j.wu_est, j.reservation_tx_id
        FROM studio_leases l
        JOIN studio_jobs j ON j.id = l.job_id
        WHERE l.id = $1 AND l.provider_id = $2
        "#,
    )
    .bind(lease_id)
    .bind(p.provider_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    let Some(r) = row else {
        return Err(ApiError::Anyhow(anyhow::anyhow!("lease not found")));
    };

    let job_id: Uuid = r.get("job_id");
    let project_id: Uuid = r.get("project_id");
    let api_key_id: Uuid = r.get("api_key_id");
    let model: String = done
        .model
        .or_else(|| r.try_get::<String, _>("model").ok())
        .unwrap_or_else(|| "studio".into());
    let wu_est: f64 = r.get::<Option<f64>, _>("wu_est").unwrap_or(6.0);
    let reservation_tx_id: Option<Uuid> = r.try_get("reservation_tx_id").ok();

    let wu_final = done.wu_final.unwrap_or(wu_est);

    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Determine if this lease is the winner. Non-winners should be canceled and not finalize the job/receipt.
    let is_winner: bool = {
        let row = sqlx::query("SELECT is_winner FROM studio_leases WHERE id=$1")
            .bind(lease_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        row.get("is_winner")
    };

    if !is_winner {
        // Mark loser lease ended/canceled and exit early.
        let _ = sqlx::query("UPDATE studio_leases SET status='CANCELED', completed_at=now(), error_code=COALESCE(error_code,'lose_hedge') WHERE id=$1")
            .bind(lease_id)
            .execute(&mut *tx)
            .await;
        tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;
        return Ok("ok".into());
    }

    // Winner path: update lease status and finalize job
    sqlx::query("UPDATE studio_leases SET status=$2, completed_at=now() WHERE id=$1")
        .bind(lease_id)
        .bind(if done.ok { "COMPLETED" } else { "FAILED" })
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    sqlx::query("UPDATE studio_jobs SET status=$2, ended_at=now(), completed_at=now(), wu_final=$3 WHERE id=$1")
        .bind(job_id)
        .bind(if done.ok { "COMPLETED" } else { "FAILED" })
        .bind(wu_final)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Persist assets (if provided)
    if let Some(list) = done.assets {
        for a in list {
            sqlx::query(
                r#"INSERT INTO studio_assets (job_id, provider_id, kind, url, bytes) VALUES ($1,$2,$3,$4,$5)"#,
            )
            .bind(job_id)
            .bind(p.provider_id)
            .bind(a.kind.as_deref().unwrap_or("unknown"))
            .bind(a.url)
            .bind(a.bytes.unwrap_or(0))
            .execute(&mut *tx)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
        }
    }

    // Moderation pass after outputs recorded
    let moderation =
        match crate::studio::moderation::moderate_outputs(&state.db, &state.cfg, job_id).await {
            Ok(rec) => Some(rec),
            Err(e) => {
                tracing::error!(error=?e, ?job_id, "moderation failed");
                None
            }
        };

    // On hard-fail: mark job FAILED and refund any reservation.
    if let Some(rec) = &moderation {
        if matches!(
            rec.decision,
            crate::studio::moderation::ModerationDecision::HardFail
        ) {
            let _ = sqlx::query("UPDATE studio_jobs SET status='FAILED', error=COALESCE(error,'blocked_by_moderation') WHERE id=$1")
                .bind(job_id)
                .execute(&mut *tx)
                .await;
            if let Some(res_tx) = reservation_tx_id {
                let _ = crate::billing::ledger::refund_reservation(&state.db, res_tx, job_id).await;
            }
        }
    }

    tx.commit().await.map_err(|e| ApiError::Anyhow(e.into()))?;

    // Ledger finalize/refund based on reservation
    if let Some(res_tx) = reservation_tx_id {
        let usd = wu_final * crate::pricing::usd_per_wu();
        let credits_final = crate::billing::usd_to_credits_ceil(usd, state.cfg.usd_per_credit);
        if done.ok {
            let _ =
                crate::billing::ledger::finalize_for_job(&state.db, res_tx, credits_final, job_id)
                    .await;
        } else {
            let _ = crate::billing::ledger::refund_reservation(&state.db, res_tx, job_id).await;
        }
    }

    // ——— Write usage receipt (same pipeline as chat/embeddings) ———
    let started_at = chrono::Utc::now();
    let ended_at = chrono::Utc::now();
    let latency_ms = 0i64;

    let body = crate::receipts::UsageReceiptBody {
        id: Uuid::now_v7(),
        project_id,
        api_key_id,
        model_id: &model,
        region: None,
        started_at,
        ended_at,
        latency_ms,
        prompt_tokens: 0,
        output_tokens: 0,
    };

    let request_sha = None::<Vec<u8>>;
    let response_sha = None::<Vec<u8>>;

    match crate::receipts::load_hmac_key(&state.db, &state.cfg.hmac_active_kid).await {
        Ok(hkey) => {
            let signed = crate::receipts::sign_receipt_body(&body, &hkey);
            let (input_bytes_i64, output_bytes_i64) =
                match crate::routes::studio::job_asset_bytes(&state.db, job_id).await {
                    Ok(bytes) => bytes,
                    Err(e) => {
                        error!(error=?e, ?job_id, "failed to load studio asset bytes");
                        (0, 0)
                    }
                };
            let input_bytes = clamp_i64_to_i32(input_bytes_i64);
            let output_bytes = clamp_i64_to_i32(output_bytes_i64);
            let extras = crate::receipts::ReceiptExtras {
                endpoint: "studio",
                request_id: job_id,
                input_bytes,
                output_bytes,
                status_code: if done.ok { 200 } else { 500 },
                request_sha256: request_sha,
                response_sha256: response_sha,
                studio_json: {
                    // Attach moderation decision if present
                    let row = sqlx::query("SELECT moderation FROM studio_jobs WHERE id=$1")
                        .bind(job_id)
                        .fetch_optional(&state.db)
                        .await
                        .ok()
                        .flatten();
                    row.and_then(|r| r.try_get::<serde_json::Value, _>("moderation").ok())
                },
                hedge_group: None,
            };
            let base_pricing = crate::pricing::for_model(&model);
            let bill = crate::receipts::BillingFields {
                price_usd: None,
                wu: Some(wu_final),
                multiplier: 1.0,
                price_usd_per_1k_prompt: base_pricing.usd_per_1k_prompt,
                price_usd_per_1k_output: base_pricing.usd_per_1k_output,
                price_usd_per_wu: crate::pricing::usd_per_wu(),
                quote_id: None,
            };

            if let Err(e) = crate::receipts::insert_signed_receipt_billed(
                &state.db, &signed, &body, &extras, &bill,
            )
            .await
            {
                error!(error=?e, "studio receipt insert failed");
            } else {
                let _ = crate::webhooks::enqueue_receipt(&state.db, body.id).await;
                info!(?job_id, ?wu_final, "studio receipt stored (provider)");
            }
        }
        Err(e) => error!(error=?e, "no active HMAC key for studio receipt"),
    }

    Ok("ok".into())
}

#[derive(Serialize)]
pub struct LeaseStatusResp {
    pub lease_id: Uuid,
    pub status: String,
    pub job_status: String,
}

/// Provider can poll lease/job status to react to cancel promptly.
pub async fn lease_get(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Path(lease_id): Path<Uuid>,
) -> Result<Json<LeaseStatusResp>, ApiError> {
    let row = sqlx::query(
        r#"
        SELECT l.status::text AS lease_status, j.status::text AS job_status
        FROM studio_leases l
        JOIN studio_jobs j ON j.id = l.job_id
        WHERE l.id=$1 AND l.provider_id=$2
        "#,
    )
    .bind(lease_id)
    .bind(p.provider_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Some(r) = row {
        let lease_status: String = r.get("lease_status");
        let job_status: String = r.get("job_status");
        Ok(Json(LeaseStatusResp {
            lease_id,
            status: lease_status,
            job_status,
        }))
    } else {
        Err(ApiError::Anyhow(anyhow::anyhow!("not found")))
    }
}

// —— LLM: provider ACK start — marks job RUNNING and flips/creates lease to RUNNING for this provider
pub async fn llm_job_start(
    State(state): State<AppState>,
    ProviderAuth(p): ProviderAuth,
    Path(job_id): Path<Uuid>,
) -> Result<String, ApiError> {
    // Best-effort: advance job to RUNNING
    let _ = sqlx::query(
        "UPDATE llm_jobs SET status='RUNNING', started_at=COALESCE(started_at, now()), updated_at=now() WHERE id=$1 AND status IN ('PENDING','ASSIGNED','RUNNING')",
    )
    .bind(job_id)
    .execute(&state.db)
    .await;

    // Flip existing lease for this provider or create one
    let lease_row = sqlx::query(
        "SELECT id FROM llm_leases WHERE job_id=$1 AND provider_id=$2 ORDER BY leased_at LIMIT 1",
    )
    .bind(job_id)
    .bind(p.provider_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    if let Some(r) = lease_row {
        let lease_id: Uuid = r.get("id");
        let _ = sqlx::query("UPDATE llm_leases SET status='RUNNING', acked_at=now() WHERE id=$1")
            .bind(lease_id)
            .execute(&state.db)
            .await;
    } else {
        // Create an on-the-fly lease and mark RUNNING
        let lease_id = Uuid::now_v7();
        let _ = sqlx::query("INSERT INTO llm_leases (id, job_id, provider_id, status, leased_at, acked_at) VALUES ($1,$2,$3,'RUNNING', now(), now())")
            .bind(lease_id)
            .bind(job_id)
            .bind(p.provider_id)
            .execute(&state.db)
            .await;
    }

    Ok("ok".into())
}

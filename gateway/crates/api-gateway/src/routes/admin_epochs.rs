use std::collections::BTreeMap;

use aggregator_core::Manifest;
use anyhow::{Error, Result as AnyResult};
use axum::{
    extract::{Path, State},
    Json,
};
use serde::Serialize;
use tracing::warn;

use super::AppState;
use crate::{
    auth::{Admin, ApiAuth},
    config::EpochStorageConfig,
    errors::ApiError,
    storage::s3,
};

#[derive(Serialize)]
pub struct FileArtifact {
    pub canonical: String,
    pub signed: String,
    pub bucket: String,
    pub key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes: Option<u64>,
}

#[derive(Serialize, Default)]
pub struct SummaryData {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub epoch_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merkle_root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub submitter: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signature: Option<String>,
    pub sha256: BTreeMap<String, String>,
}

#[derive(Serialize)]
pub struct ProofsDescriptor {
    pub canonical_base: String,
    pub manifest_base_uri: String,
    pub bucket: String,
    pub key_prefix: String,
}

#[derive(Serialize)]
pub struct EpochArtifactsResponse {
    pub epoch: u64,
    pub root: String,
    pub manifest: Manifest,
    pub summary: SummaryData,
    pub artifacts: BTreeMap<String, FileArtifact>,
    pub proofs: ProofsDescriptor,
}

type GetObjectError = aws_sdk_s3::operation::get_object::GetObjectError;
type GetObjectSdkError = aws_sdk_s3::error::SdkError<GetObjectError>;

fn canonical_or_s3(
    storage: &EpochStorageConfig,
    epoch: u64,
    bucket: &str,
    key: &str,
    name: &str,
) -> String {
    storage
        .canonical_for(epoch, name)
        .unwrap_or_else(|| format!("s3://{}/{}", bucket, key))
}

fn map_get_error(err: Error, label: &str) -> ApiError {
    match err.downcast::<GetObjectSdkError>() {
        Ok(sdk_err) => {
            let missing = sdk_err
                .as_service_error()
                .map(|service_err| service_err.is_no_such_key())
                .unwrap_or(false);
            if missing {
                ApiError::NotFound(format!("{} not found", label))
            } else {
                ApiError::Anyhow(Error::new(sdk_err))
            }
        }
        Err(other) => ApiError::Anyhow(other),
    }
}

fn parse_summary(bytes: &[u8]) -> AnyResult<SummaryData> {
    let value: serde_json::Value = serde_json::from_slice(bytes)?;
    let mut data = SummaryData::default();
    data.epoch_id = value
        .get("epochId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    data.merkle_root = value
        .get("merkleRoot")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    data.submitter = value
        .get("submitter")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    data.signature = value
        .get("signature")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    if let Some(obj) = value.get("sha256").and_then(|v| v.as_object()) {
        data.sha256 = obj
            .iter()
            .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
            .collect();
    }
    Ok(data)
}

pub async fn get_epoch(
    State(state): State<AppState>,
    Path(epoch): Path<u64>,
    _admin: Admin,
    ApiAuth(_): ApiAuth,
) -> Result<Json<EpochArtifactsResponse>, ApiError> {
    let storage = state
        .epoch_storage
        .clone()
        .ok_or_else(|| ApiError::BadRequest("epoch storage not configured".into()))?;

    let mut s3_cfg = state.cfg.clone();
    s3_cfg.s3_endpoint = storage.endpoint.clone();
    s3_cfg.s3_region = storage.region.clone();

    let bucket = storage.bucket.clone();
    let manifest_key = storage.object_key(epoch, "manifest.json");
    let summary_key = storage.object_key(epoch, "summary.json");
    let root_key = storage.object_key(epoch, "root.txt");
    let leaves_key = storage.object_key(epoch, "leaves.csv");

    let manifest_bytes = s3::get_object_bytes(&s3_cfg, &bucket, &manifest_key)
        .await
        .map_err(|e| map_get_error(e, "manifest.json"))?;
    let manifest_len = manifest_bytes.len() as u64;
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| ApiError::BadRequest(format!("invalid manifest.json: {e}")))?;

    let summary_bytes = s3::get_object_bytes(&s3_cfg, &bucket, &summary_key)
        .await
        .map_err(|e| map_get_error(e, "summary.json"))?;
    let summary_len = summary_bytes.len() as u64;
    let summary = parse_summary(&summary_bytes)
        .map_err(|e| ApiError::BadRequest(format!("invalid summary.json: {e}")))?;

    let root_bytes = s3::get_object_bytes(&s3_cfg, &bucket, &root_key)
        .await
        .map_err(|e| map_get_error(e, "root.txt"))?;
    let root_len = root_bytes.len() as u64;
    let root_txt = String::from_utf8(root_bytes.to_vec())
        .map_err(|e| ApiError::BadRequest(format!("invalid UTF-8 root.txt: {e}")))?;
    let root_trimmed = root_txt.trim().to_string();
    if !root_trimmed.is_empty() && root_trimmed != manifest.merkle_root {
        warn!(
            epoch,
            manifest_root = %manifest.merkle_root,
            root_txt = %root_trimmed,
            "root.txt mismatch with manifest.merkleRoot"
        );
    }

    let leaves_bytes = s3::get_object_bytes(&s3_cfg, &bucket, &leaves_key)
        .await
        .map_err(|e| map_get_error(e, "leaves.csv"))?;
    let leaves_len = leaves_bytes.len() as u64;
    drop(leaves_bytes);

    let manifest_signed = s3::presign_get(&s3_cfg, &bucket, &manifest_key)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let summary_signed = s3::presign_get(&s3_cfg, &bucket, &summary_key)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let root_signed = s3::presign_get(&s3_cfg, &bucket, &root_key)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let leaves_signed = s3::presign_get(&s3_cfg, &bucket, &leaves_key)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    let mut artifacts = BTreeMap::new();
    artifacts.insert(
        "manifest".to_string(),
        FileArtifact {
            canonical: canonical_or_s3(&storage, epoch, &bucket, &manifest_key, "manifest.json"),
            signed: manifest_signed.url.clone(),
            bucket: manifest_signed.bucket,
            key: manifest_signed.object_key,
            sha256: summary.sha256.get("manifest.json").cloned(),
            bytes: Some(manifest_len),
        },
    );
    artifacts.insert(
        "summary".to_string(),
        FileArtifact {
            canonical: canonical_or_s3(&storage, epoch, &bucket, &summary_key, "summary.json"),
            signed: summary_signed.url.clone(),
            bucket: summary_signed.bucket,
            key: summary_signed.object_key,
            sha256: summary.sha256.get("summary.json").cloned(),
            bytes: Some(summary_len),
        },
    );
    artifacts.insert(
        "root".to_string(),
        FileArtifact {
            canonical: canonical_or_s3(&storage, epoch, &bucket, &root_key, "root.txt"),
            signed: root_signed.url.clone(),
            bucket: root_signed.bucket,
            key: root_signed.object_key,
            sha256: summary.sha256.get("root.txt").cloned(),
            bytes: Some(root_len),
        },
    );
    artifacts.insert(
        "leaves".to_string(),
        FileArtifact {
            canonical: canonical_or_s3(&storage, epoch, &bucket, &leaves_key, "leaves.csv"),
            signed: leaves_signed.url.clone(),
            bucket: leaves_signed.bucket,
            key: leaves_signed.object_key,
            sha256: summary.sha256.get("leaves.csv").cloned(),
            bytes: Some(leaves_len),
        },
    );

    let proofs_prefix = storage.object_key(epoch, "proofs");
    let canonical_base = storage
        .canonical_epoch_base(epoch)
        .map(|base| format!("{}/proofs", base.trim_end_matches('/')))
        .unwrap_or_else(|| format!("s3://{}/{}", bucket, proofs_prefix));

    let manifest_root = manifest.merkle_root.clone();
    let manifest_proofs_base_uri = manifest.proofs_base_uri.clone();

    let response = EpochArtifactsResponse {
        epoch,
        root: manifest_root,
        manifest,
        summary,
        artifacts,
        proofs: ProofsDescriptor {
            canonical_base,
            manifest_base_uri: manifest_proofs_base_uri,
            bucket: bucket.clone(),
            key_prefix: proofs_prefix,
        },
    };

    Ok(Json(response))
}

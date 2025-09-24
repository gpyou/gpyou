use anyhow::{Context, Result};
use async_trait::async_trait;
use aws_config::{BehaviorVersion, Region};
use aws_sdk_s3::{primitives::ByteStream, Client as AwsS3Client};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use tokio::fs;
use walkdir::WalkDir;

#[derive(Clone, Debug)]
pub enum StorageKind {
    Local,
    S3 {
        bucket: String,
        region: String,
        base_url: Option<String>,
        prefix: Option<String>,
    },
    IPFS {
        api: String,
        gateway: String,
        prefix: Option<String>,
    },
}

#[async_trait]
pub trait S3ObjectUploader: Send + Sync {
    async fn put_object(
        &self,
        bucket: &str,
        key: &str,
        body: Vec<u8>,
        content_type: Option<&str>,
        metadata: HashMap<String, String>,
    ) -> Result<()>;
}

struct AwsUploader {
    client: AwsS3Client,
}

impl AwsUploader {
    fn new(client: AwsS3Client) -> Self {
        Self { client }
    }
}

#[async_trait]
impl S3ObjectUploader for AwsUploader {
    async fn put_object(
        &self,
        bucket: &str,
        key: &str,
        body: Vec<u8>,
        content_type: Option<&str>,
        metadata: HashMap<String, String>,
    ) -> Result<()> {
        let mut req = self
            .client
            .put_object()
            .bucket(bucket)
            .key(key)
            .body(ByteStream::from(body));
        if let Some(ct) = content_type {
            req = req.content_type(ct);
        }
        for (k, v) in metadata {
            req = req.metadata(k, v);
        }
        req.send()
            .await
            .with_context(|| format!("put s3://{bucket}/{key}"))?;
        Ok(())
    }
}

pub struct Publisher {
    pub kind: StorageKind,
    s3_uploader: Option<Arc<dyn S3ObjectUploader>>,
}

impl Publisher {
    pub fn new(kind: StorageKind) -> Self {
        Self {
            kind,
            s3_uploader: None,
        }
    }

    pub fn with_s3_uploader(kind: StorageKind, uploader: Arc<dyn S3ObjectUploader>) -> Self {
        Self {
            kind,
            s3_uploader: Some(uploader),
        }
    }

    pub fn remote_base(&self, local_dir: &Path, remote_prefix: &str) -> Result<String> {
        match &self.kind {
            StorageKind::Local => Ok(format!("{}", local_dir.display())),
            StorageKind::S3 {
                bucket,
                region,
                base_url,
                prefix,
            } => {
                let (bucket_name, region_name) = resolve_s3_bucket_and_region(bucket, region);
                Ok(canonical_s3_base(
                    &bucket_name,
                    &region_name,
                    base_url,
                    prefix.as_ref(),
                    remote_prefix,
                ))
            }
            StorageKind::IPFS { gateway, prefix, .. } => {
                let gateway = gateway.trim_end_matches('/');
                let prefix = prefix
                    .as_deref()
                    .map(|p| p.trim_matches('/'))
                    .filter(|p| !p.is_empty());
                let remote = remote_prefix.trim_matches('/');
                let base = if let Some(p) = prefix {
                    format!("{}/{}/{}", gateway, p, remote)
                } else {
                    format!("{}/{}", gateway, remote)
                };
                Ok(base)
            }
        }
    }

    pub async fn publish_dir(&self, local_dir: &Path, remote_prefix: &str) -> Result<String> {
        match &self.kind {
            StorageKind::Local => self.remote_base(local_dir, remote_prefix),
            StorageKind::S3 {
                bucket,
                region,
                base_url,
                prefix,
            } => {
                let (bucket_name, region_name) = resolve_s3_bucket_and_region(bucket, region);
                let base = canonical_s3_base(
                    &bucket_name,
                    &region_name,
                    base_url,
                    prefix.as_ref(),
                    remote_prefix,
                );
                let uploader_arc: Arc<dyn S3ObjectUploader> =
                    if let Some(custom) = &self.s3_uploader {
                        Arc::clone(custom)
                    } else {
                        let region_cfg = Region::new(region_name.clone());
                        let shared_cfg = aws_config::defaults(BehaviorVersion::latest())
                            .region(region_cfg)
                            .load()
                            .await;
                        Arc::new(AwsUploader::new(AwsS3Client::new(&shared_cfg)))
                    };

                upload_directory_to_s3(
                    uploader_arc.as_ref(),
                    &bucket_name,
                    prefix.as_deref(),
                    remote_prefix,
                    local_dir,
                )
                .await?;

                Ok(base)
            }
            StorageKind::IPFS { .. } => self.remote_base(local_dir, remote_prefix),
        }
    }
}

pub fn write_json_pretty<T: Serialize>(path: &std::path::Path, value: &T) -> Result<()> {
    let s = serde_json::to_string_pretty(value)?;
    std::fs::write(path, s).with_context(|| format!("write {}", path.display()))
}

fn canonical_s3_base(
    bucket: &str,
    region: &str,
    base_url: &Option<String>,
    prefix: Option<&String>,
    remote_prefix: &str,
) -> String {
    if let Some(bu) = base_url {
        format!(
            "{}/{}/{}",
            bu.trim_end_matches('/'),
            prefix.cloned().unwrap_or_default().trim_matches('/'),
            remote_prefix.trim_matches('/')
        )
    } else {
        let path = if let Some(p) = prefix {
            format!(
                "{}/{}",
                p.trim_matches('/'),
                remote_prefix.trim_matches('/')
            )
        } else {
            remote_prefix.trim_matches('/').to_string()
        };
        format!("https://{}.s3.{}.amazonaws.com/{}", bucket, region, path)
    }
}

fn resolve_s3_bucket_and_region(bucket: &str, region: &str) -> (String, String) {
    let bucket_name = std::env::var("EPOCH_BUCKET").unwrap_or_else(|_| bucket.to_owned());
    let region_name = std::env::var("AWS_REGION").unwrap_or_else(|_| region.to_owned());
    (bucket_name, region_name)
}

async fn upload_directory_to_s3(
    uploader: &dyn S3ObjectUploader,
    bucket: &str,
    prefix: Option<&str>,
    remote_prefix: &str,
    local_dir: &Path,
) -> Result<()> {
    for entry in WalkDir::new(local_dir).into_iter() {
        let entry = entry?;
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let rel = path.strip_prefix(local_dir).with_context(|| {
            format!(
                "strip prefix {} from {}",
                local_dir.display(),
                path.display()
            )
        })?;
        let rel_str = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().into_owned())
            .collect::<Vec<_>>()
            .join("/");
        let key = build_object_key(prefix, remote_prefix, &rel_str);
        let data = fs::read(path)
            .await
            .with_context(|| format!("read {}", path.display()))?;
        let content_type = content_type_for(path);
        let metadata = metadata_for(&rel_str);
        uploader
            .put_object(bucket, &key, data, content_type, metadata)
            .await
            .with_context(|| format!("upload s3://{bucket}/{key}"))?;
    }
    Ok(())
}

fn build_object_key(prefix: Option<&str>, remote_prefix: &str, relative: &str) -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Some(p) = prefix {
        let trimmed = p.trim_matches('/');
        if !trimmed.is_empty() {
            parts.push(trimmed.to_string());
        }
    }
    let remote = remote_prefix.trim_matches('/');
    if !remote.is_empty() {
        parts.push(remote.to_string());
    }
    parts.push(relative.to_string());
    parts.join("/")
}

fn content_type_for(path: &Path) -> Option<&'static str> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    match ext.as_deref() {
        Some("json") => Some("application/json"),
        Some("jsonl") => Some("application/x-ndjson"),
        Some("csv") => Some("text/csv"),
        Some("txt") | Some("log") => Some("text/plain"),
        Some("sh") => Some("text/x-shellscript"),
        _ => None,
    }
}

fn metadata_for(relative: &str) -> HashMap<String, String> {
    let mut meta = HashMap::new();
    let file_name = relative.rsplit('/').next().unwrap_or(relative);
    if relative.starts_with("proofs/") {
        meta.insert("artifact-kind".into(), "proof".into());
        meta.insert("artifact-legacy".into(), "true".into());
    }
    match file_name {
        "manifest.json" => {
            meta.insert("artifact-kind".into(), "manifest".into());
        }
        "summary.json" => {
            meta.insert("artifact-kind".into(), "summary".into());
        }
        "root.txt" => {
            meta.insert("artifact-kind".into(), "root".into());
            meta.insert("artifact-legacy".into(), "true".into());
        }
        "leaves.csv" => {
            meta.insert("artifact-kind".into(), "leaves".into());
            meta.insert("artifact-legacy".into(), "true".into());
        }
        "quarantine.json" => {
            meta.insert("artifact-kind".into(), "quarantine".into());
            meta.insert("artifact-legacy".into(), "true".into());
        }
        "run.log" => {
            meta.insert("artifact-kind".into(), "log".into());
            meta.insert("artifact-legacy".into(), "true".into());
        }
        "reproduce.sh" => {
            meta.insert("artifact-kind".into(), "script".into());
            meta.insert("artifact-legacy".into(), "true".into());
        }
        "receipts.jsonl" => {
            meta.insert("artifact-kind".into(), "receipts".into());
        }
        _ => {}
    }
    if !meta.contains_key("artifact-kind") {
        meta.insert("artifact-kind".into(), "artifact".into());
    }
    meta
}

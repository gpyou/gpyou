use anyhow::{Context, Result};
use serde::Serialize;

#[derive(Clone, Debug)]
pub enum StorageKind {
    Local,
    S3 { bucket: String, region: String, base_url: Option<String>, prefix: Option<String> },
    IPFS { api: String, gateway: String, prefix: Option<String> },
}

pub struct Publisher {
    pub kind: StorageKind,
}

impl Publisher {
    pub fn new(kind: StorageKind) -> Self { Self { kind } }

    pub async fn publish_dir(&self, local_dir: &std::path::Path, remote_prefix: &str) -> Result<String> {
        match &self.kind {
            StorageKind::Local => {
                // For local, just return file path base URI
                Ok(format!("{}", local_dir.display()))
            }
            StorageKind::S3 { bucket, region, base_url, prefix } => {
                // S3 uploading is not implemented in this minimal build. Expect presigned uploads or external sync.
                let base = if let Some(bu) = base_url {
                    format!("{}/{}/{}", bu.trim_end_matches('/'), prefix.clone().unwrap_or_default().trim_matches('/'), remote_prefix.trim_matches('/'))
                } else {
                    format!("https://{}.s3.{}.amazonaws.com/{}", bucket, region, if let Some(p) = prefix { format!("{}/{}", p.trim_matches('/'), remote_prefix.trim_matches('/')) } else { remote_prefix.trim_matches('/').to_string() })
                };
                tracing::warn!("S3 publish not implemented; returning canonical URL only: {}", base);
                Ok(base)
            }
            StorageKind::IPFS { api: _, gateway, prefix } => {
                // For now, just pretend we pinned and return gateway URL with prefix
                Ok(format!("{}/{}/{}", gateway.trim_end_matches('/'), prefix.clone().unwrap_or_default().trim_matches('/'), remote_prefix.trim_matches('/')))
            }
        }
    }
}

pub fn write_json_pretty<T: Serialize>(path: &std::path::Path, value: &T) -> Result<()> {
    let s = serde_json::to_string_pretty(value)?;
    std::fs::write(path, s).with_context(|| format!("write {}", path.display()))
}

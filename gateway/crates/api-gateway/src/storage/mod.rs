// crates/api-gateway/src/storage/mod.rs
//! Storage layer facades (S3 presign helpers).

pub mod s3;

#[derive(Clone, Debug, serde::Serialize)]
pub struct PresignedUrl {
    pub url: String,
    pub headers: std::collections::HashMap<String, String>,
    pub bucket: String,
    pub object_key: String,
}


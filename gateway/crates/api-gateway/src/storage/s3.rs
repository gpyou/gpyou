use aws_config::Region;
use aws_credential_types::Credentials;
use aws_sdk_s3::{config::Builder as S3ConfigBuilder, Client};
use std::time::Duration;

use super::PresignedUrl;
use crate::config::Config;
use reqwest::Url;

async fn client_from_cfg(cfg: &Config) -> anyhow::Result<Client> {
    let region = cfg
        .s3_region
        .clone()
        .unwrap_or_else(|| "us-east-1".to_string());
    let mut base_cfg =
        aws_config::defaults(aws_config::BehaviorVersion::latest()).region(Region::new(region));

    // Static credentials
    if let (Some(ak), Some(sk)) = (cfg.s3_access_key.clone(), cfg.s3_secret_key.clone()) {
        let creds = Credentials::new(ak, sk, None, None, "static");
        base_cfg = base_cfg.credentials_provider(creds);
    }

    let sdk_cfg = base_cfg.load().await;
    let mut s3_builder = S3ConfigBuilder::from(&sdk_cfg);

    // Optional endpoint override (e.g., MinIO)
    if let Some(ep) = cfg.s3_endpoint.clone() {
        s3_builder = s3_builder.endpoint_url(ep).force_path_style(true);
    }

    Ok(Client::from_conf(s3_builder.build()))
}

fn rewrite_public(original: &str, public_base: Option<&str>) -> String {
    let Some(pb) = public_base else { return original.to_string() };
    let Ok(mut u) = Url::parse(original) else { return original.to_string() };
    let Ok(pb_url) = Url::parse(pb) else { return original.to_string() };

    let _ = u.set_scheme(pb_url.scheme());
    if let Some(host) = pb_url.host_str() {
        let _ = u.set_host(Some(host));
    }
    let _ = u.set_port(pb_url.port());
    let _ = u.set_username("");
    let _ = u.set_password(None);

    u.to_string()
}

pub async fn presign_put(
    cfg: &Config,
    bucket: &str,
    key: &str,
    content_type: &str,
    sha256_opt: Option<&str>,
) -> anyhow::Result<PresignedUrl> {
    let client = client_from_cfg(cfg).await?;
    let ttl_secs = cfg.s3_sign_ttl_seconds.unwrap_or(900) as u64;
    let mut req = client
        .put_object()
        .bucket(bucket)
        .key(key)
        .content_type(content_type);
    if let Some(sha) = sha256_opt {
        // Store checksum as object metadata header
        req = req.metadata("sha256", sha.to_string());
    }
    let presigned = req
        .presigned(aws_sdk_s3::presigning::PresigningConfig::expires_in(
            Duration::from_secs(ttl_secs),
        )?)
        .await?;
    let raw_url = presigned.uri().to_string();
    let url = rewrite_public(&raw_url, cfg.s3_public_endpoint.as_deref());
    let mut headers = std::collections::HashMap::new();
    headers.insert("content-type".into(), content_type.to_string());
    if let Some(sha) = sha256_opt {
        headers.insert("x-amz-meta-sha256".into(), sha.to_string());
    }
    Ok(PresignedUrl {
        url,
        headers,
        bucket: bucket.to_string(),
        object_key: key.to_string(),
    })
}

pub async fn presign_get(cfg: &Config, bucket: &str, key: &str) -> anyhow::Result<PresignedUrl> {
    let client = client_from_cfg(cfg).await?;
    let ttl_secs = cfg.s3_sign_ttl_seconds.unwrap_or(900) as u64;
    let presigned = client
        .get_object()
        .bucket(bucket)
        .key(key)
        .presigned(aws_sdk_s3::presigning::PresigningConfig::expires_in(
            Duration::from_secs(ttl_secs),
        )?)
        .await?;
    let raw_url = presigned.uri().to_string();
    let url = rewrite_public(&raw_url, cfg.s3_public_endpoint.as_deref());
    Ok(PresignedUrl {
        url,
        headers: Default::default(),
        bucket: bucket.to_string(),
        object_key: key.to_string(),
    })
}

pub async fn delete_object(cfg: &Config, bucket: &str, key: &str) -> anyhow::Result<()> {
    let client = client_from_cfg(cfg).await?;
    let _ = client
        .delete_object()
        .bucket(bucket)
        .key(key)
        .send()
        .await?;
    Ok(())
}

pub async fn get_object_bytes(
    cfg: &Config,
    bucket: &str,
    key: &str,
) -> anyhow::Result<bytes::Bytes> {
    let client = client_from_cfg(cfg).await?;
    let obj = client.get_object().bucket(bucket).key(key).send().await?;
    let data = obj.body.collect().await?.into_bytes();
    Ok(data)
}

pub async fn put_object_bytes(
    cfg: &Config,
    bucket: &str,
    key: &str,
    content_type: &str,
    data: bytes::Bytes,
) -> anyhow::Result<()> {
    let client = client_from_cfg(cfg).await?;
    let _ = client
        .put_object()
        .bucket(bucket)
        .key(key)
        .content_type(content_type)
        .body(aws_sdk_s3::primitives::ByteStream::from(data))
        .send()
        .await?;
    Ok(())
}

pub async fn list_keys_with_suffix(
    cfg: &Config,
    bucket: &str,
    prefix: &str,
    suffix: &str,
) -> anyhow::Result<Vec<String>> {
    let client = client_from_cfg(cfg).await?;
    let mut out: Vec<String> = Vec::new();
    let mut continuation: Option<String> = None;
    loop {
        let mut req = client.list_objects_v2().bucket(bucket).prefix(prefix);
        if let Some(token) = continuation.as_deref() {
            req = req.continuation_token(token.to_string());
        }
        let resp = req.send().await?;
        let contents = resp.contents();
        for obj in contents {
            if let Some(k) = obj.key() {
                if k.ends_with(suffix) {
                    out.push(k.to_string());
                }
            }
        }
        if resp.is_truncated().unwrap_or(false) {
            continuation = resp.next_continuation_token().map(|s| s.to_string());
        } else {
            break;
        }
    }
    Ok(out)
}

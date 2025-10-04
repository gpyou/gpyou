use anyhow::Result;
use serde::{de, Deserialize, Deserializer};
use std::fmt;

#[derive(Debug, Deserialize, Clone)]
pub struct Config {
    pub bind_addr: String,
    pub database_url: String,
    pub redis_url: String,
    pub vllm_base_url: String,
    pub dev_override_api_key: Option<String>,
    pub hmac_active_kid: String,
    pub comfy_direct_url: Option<String>,
    pub dev_override_provider_key: Option<String>,
    #[serde(default = "default_dev_magic_link_expose_token")]
    pub dev_magic_link_expose_token: bool,
    // Whether to mark session cookies as Secure (HTTPS only)
    #[serde(default = "default_cookie_secure")]
    pub cookie_secure: bool,
    // Optional list of Relay/Scheduler base URLs (http://host:9090)
    #[serde(default, deserialize_with = "deserialize_urls")]
    pub scheduler_base_urls: Vec<String>,
    // Region hint for scheduling
    pub region: Option<String>,
    #[serde(default = "default_rate_limit_namespace")]
    pub rate_limit_namespace: String,
    #[serde(default = "default_rate_limit_refill")]
    pub rate_limit_refill: u64,
    #[serde(default = "default_rate_limit_burst")]
    pub rate_limit_burst: u64,
    // Unauthenticated IP throttling (per IP bucket)
    #[serde(default = "default_rate_limit_unauth_refill")]
    pub rate_limit_unauth_refill: u64,
    #[serde(default = "default_rate_limit_unauth_burst")]
    pub rate_limit_unauth_burst: u64,
    // EIP-712 signer (file-backed dev key). Optional; if present, Gateway signs receipts.
    pub gpy_eip712_kid: Option<u16>,
    pub gpy_eip712_privkey: Option<String>,
    #[serde(default = "default_pricing_dynamic")]
    pub pricing_dynamic: bool,
    #[serde(default = "default_price_min_multiplier")]
    pub price_min_multiplier: f64,
    #[serde(default = "default_price_max_multiplier")]
    pub price_max_multiplier: f64,
    #[serde(default = "default_quote_ttl_seconds")]
    pub quote_ttl_seconds: u64,
    pub stripe_secret_key: Option<String>,
    pub stripe_webhook_secret: Option<String>,
    pub internal_stripe_webhook_secret: Option<String>,
    // Feature flags
    #[serde(default = "default_hedging_enabled")]
    pub hedge_enabled: bool,
    // Hedging policy knobs
    #[serde(default = "default_hedge_base_delay_ms")]
    pub hedge_base_delay_ms: i64,
    #[serde(default = "default_hedge_ack_ttl_ms")]
    pub hedge_ack_ttl_ms: i64,
    #[serde(default, deserialize_with = "deserialize_ms_map")]
    pub hedge_ttfb_p95_ms: std::collections::HashMap<String, i64>,
    #[serde(default = "default_hedge_max_fanout")]
    pub hedge_max_fanout: i32,
    #[serde(default = "default_hedge_jitter_pct")]
    pub hedge_jitter_pct: i32,
    // Lease TTLs (ms)
    #[serde(default = "default_lease_assigned_ttl_ms")]
    pub lease_assigned_ttl_ms: i64,
    // WebSocket idle timeout (seconds) for provider channel
    #[serde(default = "default_ws_idle_seconds")]
    pub ws_idle_seconds: u64,
    // Billing: how many USD dollars per 1 credit. Default: 1.0 ($1 per credit)
    #[serde(default = "default_usd_per_credit")]
    pub usd_per_credit: f64,
    // S3-compatible storage
    pub s3_endpoint: Option<String>,
    pub s3_access_key: Option<String>,
    pub s3_secret_key: Option<String>,
    pub s3_region: Option<String>,
    pub s3_bucket_inputs: Option<String>,
    pub s3_bucket_outputs: Option<String>,
    // Optional public endpoint to rewrite presigned URLs for browser access
    pub s3_public_endpoint: Option<String>,
    #[serde(default = "default_s3_sign_ttl_seconds")]
    pub s3_sign_ttl_seconds: Option<u32>,
    #[serde(default = "default_studio_input_ttl_days")]
    pub studio_input_ttl_days: u32,
    #[serde(default = "default_studio_output_ttl_days")]
    pub studio_output_ttl_days: u32,
    // Epoch artifacts storage (aggregator outputs)
    pub s3_epoch_bucket: Option<String>,
    pub s3_epoch_region: Option<String>,
    pub s3_epoch_endpoint: Option<String>,
    #[serde(default)]
    pub s3_epoch_prefix: Option<String>,
    pub s3_epoch_cdn_base_url: Option<String>,

    // Studio moderation and watermarking
    #[serde(default = "default_studio_moderation_mode")]
    pub studio_moderation_mode: String, // allow | audit | block
    #[serde(default = "default_studio_require_watermark")]
    pub studio_require_watermark: bool,
    pub ffmpeg_path: Option<String>,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        dotenvy::dotenv().ok();
        // Read from environment variables. We avoid using a single-underscore
        // separator because many env var names contain single underscores (e.g.
        // DATABASE_URL) and treating '_' as a nesting separator would turn
        // DATABASE_URL into a nested key like "database.url" which doesn't
        // match the flat struct fields (e.g. `database_url`). Use a double
        // underscore as the separator so single underscores remain part of the
        // key names.
        let cfg = config::Config::builder()
            .set_default("bind_addr", "0.0.0.0:8080")?
            .add_source(
                config::Environment::default()
                    .separator("__")
                    .try_parsing(true),
            )
            .build()?;
        cfg.try_deserialize().map_err(Into::into)
    }
}

impl Default for Config {
    fn default() -> Self {
        Self {
            bind_addr: "0.0.0.0:8080".into(),
            database_url: String::new(),
            redis_url: String::new(),
            vllm_base_url: String::new(),
            dev_override_api_key: None,
            hmac_active_kid: "kid1".into(),
            comfy_direct_url: None,
            dev_override_provider_key: None,
            dev_magic_link_expose_token: default_dev_magic_link_expose_token(),
            cookie_secure: false,
            scheduler_base_urls: Vec::new(),
            region: None,
            rate_limit_namespace: default_rate_limit_namespace(),
            rate_limit_refill: default_rate_limit_refill(),
            rate_limit_burst: default_rate_limit_burst(),
            rate_limit_unauth_refill: default_rate_limit_unauth_refill(),
            rate_limit_unauth_burst: default_rate_limit_unauth_burst(),
            gpy_eip712_kid: None,
            gpy_eip712_privkey: None,
            pricing_dynamic: default_pricing_dynamic(),
            price_min_multiplier: default_price_min_multiplier(),
            price_max_multiplier: default_price_max_multiplier(),
            quote_ttl_seconds: default_quote_ttl_seconds(),
            stripe_secret_key: None,
            stripe_webhook_secret: None,
            internal_stripe_webhook_secret: None,
            hedge_enabled: default_hedging_enabled(),
            hedge_base_delay_ms: default_hedge_base_delay_ms(),
            hedge_ack_ttl_ms: default_hedge_ack_ttl_ms(),
            hedge_ttfb_p95_ms: std::collections::HashMap::new(),
            hedge_max_fanout: default_hedge_max_fanout(),
            hedge_jitter_pct: default_hedge_jitter_pct(),
            lease_assigned_ttl_ms: default_lease_assigned_ttl_ms(),
            ws_idle_seconds: default_ws_idle_seconds(),
            usd_per_credit: default_usd_per_credit(),
            s3_endpoint: None,
            s3_access_key: None,
            s3_secret_key: None,
            s3_region: None,
            s3_bucket_inputs: None,
            s3_bucket_outputs: None,
            s3_public_endpoint: None,
            s3_sign_ttl_seconds: default_s3_sign_ttl_seconds(),
            studio_input_ttl_days: default_studio_input_ttl_days(),
            studio_output_ttl_days: default_studio_output_ttl_days(),
            s3_epoch_bucket: None,
            s3_epoch_region: None,
            s3_epoch_endpoint: None,
            s3_epoch_prefix: None,
            s3_epoch_cdn_base_url: None,
            studio_moderation_mode: default_studio_moderation_mode(),
            studio_require_watermark: default_studio_require_watermark(),
            ffmpeg_path: None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct EpochStorageConfig {
    pub bucket: String,
    pub region: Option<String>,
    pub endpoint: Option<String>,
    pub prefix: String,
    pub cdn_base_url: Option<String>,
}

impl EpochStorageConfig {
    pub fn epoch_dir(&self, epoch: u64) -> String {
        let base = self.prefix.trim_matches('/');
        if base.is_empty() {
            epoch.to_string()
        } else {
            format!("{}/{}", base, epoch)
        }
    }

    pub fn object_key(&self, epoch: u64, name: &str) -> String {
        let dir = self.epoch_dir(epoch);
        if dir.is_empty() {
            name.trim_start_matches('/').to_owned()
        } else {
            format!(
                "{}/{}",
                dir.trim_end_matches('/'),
                name.trim_start_matches('/')
            )
        }
    }

    pub fn canonical_url(&self, key: &str) -> Option<String> {
        let key = key.trim_start_matches('/');
        if let Some(base) = &self.cdn_base_url {
            Some(format!("{}/{}", base.trim_end_matches('/'), key))
        } else if let Some(endpoint) = &self.endpoint {
            Some(format!("{}/{}", endpoint.trim_end_matches('/'), key))
        } else if let Some(region) = &self.region {
            Some(format!(
                "https://{}.s3.{}.amazonaws.com/{}",
                self.bucket, region, key
            ))
        } else {
            Some(format!("https://{}.s3.amazonaws.com/{}", self.bucket, key))
        }
    }

    pub fn canonical_for(&self, epoch: u64, name: &str) -> Option<String> {
        let key = self.object_key(epoch, name);
        self.canonical_url(&key)
    }

    pub fn canonical_epoch_base(&self, epoch: u64) -> Option<String> {
        let dir = self.epoch_dir(epoch);
        self.canonical_url(&dir)
    }
}

impl Config {
    pub fn epoch_storage(&self) -> Option<EpochStorageConfig> {
        let bucket = self.s3_epoch_bucket.as_ref()?.trim().to_owned();
        if bucket.is_empty() {
            return None;
        }
        let prefix = self
            .s3_epoch_prefix
            .as_ref()
            .map(|p| p.trim_matches('/').to_owned())
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| "epochs".to_string());
        Some(EpochStorageConfig {
            bucket,
            region: self
                .s3_epoch_region
                .clone()
                .or_else(|| self.s3_region.clone()),
            endpoint: self
                .s3_epoch_endpoint
                .clone()
                .or_else(|| self.s3_endpoint.clone()),
            prefix,
            cdn_base_url: self.s3_epoch_cdn_base_url.clone(),
        })
    }
}

fn default_rate_limit_namespace() -> String {
    "rl".to_string()
}
fn default_rate_limit_refill() -> u64 {
    1
}
fn default_rate_limit_burst() -> u64 {
    60
}
fn default_rate_limit_unauth_refill() -> u64 {
    1
}
fn default_rate_limit_unauth_burst() -> u64 {
    20
}
fn default_cookie_secure() -> bool {
    true
}
fn default_pricing_dynamic() -> bool {
    false
}

fn default_dev_magic_link_expose_token() -> bool {
    false
}
fn default_price_min_multiplier() -> f64 {
    0.25
}
fn default_price_max_multiplier() -> f64 {
    4.0
}
fn default_quote_ttl_seconds() -> u64 {
    3600
}

fn default_hedging_enabled() -> bool {
    true
}

fn default_hedge_base_delay_ms() -> i64 {
    120
}
fn default_hedge_ack_ttl_ms() -> i64 {
    800
}
fn default_hedge_max_fanout() -> i32 {
    2
}
fn default_hedge_jitter_pct() -> i32 {
    20
}
fn default_lease_assigned_ttl_ms() -> i64 {
    3000
}
fn default_ws_idle_seconds() -> u64 {
    45
}
fn default_usd_per_credit() -> f64 {
    1.0
}
fn default_s3_sign_ttl_seconds() -> Option<u32> {
    Some(900)
}
fn default_studio_input_ttl_days() -> u32 {
    7
}
fn default_studio_output_ttl_days() -> u32 {
    30
}
fn default_studio_moderation_mode() -> String {
    "allow".to_string()
}
fn default_studio_require_watermark() -> bool {
    false
}

fn deserialize_ms_map<'de, D>(
    deserializer: D,
) -> Result<std::collections::HashMap<String, i64>, D::Error>
where
    D: Deserializer<'de>,
{
    struct MsMapVisitor;
    impl<'de> de::Visitor<'de> for MsMapVisitor {
        type Value = std::collections::HashMap<String, i64>;
        fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
            f.write_str("a JSON map string or map of model:region -> ms")
        }
        fn visit_str<E>(self, v: &str) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            serde_json::from_str::<std::collections::HashMap<String, i64>>(v)
                .map_err(|e| E::custom(format!("invalid JSON for ms map: {}", e)))
        }
        fn visit_map<A>(self, mut map: A) -> Result<Self::Value, A::Error>
        where
            A: de::MapAccess<'de>,
        {
            let mut out = std::collections::HashMap::new();
            while let Some((k, v)) = map.next_entry::<String, i64>()? {
                out.insert(k, v);
            }
            Ok(out)
        }
    }
    deserializer.deserialize_any(MsMapVisitor)
}

fn deserialize_urls<'de, D>(deserializer: D) -> Result<Vec<String>, D::Error>
where
    D: Deserializer<'de>,
{
    struct UrlsVisitor;

    impl<'de> de::Visitor<'de> for UrlsVisitor {
        type Value = Vec<String>;

        fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
            formatter.write_str("a string or list of strings")
        }

        fn visit_str<E>(self, v: &str) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(v.split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect())
        }

        fn visit_seq<A>(self, mut seq: A) -> Result<Self::Value, A::Error>
        where
            A: de::SeqAccess<'de>,
        {
            let mut out = Vec::new();
            while let Some(value) = seq.next_element::<String>()? {
                out.push(value);
            }
            Ok(out)
        }
    }

    deserializer.deserialize_any(UrlsVisitor)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;
    use std::sync::Mutex;

    static ENV_MUTEX: Mutex<()> = Mutex::new(());

    #[test]
    fn loads_configuration_from_environment() {
        let _guard = ENV_MUTEX.lock().unwrap();

        // Preserve existing environment variables
        let prev_database = env::var("DATABASE_URL").ok();
        let prev_redis = env::var("REDIS_URL").ok();
        let prev_vllm = env::var("VLLM_BASE_URL").ok();
        let prev_kid = env::var("HMAC_ACTIVE_KID").ok();
        let prev_override = env::var("DEV_OVERRIDE_API_KEY").ok();
        let prev_sched = env::var("SCHEDULER_BASE_URLS").ok();
        let prev_rl_ns = env::var("RATE_LIMIT_NAMESPACE").ok();
        let prev_rl_refill = env::var("RATE_LIMIT_REFILL").ok();
        let prev_rl_burst = env::var("RATE_LIMIT_BURST").ok();
        let prev_stripe_secret = env::var("STRIPE_SECRET_KEY").ok();
        let prev_stripe_webhook = env::var("STRIPE_WEBHOOK_SECRET").ok();

        env::set_var("DATABASE_URL", "postgres://localhost/db");
        env::set_var("REDIS_URL", "redis://localhost");
        env::set_var("VLLM_BASE_URL", "http://vllm");
        env::set_var("HMAC_ACTIVE_KID", "kid123");
        env::set_var("DEV_OVERRIDE_API_KEY", "override");
        env::set_var("SCHEDULER_BASE_URLS", "http://sched1,http://sched2");
        env::set_var("RATE_LIMIT_NAMESPACE", "rl");
        env::set_var("RATE_LIMIT_REFILL", "2");
        env::set_var("RATE_LIMIT_BURST", "10");
        env::set_var("STRIPE_SECRET_KEY", "sk_test");
        env::set_var("STRIPE_WEBHOOK_SECRET", "whsec_test");

        let cfg = Config::from_env().expect("load config");

        assert_eq!(cfg.bind_addr, "0.0.0.0:8080");
        assert_eq!(cfg.database_url, "postgres://localhost/db");
        assert_eq!(cfg.redis_url, "redis://localhost");
        assert_eq!(cfg.vllm_base_url, "http://vllm");
        assert_eq!(cfg.hmac_active_kid, "kid123");
        assert_eq!(cfg.dev_override_api_key.as_deref(), Some("override"));
        assert_eq!(
            cfg.scheduler_base_urls,
            vec!["http://sched1", "http://sched2"]
        );
        assert_eq!(cfg.rate_limit_namespace, "rl");
        assert_eq!(cfg.rate_limit_refill, 2);
        assert_eq!(cfg.rate_limit_burst, 10);
        assert_eq!(cfg.stripe_secret_key.as_deref(), Some("sk_test"));
        assert_eq!(cfg.stripe_webhook_secret.as_deref(), Some("whsec_test"));

        // Restore environment variables
        match prev_database {
            Some(v) => env::set_var("DATABASE_URL", v),
            None => env::remove_var("DATABASE_URL"),
        };
        match prev_redis {
            Some(v) => env::set_var("REDIS_URL", v),
            None => env::remove_var("REDIS_URL"),
        };
        match prev_vllm {
            Some(v) => env::set_var("VLLM_BASE_URL", v),
            None => env::remove_var("VLLM_BASE_URL"),
        };
        match prev_kid {
            Some(v) => env::set_var("HMAC_ACTIVE_KID", v),
            None => env::remove_var("HMAC_ACTIVE_KID"),
        };
        match prev_override {
            Some(v) => env::set_var("DEV_OVERRIDE_API_KEY", v),
            None => env::remove_var("DEV_OVERRIDE_API_KEY"),
        };
        match prev_sched {
            Some(v) => env::set_var("SCHEDULER_BASE_URLS", v),
            None => env::remove_var("SCHEDULER_BASE_URLS"),
        };
        match prev_rl_ns {
            Some(v) => env::set_var("RATE_LIMIT_NAMESPACE", v),
            None => env::remove_var("RATE_LIMIT_NAMESPACE"),
        };
        match prev_rl_refill {
            Some(v) => env::set_var("RATE_LIMIT_REFILL", v),
            None => env::remove_var("RATE_LIMIT_REFILL"),
        };
        match prev_rl_burst {
            Some(v) => env::set_var("RATE_LIMIT_BURST", v),
            None => env::remove_var("RATE_LIMIT_BURST"),
        };
        match prev_stripe_secret {
            Some(v) => env::set_var("STRIPE_SECRET_KEY", v),
            None => env::remove_var("STRIPE_SECRET_KEY"),
        };
        match prev_stripe_webhook {
            Some(v) => env::set_var("STRIPE_WEBHOOK_SECRET", v),
            None => env::remove_var("STRIPE_WEBHOOK_SECRET"),
        };
    }
}

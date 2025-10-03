use std::{
    convert::Infallible,
    task::{Context, Poll},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{body::Body, response::Response};
use futures::future::BoxFuture;
use http::{Method, Request, StatusCode};
use redis::Script;
use tower::{Layer, Service};
use tracing::error;

use crate::{auth::ApiPrincipal, redis::RedisPool};

#[derive(Clone)]
pub struct RateLimitLayer {
    pool: RedisPool,
    namespace: String,
    // Defaults for authenticated API keys
    auth_refill: u64,
    auth_burst: u64,
    // Limits for unauthenticated IPs
    unauth_refill: u64,
    unauth_burst: u64,
}

impl RateLimitLayer {
    pub fn new(
        pool: RedisPool,
        namespace: String,
        auth_refill: u64,
        auth_burst: u64,
        unauth_refill: u64,
        unauth_burst: u64,
    ) -> Self {
        Self {
            pool,
            namespace,
            auth_refill,
            auth_burst,
            unauth_refill,
            unauth_burst,
        }
    }
}

impl<S> Layer<S> for RateLimitLayer {
    type Service = RateLimiter<S>;

    fn layer(&self, inner: S) -> Self::Service {
        RateLimiter {
            inner,
            pool: self.pool.clone(),
            namespace: self.namespace.clone(),
            auth_refill: self.auth_refill,
            auth_burst: self.auth_burst,
            unauth_refill: self.unauth_refill,
            unauth_burst: self.unauth_burst,
        }
    }
}

#[derive(Clone)]
pub struct RateLimiter<S> {
    inner: S,
    pool: RedisPool,
    namespace: String,
    auth_refill: u64,
    auth_burst: u64,
    unauth_refill: u64,
    unauth_burst: u64,
}

impl<S, ReqBody> Service<Request<ReqBody>> for RateLimiter<S>
where
    S: Service<Request<ReqBody>, Response = Response, Error = Infallible> + Clone + Send + 'static,
    S::Future: Send + 'static,
    ReqBody: Send + 'static,
{
    type Response = Response;
    type Error = Infallible;
    type Future = BoxFuture<'static, Result<Self::Response, Self::Error>>;

    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.inner.poll_ready(cx)
    }

    fn call(&mut self, req: Request<ReqBody>) -> Self::Future {
        let mut svc = self.inner.clone();
        let pool = self.pool.clone();
        let ns = self.namespace.clone();
        let auth_refill = self.auth_refill;
        let auth_burst = self.auth_burst;
        let unauth_refill = self.unauth_refill;
        let unauth_burst = self.unauth_burst;
        // Evaluate bypass rules up-front (don't consume tokens for health/metrics/etc.)
        // Also allow disabling via empty namespace or zero burst.

        let fut = async move {
            let method = req.method().clone();
            let path = req.uri().path().to_string();

            let bypass = ns.is_empty()
                || (auth_burst == 0 && unauth_burst == 0)
                || method == Method::OPTIONS
                || matches!(
                    path.as_str(),
                    "/health" | "/readyz" | "/metrics" | "/.well-known/gpy-signers.json"
                );
            if bypass {
                let resp = svc.call(req).await?;
                return Ok(resp);
            }

            // Choose bucket by auth principal or client IP
            let (key, refill, burst) = extract_bucket_key_and_params(
                &req,
                auth_refill,
                auth_burst,
                unauth_refill,
                unauth_burst,
            );
            let allow = match check_rate_limit(&pool, &ns, &key, refill, burst).await {
                Ok(v) => v,
                Err(e) => {
                    error!(error=?e, "rate limit check failed");
                    true
                }
            };
            if allow {
                let resp = svc.call(req).await?;
                Ok(resp)
            } else {
                let resp = Response::builder()
                    .status(StatusCode::TOO_MANY_REQUESTS)
                    .body(Body::empty())
                    .unwrap();
                Ok(resp)
            }
        };
        Box::pin(fut)
    }
}

fn extract_bucket_key_and_params<B>(
    req: &Request<B>,
    auth_refill: u64,
    auth_burst: u64,
    unauth_refill: u64,
    unauth_burst: u64,
) -> (String, u64, u64) {
    if let Some(p) = req.extensions().get::<ApiPrincipal>() {
        let refill = if p.rl_refill == 0 {
            auth_refill
        } else {
            p.rl_refill
        };
        let burst = if p.rl_burst == 0 {
            auth_burst
        } else {
            p.rl_burst
        };
        return (format!("key:{}", p.prefix), refill, burst);
    }
    let ip = client_ip_from_headers(req).unwrap_or_else(|| "unknown".to_string());
    (format!("ip:{}", ip), unauth_refill, unauth_burst)
}

fn client_ip_from_headers<B>(req: &Request<B>) -> Option<String> {
    let headers = req.headers();
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(ip) = xff
            .split(',')
            .next()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
        {
            return Some(ip.to_string());
        }
    }
    for h in ["x-real-ip", "cf-connecting-ip"] {
        if let Some(v) = headers.get(h).and_then(|v| v.to_str().ok()) {
            if !v.trim().is_empty() {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

const LUA: &str = r#"
local key = KEYS[1]
local now = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local burst = tonumber(ARGV[3])

local data = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(data[1])
local ts = tonumber(data[2])

if tokens == nil then
  tokens = burst
  ts = now
else
  local delta = now - ts
  if delta > 0 then
    tokens = math.min(burst, tokens + delta * refill)
    ts = now
  end
end

if tokens < 1 then
  redis.call('HMSET', key, 'tokens', tokens, 'ts', ts)
  redis.call('EXPIRE', key, math.ceil(burst / refill * 2))
  return 0
else
  tokens = tokens - 1
  redis.call('HMSET', key, 'tokens', tokens, 'ts', ts)
  redis.call('EXPIRE', key, math.ceil(burst / refill * 2))
  return 1
end
"#;

async fn check_rate_limit(
    pool: &RedisPool,
    namespace: &str,
    key: &str,
    refill: u64,
    burst: u64,
) -> anyhow::Result<bool> {
    let mut conn = pool.get().await?;
    let redis_key = format!("{}:{}", namespace, key);
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
    let script = Script::new(LUA);
    let allowed: i32 = script
        .key(redis_key)
        .arg(now)
        .arg(refill)
        .arg(burst)
        .invoke_async(&mut *conn)
        .await?;
    Ok(allowed == 1)
}

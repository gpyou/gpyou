use std::{
    convert::Infallible,
    task::{Context, Poll},
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{body::Body, response::Response};
use futures::future::BoxFuture;
use http::{Request, StatusCode, Method};
use redis::Script;
use tower::{Layer, Service};
use tracing::error;

use crate::{auth::ApiPrincipal, redis::RedisPool};

#[derive(Clone)]
pub struct RateLimitLayer {
    pool: RedisPool,
    namespace: String,
    refill: u64,
    burst: u64,
}

impl RateLimitLayer {
    pub fn new(pool: RedisPool, namespace: String, refill: u64, burst: u64) -> Self {
        Self { pool, namespace, refill, burst }
    }
}

impl<S> Layer<S> for RateLimitLayer {
    type Service = RateLimiter<S>;

    fn layer(&self, inner: S) -> Self::Service {
        RateLimiter {
            inner,
            pool: self.pool.clone(),
            namespace: self.namespace.clone(),
            refill: self.refill,
            burst: self.burst,
        }
    }
}

#[derive(Clone)]
pub struct RateLimiter<S> {
    inner: S,
    pool: RedisPool,
    namespace: String,
    refill: u64,
    burst: u64,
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
        let refill = self.refill;
        let burst = self.burst;
        // Evaluate bypass rules up-front (don't consume tokens for health/metrics/etc.)
        // Also allow disabling via empty namespace or zero burst.

        let fut = async move {
            let method = req.method().clone();
            let path = req.uri().path().to_string();

            let bypass = ns.is_empty()
                || burst == 0
                || method == Method::OPTIONS
                || matches!(path.as_str(), "/health" | "/readyz" | "/metrics" | "/.well-known/gpy-signers.json");
            if bypass {
                let resp = svc.call(req).await?;
                return Ok(resp);
            }

            let key = extract_prefix(&req);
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

fn extract_prefix<B>(req: &Request<B>) -> String {
    if let Some(p) = req.extensions().get::<ApiPrincipal>() {
        return p.prefix.clone();
    }
    let prefix = req
        .headers()
        .get(http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .unwrap_or_default()
        .chars()
        .take(8)
        .collect::<String>();
    if prefix.is_empty() {
        "anon".to_string()
    } else {
        prefix
    }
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

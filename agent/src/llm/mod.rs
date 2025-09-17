use crate::config::Config;
use crate::state;
use anyhow::{Context, Result};
use axum::{
    extract::State as AxumState,
    http::{HeaderMap, StatusCode},
    response::Response,
    routing::{get, post},
    Router,
};
use futures_util::{StreamExt, TryStreamExt};
use tokio::process::Command;
use tracing::{debug, info, warn};
use url::Url;

#[derive(Clone)]
struct ProxyState {
    http: reqwest::Client,
    vllm_base: String,
    gateway_base: Option<String>,
}

fn bind_addr_from_provider_url(provider_url: &str) -> Result<(String, String)> {
    let url = Url::parse(provider_url)?;
    let port = url.port_or_known_default().unwrap_or(8000);
    // Listen on 0.0.0.0 for container friendliness
    let bind = format!("0.0.0.0:{}", port);
    // Path prefix (e.g., /v1). Use exactly as advertised.
    let prefix = url.path().trim_end_matches('/').to_string();
    Ok((
        bind,
        if prefix.is_empty() {
            "/v1".into()
        } else {
            prefix
        },
    ))
}

async fn proxy_chat_completions(
    AxumState(st): AxumState<ProxyState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Result<Response, (StatusCode, String)> {
    let start = std::time::Instant::now();
    let mut req_json: serde_json::Value =
        serde_json::from_slice(&body).unwrap_or(serde_json::json!({}));
    let stream = req_json
        .get("stream")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let url = format!("{}/chat/completions", st.vllm_base.trim_end_matches('/'));
    // If a Gateway lease id is provided, ACK it early to help hedging decisions
    if let Some(lease_id_header) = headers.get("x-gpy-lease-id").and_then(|v| v.to_str().ok()) {
        if let Ok(lease_uuid) = uuid::Uuid::parse_str(lease_id_header) {
            if let Some(gateway_base) = st.gateway_base.clone() {
                let http = st.http.clone();
                let ack_url = format!(
                    "{}/internal/gateway/lease/{}/ack",
                    gateway_base.trim_end_matches('/'),
                    lease_uuid
                );
                tokio::spawn(async move {
                    let _ = http
                        .post(ack_url)
                        .header("content-type", "application/json")
                        .body("{\"extend_ttl_seconds\":null}")
                        .send()
                        .await;
                });
            }
        }
    }
    // If streaming, ask upstream to include usage in the final event when possible
    if stream {
        let so = req_json
            .as_object_mut()
            .expect("request json must be an object");
        so.insert("stream".into(), serde_json::Value::Bool(true));
        let stream_options = so
            .entry("stream_options")
            .or_insert_with(|| serde_json::json!({}));
        if let Some(obj) = stream_options.as_object_mut() {
            obj.insert("include_usage".into(), serde_json::Value::Bool(true));
        }
    }

    let mut rb = st.http.post(&url);
    // Forward Authorization header if present
    if let Some(v) = headers.get("authorization") {
        rb = rb.header("authorization", v);
    }
    let upstream = rb.json(&req_json).send().await.map_err(internal_err)?;

    if !stream {
        let status = upstream.status();
        let ct = upstream
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let val: serde_json::Value = upstream.json().await.map_err(internal_err)?;
        // Metrics (non-stream): usage from body if present
        if let Some(u) = val.get("usage") {
            let pt = u.get("prompt_tokens").and_then(|x| x.as_i64()).unwrap_or(0) as i32;
            let ct = u
                .get("completion_tokens")
                .and_then(|x| x.as_i64())
                .unwrap_or(0) as i32;
            let tt = u
                .get("total_tokens")
                .and_then(|x| x.as_i64())
                .unwrap_or((pt + ct) as i64) as i32;
            let dur_ms = start.elapsed().as_millis() as i64;
            info!(endpoint = "chat.completions", stream = false, ttft_ms = 0, latency_ms = dur_ms, prompt_tokens = pt, completion_tokens = ct, total_tokens = tt, tokens_per_sec = if dur_ms>0 { (ct as f64) / (dur_ms as f64 / 1000.0) } else { 0.0 }, content_type = %ct, status = %status, "llm request completed");
        } else {
            info!(endpoint = "chat.completions", stream = false, status = %status, "llm request completed (no usage)");
        }
        let body = axum::body::Body::from(serde_json::to_vec(&val).map_err(internal_err)?);
        let mut resp = Response::builder().status(status).body(body).unwrap();
        if !ct.is_empty() {
            resp.headers_mut().insert(
                axum::http::header::CONTENT_TYPE,
                axum::http::HeaderValue::from_str(&ct)
                    .unwrap_or(axum::http::HeaderValue::from_static("application/json")),
            );
        }
        return Ok(resp);
    }

    // Streaming proxy
    let status = upstream.status();
    let is_sse = upstream
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|ct| ct.contains("text/event-stream"))
        .unwrap_or(false);

    // If upstream didn't stream, wrap its JSON into SSE
    if !is_sse {
        let val: serde_json::Value = upstream.json().await.map_err(internal_err)?;
        // Metrics similar to non-stream
        if let Some(u) = val.get("usage") {
            let pt = u.get("prompt_tokens").and_then(|x| x.as_i64()).unwrap_or(0) as i32;
            let ct = u
                .get("completion_tokens")
                .and_then(|x| x.as_i64())
                .unwrap_or(0) as i32;
            let tt = u
                .get("total_tokens")
                .and_then(|x| x.as_i64())
                .unwrap_or((pt + ct) as i64) as i32;
            let dur = start.elapsed();
            let tps = if dur.as_secs_f64() > 0.0 {
                ct as f64 / dur.as_secs_f64()
            } else {
                0.0
            };
            info!(
                endpoint = "chat.completions",
                stream = true,
                ttft_ms = dur.as_millis() as i64,
                prompt_tokens = pt,
                completion_tokens = ct,
                total_tokens = tt,
                tokens_per_sec = tps,
                "wrapped JSON as SSE"
            );
        }
        let json_str = serde_json::to_string(&val).map_err(internal_err)?;
        let first = axum::body::Bytes::from(format!("data: {}\n\n", json_str));
        let done = axum::body::Bytes::from_static(b"data: [DONE]\n\n");
        let stream = futures_util::stream::iter(vec![
            Ok::<_, std::convert::Infallible>(first),
            Ok::<_, std::convert::Infallible>(done),
        ])
        .map_err(|_e| std::io::Error::new(std::io::ErrorKind::Other, "unreachable"));
        let body = axum::body::Body::from_stream(stream);
        let resp = Response::builder()
            .status(status)
            .header("content-type", "text/event-stream")
            .header("cache-control", "no-cache")
            .header("connection", "keep-alive")
            .body(body)
            .unwrap();
        return Ok(resp);
    }

    let (tx, rx) = tokio::sync::mpsc::channel::<Result<axum::body::Bytes, std::io::Error>>(16);
    tokio::spawn(async move {
        let mut s = upstream.bytes_stream();
        // Detect downstream disconnects promptly; when the receiver side of this
        // channel is dropped (client gone or hedged loser), this future resolves.
        let mut rx_closed = tx.closed();
        tokio::pin!(rx_closed);
        let mut first_at: Option<std::time::Instant> = None;
        let mut completion_tokens: Option<i32> = None;
        let mut prompt_tokens: Option<i32> = None;
        let mut total_tokens: Option<i32> = None;
        let mut saw_body_bytes: usize = 0;

        loop {
            tokio::select! {
                // Downstream disconnected (gateway likely canceled hedge loser) — abort upstream immediately
                _ = &mut rx_closed => {
                    debug!(endpoint = "chat.completions", "downstream closed; canceling upstream stream");
                    break;
                }
                maybe_item = s.next() => {
                    let Some(item) = maybe_item else { break };
                    match item {
                        Ok(chunk) => {
                            saw_body_bytes += chunk.len();
                            if first_at.is_none() {
                                first_at = Some(std::time::Instant::now());
                                let ttft = first_at.unwrap().duration_since(start).as_millis() as i64;
                                debug!(endpoint = "chat.completions", ttft_ms = ttft, "first token received");
                            }

                            if let Ok(text) = std::str::from_utf8(&chunk) {
                                for line in text.split('\n') {
                                    let line = line.trim_start();
                                    if let Some(rest) = line.strip_prefix("data:") {
                                        let json_part = rest.trim();
                                        if json_part == "[DONE]" { /* done */ }
                                        else if json_part.starts_with('{') && json_part.ends_with('}') {
                                            if let Ok(v) = serde_json::from_str::<serde_json::Value>(json_part) {
                                                if let Some(u) = v.get("usage") {
                                                    prompt_tokens = u.get("prompt_tokens").and_then(|x| x.as_i64()).map(|x| x as i32);
                                                    completion_tokens = u.get("completion_tokens").and_then(|x| x.as_i64()).map(|x| x as i32);
                                                    total_tokens = u.get("total_tokens").and_then(|x| x.as_i64()).map(|x| x as i32);
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            if tx.send(Ok(axum::body::Bytes::from(chunk))).await.is_err() {
                                // Receiver already dropped — stop immediately
                                break;
                            }
                        }
                        Err(e) => {
                            let _ = tx.send(Err(std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))).await;
                            break;
                        }
                    }
                }
            }
        }

        // Stream completed: log metrics
        let end = std::time::Instant::now();
        let ttft_ms = first_at
            .map(|t| t.duration_since(start).as_millis() as i64)
            .unwrap_or(0);
        let ct = completion_tokens.unwrap_or(0);
        let pt = prompt_tokens.unwrap_or(0);
        let tt = total_tokens.unwrap_or(pt + ct);
        let tokens_per_sec = if let Some(first) = first_at {
            let dur = end.saturating_duration_since(first).as_secs_f64();
            if dur > 0.0 {
                ct as f64 / dur
            } else {
                0.0
            }
        } else {
            0.0
        };
        info!(
            endpoint = "chat.completions",
            stream = true,
            ttft_ms = ttft_ms,
            prompt_tokens = pt,
            completion_tokens = ct,
            total_tokens = tt,
            bytes = saw_body_bytes,
            tokens_per_sec = tokens_per_sec,
            "stream completed"
        );
    });

    // Build streaming response with SSE headers
    let body = axum::body::Body::from_stream(tokio_stream::wrappers::ReceiverStream::new(rx));
    let mut resp = Response::builder()
        .status(status)
        .header("content-type", "text/event-stream")
        .header("cache-control", "no-cache")
        .header("connection", "keep-alive")
        .body(body)
        .unwrap();

    Ok(resp)
}

async fn proxy_embeddings(
    AxumState(st): AxumState<ProxyState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Result<Response, (StatusCode, String)> {
    let start = std::time::Instant::now();
    let url = format!("{}/embeddings", st.vllm_base.trim_end_matches('/'));
    let mut rb = st.http.post(&url);
    if let Some(v) = headers.get("authorization") {
        rb = rb.header("authorization", v);
    }
    let upstream = rb
        .body(body.clone())
        .header("content-type", "application/json")
        .send()
        .await
        .map_err(internal_err)?;
    let status = upstream.status();
    let val: serde_json::Value = upstream.json().await.map_err(internal_err)?;
    if let Some(u) = val.get("usage") {
        let pt = u.get("prompt_tokens").and_then(|x| x.as_i64()).unwrap_or(0) as i32;
        let dur_ms = start.elapsed().as_millis() as i64;
        info!(
            endpoint = "embeddings",
            prompt_tokens = pt,
            latency_ms = dur_ms,
            "embeddings request completed"
        );
    }
    let body = axum::body::Body::from(serde_json::to_vec(&val).map_err(internal_err)?);
    Ok(Response::builder()
        .status(status)
        .header("content-type", "application/json")
        .body(body)
        .unwrap())
}

fn internal_err<E: std::fmt::Display>(e: E) -> (StatusCode, String) {
    (StatusCode::INTERNAL_SERVER_ERROR, format!("{}", e))
}

pub async fn supervise_vllm(cfg: &Config, http: &reqwest::Client) -> Result<()> {
    // Optional: spawn local vLLM if VLLM_CMD is provided
    if let Ok(cmdline) = std::env::var("VLLM_CMD") {
        tokio::spawn(async move {
            loop {
                let mut parts =
                    shell_words::split(&cmdline).unwrap_or_else(|_| vec![cmdline.clone()]);
                if parts.is_empty() {
                    warn!("VLLM_CMD empty");
                    return;
                }
                let bin = parts.remove(0);
                info!(%bin, args=?parts, "starting vLLM process");
                match Command::new(&bin).args(&parts).spawn() {
                    Ok(mut child) => {
                        let status = child.wait().await.ok();
                        warn!(?status, "vLLM process exited; restarting in 3s");
                    }
                    Err(e) => {
                        warn!(error=?e, "failed to start vLLM process; retry in 5s");
                        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                    }
                }
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            }
        });
    }

    // Health check loop: GET /models and cache list for heartbeat
    if let Some(base) = cfg.vllm_base_url.as_deref() {
        let url = format!("{}/models", base.trim_end_matches('/'));
        let http = http.clone();
        tokio::spawn(async move {
            let mut t = tokio::time::interval(std::time::Duration::from_secs(10));
            // tick immediately
            loop {
                t.tick().await;
                match http.get(&url).send().await {
                    Ok(res) if res.status().is_success() => {
                        match res.json::<serde_json::Value>().await {
                            Ok(v) => {
                                let models: Vec<String> = v
                                    .get("data")
                                    .and_then(|d| d.as_array())
                                    .map(|arr| {
                                        arr.iter()
                                            .filter_map(|m| {
                                                m.get("id")
                                                    .and_then(|x| x.as_str())
                                                    .map(|s| s.to_string())
                                            })
                                            .collect()
                                    })
                                    .unwrap_or_default();
                                if !models.is_empty() {
                                    state::set_models(models.clone());
                                    debug!(models=?models, "updated vLLM models");
                                }
                            }
                            Err(e) => warn!(error=?e, "vLLM models parse error"),
                        }
                    }
                    Ok(res) => warn!(status = %res.status(), "vLLM health failed"),
                    Err(e) => warn!(error=?e, "vLLM health error"),
                }
            }
        });
    }

    // Start a minimal OpenAI-compatible HTTP proxy to vLLM
    if let Some(vllm_base) = cfg.vllm_base_url.clone() {
        let http_client = http.clone();
        let (bind, prefix) =
            bind_addr_from_provider_url(&cfg.provider_url).context("invalid PROVIDER_URL")?;
        let st = ProxyState {
            http: http_client,
            vllm_base,
            gateway_base: cfg.gateway_base.clone(),
        };
        let r = Router::new()
            .route(
                &format!("{}/chat/completions", prefix),
                post(proxy_chat_completions),
            )
            .route(&format!("{}/embeddings", prefix), post(proxy_embeddings))
            .route(&format!("{}/models", prefix), get(proxy_models))
            .with_state(st);

        tokio::spawn(async move {
            match tokio::net::TcpListener::bind(&bind).await {
                Ok(listener) => {
                    info!(%bind, "provider HTTP proxy listening");
                    if let Err(e) = axum::serve(listener, r).await {
                        warn!(error=?e, "HTTP proxy server error")
                    }
                }
                Err(e) => warn!(%bind, error=?e, "failed to bind provider HTTP proxy"),
            }
        });
    } else {
        info!("VLLM_BASE_URL not set; HTTP proxy disabled");
    }

    Ok(())
}

async fn proxy_models(
    AxumState(st): AxumState<ProxyState>,
) -> Result<Response, (StatusCode, String)> {
    let url = format!("{}/models", st.vllm_base.trim_end_matches('/'));
    let upstream = st.http.get(&url).send().await.map_err(internal_err)?;
    let status = upstream.status();
    let val: serde_json::Value = upstream.json().await.map_err(internal_err)?;
    let body = axum::body::Body::from(serde_json::to_vec(&val).map_err(internal_err)?);
    Ok(Response::builder()
        .status(status)
        .header("content-type", "application/json")
        .body(body)
        .unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;
    use std::time::Duration;
    use uuid::Uuid;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn acknowledges_gateway_leases_when_configured() {
        let vllm_server = MockServer::start().await;
        let gateway_server = MockServer::start().await;

        let completion_body = serde_json::json!({
            "id": "chatcmpl-1",
            "object": "chat.completion",
            "created": 0,
            "model": "test-model",
            "choices": [{
                "index": 0,
                "finish_reason": "stop",
                "message": {"role": "assistant", "content": "hello"}
            }],
            "usage": {
                "prompt_tokens": 1,
                "completion_tokens": 1,
                "total_tokens": 2
            }
        });

        Mock::given(method("POST"))
            .and(path("/chat/completions"))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(completion_body)
                    .insert_header("content-type", "application/json"),
            )
            .mount(&vllm_server)
            .await;

        let lease_id = Uuid::now_v7();
        let ack_path = format!("/internal/gateway/lease/{}/ack", lease_id);
        Mock::given(method("POST"))
            .and(path(ack_path.as_str()))
            .respond_with(ResponseTemplate::new(200))
            .expect(1)
            .mount(&gateway_server)
            .await;

        let state = ProxyState {
            http: reqwest::Client::new(),
            vllm_base: vllm_server.uri(),
            gateway_base: Some(gateway_server.uri()),
        };

        let mut headers = HeaderMap::new();
        headers.insert(
            "x-gpy-lease-id",
            HeaderValue::from_str(&lease_id.to_string()).unwrap(),
        );
        let body = axum::body::Bytes::from_static(br#"{"model":"test-model","messages":[]}"#);

        let response = proxy_chat_completions(AxumState(state), headers, body)
            .await
            .expect("proxy request succeeds");
        assert_eq!(response.status(), StatusCode::OK);

        tokio::time::timeout(Duration::from_secs(1), async {
            loop {
                let requests = gateway_server.received_requests().await.unwrap();
                if !requests.is_empty() {
                    let body: serde_json::Value =
                        serde_json::from_slice(&requests[0].body).unwrap();
                    assert!(body.get("extend_ttl_seconds").is_some());
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("ack received before timeout");
    }
}

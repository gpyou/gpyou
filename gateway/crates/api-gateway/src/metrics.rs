use axum::response::{IntoResponse, Response};
use once_cell::sync::Lazy;
use prometheus::{Encoder, HistogramVec, IntCounter, IntCounterVec, IntGaugeVec, TextEncoder};

pub static HEDGE_ATTEMPTS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "hedge_attempts_total",
        "Hedge attempts initiated (backup scheduled)",
        &["model", "region"]
    )
    .expect("register hedge_attempts_total")
});

pub static HEDGE_WINS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "hedge_wins_total",
        "Hedge race wins by side",
        &["winner"] // primary|backup
    )
    .expect("register hedge_wins_total")
});

pub static HEDGE_CANCELS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "hedge_cancels_total",
        "Cancellations: client disconnect or hedge loser",
        &["reason"] // client|hedge_loser
    )
    .expect("register hedge_cancels_total")
});

pub static TTFT_MS: Lazy<HistogramVec> = Lazy::new(|| {
    prometheus::register_histogram_vec!(
        "ttft_ms",
        "Time to first token/byte (ms)",
        &["provider", "model", "region"],
        vec![25.0, 50.0, 100.0, 200.0, 400.0, 800.0, 1200.0, 2000.0, 4000.0]
    )
    .expect("register ttft_ms")
});

pub static TOKENS_PER_SEC: Lazy<HistogramVec> = Lazy::new(|| {
    prometheus::register_histogram_vec!(
        "tokens_per_sec",
        "Output tokens per second (winner stream)",
        &["provider", "model", "region"],
        vec![1.0, 2.0, 5.0, 10.0, 20.0, 40.0, 80.0, 160.0]
    )
    .expect("register tokens_per_sec")
});

// LLM queue + job metrics
pub static GPY_LLM_QUEUE_DEPTH: Lazy<IntGaugeVec> = Lazy::new(|| {
    prometheus::register_int_gauge_vec!(
        "gpy_llm_queue_depth",
        "Pending LLM jobs depth",
        &["region", "model"],
    )
    .expect("register gpy_llm_queue_depth")
});

pub static GPY_LLM_QUEUE_AGE_SECONDS: Lazy<HistogramVec> = Lazy::new(|| {
    prometheus::register_histogram_vec!(
        "gpy_llm_queue_age_seconds",
        "Age of pending jobs (created_at → now)",
        &["bucket"],
        vec![0.5, 1.0, 2.0, 4.0, 8.0, 16.0, 32.0, 60.0, 120.0, 300.0]
    )
    .expect("register gpy_llm_queue_age_seconds")
});

pub static GPY_LLM_JOBS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gpy_llm_jobs_total",
        "LLM jobs by final status",
        &["status", "model", "region"],
    )
    .expect("register gpy_llm_jobs_total")
});

pub static GPY_LLM_LEASES_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gpy_llm_leases_total",
        "LLM leases lifecycle count",
        &["status"],
    )
    .expect("register gpy_llm_leases_total")
});

pub static GPY_LLM_JOB_LATENCY_SECONDS: Lazy<HistogramVec> = Lazy::new(|| {
    prometheus::register_histogram_vec!(
        "gpy_llm_job_latency_seconds",
        "End-to-end LLM job latency (created → completed)",
        &["model", "region"],
        vec![0.25, 0.5, 1.0, 2.0, 4.0, 8.0, 16.0, 30.0, 60.0]
    )
    .expect("register gpy_llm_job_latency_seconds")
});

// Hedging control metrics (spec)
pub static GPY_HEDGE_ATTEMPTS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gpy_hedge_attempts_total",
        "Hedge attempts initiated",
        &["model", "region"],
    )
    .expect("register gpy_hedge_attempts_total")
});

pub static GPY_HEDGE_FANOUT: Lazy<IntGaugeVec> = Lazy::new(|| {
    prometheus::register_int_gauge_vec!(
        "gpy_hedge_fanout",
        "Concurrent hedged leases per job",
        &["model"],
    )
    .expect("register gpy_hedge_fanout")
});

pub static GPY_HEDGE_FANOUT_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gpy_hedge_fanout_total",
        "Observed fanout per hedged dispatch plan",
        &["model", "fanout"],
    )
    .expect("register gpy_hedge_fanout_total")
});

pub static GPY_HEDGE_CANCELLATIONS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gpy_hedge_cancellations_total",
        "Hedge cancellations by reason/provider/relay",
        &["reason", "provider", "relay"],
    )
    .expect("register gpy_hedge_cancellations_total")
});

pub static GPY_FIRST_TOKEN_LATENCY_MS: Lazy<HistogramVec> = Lazy::new(|| {
    prometheus::register_histogram_vec!(
        "gpy_first_token_latency_ms",
        "Time from created -> first token (ms)",
        &["model", "region", "provider", "relay"],
        vec![25.0, 50.0, 100.0, 200.0, 400.0, 800.0, 1200.0, 2000.0, 4000.0]
    )
    .expect("register gpy_first_token_latency_ms")
});

pub static GPY_ACK_LATENCY_MS: Lazy<HistogramVec> = Lazy::new(|| {
    prometheus::register_histogram_vec!(
        "gpy_ack_latency_ms",
        "Lease assigned -> ACK latency (ms)",
        &["model", "region", "provider", "relay"],
        vec![10.0, 25.0, 50.0, 100.0, 200.0, 400.0, 800.0, 1600.0]
    )
    .expect("register gpy_ack_latency_ms")
});

pub static GPY_PROVIDER_WS_DISCONNECTS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gpy_provider_ws_disconnects_total",
        "Provider WS disconnects",
        &["reason"]
    )
    .expect("register gpy_provider_ws_disconnects_total")
});

pub static GPY_REQUEUED_JOBS_TOTAL: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gpy_requeued_jobs_total",
        "Jobs requeued by cause",
        &["cause"]
    )
    .expect("register gpy_requeued_jobs_total")
});

pub static GATEWAY_PRICE_RESOLUTION: Lazy<IntCounterVec> = Lazy::new(|| {
    prometheus::register_int_counter_vec!(
        "gateway_price_resolution",
        "Pricing resolution source",
        &["source"]
    )
    .expect("register gateway_price_resolution")
});

pub static GATEWAY_EFFECTIVE_PRICE_USD_PER_1K_OUTPUT: Lazy<HistogramVec> = Lazy::new(|| {
    prometheus::register_histogram_vec!(
        "gateway_effective_price_usd_per_1k_output",
        "Effective USD price per 1k output tokens",
        &["model", "region"]
    )
    .expect("register gateway_effective_price_usd_per_1k_output")
});

// Dynamic provider pricing ingest/expiry metrics
pub static GPY_PROVIDER_BIDS_INGESTED_TOTAL: Lazy<IntCounter> = Lazy::new(|| {
    prometheus::register_int_counter!(
        "gpy_provider_bids_ingested_total",
        "Provider pricing bids ingested"
    )
    .expect("register gpy_provider_bids_ingested_total")
});

pub static GPY_PROVIDER_BIDS_EXPIRED_TOTAL: Lazy<IntCounter> = Lazy::new(|| {
    prometheus::register_int_counter!(
        "gpy_provider_bids_expired_total",
        "Provider pricing bids expired and removed"
    )
    .expect("register gpy_provider_bids_expired_total")
});

pub static GPY_ACTIVE_PROVIDER_BIDS: Lazy<IntGaugeVec> = Lazy::new(|| {
    prometheus::register_int_gauge_vec!(
        "gpy_active_provider_bids",
        "Active provider bids by model/region",
        &["model", "region"],
    )
    .expect("register gpy_active_provider_bids")
});

pub fn init() {
    // Touch statics to force registration at startup
    let _ = &*HEDGE_ATTEMPTS_TOTAL;
    let _ = &*HEDGE_WINS_TOTAL;
    let _ = &*HEDGE_CANCELS_TOTAL;
    let _ = &*TTFT_MS;
    let _ = &*TOKENS_PER_SEC;
    let _ = &*GATEWAY_PRICE_RESOLUTION;
    let _ = &*GATEWAY_EFFECTIVE_PRICE_USD_PER_1K_OUTPUT;
    let _ = &*GPY_LLM_QUEUE_DEPTH;
    let _ = &*GPY_LLM_QUEUE_AGE_SECONDS;
    let _ = &*GPY_LLM_JOBS_TOTAL;
    let _ = &*GPY_LLM_LEASES_TOTAL;
    let _ = &*GPY_LLM_JOB_LATENCY_SECONDS;
    let _ = &*GPY_HEDGE_ATTEMPTS_TOTAL;
    let _ = &*GPY_HEDGE_FANOUT;
    let _ = &*GPY_HEDGE_FANOUT_TOTAL;
    let _ = &*GPY_HEDGE_CANCELLATIONS_TOTAL;
    let _ = &*GPY_FIRST_TOKEN_LATENCY_MS;
    let _ = &*GPY_ACK_LATENCY_MS;
    let _ = &*GPY_PROVIDER_WS_DISCONNECTS_TOTAL;
    let _ = &*GPY_REQUEUED_JOBS_TOTAL;
    let _ = &*GPY_PROVIDER_BIDS_INGESTED_TOTAL;
    let _ = &*GPY_PROVIDER_BIDS_EXPIRED_TOTAL;
    let _ = &*GPY_ACTIVE_PROVIDER_BIDS;
}

pub async fn scrape() -> impl IntoResponse {
    let metric_families = prometheus::gather();
    let mut buf = Vec::new();
    let encoder = TextEncoder::new();
    if let Err(e) = encoder.encode(&metric_families, &mut buf) {
        return Response::builder()
            .status(500)
            .body(axum::body::Body::from(format!("encode error: {}", e)))
            .unwrap();
    }
    Response::builder()
        .status(200)
        .header("content-type", encoder.format_type())
        .body(axum::body::Body::from(buf))
        .unwrap()
}

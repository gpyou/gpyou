use gpyou_agent::config::Config;
use serial_test::serial;
use std::time::Duration;

const VARS: [(&str, &str); 10] = [
    ("RELAY_BASE", "http://relay"),
    ("PROVIDER_ID", "provider"),
    ("PROVIDER_URL", "http://provider"),
    ("REGION", "us-east"),
    ("MODELS", "m1,m2"),
    ("GPU_NAME", "gpu"),
    ("GPU_VRAM_GB", "16"),
    ("PERF_NORM", "1.5"),
    ("MAX_CONCURRENCY", "4"),
    ("HEARTBEAT_MS", "1000"),
];

fn clear_env() {
    for (k, _) in VARS.iter() {
        std::env::remove_var(k);
    }
}

fn set_env() {
    clear_env();
    for (k, v) in VARS.iter() {
        std::env::set_var(k, v);
    }
}

#[test]
#[serial]
fn from_env_success() {
    set_env();
    let cfg = Config::from_env().unwrap();
    assert_eq!(cfg.relay_base, "http://relay");
    assert_eq!(cfg.provider_id, "provider");
    assert_eq!(cfg.provider_url, "http://provider");
    assert_eq!(cfg.region, "us-east");
    assert_eq!(cfg.models, vec!["m1".to_string(), "m2".to_string()]);
    assert_eq!(cfg.gpus, vec![("gpu".to_string(), 16)]);
    assert!((cfg.perf_norm - 1.5).abs() < f32::EPSILON);
    assert_eq!(cfg.max_concurrency, 4);
    assert_eq!(cfg.heartbeat_every, Duration::from_millis(1000));
}

#[test]
#[serial]
fn from_env_missing_var() {
    set_env();
    std::env::remove_var("RELAY_BASE");
    let err = Config::from_env().unwrap_err();
    assert!(err.to_string().contains("RELAY_BASE"));
}

#[test]
#[serial]
fn from_env_invalid_gpu_vram() {
    set_env();
    std::env::set_var("GPU_VRAM_GB", "abc");
    let err = Config::from_env().unwrap_err();
    assert!(err.to_string().contains("GPU_VRAM_GB"));
}

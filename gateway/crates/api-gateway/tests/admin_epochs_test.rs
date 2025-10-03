use std::{collections::HashMap, net::SocketAddr, sync::Arc};

use aggregator_core::{Manifest, ManifestCounts, ManifestTotals};
use api_gateway::{
    auth::{ApiAuth, ApiPrincipal},
    config::Config,
    routes::{self, admin_epochs},
    ws::ProviderHub,
};
use axum::{
    extract::{Path as AxumPath, Path},
    http::{Response, StatusCode},
    routing::get,
    Router,
};
use bytes::Bytes;
use tokio::net::TcpListener;
use uuid::Uuid;

#[derive(Clone)]
struct StubS3 {
    objects: Arc<HashMap<String, Bytes>>,
}

async fn stub_get(
    AxumPath((bucket, key)): AxumPath<(String, String)>,
    axum::extract::State(state): axum::extract::State<StubS3>,
) -> Response<axum::body::Body> {
    let key = key.trim_start_matches('/');
    let full = format!("{bucket}/{key}");
    if let Some(bytes) = state.objects.get(&full) {
        Response::builder()
            .status(StatusCode::OK)
            .body(axum::body::Body::from(bytes.clone()))
            .unwrap()
    } else {
        let body = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message><Key>{}</Key><BucketName>{}</BucketName></Error>",
            key,
            bucket
        );
        Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header("content-type", "application/xml")
            .body(axum::body::Body::from(body))
            .unwrap()
    }
}

async fn spawn_stub(objects: HashMap<String, Bytes>) -> (String, tokio::task::JoinHandle<()>) {
    let state = StubS3 {
        objects: Arc::new(objects),
    };
    let app = Router::new()
        .route("/{bucket}/{*key}", get(stub_get))
        .with_state(state);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr: SocketAddr = listener.local_addr().unwrap();
    let handle = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    (format!("http://{}", addr), handle)
}

fn base_config(endpoint: &str) -> Config {
    let mut cfg = Config {
        database_url: "postgres://127.0.0.1/test".into(),
        redis_url: "redis://127.0.0.1:65535".into(),
        s3_access_key: Some("test".into()),
        s3_secret_key: Some("test".into()),
        s3_region: Some("us-east-1".into()),
        s3_epoch_bucket: Some("epochs-bucket".into()),
        s3_epoch_endpoint: Some(endpoint.into()),
        s3_epoch_region: Some("us-east-1".into()),
        s3_epoch_prefix: Some("epochs".into()),
        s3_epoch_cdn_base_url: Some("https://cdn.example.com/artifacts".into()),
        ..Config::default()
    };
    cfg
}

async fn build_state(cfg: Config) -> routes::AppState {
    let db = api_gateway::db::connect(&cfg.database_url).await.unwrap();
    let redis_pool = api_gateway::redis::connect(&cfg.redis_url).await.unwrap();
    let redis_client = ::redis::Client::open(cfg.redis_url.clone()).unwrap();
    let ws = ProviderHub::new(redis_pool.clone(), redis_client);
    routes::AppState {
        db,
        cfg: cfg.clone(),
        http: reqwest::Client::new(),
        redis: redis_pool,
        ws,
        epoch_storage: cfg.epoch_storage(),
    }
}

fn sample_manifest(epoch: u64, proofs_base: &str) -> Manifest {
    Manifest {
        epoch_id: epoch.to_string(),
        merkle_root: "0x24853b30fd165ecd19d5883cec81a0ef4857d8f63a81dd8f0cf81b3dd8d6bdfb".into(),
        algo: "keccak256-json".into(),
        leaf: "canonical-json".into(),
        from: "2024-06-10T00:00:00Z".into(),
        to: "2024-06-17T00:00:00Z".into(),
        generated_at: "2024-06-18T00:00:00Z".into(),
        generator_version: "0.1.0".into(),
        counts: ManifestCounts {
            accounts: 2,
            receipts: 4,
            quarantined: 0,
        },
        totals_wei: ManifestTotals {
            gross: "1000".into(),
            quarantined: "0".into(),
            net: "1000".into(),
        },
        proofs_base_uri: proofs_base.into(),
    }
}

fn sample_summary(manifest: &Manifest) -> serde_json::Value {
    serde_json::json!({
        "epochId": manifest.epoch_id,
        "merkleRoot": manifest.merkle_root,
        "submitter": "0x0000000000000000000000000000000000000000",
        "sha256": {
            "manifest.json": "abc123",
            "summary.json": "def456",
            "root.txt": "ghi789",
            "leaves.csv": "jkl012"
        },
        "signature": "0xsigned"
    })
}

#[tokio::test]
async fn epoch_contract_happy_path() {
    let epoch = 42u64;
    let proofs_base = "https://cdn.example.com/artifacts/epochs/42/proofs";
    let manifest = sample_manifest(epoch, proofs_base);
    let summary_json = sample_summary(&manifest);

    let manifest_bytes = serde_json::to_vec(&manifest).unwrap();
    let summary_bytes = serde_json::to_vec(&summary_json).unwrap();

    let mut objects = HashMap::new();
    objects.insert(
        "epochs-bucket/epochs/42/manifest.json".into(),
        Bytes::from(manifest_bytes.clone()),
    );
    objects.insert(
        "epochs-bucket/epochs/42/summary.json".into(),
        Bytes::from(summary_bytes.clone()),
    );
    objects.insert(
        "epochs-bucket/epochs/42/root.txt".into(),
        Bytes::from(format!("{}\n", manifest.merkle_root)),
    );
    objects.insert(
        "epochs-bucket/epochs/42/leaves.csv".into(),
        Bytes::from_static(b"account,amount_wei,leaf_hash\n0xabc,1,0xdef\n"),
    );

    let (endpoint, handle) = spawn_stub(objects).await;

    let cfg = base_config(&endpoint);
    let state = build_state(cfg).await;

    let principal = ApiPrincipal {
        project_id: Uuid::new_v4(),
        api_key_id: Uuid::new_v4(),
        rl_refill: 1,
        rl_burst: 10,
        prefix: "testpref".into(),
    };

    let response = admin_epochs::get_epoch(
        axum::extract::State(state.clone()),
        Path(epoch),
        api_gateway::auth::Admin,
        ApiAuth(principal),
    )
    .await
    .expect("contract response");

    let axum::Json(body) = response;
    assert_eq!(body.epoch, epoch);
    assert_eq!(body.root, manifest.merkle_root);
    assert_eq!(body.manifest.proofs_base_uri, proofs_base);

    let body_json = serde_json::to_value(&body)
        .expect("serialize contract")
        .as_object()
        .unwrap()
        .clone();
    let artifacts_json = body_json
        .get("artifacts")
        .and_then(|v| v.as_object())
        .expect("artifacts map");
    let manifest_json = artifacts_json
        .get("manifest")
        .and_then(|v| v.as_object())
        .expect("manifest artifact");
    let signed = manifest_json
        .get("signed")
        .and_then(|v| v.as_str())
        .expect("signed url");
    assert!(signed.starts_with(&format!(
        "{}/epochs-bucket/epochs/42/manifest.json?",
        endpoint
    )));
    let canonical = manifest_json
        .get("canonical")
        .and_then(|v| v.as_str())
        .expect("canonical");
    assert_eq!(
        canonical,
        "https://cdn.example.com/artifacts/epochs/42/manifest.json"
    );
    assert_eq!(
        manifest_json.get("sha256").and_then(|v| v.as_str()),
        Some("abc123")
    );
    assert_eq!(
        manifest_json.get("bytes").and_then(|v| v.as_u64()),
        Some(manifest_bytes.len() as u64)
    );

    let proofs_json = body_json
        .get("proofs")
        .and_then(|v| v.as_object())
        .expect("proofs object");
    assert_eq!(
        proofs_json
            .get("manifest_base_uri")
            .and_then(|v| v.as_str())
            .expect("manifest_base_uri"),
        proofs_base
    );
    assert_eq!(
        proofs_json
            .get("key_prefix")
            .and_then(|v| v.as_str())
            .expect("key_prefix"),
        "epochs/42/proofs"
    );

    handle.abort();
    let _ = handle.await;
}

#[tokio::test]
async fn missing_manifest_maps_to_not_found() {
    let epoch = 7u64;
    let (endpoint, handle) = spawn_stub(HashMap::new()).await;
    let cfg = base_config(&endpoint);
    let state = build_state(cfg).await;
    let principal = ApiPrincipal {
        project_id: Uuid::new_v4(),
        api_key_id: Uuid::new_v4(),
        rl_refill: 1,
        rl_burst: 10,
        prefix: "testpref".into(),
    };

    let err = admin_epochs::get_epoch(
        axum::extract::State(state.clone()),
        Path(epoch),
        api_gateway::auth::Admin,
        ApiAuth(principal),
    )
    .await
    .err()
    .expect("should fail");

    match err {
        api_gateway::errors::ApiError::NotFound(msg) => {
            assert!(msg.contains("manifest.json"));
        }
        other => panic!("unexpected error: {:?}", other),
    }

    handle.abort();
    let _ = handle.await;
}

#[tokio::test]
async fn missing_epoch_storage_configuration() {
    let mut cfg = Config::default();
    cfg.database_url = "postgres://127.0.0.1/test".into();
    cfg.redis_url = "redis://127.0.0.1:65535".into();
    let state = build_state(cfg).await;
    let principal = ApiPrincipal {
        project_id: Uuid::new_v4(),
        api_key_id: Uuid::new_v4(),
        rl_refill: 1,
        rl_burst: 10,
        prefix: "testpref".into(),
    };

    let err = admin_epochs::get_epoch(
        axum::extract::State(state),
        Path(1),
        api_gateway::auth::Admin,
        ApiAuth(principal),
    )
    .await
    .err()
    .expect("storage not configured");

    match err {
        api_gateway::errors::ApiError::BadRequest(msg) => {
            assert!(msg.contains("epoch storage"));
        }
        other => panic!("unexpected error: {:?}", other),
    }
}

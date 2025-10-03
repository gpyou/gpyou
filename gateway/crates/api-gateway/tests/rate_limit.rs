use std::net::TcpListener;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use axum::{routing::get, Router};
use http::Request;
use tower::ServiceExt; // for oneshot

use api_gateway::auth::ApiPrincipal;
use api_gateway::rate_limit::RateLimitLayer;
use api_gateway::redis::{self as app_redis, RedisPool};
use redis::Client as RedisClient;
use uuid::Uuid;

fn spawn_redis() -> (Child, String) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let child = Command::new("redis-server")
        .args([
            "--save",
            "",
            "--appendonly",
            "no",
            "--port",
            &port.to_string(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("start redis");
    let url = format!("redis://127.0.0.1:{port}/");
    // wait for redis to be ready
    for _ in 0..50 {
        if RedisClient::open(url.clone())
            .unwrap()
            .get_connection()
            .is_ok()
        {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    (child, url)
}

async fn test_router(pool: RedisPool) -> Router {
    let layer = RateLimitLayer::new(pool, "test".to_string(), 1, 2, 1, 2);
    Router::new()
        .route("/", get(|| async { "ok" }))
        .layer(layer)
}

#[tokio::test]
async fn rate_limits_anonymous_bucket() {
    let (mut child, url) = spawn_redis();
    let pool = app_redis::connect(&url).await.unwrap();
    let app = test_router(pool.clone()).await;

    let res1 = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/")
                .body(axum::body::Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(res1.status().is_success());

    let res2 = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/")
                .body(axum::body::Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(res2.status().is_success());

    let res3 = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/")
                .body(axum::body::Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res3.status(), http::StatusCode::TOO_MANY_REQUESTS);

    let _ = child.kill();
}

#[tokio::test]
async fn rate_limits_by_authorization_prefix() {
    let (mut child, url) = spawn_redis();
    let pool = app_redis::connect(&url).await.unwrap();
    let app = test_router(pool.clone()).await;

    let auth_a = "Bearer aaaaaaaaaaaaaaaa";

    let req1 = Request::builder()
        .uri("/")
        .header(http::header::AUTHORIZATION, auth_a)
        .body(axum::body::Body::empty())
        .unwrap();
    let res1 = app.clone().oneshot(req1).await.unwrap();
    assert!(res1.status().is_success());

    let req2 = Request::builder()
        .uri("/")
        .header(http::header::AUTHORIZATION, auth_a)
        .body(axum::body::Body::empty())
        .unwrap();
    let res2 = app.clone().oneshot(req2).await.unwrap();
    assert!(res2.status().is_success());

    let req3 = Request::builder()
        .uri("/")
        .header(http::header::AUTHORIZATION, auth_a)
        .body(axum::body::Body::empty())
        .unwrap();
    let res3 = app.clone().oneshot(req3).await.unwrap();
    assert_eq!(res3.status(), http::StatusCode::TOO_MANY_REQUESTS);

    tokio::time::sleep(Duration::from_millis(1100)).await;
    {
        let mut conn = pool.clone().get().await.unwrap();
        let _: () = redis::cmd("FLUSHDB").query_async(&mut *conn).await.unwrap();
    }

    let auth_b = "Bearer bbbbbbbbbbbbbbbb";
    let app_b = test_router(pool).await;
    let reqb1 = Request::builder()
        .uri("/")
        .header(http::header::AUTHORIZATION, auth_b)
        .body(axum::body::Body::empty())
        .unwrap();
    let resb1 = app_b.clone().oneshot(reqb1).await.unwrap();
    assert!(resb1.status().is_success());

    let reqb2 = Request::builder()
        .uri("/")
        .header(http::header::AUTHORIZATION, auth_b)
        .body(axum::body::Body::empty())
        .unwrap();
    let resb2 = app_b.clone().oneshot(reqb2).await.unwrap();
    assert!(resb2.status().is_success());

    let _ = child.kill();
}

#[tokio::test]
async fn rate_limits_prefers_inserted_principal() {
    let (mut child, url) = spawn_redis();
    let pool = app_redis::connect(&url).await.unwrap();
    let app = test_router(pool).await;

    let principal = ApiPrincipal {
        project_id: Uuid::nil(),
        api_key_id: Uuid::nil(),
        rl_refill: 1,
        rl_burst: 2,
        prefix: "custompref".to_string(),
    };

    let mut req1 = Request::builder()
        .uri("/")
        .body(axum::body::Body::empty())
        .unwrap();
    req1.extensions_mut().insert(principal.clone());
    let res1 = app.clone().oneshot(req1).await.unwrap();
    assert!(res1.status().is_success());

    let mut req2 = Request::builder()
        .uri("/")
        .body(axum::body::Body::empty())
        .unwrap();
    req2.extensions_mut().insert(principal.clone());
    let res2 = app.clone().oneshot(req2).await.unwrap();
    assert!(res2.status().is_success());

    let mut req3 = Request::builder()
        .uri("/")
        .body(axum::body::Body::empty())
        .unwrap();
    req3.extensions_mut().insert(principal);
    let res3 = app.clone().oneshot(req3).await.unwrap();
    assert_eq!(res3.status(), http::StatusCode::TOO_MANY_REQUESTS);

    let _ = child.kill();
}

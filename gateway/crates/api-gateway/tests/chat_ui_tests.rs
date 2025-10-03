use std::env;

use api_gateway::{
    auth::{ApiAuth, ApiPrincipal},
    config::Config,
    routes::{self, chat_ui},
    ws::ProviderHub,
};
use axum::{
    extract::{Path, Query, State},
    Json,
};
use reqwest::Client;
use sqlx::{postgres::PgPoolOptions, Pool, Postgres};
use uuid::Uuid;

struct TestContext {
    state: routes::AppState,
    principal: ApiPrincipal,
    db: Pool<Postgres>,
    admin: Pool<Postgres>,
    schema: String,
}

impl TestContext {
    async fn new() -> Option<Self> {
        let base_url = env::var("TEST_DATABASE_URL").ok()?;
        let schema = format!("chat_test_{}", Uuid::now_v7().to_string().replace('-', ""));

        let admin = PgPoolOptions::new()
            .max_connections(1)
            .connect(&base_url)
            .await
            .ok()?;
        let create_schema = format!("CREATE SCHEMA IF NOT EXISTS {}", schema);
        sqlx::query(&create_schema).execute(&admin).await.ok()?;

        let sep = if base_url.contains('?') { "&" } else { "?" };
        let db_url = format!("{}{}options=-csearch_path%3D{}", base_url, sep, schema);
        let db = PgPoolOptions::new()
            .max_connections(5)
            .connect(&db_url)
            .await
            .ok()?;
        sqlx::migrate!("../../migrations").run(&db).await.ok()?;

        let mut cfg = Config::default();
        cfg.bind_addr = "127.0.0.1:0".into();
        cfg.database_url = db_url.clone();
        cfg.redis_url = "redis://127.0.0.1:6379".into();
        cfg.vllm_base_url = "http://127.0.0.1:65535".into();
        cfg.dev_override_api_key = Some("override".into());

        let redis_pool = match api_gateway::redis::connect(&cfg.redis_url).await {
            Ok(pool) => pool,
            Err(_) => return None,
        };
        let redis_client = match redis::Client::open(cfg.redis_url.clone()) {
            Ok(client) => client,
            Err(_) => return None,
        };
        let ws = ProviderHub::new(redis_pool.clone(), redis_client);
        let state = routes::AppState {
            db: db.clone(),
            cfg: cfg.clone(),
            http: Client::new(),
            redis: redis_pool,
            ws,
            epoch_storage: cfg.epoch_storage(),
        };

        let project_id = Uuid::new_v4();
        sqlx::query("INSERT INTO projects (id, name) VALUES ($1,$2)")
            .bind(project_id)
            .bind("chat-test")
            .execute(&db)
            .await
            .ok()?;

        let principal = ApiPrincipal {
            project_id,
            api_key_id: Uuid::new_v4(),
            rl_refill: 100,
            rl_burst: 1000,
            prefix: "testpref".into(),
        };

        Some(Self {
            state,
            principal,
            db,
            admin,
            schema,
        })
    }

    async fn cleanup(self) {
        let Self {
            state,
            db,
            admin,
            schema,
            ..
        } = self;
        drop(state);
        drop(db);
        let drop_schema = format!("DROP SCHEMA IF EXISTS {} CASCADE", schema);
        let _ = sqlx::query(&drop_schema).execute(&admin).await;
    }
}

#[tokio::test]
async fn chat_thread_and_message_roundtrip() {
    let Some(ctx) = TestContext::new().await else {
        eprintln!("skipping chat_thread_and_message_roundtrip; TEST_DATABASE_URL not set");
        return;
    };
    let principal = ctx.principal.clone();
    let state = ctx.state.clone();

    let Json(folder) = chat_ui::folder_create(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Json(chat_ui::FolderCreate {
            name: "General".into(),
        }),
    )
    .await
    .expect("create folder");

    let Json(thread) = chat_ui::thread_create(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Json(chat_ui::ThreadCreate {
            title: Some("First chat".into()),
            folder_id: Some(folder.id),
        }),
    )
    .await
    .expect("create thread");

    let Json(user_message) = chat_ui::message_create(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Path(thread.id),
        Json(chat_ui::MessageCreate {
            role: "user".into(),
            content: "Hello there".into(),
        }),
    )
    .await
    .expect("create message");

    assert_eq!(user_message.role, "user");
    assert_eq!(user_message.content, "Hello there");

    let Json(threads) = chat_ui::threads_list(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Query(chat_ui::ThreadsQuery {
            folder_id: Some(folder.id),
            include_archived: Some(false),
        }),
    )
    .await
    .expect("list threads");

    assert_eq!(threads.len(), 1);
    let t = &threads[0];
    assert_eq!(t.id, thread.id);
    assert_eq!(t.folder_id, Some(folder.id));
    assert_eq!(t.title, "First chat");
    assert!(t.last_message_at.is_some());

    let Json(messages) = chat_ui::messages_list(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Path(thread.id),
    )
    .await
    .expect("list messages");

    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0].content, "Hello there");

    drop(state);
    ctx.cleanup().await;
}

#[tokio::test]
async fn chat_search_returns_hits() {
    let Some(ctx) = TestContext::new().await else {
        eprintln!("skipping chat_search_returns_hits; TEST_DATABASE_URL not set");
        return;
    };
    let principal = ctx.principal.clone();
    let state = ctx.state.clone();

    let Json(thread) = chat_ui::thread_create(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Json(chat_ui::ThreadCreate {
            title: Some("Search thread".into()),
            folder_id: None,
        }),
    )
    .await
    .expect("create thread");

    let _ = chat_ui::message_create(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Path(thread.id),
        Json(chat_ui::MessageCreate {
            role: "assistant".into(),
            content: "The quick brown fox prefers friendly llamas.".into(),
        }),
    )
    .await
    .expect("create assistant message");

    let Json(hits) = chat_ui::search(
        State(state.clone()),
        ApiAuth(principal.clone()),
        Json(chat_ui::SearchQuery {
            q: "llamas".into(),
            limit: Some(5),
        }),
    )
    .await
    .expect("search messages");

    assert!(!hits.is_empty());
    assert_eq!(hits[0].thread_id, thread.id);
    assert!(!hits[0].snippet.is_empty());
    assert!(hits
        .iter()
        .any(|h| h.snippet.to_lowercase().contains("llamas")));

    drop(state);
    ctx.cleanup().await;
}

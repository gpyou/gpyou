use axum::{
    extract::{Path, Query, State},
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use super::AppState;
use crate::auth::ApiAuth;

// ===== Folders =====

#[derive(Serialize)]
pub struct ChatFolder {
    pub id: Uuid,
    pub name: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn folders_list(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
) -> Result<Json<Vec<ChatFolder>>, crate::errors::ApiError> {
    let rows = sqlx::query(
        "SELECT id, name, created_at FROM chat_folders WHERE project_id=$1 ORDER BY name",
    )
    .bind(p.project_id)
    .fetch_all(&state.db)
    .await
    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let items = rows
        .into_iter()
        .map(|r| ChatFolder {
            id: r.get("id"),
            name: r.get("name"),
            created_at: r.get("created_at"),
        })
        .collect();
    Ok(Json(items))
}

#[derive(Deserialize)]
pub struct FolderCreate {
    pub name: String,
}

pub async fn folder_create(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Json(body): Json<FolderCreate>,
) -> Result<Json<ChatFolder>, crate::errors::ApiError> {
    let row = sqlx::query(
        "INSERT INTO chat_folders (project_id, name) VALUES ($1,$2) RETURNING id, name, created_at",
    )
    .bind(p.project_id)
    .bind(body.name.trim())
    .fetch_one(&state.db)
    .await
    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(Json(ChatFolder {
        id: row.get("id"),
        name: row.get("name"),
        created_at: row.get("created_at"),
    }))
}

#[derive(Deserialize)]
pub struct FolderUpdate {
    pub name: Option<String>,
}

pub async fn folder_update(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Path(id): Path<Uuid>,
    Json(body): Json<FolderUpdate>,
) -> Result<Json<ChatFolder>, crate::errors::ApiError> {
    // Ensure ownership
    let _check: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM chat_folders WHERE id=$1 AND project_id=$2")
            .bind(id)
            .bind(p.project_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    if let Some(name) = body.name.as_deref() {
        let _ = sqlx::query(
            "UPDATE chat_folders SET name=$2, updated_at=now() WHERE id=$1 AND project_id=$3",
        )
        .bind(id)
        .bind(name.trim())
        .bind(p.project_id)
        .execute(&state.db)
        .await;
    }
    let row = sqlx::query("SELECT id, name, created_at FROM chat_folders WHERE id=$1")
        .bind(id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(Json(ChatFolder {
        id: row.get("id"),
        name: row.get("name"),
        created_at: row.get("created_at"),
    }))
}

pub async fn folder_delete(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Path(id): Path<Uuid>,
) -> Result<String, crate::errors::ApiError> {
    // Disassociate threads from folder
    let _ =
        sqlx::query("UPDATE chat_threads SET folder_id=NULL WHERE folder_id=$1 AND project_id=$2")
            .bind(id)
            .bind(p.project_id)
            .execute(&state.db)
            .await;
    let _ = sqlx::query("DELETE FROM chat_folders WHERE id=$1 AND project_id=$2")
        .bind(id)
        .bind(p.project_id)
        .execute(&state.db)
        .await;
    Ok("ok".into())
}

// ===== Threads =====

#[derive(Serialize)]
pub struct ChatThreadItem {
    pub id: Uuid,
    pub title: String,
    pub folder_id: Option<Uuid>,
    pub archived: bool,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub updated_at: chrono::DateTime<chrono::Utc>,
    pub last_message_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(Deserialize)]
pub struct ThreadsQuery {
    pub folder_id: Option<Uuid>,
    pub include_archived: Option<bool>,
}

pub async fn threads_list(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Query(q): Query<ThreadsQuery>,
) -> Result<Json<Vec<ChatThreadItem>>, crate::errors::ApiError> {
    let include_archived = q.include_archived.unwrap_or(false);
    let mut sql = String::from("SELECT t.id, t.title, t.folder_id, t.archived, t.created_at, t.updated_at, MAX(m.created_at) AS last_message_at FROM chat_threads t LEFT JOIN chat_messages m ON m.thread_id=t.id WHERE t.project_id=$1");
    if let Some(fid) = q.folder_id {
        sql.push_str(" AND t.folder_id = $2");
        if !include_archived {
            sql.push_str(" AND t.archived=false");
        }
        sql.push_str(
            " GROUP BY t.id ORDER BY COALESCE(MAX(m.created_at), t.updated_at) DESC LIMIT 500",
        );
        let rows = sqlx::query(&sql)
            .bind(p.project_id)
            .bind(fid)
            .fetch_all(&state.db)
            .await
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
        let items = rows
            .into_iter()
            .map(|r| ChatThreadItem {
                id: r.get("id"),
                title: r.get("title"),
                folder_id: r.try_get("folder_id").ok(),
                archived: r.get("archived"),
                created_at: r.get("created_at"),
                updated_at: r.get("updated_at"),
                last_message_at: r.try_get("last_message_at").ok(),
            })
            .collect();
        return Ok(Json(items));
    } else {
        if !include_archived {
            sql.push_str(" AND t.archived=false");
        }
        sql.push_str(
            " GROUP BY t.id ORDER BY COALESCE(MAX(m.created_at), t.updated_at) DESC LIMIT 500",
        );
        let rows = sqlx::query(&sql)
            .bind(p.project_id)
            .fetch_all(&state.db)
            .await
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
        let items = rows
            .into_iter()
            .map(|r| ChatThreadItem {
                id: r.get("id"),
                title: r.get("title"),
                folder_id: r.try_get("folder_id").ok(),
                archived: r.get("archived"),
                created_at: r.get("created_at"),
                updated_at: r.get("updated_at"),
                last_message_at: r.try_get("last_message_at").ok(),
            })
            .collect();
        return Ok(Json(items));
    }
}

#[derive(Deserialize)]
pub struct ThreadCreate {
    pub title: Option<String>,
    pub folder_id: Option<Uuid>,
}

pub async fn thread_create(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Json(b): Json<ThreadCreate>,
) -> Result<Json<ChatThreadItem>, crate::errors::ApiError> {
    let row = sqlx::query("INSERT INTO chat_threads (project_id, title, folder_id) VALUES ($1, COALESCE($2,'New chat'), $3) RETURNING id, title, folder_id, archived, created_at, updated_at")
        .bind(p.project_id)
        .bind(b.title.as_deref())
        .bind(b.folder_id)
        .fetch_one(&state.db)
        .await
        .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(Json(ChatThreadItem {
        id: row.get("id"),
        title: row.get("title"),
        folder_id: row.try_get("folder_id").ok(),
        archived: row.get("archived"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
        last_message_at: None,
    }))
}

#[derive(Deserialize)]
pub struct ThreadUpdate {
    pub title: Option<String>,
    pub folder_id: Option<Uuid>,
    pub archived: Option<bool>,
}

pub async fn thread_update(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Path(id): Path<Uuid>,
    Json(b): Json<ThreadUpdate>,
) -> Result<Json<ChatThreadItem>, crate::errors::ApiError> {
    let _owner: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM chat_threads WHERE id=$1 AND project_id=$2")
            .bind(id)
            .bind(p.project_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    if let Some(title) = b.title.as_deref() {
        let _ = sqlx::query("UPDATE chat_threads SET title=$2, updated_at=now() WHERE id=$1")
            .bind(id)
            .bind(title.trim())
            .execute(&state.db)
            .await;
    }
    if let Some(fid) = b.folder_id {
        let _ = sqlx::query("UPDATE chat_threads SET folder_id=$2, updated_at=now() WHERE id=$1")
            .bind(id)
            .bind(fid)
            .execute(&state.db)
            .await;
    }
    if let Some(arch) = b.archived {
        let _ = sqlx::query("UPDATE chat_threads SET archived=$2, updated_at=now() WHERE id=$1")
            .bind(id)
            .bind(arch)
            .execute(&state.db)
            .await;
    }
    let row = sqlx::query("SELECT id, title, folder_id, archived, created_at, updated_at FROM chat_threads WHERE id=$1")
        .bind(id).fetch_one(&state.db).await.map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(Json(ChatThreadItem {
        id: row.get("id"),
        title: row.get("title"),
        folder_id: row.try_get("folder_id").ok(),
        archived: row.get("archived"),
        created_at: row.get("created_at"),
        updated_at: row.get("updated_at"),
        last_message_at: None,
    }))
}

// ===== Messages =====

#[derive(Serialize)]
pub struct ChatMessage {
    pub id: Uuid,
    pub role: String,
    pub content: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn messages_list(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Path(thread_id): Path<Uuid>,
) -> Result<Json<Vec<ChatMessage>>, crate::errors::ApiError> {
    let _owner: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM chat_threads WHERE id=$1 AND project_id=$2")
            .bind(thread_id)
            .bind(p.project_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let rows = sqlx::query("SELECT id, role, content, created_at FROM chat_messages WHERE thread_id=$1 ORDER BY created_at")
        .bind(thread_id).fetch_all(&state.db).await.map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let items = rows
        .into_iter()
        .map(|r| ChatMessage {
            id: r.get("id"),
            role: r.get("role"),
            content: r.get("content"),
            created_at: r.get("created_at"),
        })
        .collect();
    Ok(Json(items))
}

#[derive(Deserialize)]
pub struct MessageCreate {
    pub role: String,
    pub content: String,
}

pub async fn message_create(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Path(thread_id): Path<Uuid>,
    Json(b): Json<MessageCreate>,
) -> Result<Json<ChatMessage>, crate::errors::ApiError> {
    let _owner: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM chat_threads WHERE id=$1 AND project_id=$2")
            .bind(thread_id)
            .bind(p.project_id)
            .fetch_optional(&state.db)
            .await
            .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let row = sqlx::query("INSERT INTO chat_messages (thread_id, role, content) VALUES ($1,$2,$3) RETURNING id, role, content, created_at")
        .bind(thread_id).bind(b.role.trim()).bind(b.content).fetch_one(&state.db).await.map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    Ok(Json(ChatMessage {
        id: row.get("id"),
        role: row.get("role"),
        content: row.get("content"),
        created_at: row.get("created_at"),
    }))
}

// ===== Search =====

#[derive(Deserialize)]
pub struct SearchQuery {
    pub q: String,
    pub limit: Option<i64>,
}

#[derive(Serialize)]
pub struct SearchHit {
    pub thread_id: Uuid,
    pub message_id: Uuid,
    pub snippet: String,
    pub rank: f32,
}

pub async fn search(
    State(state): State<AppState>,
    ApiAuth(p): ApiAuth,
    Json(b): Json<SearchQuery>,
) -> Result<Json<Vec<SearchHit>>, crate::errors::ApiError> {
    let q = b.q.trim();
    if q.is_empty() {
        return Ok(Json(vec![]));
    }
    let limit = b.limit.unwrap_or(50).clamp(1, 200);
    // Join messages -> threads to scope by project_id
    let rows = sqlx::query(
        r#"SELECT m.thread_id, m.id AS message_id,
                   ts_headline('simple', m.content, plainto_tsquery('simple', $1)) AS snippet,
                   ts_rank(m.ts, plainto_tsquery('simple', $1)) AS rank
            FROM chat_messages m
            JOIN chat_threads t ON t.id = m.thread_id
            WHERE t.project_id = $2 AND m.ts @@ plainto_tsquery('simple', $1)
            ORDER BY rank DESC
            LIMIT $3"#,
    )
    .bind(q)
    .bind(p.project_id)
    .bind(limit)
    .fetch_all(&state.db)
    .await
    .map_err(|e| crate::errors::ApiError::Anyhow(e.into()))?;
    let hits = rows
        .into_iter()
        .map(|r| SearchHit {
            thread_id: r.get("thread_id"),
            message_id: r.get("message_id"),
            snippet: r.get::<String, _>("snippet"),
            rank: r.get::<f32, _>("rank"),
        })
        .collect();
    Ok(Json(hits))
}

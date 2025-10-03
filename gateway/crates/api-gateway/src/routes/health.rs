use crate::routes::AppState;
use axum::{extract::State, response::IntoResponse};

/// Liveness probe: process is up.
pub async fn healthz() -> impl IntoResponse {
    axum::http::StatusCode::OK
}

/// Readiness probe: DB (and Redis) reachable.
#[allow(dead_code)]
pub async fn readyz(State(state): State<AppState>) -> impl IntoResponse {
    // DB ping
    let db_ok = sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0)
        == 1;

    // Redis ping (best-effort)
    let redis_ok = match state.redis.get().await {
        Ok(mut conn) => {
            // redis 0.32's query_async only takes the return type generic.
            // Deref the pooled object to a `MultiplexedConnection`.
            redis::cmd("PING")
                .query_async::<String>(&mut *conn)
                .await
                .is_ok()
        }
        Err(_) => false,
    };

    if db_ok && redis_ok {
        axum::http::StatusCode::OK
    } else {
        axum::http::StatusCode::SERVICE_UNAVAILABLE
    }
}

use axum::{
    extract::FromRequestParts,
    http::{request::Parts, StatusCode},
};
use std::future::Future;

use super::session::SessionAuth;

/// Extractor ensuring the session user has admin privileges.
pub struct Admin;

impl FromRequestParts<crate::routes::AppState> for Admin {
    type Rejection = (StatusCode, &'static str);

    fn from_request_parts(
        parts: &mut Parts,
        state: &crate::routes::AppState,
    ) -> impl Future<Output = Result<Self, Self::Rejection>> + Send {
        let fut = SessionAuth::from_request_parts(parts, state);
        async move {
            let SessionAuth(sess) = fut.await?;
            if sess.is_admin {
                Ok(Admin)
            } else {
                Err((StatusCode::FORBIDDEN, "Admin required"))
            }
        }
    }
}

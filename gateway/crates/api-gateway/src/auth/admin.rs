use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, StatusCode},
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
        // Dev-only bypass: if Authorization: Bearer matches DEV_OVERRIDE_API_KEY and we're not in production,
        // allow admin without requiring a session. This mirrors the ApiAuth dev override for easy local testing.
        let authz = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
            .unwrap_or_default();
        let allow_dev_override = cfg!(debug_assertions)
            || std::env::var("ENV")
                .map(|v| v != "production")
                .unwrap_or(false);
        let dev_key = state.cfg.dev_override_api_key.clone();

        let fut = SessionAuth::from_request_parts(parts, state);
        async move {
            if allow_dev_override {
                if let Some(dev) = dev_key.as_deref() {
                    let token = authz.strip_prefix("Bearer ").unwrap_or("").trim();
                    if !dev.is_empty() && token == dev {
                        return Ok(Admin);
                    }
                }
            }
            let SessionAuth(sess) = fut.await?;
            if sess.is_admin {
                Ok(Admin)
            } else {
                Err((StatusCode::FORBIDDEN, "Admin required"))
            }
        }
    }
}

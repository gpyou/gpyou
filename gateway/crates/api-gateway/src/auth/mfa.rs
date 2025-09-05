use axum::{
    extract::FromRequestParts,
    http::{request::Parts, StatusCode},
};
use std::future::Future;

use super::session::SessionAuth;

/// Extractor ensuring the session has passed MFA.
pub struct Mfa;

impl FromRequestParts<crate::routes::AppState> for Mfa {
    type Rejection = (StatusCode, &'static str);

    fn from_request_parts(
        parts: &mut Parts,
        state: &crate::routes::AppState,
    ) -> impl Future<Output = Result<Self, Self::Rejection>> + Send {
        let fut = SessionAuth::from_request_parts(parts, state);
        async move {
            let SessionAuth(sess) = fut.await?;
            if sess.mfa_passed {
                Ok(Mfa)
            } else {
                Err((StatusCode::FORBIDDEN, "MFA required"))
            }
        }
    }
}

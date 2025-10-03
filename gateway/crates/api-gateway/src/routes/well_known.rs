use axum::{extract::State, Json};
use serde::Serialize;

use super::AppState;

#[derive(Serialize)]
struct SignerEntry {
    kid: u16,
    address: String,
    created_at: String,
    status: String,
}

#[derive(Serialize)]
pub struct SignersResp {
    version: u32,
    signers: Vec<SignerEntry>,
}

pub async fn gpy_signers(State(state): State<AppState>) -> Json<SignersResp> {
    let mut list = Vec::new();
    if let (Some(kid), Some(ref sk_hex)) =
        (&state.cfg.gpy_eip712_kid, &state.cfg.gpy_eip712_privkey)
    {
        if let Ok(signer) = crate::crypto::eip712::Eip712Signer::from_hex_privkey(*kid, sk_hex) {
            let addr_hex = crate::crypto::eip712::hex_encode_lower(&signer.address);
            list.push(SignerEntry {
                kid: *kid,
                address: addr_hex,
                created_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
                status: "active".to_string(),
            });
        }
    }

    Json(SignersResp {
        version: 1,
        signers: list,
    })
}

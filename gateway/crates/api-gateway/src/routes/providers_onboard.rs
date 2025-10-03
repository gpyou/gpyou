// crates/api-gateway/src/routes/providers_onboard.rs
use crate::errors::ApiError;
use crate::routes::AppState;
use crate::{auth::SessionAuth, receipts};
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap};
use axum::Json;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{Duration, Utc};
use ethers_core::types::Address;
use ethers_core::utils::{keccak256, to_checksum};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use rand::{Rng, RngCore};
use redis::AsyncCommands;
use ring::signature::UnparsedPublicKey;
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::collections::BTreeMap;
use std::str::FromStr;
use uuid::Uuid;

// ===== Helpers

fn normalize_email(s: &str) -> String {
    s.trim().to_lowercase()
}

fn is_e164(phone: &str) -> bool {
    regex::Regex::new(r"^\+[1-9][0-9]{6,14}$")
        .unwrap()
        .is_match(phone.trim())
}

fn hash_code(c: &str) -> Vec<u8> {
    let mut h = Sha256::new();
    h.update(c.as_bytes());
    h.finalize().to_vec()
}

fn rand_code_6() -> String {
    format!("{:06}", rand::rng().random_range(0..1_000_000))
}

fn canonicalize_json(value: &JsonValue) -> String {
    fn sort(v: &JsonValue) -> JsonValue {
        match v {
            JsonValue::Object(map) => {
                let mut b = BTreeMap::new();
                for (k, vv) in map.iter() {
                    b.insert(k.clone(), sort(vv));
                }
                JsonValue::Object(b.into_iter().collect())
            }
            JsonValue::Array(arr) => JsonValue::Array(arr.iter().map(sort).collect()),
            _ => v.clone(),
        }
    }
    let sorted = sort(value);
    serde_json::to_string(&sorted).unwrap_or_else(|_| "{}".to_string())
}

fn verify_ed25519_sig(pubkey_hex: &str, msg: &[u8], sig_hex: &str) -> bool {
    let pk = pubkey_hex.trim_start_matches("0x");
    let sg = sig_hex.trim_start_matches("0x");
    if let (Ok(pk_bytes), Ok(sig_bytes)) = (hex::decode(pk), hex::decode(sg)) {
        if pk_bytes.len() != 32 || sig_bytes.len() != 64 {
            return false;
        }
        let v = UnparsedPublicKey::new(&ring::signature::ED25519, pk_bytes);
        return v.verify(msg, &sig_bytes).is_ok();
    }
    false
}

async fn rl_bump(
    redis: &crate::redis::RedisPool,
    key: &str,
    window_secs: usize,
    max: i64,
) -> anyhow::Result<bool> {
    let mut conn = redis.get().await?;
    let n: i64 = conn.incr(key, 1).await?;
    if n == 1 {
        let _: () = conn.expire(key, window_secs as i64).await?;
    }
    Ok(n <= max)
}

async fn get_jwt_keys(state: &AppState) -> Result<(EncodingKey, DecodingKey, String), ApiError> {
    // Use active HMAC key for HS256 JWTs
    let kid = state.cfg.hmac_active_kid.clone();
    let row = sqlx::query("SELECT key_b64 FROM hmac_keys WHERE kid=$1 AND disabled_at IS NULL")
        .bind(&kid)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let key_b64: String = row.get("key_b64");
    let raw = receipts::decode_b64_urlsafe(&key_b64).map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok((
        EncodingKey::from_secret(&raw),
        DecodingKey::from_secret(&raw),
        kid,
    ))
}

fn parse_eth_address(addr: &str) -> Result<(Address, String), ApiError> {
    let a = Address::from_str(addr).map_err(|_| ApiError::BadRequest("invalid address".into()))?;
    let cs = to_checksum(&a, None);
    Ok((a, cs))
}

async fn audit(db: &sqlx::PgPool, actor: &str, action: &str, meta: serde_json::Value) {
    let _ = sqlx::query("INSERT INTO audit_logs (actor, action, meta) VALUES ($1,$2,$3)")
        .bind(actor)
        .bind(action)
        .bind(meta)
        .execute(db)
        .await;
}

// ===== Onboarding token

#[derive(Serialize, Deserialize)]
struct OnboardClaims {
    sub: String,   // provider UUID
    scope: String, // "onboard"
    email: String,
    phone: String,
    iat: i64,
    exp: i64,
    v: u32,
}

fn bearer_token(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(|s| s.to_string())
}

async fn require_onboard_token(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(Uuid, OnboardClaims), ApiError> {
    let Some(tok) = bearer_token(headers) else {
        return Err(ApiError::Unauthorized);
    };
    let (_enc, dec, _kid) = get_jwt_keys(state).await?;
    let mut val = Validation::new(Algorithm::HS256);
    val.validate_exp = true;
    let data = decode::<OnboardClaims>(&tok, &dec, &val).map_err(|_| ApiError::Unauthorized)?;
    if data.claims.scope != "onboard" {
        return Err(ApiError::Unauthorized);
    }
    let pid = Uuid::parse_str(&data.claims.sub).map_err(|_| ApiError::Unauthorized)?;
    Ok((pid, data.claims))
}

// ===== Public/Provider endpoints

#[derive(Deserialize)]
pub struct StartReq {
    pub email: String,
    pub phone_e164: String,
    pub display_name: Option<String>,
}
#[derive(Serialize)]
pub struct StartResp {
    pub provider_id: Uuid,
    pub email_sent: bool,
    pub phone_sent: bool,
    pub dev: Option<serde_json::Value>,
}

pub async fn start(
    State(state): State<AppState>,
    Json(req): Json<StartReq>,
) -> Result<Json<StartResp>, ApiError> {
    let email = normalize_email(&req.email);
    if !is_e164(&req.phone_e164) {
        return Err(ApiError::BadRequest("invalid phone".into()));
    }
    let phone = req.phone_e164.trim();

    // Rate limit: per email and phone (window 10m)
    let allow_email = rl_bump(&state.redis, &format!("onb:rl:email:{}", email), 600, 5)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let allow_phone = rl_bump(&state.redis, &format!("onb:rl:phone:{}", phone), 600, 5)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    if !(allow_email && allow_phone) {
        return Err(ApiError::TooMany("verification start rate limited".into()));
    }

    // Upsert provider by email OR phone
    let row = sqlx::query(
        r#"
        INSERT INTO providers (email, phone_e164, display_name)
        VALUES ($1,$2,$3)
        ON CONFLICT (email) DO UPDATE SET phone_e164=COALESCE(excluded.phone_e164, providers.phone_e164), display_name=COALESCE(excluded.display_name, providers.display_name)
        RETURNING id
        "#
    )
    .bind(&email)
    .bind(&phone)
    .bind(req.display_name.as_deref())
    .fetch_one(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let provider_id: Uuid = row.get("id");

    // Generate 6-digit codes, store hashed
    let email_code = rand_code_6();
    let phone_code = rand_code_6();
    let exp = Utc::now() + Duration::minutes(10);
    sqlx::query("INSERT INTO provider_verifications (provider_fk, kind, code_hash, expires_at) VALUES ($1,'email',$2,$3)")
        .bind(provider_id)
        .bind(hash_code(&email_code))
        .bind(exp)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    sqlx::query("INSERT INTO provider_verifications (provider_fk, kind, code_hash, expires_at) VALUES ($1,'phone',$2,$3)")
        .bind(provider_id)
        .bind(hash_code(&phone_code))
        .bind(exp)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;

    audit(
        &state.db,
        &format!("provider:{provider_id}"),
        "onboard.start",
        serde_json::json!({"email": email, "phone": phone}),
    )
    .await;

    // DEV mode: surface codes in response for easy testing
    let dev_payload = if cfg!(debug_assertions)
        || std::env::var("ENV")
            .map(|v| v != "production")
            .unwrap_or(true)
    {
        Some(serde_json::json!({"email_code": email_code, "phone_code": phone_code}))
    } else {
        None
    };

    Ok(Json(StartResp {
        provider_id,
        email_sent: true,
        phone_sent: true,
        dev: dev_payload,
    }))
}

#[derive(Deserialize)]
pub struct VerifyEmailReq {
    pub email: String,
    pub code: String,
}
#[derive(Serialize)]
pub struct VerifyResp {
    pub ok: bool,
    pub onboarding_token: Option<String>,
}

pub async fn verify_email(
    State(state): State<AppState>,
    Json(req): Json<VerifyEmailReq>,
) -> Result<Json<VerifyResp>, ApiError> {
    let email = normalize_email(&req.email);
    // Rate limit per email (window 10m)
    let allow = rl_bump(
        &state.redis,
        &format!("onb:rl:verify_email:{}", email),
        600,
        15,
    )
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    if !allow {
        return Err(ApiError::TooMany("verify email rate limited".into()));
    }
    let row = sqlx::query("SELECT id FROM providers WHERE email=$1")
        .bind(&email)
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(row) = row else {
        return Err(ApiError::NotFound("unknown email".into()));
    };
    let pid: Uuid = row.get("id");

    let code_ok = sqlx::query(
        "UPDATE provider_verifications SET consumed_at=now() WHERE provider_fk=$1 AND kind='email' AND consumed_at IS NULL AND expires_at>now() AND code_hash=$2"
    )
    .bind(pid)
    .bind(hash_code(&req.code))
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?
    .rows_affected() > 0;

    if !code_ok {
        return Ok(Json(VerifyResp {
            ok: false,
            onboarding_token: None,
        }));
    }
    audit(
        &state.db,
        &format!("provider:{pid}"),
        "onboard.verify_email",
        serde_json::json!({"email": email}),
    )
    .await;
    // Possibly issue token if both verified
    issue_onboarding_token_if_ready(&state, pid).await
}

#[derive(Deserialize)]
pub struct VerifyPhoneReq {
    pub phone_e164: String,
    pub code: String,
}
pub async fn verify_phone(
    State(state): State<AppState>,
    Json(req): Json<VerifyPhoneReq>,
) -> Result<Json<VerifyResp>, ApiError> {
    if !is_e164(&req.phone_e164) {
        return Err(ApiError::BadRequest("invalid phone".into()));
    }
    // Rate limit per phone (window 10m)
    let allow = rl_bump(
        &state.redis,
        &format!("onb:rl:verify_phone:{}", req.phone_e164.trim()),
        600,
        15,
    )
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    if !allow {
        return Err(ApiError::TooMany("verify phone rate limited".into()));
    }
    let row = sqlx::query("SELECT id FROM providers WHERE phone_e164=$1")
        .bind(req.phone_e164.trim())
        .fetch_optional(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let Some(row) = row else {
        return Err(ApiError::NotFound("unknown phone".into()));
    };
    let pid: Uuid = row.get("id");

    let code_ok = sqlx::query(
        "UPDATE provider_verifications SET consumed_at=now() WHERE provider_fk=$1 AND kind='phone' AND consumed_at IS NULL AND expires_at>now() AND code_hash=$2"
    )
    .bind(pid)
    .bind(hash_code(&req.code))
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?
    .rows_affected() > 0;

    if !code_ok {
        return Ok(Json(VerifyResp {
            ok: false,
            onboarding_token: None,
        }));
    }
    audit(
        &state.db,
        &format!("provider:{pid}"),
        "onboard.verify_phone",
        serde_json::json!({"phone": req.phone_e164}),
    )
    .await;
    issue_onboarding_token_if_ready(&state, pid).await
}

async fn issue_onboarding_token_if_ready(
    state: &AppState,
    pid: Uuid,
) -> Result<Json<VerifyResp>, ApiError> {
    // check both verifications consumed
    let row = sqlx::query(
        r#"
        SELECT 
          EXISTS(SELECT 1 FROM provider_verifications WHERE provider_fk=$1 AND kind='email' AND consumed_at IS NOT NULL) AS email_ok,
          EXISTS(SELECT 1 FROM provider_verifications WHERE provider_fk=$1 AND kind='phone' AND consumed_at IS NOT NULL) AS phone_ok
        "#
    )
    .bind(pid)
    .fetch_one(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let email_ok: bool = row.get("email_ok");
    let phone_ok: bool = row.get("phone_ok");
    if !(email_ok && phone_ok) {
        return Ok(Json(VerifyResp {
            ok: true,
            onboarding_token: None,
        }));
    }

    // load email/phone for claims
    let rec = sqlx::query("SELECT email, phone_e164 FROM providers WHERE id=$1")
        .bind(pid)
        .fetch_one(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    let email: String = rec.get("email");
    let phone: String = rec.get("phone_e164");

    let (enc, _dec, kid) = get_jwt_keys(state).await?;
    let now = Utc::now();
    let claims = OnboardClaims {
        sub: pid.to_string(),
        scope: "onboard".into(),
        email,
        phone,
        iat: now.timestamp(),
        exp: (now + Duration::minutes(30)).timestamp(),
        v: 1,
    };
    let mut header = Header::new(Algorithm::HS256);
    header.kid = Some(kid);
    let token = encode(&header, &claims, &enc).map_err(|e| ApiError::Anyhow(e.into()))?;
    Ok(Json(VerifyResp {
        ok: true,
        onboarding_token: Some(token),
    }))
}

// ===== Wallet
#[derive(Deserialize)]
pub struct WalletReq {
    pub payout_address: String,
}
#[derive(Serialize)]
pub struct WalletResp {
    pub payout_address: String,
    pub checksummed: String,
}

pub async fn set_wallet(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<WalletReq>,
) -> Result<Json<WalletResp>, ApiError> {
    let (pid, _claims) = require_onboard_token(&state, &headers).await?;
    let (_addr, cs) = parse_eth_address(&req.payout_address)?;
    sqlx::query("UPDATE providers SET payout_address=$2, updated_at=now() WHERE id=$1")
        .bind(pid)
        .bind(&cs)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    audit(
        &state.db,
        &format!("provider:{pid}"),
        "onboard.set_wallet",
        serde_json::json!({"payout_address": cs}),
    )
    .await;
    Ok(Json(WalletResp {
        payout_address: cs.clone(),
        checksummed: cs,
    }))
}

// ===== Benchmark init/submit
#[derive(Deserialize)]
pub struct BenchInitReq {
    pub agent_pubkey: String,
}
#[derive(Serialize)]
pub struct BenchInitResp {
    pub nonce_b64: String,
    pub spec: serde_json::Value,
}

pub async fn bench_init(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<BenchInitReq>,
) -> Result<Json<BenchInitResp>, ApiError> {
    let (pid, _claims) = require_onboard_token(&state, &headers).await?;
    // Generate nonce
    let mut raw = [0u8; 24];
    rand::rng().fill_bytes(&mut raw);
    let nonce_b64 = URL_SAFE_NO_PAD.encode(raw);
    // Cache in redis with short TTL
    if let Ok(mut conn) = state.redis.get().await {
        let _: Result<(), _> = conn
            .set_ex(format!("onb:bench:{pid}"), &nonce_b64, 900)
            .await;
    }

    // Create/update device stub
    let _ = sqlx::query("INSERT INTO provider_devices (provider_fk, agent_pubkey) VALUES ($1,$2)")
        .bind(pid)
        .bind(&req.agent_pubkey)
        .execute(&state.db)
        .await;

    let spec = serde_json::json!({
        "schema": "gpy-bench/v1",
        "metrics": {
            "fp16_tflops": {"note": "Peak FP16 TFLOPs"},
            "int8_tops": {"note": "INT8 TOPS"},
            "mem_bw_gbps": {"note": "Estimated memory bandwidth"},
            "llm_tok_s": {"q4_7b": {}, "q8_7b": {}, "fp8_70b_tp2": {}},
            "sdxlt_it_s": {}
        },
        "attest": {"nonce": nonce_b64}
    });
    Ok(Json(BenchInitResp { nonce_b64, spec }))
}

#[derive(Deserialize)]
pub struct BenchSubmitReq {
    pub agent_pubkey: String,
    pub report_json: serde_json::Value,
    pub report_sig: String,
}
#[derive(Serialize)]
pub struct BenchSubmitResp {
    pub accepted: bool,
    pub score_overall: i32,
    pub constraints: serde_json::Value,
}

pub async fn bench_submit(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<BenchSubmitReq>,
) -> Result<Json<BenchSubmitResp>, ApiError> {
    let (pid, _claims) = require_onboard_token(&state, &headers).await?;
    // Verify nonce if present
    if let Some(att) = req
        .report_json
        .get("attest")
        .and_then(|a| a.get("nonce"))
        .and_then(|n| n.as_str())
    {
        if let Ok(mut conn) = state.redis.get().await {
            if let Ok(Some(nc)) = conn
                .get::<_, Option<String>>(format!("onb:bench:{pid}"))
                .await
            {
                if att != nc {
                    return Err(ApiError::BadRequest("invalid nonce".into()));
                }
            }
        }
    }

    // Canonicalize + sha256
    let canon = canonicalize_json(&req.report_json);
    let mut hasher = Sha256::new();
    hasher.update(canon.as_bytes());
    let digest = hasher.finalize();
    // Verify ed25519 sig
    if !verify_ed25519_sig(&req.agent_pubkey, &digest, &req.report_sig) {
        return Err(ApiError::BadRequest("invalid signature".into()));
    }

    // Derive constraints and score
    let vram_gb = req
        .report_json
        .pointer("/device/vram_gb")
        .and_then(|v| v.as_i64())
        .unwrap_or(0) as i32;
    let fp16 = req
        .report_json
        .pointer("/metrics/fp16_tflops")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let int8 = req
        .report_json
        .pointer("/metrics/int8_tops")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let tok_q4 = req
        .report_json
        .pointer("/metrics/llm_tok_s/q4_7b")
        .and_then(|v| v.as_i64())
        .unwrap_or(0) as i32;
    let sdx_it = req
        .report_json
        .pointer("/metrics/sdxlt_it_s")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let score =
        ((fp16 * 2.0) + (int8 * 0.2) + (tok_q4 as f64 * 0.5) + (sdx_it * 1.0)).round() as i32;
    let accepted = vram_gb >= 16 && tok_q4 >= 100; // simple threshold for v1
    let constraints = serde_json::json!({"vram_gb": vram_gb, "fp16": fp16, "int8": int8});

    sqlx::query(
        r#"INSERT INTO gpu_benchmarks (provider_fk, agent_pubkey, report_json, report_sig, score_overall, constraints, accepted)
           VALUES ($1,$2,$3,$4,$5,$6,$7)"#
    )
    .bind(pid)
    .bind(&req.agent_pubkey)
    .bind(&req.report_json)
    .bind(&req.report_sig)
    .bind(score)
    .bind(&constraints)
    .bind(accepted)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;

    // Update device fingerprint (best-effort)
    let fp_src = format!(
        "{}|{}|{}|{}|{}",
        req.report_json
            .pointer("/device/vendor")
            .and_then(|v| v.as_str())
            .unwrap_or(""),
        req.report_json
            .pointer("/device/model")
            .and_then(|v| v.as_str())
            .unwrap_or(""),
        req.report_json
            .pointer("/device/pcie_id")
            .and_then(|v| v.as_str())
            .unwrap_or(""),
        req.report_json
            .pointer("/device/driver")
            .and_then(|v| v.as_str())
            .unwrap_or(""),
        req.report_json
            .pointer("/device/os")
            .and_then(|v| v.as_str())
            .unwrap_or("")
    );
    let mut h = Sha256::new();
    h.update(fp_src.as_bytes());
    let fp_hex = hex::encode(h.finalize());
    let _ = sqlx::query(
        r#"UPDATE provider_devices SET device_fingerprint=$3, gpu_pci_ids=$4, driver_version=$5, os=$6, last_seen_at=now() WHERE provider_fk=$1 AND agent_pubkey=$2"#
    )
    .bind(pid).bind(&req.agent_pubkey)
    .bind(&fp_hex)
    .bind(req.report_json.pointer("/device/pcie_id").cloned().unwrap_or(JsonValue::Null))
    .bind(req.report_json.pointer("/device/driver").and_then(|v| v.as_str()))
    .bind(req.report_json.pointer("/device/os").and_then(|v| v.as_str()))
    .execute(&state.db).await;

    audit(
        &state.db,
        &format!("provider:{pid}"),
        "onboard.benchmark_submit",
        serde_json::json!({"accepted": accepted, "score": score}),
    )
    .await;
    Ok(Json(BenchSubmitResp {
        accepted,
        score_overall: score,
        constraints,
    }))
}

// ===== Me
#[derive(Serialize)]
pub struct MeResp {
    pub provider_id: Uuid,
    pub status: String,
    pub payout_address: Option<String>,
    pub latest_benchmark: Option<serde_json::Value>,
}
pub async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<MeResp>, ApiError> {
    let (pid, _claims) = require_onboard_token(&state, &headers).await?;
    let row =
        sqlx::query("SELECT status::text AS status, payout_address FROM providers WHERE id=$1")
            .bind(pid)
            .fetch_one(&state.db)
            .await
            .map_err(|e| ApiError::Anyhow(e.into()))?;
    let status: String = row.get("status");
    let payout_address: Option<String> = row.try_get("payout_address").ok();
    let bm = sqlx::query("SELECT report_json FROM gpu_benchmarks WHERE provider_fk=$1 ORDER BY created_at DESC LIMIT 1")
        .bind(pid).fetch_optional(&state.db).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    let latest_benchmark = bm.map(|r| r.get::<JsonValue, _>("report_json"));
    Ok(Json(MeResp {
        provider_id: pid,
        status,
        payout_address,
        latest_benchmark,
    }))
}

// ===== Admin endpoints

#[derive(Deserialize)]
pub struct AdminListQuery {
    pub status: Option<String>,
}
#[derive(Serialize)]
pub struct AdminProviderRow {
    pub id: Uuid,
    pub email: Option<String>,
    pub phone_e164: Option<String>,
    pub display_name: Option<String>,
    pub payout_address: Option<String>,
    pub status: String,
    pub devices: i64,
    pub last_score: Option<i32>,
}

pub async fn admin_list_providers(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Query(q): Query<AdminListQuery>,
) -> Result<Json<Vec<AdminProviderRow>>, ApiError> {
    if !sess.is_admin {
        return Err(ApiError::Unauthorized);
    }
    let status_filter = q.status.unwrap_or("".into());
    let rows = sqlx::query(
        r#"
        SELECT p.id, p.email, p.phone_e164, p.display_name, p.payout_address, p.status::text AS status,
               COALESCE((SELECT COUNT(1) FROM provider_devices d WHERE d.provider_fk=p.id),0) AS devices,
               (SELECT gb.score_overall FROM gpu_benchmarks gb WHERE gb.provider_fk=p.id ORDER BY gb.created_at DESC LIMIT 1) AS last_score
        FROM providers p
        WHERE ($1 = '' OR p.status::text = $1)
        ORDER BY p.created_at DESC
        "#
    )
    .bind(status_filter)
    .fetch_all(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    let mut out = Vec::new();
    for r in rows {
        out.push(AdminProviderRow {
            id: r.get("id"),
            email: r.try_get("email").ok(),
            phone_e164: r.try_get("phone_e164").ok(),
            display_name: r.try_get("display_name").ok(),
            payout_address: r.try_get("payout_address").ok(),
            status: r.get("status"),
            devices: r.get("devices"),
            last_score: r.try_get("last_score").ok(),
        });
    }
    Ok(Json(out))
}

#[derive(Serialize)]
pub struct AdminProviderDetail {
    pub id: Uuid,
    pub email: Option<String>,
    pub phone_e164: Option<String>,
    pub display_name: Option<String>,
    pub payout_address: Option<String>,
    pub status: String,
    pub registry_provider_id: Option<String>,
    pub devices: Vec<serde_json::Value>,
    pub latest_benchmark: Option<serde_json::Value>,
}

pub async fn admin_get_provider(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
) -> Result<Json<AdminProviderDetail>, ApiError> {
    if !sess.is_admin {
        return Err(ApiError::Unauthorized);
    }
    let row = sqlx::query("SELECT id, email, phone_e164, display_name, payout_address, status::text AS status, registry_provider_id FROM providers WHERE id=$1")
        .bind(id).fetch_one(&state.db).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    let reg_bytes: Option<Vec<u8>> = row.try_get("registry_provider_id").ok();
    let reg_hex = reg_bytes.map(|b| format!("0x{}", hex::encode(b)));
    let devs = sqlx::query("SELECT agent_pubkey, device_fingerprint, driver_version, os FROM provider_devices WHERE provider_fk=$1 ORDER BY last_seen_at DESC")
        .bind(id).fetch_all(&state.db).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    let devices = devs
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "agent_pubkey": r.get::<Option<String>,_>("agent_pubkey"),
                "device_fingerprint": r.get::<Option<String>,_>("device_fingerprint"),
                "driver_version": r.get::<Option<String>,_>("driver_version"),
                "os": r.get::<Option<String>,_>("os")
            })
        })
        .collect::<Vec<_>>();
    let bm = sqlx::query("SELECT report_json FROM gpu_benchmarks WHERE provider_fk=$1 ORDER BY created_at DESC LIMIT 1").bind(id).fetch_optional(&state.db).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    let latest_benchmark = bm.map(|r| r.get::<JsonValue, _>("report_json"));
    Ok(Json(AdminProviderDetail {
        id: row.get("id"),
        email: row.try_get("email").ok(),
        phone_e164: row.try_get("phone_e164").ok(),
        display_name: row.try_get("display_name").ok(),
        payout_address: row.try_get("payout_address").ok(),
        status: row.get("status"),
        registry_provider_id: reg_hex,
        devices,
        latest_benchmark,
    }))
}

#[derive(Deserialize)]
pub struct AdminApproveReq {/* optional payload */}
#[derive(Serialize)]
pub struct AdminApproveResp {
    pub approved: bool,
    pub registry_provider_id: String,
}

pub async fn admin_approve(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
    Json(_req): Json<AdminApproveReq>,
) -> Result<Json<AdminApproveResp>, ApiError> {
    if !sess.is_admin {
        return Err(ApiError::Unauthorized);
    }
    // Preconditions: email+phone verified, payout set, accepted benchmark present
    let pre = sqlx::query(
        r#"
        SELECT p.created_at, p.payout_address,
               (SELECT agent_pubkey FROM gpu_benchmarks WHERE provider_fk=p.id AND accepted IS TRUE ORDER BY created_at DESC LIMIT 1) AS agent_pubkey
        FROM providers p WHERE p.id=$1
        "#
    ).bind(id).fetch_one(&state.db).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    let created_at: chrono::DateTime<chrono::Utc> = pre.get("created_at");
    let payout: String = pre
        .try_get("payout_address")
        .map_err(|_| ApiError::BadRequest("missing payout_address".into()))?;
    let agent_pubkey: String = pre
        .try_get("agent_pubkey")
        .map_err(|_| ApiError::BadRequest("missing accepted benchmark".into()))?;
    let (addr, _cs) = parse_eth_address(&payout)?;
    // Deterministic provider_id = keccak256(agent_pubkey_bytes || payout_bytes || created_at_iso)
    let mut bytes = Vec::new();
    let pk_bytes = hex::decode(agent_pubkey.trim_start_matches("0x"))
        .map_err(|_| ApiError::BadRequest("bad pubkey".into()))?;
    bytes.extend_from_slice(&pk_bytes);
    bytes.extend_from_slice(addr.as_bytes());
    bytes.extend_from_slice(created_at.to_rfc3339().as_bytes());
    let keccak = keccak256(bytes);
    let id_hex = format!("0x{}", hex::encode(keccak));

    sqlx::query("UPDATE providers SET status='approved'::provider_status, registry_provider_id=$2, updated_at=now() WHERE id=$1")
        .bind(id).bind(&keccak[..]).execute(&state.db).await.map_err(|e| ApiError::Anyhow(e.into()))?;
    audit(
        &state.db,
        "admin",
        "provider.approve",
        serde_json::json!({"id": id, "registry_provider_id": id_hex}),
    )
    .await;
    Ok(Json(AdminApproveResp {
        approved: true,
        registry_provider_id: id_hex,
    }))
}

#[derive(Deserialize)]
pub struct AdminSuspendReq {
    pub reason: Option<String>,
}
#[derive(Serialize)]
pub struct AdminSuspendResp {
    pub suspended: bool,
}
pub async fn admin_suspend(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
    Json(req): Json<AdminSuspendReq>,
) -> Result<Json<AdminSuspendResp>, ApiError> {
    if !sess.is_admin {
        return Err(ApiError::Unauthorized);
    }
    sqlx::query(
        "UPDATE providers SET status='suspended'::provider_status, updated_at=now() WHERE id=$1",
    )
    .bind(id)
    .execute(&state.db)
    .await
    .map_err(|e| ApiError::Anyhow(e.into()))?;
    audit(
        &state.db,
        "admin",
        "provider.suspend",
        serde_json::json!({"id": id, "reason": req.reason}),
    )
    .await;
    Ok(Json(AdminSuspendResp { suspended: true }))
}

#[derive(Deserialize)]
pub struct AdminSetWalletReq {
    pub payout_address: String,
}
#[derive(Serialize)]
pub struct AdminSetWalletResp {
    pub payout_address: String,
}
pub async fn admin_set_wallet(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
    Json(req): Json<AdminSetWalletReq>,
) -> Result<Json<AdminSetWalletResp>, ApiError> {
    if !sess.is_admin {
        return Err(ApiError::Unauthorized);
    }
    let (_addr, cs) = parse_eth_address(&req.payout_address)?;
    sqlx::query("UPDATE providers SET payout_address=$2, updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(&cs)
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    audit(
        &state.db,
        "admin",
        "provider.set_wallet",
        serde_json::json!({"id": id, "payout_address": cs}),
    )
    .await;
    Ok(Json(AdminSetWalletResp { payout_address: cs }))
}

#[derive(Deserialize)]
pub struct AdminSetProviderIdReq {
    pub provider_id_hex: String,
}
#[derive(Serialize)]
pub struct AdminSetProviderIdResp {
    pub registry_provider_id: String,
}
pub async fn admin_set_provider_id(
    State(state): State<AppState>,
    SessionAuth(sess): SessionAuth,
    Path(id): Path<Uuid>,
    Json(req): Json<AdminSetProviderIdReq>,
) -> Result<Json<AdminSetProviderIdResp>, ApiError> {
    if !sess.is_admin {
        return Err(ApiError::Unauthorized);
    }
    let hexstr = req.provider_id_hex.trim_start_matches("0x");
    let bytes = hex::decode(hexstr).map_err(|_| ApiError::BadRequest("bad hex".into()))?;
    if bytes.len() != 32 {
        return Err(ApiError::BadRequest("must be 32-byte hex".into()));
    }
    sqlx::query("UPDATE providers SET registry_provider_id=$2, updated_at=now() WHERE id=$1")
        .bind(id)
        .bind(&bytes[..])
        .execute(&state.db)
        .await
        .map_err(|e| ApiError::Anyhow(e.into()))?;
    audit(
        &state.db,
        "admin",
        "provider.set_provider_id",
        serde_json::json!({"id": id}),
    )
    .await;
    Ok(Json(AdminSetProviderIdResp {
        registry_provider_id: format!("0x{}", hex::encode(bytes)),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn canonicalizes_json_order() {
        let v: JsonValue = serde_json::json!({"b":2, "a": {"y":2, "x":1}, "c":[{"z":2,"y":1}]});
        let s = canonicalize_json(&v);
        assert!(s.find("\"a\"").unwrap() < s.find("\"b\"").unwrap());
        assert!(s.find("\"x\"").unwrap() < s.find("\"y\"").unwrap());
    }
}

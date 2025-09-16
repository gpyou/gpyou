// crates/api-gateway/src/types/studio.rs
use serde::{Deserialize, Serialize};

/// Job kind — keep minimal for v0; expand as we add graphs.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StudioKind {
    ImageGenerate,      // txt2img / img2img
    ImageUpscale,       // 2x/4x, tile-based
    VideoGenerate,      // text→video (or img→video)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudioJobSpec {
    pub kind: StudioKind,

    /// Model name hint, used for WU coefficient mapping (e.g., "sdxl", "flux", "svd").
    pub model: String,

    /// Optional natural-language prompt (used for moderation precheck).
    #[serde(default)]
    pub prompt: Option<String>,

    /// Canvas size.
    pub width: u32,
    pub height: u32,

    /// Diffusion/generation steps (where applicable).
    #[serde(default)]
    pub steps: Option<u32>,

    /// Optional batch count (per prompt).
    #[serde(default)]
    pub batch: Option<u32>,

    /// Optional upscale factor (2 or 4), for ImageUpscale.
    #[serde(default)]
    pub upscale_factor: Option<u32>,

    /// Optional Comfy graph; when provided and COMFY_DIRECT_URL is set, we can POST it to /prompt.
    #[serde(default)]
    pub graph_json: Option<serde_json::Value>,
}

/// Response for estimates and creates.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudioEstimate {
    pub wu_estimate: f64,
    pub price_usd: Option<f64>, // v0: track WU; USD optional
}

/// Create response
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateStudioJobResp {
    pub job_id: uuid::Uuid,
    pub status: String,
    pub estimate: StudioEstimate,
}


// crates/api-gateway/src/studio/wu.rs
//! Studio WU estimation per "Gpyou Studio — Technical Architecture V0".
//! Formula (v0):
//!   base = (width * height) / 1_000_000
//!   steps_factor = steps / 30 (default 30)
//!   model_coeff: sdxl=1.0, flux=1.3, svd(video)=1.6, upscale=0.35 * tiles_factor
//!   wu = base * steps_factor * model_coeff * batch
//!   clamp with min 6 WU per job.
//! Notes: keep conservative; tune after telemetry.

use super::super::types::studio::{StudioJobSpec, StudioKind};

pub fn estimate_wu(spec: &StudioJobSpec) -> f64 {
    let w = spec.width.max(64);
    let h = spec.height.max(64);
    let base = (w as f64 * h as f64) / 1_000_000.0;

    let steps = spec.steps.unwrap_or(30).max(1) as f64;
    let steps_factor = steps / 30.0;

    let m = spec.model.to_lowercase();
    let mut coeff = if m.contains("flux") {
        1.3
    } else if m.contains("svd") || m.contains("video") {
        1.6
    } else {
        1.0
    }; // default SDXL-like

    // Upscale tweak
    if matches!(spec.kind, StudioKind::ImageUpscale) {
        let f = spec.upscale_factor.unwrap_or(2).max(2).min(4) as f64;
        // tile count roughly scales with area and factor; keep conservative
        let tiles_factor = if f >= 4.0 { 2.2 } else { 1.3 };
        coeff = 0.35 * tiles_factor;
    }

    let batch = spec.batch.unwrap_or(1).max(1) as f64;

    let raw = base * steps_factor * coeff * batch;

    // minimum 6 WU / job per Studio doc
    let wu = raw.max(6.0);

    // round to micro-WU
    (wu * 1_000_000.0).round() / 1_000_000.0
}

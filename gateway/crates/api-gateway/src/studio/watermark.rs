// crates/api-gateway/src/studio/watermark.rs
use anyhow::Result;
use image::{DynamicImage, GenericImageView, Rgba};
use std::process::Command;
use uuid::Uuid;

use crate::config::Config;

pub enum MediaKind {
    Image,
    Video,
    Other,
}

pub fn detect_media_kind(content_type: &str) -> MediaKind {
    if content_type.starts_with("image/") {
        MediaKind::Image
    } else if content_type.starts_with("video/") {
        MediaKind::Video
    } else {
        MediaKind::Other
    }
}

/// Watermark an image with a small footer text "GPYou • {jobId}".
pub fn watermark_image_bytes(input: &[u8], content_type: &str, job_id: Uuid) -> Result<Vec<u8>> {
    use font8x8::legacy::BASIC_LEGACY as FONT;
    let img = image::load_from_memory(input)?;
    let (w, h) = img.dimensions();
    let base_dimension = w.min(h) as f32;
    let mut rgba = img.to_rgba8();

    let text = format!("GPYou - {}", job_id);
    let scale = (base_dimension * 0.03).clamp(10.0, 28.0) as u32; // pixel size per 8x8 block
    let pad = (scale as f32 * 0.8) as i32;
    let mut cursor_x = pad;
    let base_y = (h as i32 - pad - (8 * scale) as i32).max(0);

    // Draw each character using 8x8 bitmap font
    for ch in text.chars() {
        if ch == '\n' {
            break;
        }
        let code = ch as usize;
        let glyph = if code < FONT.len() {
            FONT[code]
        } else {
            [0u8; 8]
        };
        // Shadow
        blit_glyph(
            &mut rgba,
            &glyph,
            cursor_x + 2,
            base_y + 2,
            scale,
            Rgba([0, 0, 0, 160]),
        );
        // Foreground
        blit_glyph(
            &mut rgba,
            &glyph,
            cursor_x,
            base_y,
            scale,
            Rgba([255, 255, 255, 220]),
        );
        cursor_x += (8 * scale) as i32;
    }

    let mut out = Vec::new();
    match content_type {
        ct if ct.eq_ignore_ascii_case("image/png") => {
            DynamicImage::ImageRgba8(rgba).write_to(
                &mut std::io::Cursor::new(&mut out),
                image::ImageOutputFormat::Png,
            )?;
        }
        _ => {
            DynamicImage::ImageRgba8(rgba).write_to(
                &mut std::io::Cursor::new(&mut out),
                image::ImageOutputFormat::Jpeg(85),
            )?;
        }
    }
    Ok(out)
}

fn blit_glyph(
    img: &mut image::RgbaImage,
    glyph: &[u8; 8],
    x: i32,
    y: i32,
    scale: u32,
    color: Rgba<u8>,
) {
    for (row_idx, row) in glyph.iter().enumerate() {
        for col in 0..8 {
            if (row >> col) & 1 == 1 {
                // Draw scaled pixel at (x + col, y + row_idx)
                let px = x + (7 - col) as i32 * scale as i32; // reverse bits
                let py = y + row_idx as i32 * scale as i32;
                for dy in 0..scale {
                    for dx in 0..scale {
                        let tx = px + dx as i32;
                        let ty = py + dy as i32;
                        if tx >= 0 && ty >= 0 {
                            let (txu, tyu) = (tx as u32, ty as u32);
                            if txu < img.width() && tyu < img.height() {
                                img.put_pixel(txu, tyu, color);
                            }
                        }
                    }
                }
            }
        }
    }
}

/// Watermark a video using ffmpeg drawtext. Returns new bytes or error if ffmpeg missing.
pub fn watermark_video_bytes(
    cfg: &Config,
    input: &[u8],
    content_type: &str,
    job_id: Uuid,
) -> Result<(Vec<u8>, &'static str)> {
    let ffmpeg = cfg
        .ffmpeg_path
        .clone()
        .unwrap_or_else(|| "ffmpeg".to_string());
    // Write to temp files
    let dir = tempfile::tempdir()?;
    let in_path = dir.path().join("in.bin");
    let normalized_content_type = content_type
        .split(';')
        .next()
        .unwrap_or(content_type)
        .trim()
        .to_ascii_lowercase();

    const MP4_CODEC_ARGS: &[&str] = &[
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-an",
    ];
    const WEBM_CODEC_ARGS: &[&str] = &[
        "-c:v",
        "libvpx-vp9",
        "-crf",
        "32",
        "-b:v",
        "0",
        "-pix_fmt",
        "yuv420p",
        "-an",
    ];

    let (out_file_name, codec_args, output_content_type) = match normalized_content_type.as_str() {
        "video/webm" => ("out.webm", WEBM_CODEC_ARGS, "video/webm"),
        _ => ("out.mp4", MP4_CODEC_ARGS, "video/mp4"),
    };

    let out_path = dir.path().join(out_file_name);
    std::fs::write(&in_path, input)?;

    let text = format!("GPYou • {}", job_id);
    // Use drawtext with default font; avoid colons by escaping
    let fontsize_expr = "max(min(w,h)*0.035,16)";
    let margin_expr = "max(min(w,h)*0.03,20)";
    let filter = format!(
        "drawtext=text='{}':fontcolor=white@0.85:fontsize={}:x={}:y=h-th-{}:box=1:boxcolor=black@0.45:boxborderw=8",
        text.replace(":", "\\:").replace("'", "\\'"),
        fontsize_expr,
        margin_expr,
        margin_expr,
    );

    let mut command = Command::new(ffmpeg);
    command.args([
        "-y",
        "-v",
        "error",
        "-i",
        in_path.to_str().unwrap(),
        "-vf",
        &filter,
    ]);
    command.args(codec_args);
    command.arg(out_path.to_str().unwrap());

    let status = command.status();

    match status {
        Ok(st) if st.success() => {
            let data = std::fs::read(out_path)?;
            Ok((data, output_content_type))
        }
        Ok(st) => Err(anyhow::anyhow!(format!("ffmpeg_failed: status={}", st))),
        Err(e) => Err(anyhow::anyhow!(format!("ffmpeg_spawn_failed: {e}"))),
    }
}

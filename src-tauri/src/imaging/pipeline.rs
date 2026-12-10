use std::fs;
use std::io::BufWriter;
use std::path::{Path, PathBuf};

use fast_image_resize as fr;
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageBuffer, ImageFormat, RgbaImage};
use rayon::prelude::*;

use crate::error::{AppError, AppResult};
use crate::imaging::params::{
    CurvePoint, EditParams, ExportFormat, ExportOptions, FilterId, HslShift, LightParams,
    MarkupKind, MarkupLayer, ResampleMethod, ResizeParams, RetouchKind, RetouchOp,
};
use crate::library::file_ops::{make_unique_temp_path, unique_dest_path_in_dir};

fn clamp01(v: f32) -> f32 {
    v.clamp(0.0, 1.0)
}

fn build_curve_lut(points: &[CurvePoint]) -> [f32; 256] {
    let mut lut = [0.0f32; 256];
    if points.len() < 2 {
        for (i, item) in lut.iter_mut().enumerate() {
            *item = i as f32 / 255.0;
        }
        return lut;
    }

    let mut sorted = points.to_vec();
    sorted.sort_by(|a, b| a.x.total_cmp(&b.x));

    for (i, item) in lut.iter_mut().enumerate() {
        let x = i as f32 / 255.0;
        if x <= sorted[0].x {
            *item = clamp01(sorted[0].y);
            continue;
        }
        let last = sorted.len() - 1;
        if x >= sorted[last].x {
            *item = clamp01(sorted[last].y);
            continue;
        }
        let mut val = x;
        for w in sorted.windows(2) {
            let p0 = w[0];
            let p1 = w[1];
            if x >= p0.x && x <= p1.x {
                let span = (p1.x - p0.x).max(1e-5);
                let t = (x - p0.x) / span;
                val = p0.y + t * (p1.y - p0.y);
                break;
            }
        }
        *item = clamp01(val);
    }
    lut
}

fn rgb_to_hsl(r: f32, g: f32, b: f32) -> (f32, f32, f32) {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) * 0.5;
    let d = max - min;
    if d < 1e-5 {
        return (0.0, 0.0, l);
    }
    let s = if l > 0.5 {
        d / (2.0 - max - min)
    } else {
        d / (max + min)
    };
    let mut h = if (max - r).abs() < 1e-6 {
        (g - b) / d + if g < b { 6.0 } else { 0.0 }
    } else if (max - g).abs() < 1e-6 {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    h /= 6.0;
    (h, s, l)
}

fn hue_to_rgb(p: f32, q: f32, mut t: f32) -> f32 {
    if t < 0.0 {
        t += 1.0;
    }
    if t > 1.0 {
        t -= 1.0;
    }
    if t < 1.0 / 6.0 {
        return p + (q - p) * 6.0 * t;
    }
    if t < 0.5 {
        return q;
    }
    if t < 2.0 / 3.0 {
        return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    }
    p
}

fn hsl_to_rgb(h: f32, s: f32, l: f32) -> (f32, f32, f32) {
    if s < 1e-5 {
        return (l, l, l);
    }
    let q = if l < 0.5 {
        l * (1.0 + s)
    } else {
        l + s - l * s
    };
    let p = 2.0 * l - q;
    (
        hue_to_rgb(p, q, h + 1.0 / 3.0),
        hue_to_rgb(p, q, h),
        hue_to_rgb(p, q, h - 1.0 / 3.0),
    )
}

fn apply_hsl_bands(r: f32, g: f32, b: f32, bands: &[HslShift; 8]) -> (f32, f32, f32) {
    let any_active = bands
        .iter()
        .any(|b| b.hue.abs() > 0.01 || b.saturation.abs() > 0.01 || b.luminance.abs() > 0.01);
    if !any_active {
        return (r, g, b);
    }

    let (mut h, mut s, mut l) = rgb_to_hsl(r, g, b);
    if s < 0.02 {
        return (r, g, b);
    }

    const CENTERS: [f32; 8] = [0.0, 30.0, 60.0, 120.0, 180.0, 225.0, 275.0, 320.0];
    let deg = h * 360.0;
    for (idx, center) in CENTERS.iter().enumerate() {
        let mut dist = (deg - center).abs();
        if dist > 180.0 {
            dist = 360.0 - dist;
        }
        let weight = (1.0 - dist / 45.0).max(0.0);
        if weight > 0.0 {
            let shift = bands[idx];
            h = (h + (shift.hue / 360.0) * weight).rem_euclid(1.0);
            s = clamp01(s + (shift.saturation / 100.0) * weight);
            l = clamp01(l + (shift.luminance / 200.0) * weight);
        }
    }
    hsl_to_rgb(h, s, l)
}

fn apply_filter_preset(r: f32, g: f32, b: f32, id: FilterId, amount: f32) -> (f32, f32, f32) {
    if id == FilterId::None || amount <= 0.001 {
        return (r, g, b);
    }
    let lum = 0.299 * r + 0.587 * g + 0.114 * b;
    let (fr, fg, fb) = match id {
        FilterId::None => (r, g, b),
        FilterId::Vivid => (
            clamp01((r - lum) * 1.35 + lum + 0.02),
            clamp01((g - lum) * 1.35 + lum + 0.02),
            clamp01((b - lum) * 1.35 + lum + 0.02),
        ),
        FilterId::Warm => (
            clamp01(r * 1.09 + 0.02),
            clamp01(g * 1.02),
            clamp01(b * 0.9),
        ),
        FilterId::Cool => (clamp01(r * 0.9), clamp01(g * 1.01), clamp01(b * 1.1 + 0.02)),
        FilterId::Bw => (lum, lum, lum),
        FilterId::HighContrastBw => {
            let c = clamp01((lum - 0.5) * 1.45 + 0.5);
            (c, c, c)
        }
        FilterId::Sepia => (
            clamp01(0.393 * r + 0.769 * g + 0.189 * b),
            clamp01(0.349 * r + 0.686 * g + 0.168 * b),
            clamp01(0.272 * r + 0.534 * g + 0.131 * b),
        ),
        FilterId::Film => (
            clamp01(r * 1.04 + 0.03),
            clamp01(g * 1.01 + 0.02),
            clamp01(b * 0.94 + 0.04),
        ),
        FilterId::Fade => (
            clamp01(r * 0.84 + 0.1),
            clamp01(g * 0.84 + 0.1),
            clamp01(b * 0.86 + 0.12),
        ),
        FilterId::Noir => {
            let c = clamp01((lum - 0.5) * 1.65 + 0.45);
            (c, c, c)
        }
        FilterId::Matte => (
            clamp01(r * 0.88 + 0.07),
            clamp01(g * 0.87 + 0.07),
            clamp01(b * 0.84 + 0.06),
        ),
        FilterId::GoldenHour => (
            clamp01(r * 1.14 + 0.04),
            clamp01(g * 1.05 + 0.01),
            clamp01(b * 0.82),
        ),
        FilterId::Arctic => (
            clamp01(r * 0.86),
            clamp01(g * 0.98 + 0.02),
            clamp01(b * 1.16 + 0.03),
        ),
        FilterId::Emerald => (
            clamp01(r * 0.9),
            clamp01(g * 1.08 + 0.02),
            clamp01(b * 0.95),
        ),
        FilterId::Vintage => (
            clamp01(r * 1.04 + 0.05),
            clamp01(g * 0.96 + 0.03),
            clamp01(b * 0.82 + 0.05),
        ),
        FilterId::Cinema => (
            clamp01(r * 0.94 + (lum * 0.08)),
            clamp01(g * 1.01),
            clamp01(b * 1.08 - (lum * 0.05)),
        ),
        FilterId::Pastel => (
            clamp01((r + 0.25) * 0.82),
            clamp01((g + 0.25) * 0.82),
            clamp01((b + 0.27) * 0.82),
        ),
        FilterId::Dramatic => {
            let c_r = clamp01((r - 0.5) * 1.28 + 0.5);
            let c_g = clamp01((g - 0.5) * 1.28 + 0.5);
            let c_b = clamp01((b - 0.5) * 1.28 + 0.5);
            (
                clamp01(c_r * 0.9 + lum * 0.1),
                clamp01(c_g * 0.9 + lum * 0.1),
                clamp01(c_b * 0.9 + lum * 0.1),
            )
        }
    };
    (
        r + (fr - r) * amount,
        g + (fg - g) * amount,
        b + (fb - b) * amount,
    )
}

fn rotate_straighten_bilinear(src: &RgbaImage, angle_deg: f32) -> RgbaImage {
    if angle_deg.abs() < 0.05 {
        return src.clone();
    }
    let (w, h) = src.dimensions();
    let rad = -angle_deg.to_radians();
    let cos_a = rad.cos();
    let sin_a = rad.sin();
    let aspect = (w as f32 / (h as f32).max(1.0)).max(h as f32 / (w as f32).max(1.0));
    let zoom = (cos_a.abs() + sin_a.abs() * aspect).max(1.0);
    let cx = w as f32 * 0.5;
    let cy = h as f32 * 0.5;

    let mut out = RgbaImage::new(w, h);
    let src_raw = src.as_raw();
    let stride = w as usize * 4;

    out.as_mut()
        .par_chunks_mut(stride)
        .enumerate()
        .for_each(|(y, row)| {
            let dy = (y as f32 - cy) / zoom;
            for x in 0..w as usize {
                let dx = (x as f32 - cx) / zoom;
                let sx = dx * cos_a - dy * sin_a + cx;
                let sy = dx * sin_a + dy * cos_a + cy;
                let ix = sx.floor() as i32;
                let iy = sy.floor() as i32;
                let fx = sx - ix as f32;
                let fy = sy - iy as f32;

                let sample = |px: i32, py: i32| -> [f32; 4] {
                    let cxp = px.clamp(0, w as i32 - 1) as usize;
                    let cyp = py.clamp(0, h as i32 - 1) as usize;
                    let off = cyp * stride + cxp * 4;
                    [
                        f32::from(src_raw[off]),
                        f32::from(src_raw[off + 1]),
                        f32::from(src_raw[off + 2]),
                        f32::from(src_raw[off + 3]),
                    ]
                };

                let p00 = sample(ix, iy);
                let p10 = sample(ix + 1, iy);
                let p01 = sample(ix, iy + 1);
                let p11 = sample(ix + 1, iy + 1);

                for c in 0..4 {
                    let top = p00[c] + (p10[c] - p00[c]) * fx;
                    let bot = p01[c] + (p11[c] - p01[c]) * fx;
                    row[x * 4 + c] = (top + (bot - top) * fy).round().clamp(0.0, 255.0) as u8;
                }
            }
        });
    out
}

fn box_blur_rgba(src: &[u8], w: usize, h: usize, radius: usize) -> Vec<u8> {
    if radius == 0 || w == 0 || h == 0 {
        return src.to_vec();
    }
    let stride = w * 4;
    let mut horiz = vec![0u8; src.len()];
    let mut out = vec![0u8; src.len()];
    let r = radius as isize;

    // Horizontal pass
    horiz
        .par_chunks_mut(stride)
        .enumerate()
        .for_each(|(y, row)| {
            let src_row = &src[y * stride..(y + 1) * stride];
            for x in 0..w {
                let mut sr = 0u32;
                let mut sg = 0u32;
                let mut sb = 0u32;
                let mut cnt = 0u32;
                let x0 = (x as isize - r).max(0) as usize;
                let x1 = (x as isize + r).min(w as isize - 1) as usize;
                for nx in x0..=x1 {
                    let off = nx * 4;
                    sr += u32::from(src_row[off]);
                    sg += u32::from(src_row[off + 1]);
                    sb += u32::from(src_row[off + 2]);
                    cnt += 1;
                }
                let off = x * 4;
                row[off] = (sr / cnt) as u8;
                row[off + 1] = (sg / cnt) as u8;
                row[off + 2] = (sb / cnt) as u8;
                row[off + 3] = src_row[off + 3];
            }
        });

    // Vertical pass
    out.par_chunks_mut(stride)
        .enumerate()
        .for_each(|(y, row)| {
            let y0 = (y as isize - r).max(0) as usize;
            let y1 = (y as isize + r).min(h as isize - 1) as usize;
            let cnt = (y1 - y0 + 1) as u32;
            for x in 0..w {
                let mut sr = 0u32;
                let mut sg = 0u32;
                let mut sb = 0u32;
                for ny in y0..=y1 {
                    let off = ny * stride + x * 4;
                    sr += u32::from(horiz[off]);
                    sg += u32::from(horiz[off + 1]);
                    sb += u32::from(horiz[off + 2]);
                }
                let off = x * 4;
                row[off] = (sr / cnt) as u8;
                row[off + 1] = (sg / cnt) as u8;
                row[off + 2] = (sb / cnt) as u8;
                row[off + 3] = horiz[y * stride + off + 3];
            }
        });

    out
}

fn apply_spatial_detail(buf: &mut RgbaImage, clarity: f32, sharpen: f32, nr: f32) {
    if clarity.abs() < 0.5 && sharpen.abs() < 0.5 && nr.abs() < 0.5 {
        return;
    }
    let (w, h) = buf.dimensions();
    if w < 3 || h < 3 {
        return;
    }
    let wu = w as usize;
    let hu = h as usize;
    let stride = wu * 4;

    // 1. Edge-preserving noise reduction first
    if nr >= 0.5 {
        let orig = buf.as_raw().clone();
        let nr_amt = (nr / 100.0).clamp(0.0, 0.9);
        let sigma_sq = 18.0 * 18.0 + nr * 6.0;
        buf.as_mut()
            .par_chunks_mut(stride)
            .enumerate()
            .for_each(|(y, row)| {
                let y0 = y.saturating_sub(1);
                let y1 = (y + 1).min(hu - 1);
                for x in 0..wu {
                    let x0 = x.saturating_sub(1);
                    let x1 = (x + 1).min(wu - 1);
                    let c_off = y * stride + x * 4;
                    let cr = f32::from(orig[c_off]);
                    let cg = f32::from(orig[c_off + 1]);
                    let cb = f32::from(orig[c_off + 2]);
                    let mut wr = 0.0f32;
                    let mut wg = 0.0f32;
                    let mut wb = 0.0f32;
                    let mut wsum = 0.0f32;
                    for ny in y0..=y1 {
                        for nx in x0..=x1 {
                            let n_off = ny * stride + nx * 4;
                            let nr_v = f32::from(orig[n_off]);
                            let ng_v = f32::from(orig[n_off + 1]);
                            let nb_v = f32::from(orig[n_off + 2]);
                            let dr = nr_v - cr;
                            let dg = ng_v - cg;
                            let db = nb_v - cb;
                            let diff_sq = dr * dr + dg * dg + db * db;
                            let weight = 1.0 / (1.0 + diff_sq / sigma_sq);
                            wr += nr_v * weight;
                            wg += ng_v * weight;
                            wb += nb_v * weight;
                            wsum += weight;
                        }
                    }
                    let inv = 1.0 / wsum.max(1e-5);
                    let dst_off = x * 4;
                    row[dst_off] = (cr * (1.0 - nr_amt) + (wr * inv) * nr_amt)
                        .round()
                        .clamp(0.0, 255.0) as u8;
                    row[dst_off + 1] = (cg * (1.0 - nr_amt) + (wg * inv) * nr_amt)
                        .round()
                        .clamp(0.0, 255.0) as u8;
                    row[dst_off + 2] = (cb * (1.0 - nr_amt) + (wb * inv) * nr_amt)
                        .round()
                        .clamp(0.0, 255.0) as u8;
                }
            });
    }

    // 2. Clarity (large-radius midtone local contrast)
    if clarity.abs() >= 0.5 {
        let orig = buf.as_raw().clone();
        let clarity_radius = ((w.max(h) as f32 / 320.0).round() as usize).clamp(3, 8);
        let blurred = box_blur_rgba(&orig, wu, hu, clarity_radius);
        let clarity_amt = (clarity / 100.0) * 0.75;
        buf.as_mut()
            .par_chunks_mut(stride)
            .enumerate()
            .for_each(|(y, row)| {
                for x in 0..wu {
                    let off = x * 4;
                    let g_off = y * stride + off;
                    let r = f32::from(orig[g_off]) / 255.0;
                    let g = f32::from(orig[g_off + 1]) / 255.0;
                    let b = f32::from(orig[g_off + 2]) / 255.0;
                    let lum = (0.299 * r + 0.587 * g + 0.114 * b).clamp(0.0, 1.0);
                    let midtone_w = (4.0 * lum * (1.0 - lum)).max(0.2);
                    let gain = clarity_amt * midtone_w;
                    for c in 0..3 {
                        let v = f32::from(orig[g_off + c]);
                        let bv = f32::from(blurred[g_off + c]);
                        row[off + c] = (v + (v - bv) * gain).round().clamp(0.0, 255.0) as u8;
                    }
                }
            });
    }

    // 3. Sharpen (fine 3x3 unsharp mask)
    if sharpen >= 0.5 {
        let orig = buf.as_raw().clone();
        let sharp_amt = (sharpen / 100.0) * 1.15;
        buf.as_mut()
            .par_chunks_mut(stride)
            .enumerate()
            .for_each(|(y, row)| {
                if y == 0 || y + 1 >= hu {
                    return;
                }
                for x in 1..(wu - 1) {
                    let idx = y * stride + x * 4;
                    for c in 0..3 {
                        let center = f32::from(orig[idx + c]);
                        let avg = (f32::from(orig[idx - 4 + c])
                            + f32::from(orig[idx + 4 + c])
                            + f32::from(orig[idx - stride + c])
                            + f32::from(orig[idx + stride + c]))
                            * 0.25;
                        row[x * 4 + c] =
                            (center + (center - avg) * sharp_amt).round().clamp(0.0, 255.0) as u8;
                    }
                }
            });
    }
}

/// Applies the full non-destructive EditParams pipeline to a DynamicImage.
pub fn apply_edit_pipeline(source: &DynamicImage, params: &EditParams) -> DynamicImage {
    // 1. Geometry: rotate 90°, flip, straighten (auto-zoomed), crop
    let mut img = source.clone();
    let turns = params.crop.rotate_quarter_turns.rem_euclid(4);
    img = match turns {
        1 => img.rotate90(),
        2 => img.rotate180(),
        3 => img.rotate270(),
        _ => img,
    };
    if params.crop.flip_h {
        img = img.fliph();
    }
    if params.crop.flip_v {
        img = img.flipv();
    }

    let mut rgba = img.to_rgba8();
    if params.crop.straighten_deg.abs() >= 0.05 {
        rgba = rotate_straighten_bilinear(&rgba, params.crop.straighten_deg);
    }

    let (w, h) = rgba.dimensions();
    let cx = (params.crop.rect.x.clamp(0.0, 0.99) * w as f32).round() as u32;
    let cy = (params.crop.rect.y.clamp(0.0, 0.99) * h as f32).round() as u32;
    let cw = ((params.crop.rect.width.clamp(0.02, 1.0) * w as f32).round() as u32)
        .min(w.saturating_sub(cx))
        .max(1);
    let ch = ((params.crop.rect.height.clamp(0.02, 1.0) * h as f32).round() as u32)
        .min(h.saturating_sub(cy))
        .max(1);

    if cx > 0 || cy > 0 || cw < w || ch < h {
        rgba = image::imageops::crop_imm(&rgba, cx, cy, cw, ch).to_image();
    }

    // 2. Tone curve LUTs & per-pixel color/light/filter/vignette/grain pass
    let lut_rgb = build_curve_lut(&params.color.tone_curve.rgb);
    let lut_r = build_curve_lut(&params.color.tone_curve.red);
    let lut_g = build_curve_lut(&params.color.tone_curve.green);
    let lut_b = build_curve_lut(&params.color.tone_curve.blue);

    let exp_mult = 2.0f32.powf(params.light.exposure);
    let bright_off = params.light.brightness / 250.0;
    let contrast_f = 1.0 + params.light.contrast / 100.0;
    let hl = params.light.highlights / 100.0;
    let sh = params.light.shadows / 100.0;
    let wh = params.light.whites / 150.0;
    let bl = params.light.blacks / 150.0;
    let dehaze = params.detail.dehaze / 100.0;

    let temp = params.color.temperature / 100.0 * 0.16;
    let tint = params.color.tint / 100.0 * 0.12;
    let sat = 1.0 + params.color.saturation / 100.0;
    let vib = params.color.vibrance / 100.0;
    let filter_amt = (params.filter.intensity / 100.0).clamp(0.0, 1.0);

    let vig_amt = params.detail.vignette_amount / 100.0;
    let vig_mid = (params.detail.vignette_midpoint / 100.0).clamp(0.05, 0.95);
    let vig_feather = (params.detail.vignette_feather / 100.0).clamp(0.05, 1.0);
    let grain_amt = (params.detail.grain / 100.0).clamp(0.0, 1.0) * 0.14;

    let (pw, ph) = rgba.dimensions();
    let stride = pw as usize * 4;
    let half_w = (pw as f32 * 0.5).max(1.0);
    let half_h = (ph as f32 * 0.5).max(1.0);

    rgba.as_mut()
        .par_chunks_mut(stride)
        .enumerate()
        .for_each(|(y, row)| {
            let ny = (y as f32 - half_h) / half_h;
            for x in 0..pw as usize {
                let off = x * 4;
                let mut r = f32::from(row[off]) / 255.0;
                let mut g = f32::from(row[off + 1]) / 255.0;
                let mut b = f32::from(row[off + 2]) / 255.0;

                // Exposure & Brightness & Temp/Tint
                r = clamp01(r * exp_mult + bright_off + temp + tint * 0.5);
                g = clamp01(g * exp_mult + bright_off - tint);
                b = clamp01(b * exp_mult + bright_off - temp + tint * 0.5);

                // Shadows / Highlights / Whites / Blacks
                let lum = 0.299 * r + 0.587 * g + 0.114 * b;
                let shadow_w = (1.0 - lum).powi(2);
                let high_w = lum.powi(2);
                let tone_delta =
                    sh * 0.35 * shadow_w + hl * 0.35 * high_w + wh * high_w - bl * shadow_w;
                r = clamp01(r + tone_delta);
                g = clamp01(g + tone_delta);
                b = clamp01(b + tone_delta);

                // Contrast & Dehaze
                let cf = contrast_f + dehaze * 0.25;
                let dehaze_off = -dehaze * 0.04;
                r = clamp01((r - 0.5) * cf + 0.5 + dehaze_off);
                g = clamp01((g - 0.5) * cf + 0.5 + dehaze_off);
                b = clamp01((b - 0.5) * cf + 0.5 + dehaze_off);

                // Saturation & Vibrance
                let l2 = 0.299 * r + 0.587 * g + 0.114 * b;
                let max_c = r.max(g).max(b);
                let min_c = r.min(g).min(b);
                let cur_sat = max_c - min_c;
                let vib_boost = 1.0 + vib * (1.0 - cur_sat);
                let total_sat = (sat * vib_boost).max(0.0);
                r = clamp01(l2 + (r - l2) * total_sat);
                g = clamp01(l2 + (g - l2) * total_sat);
                b = clamp01(l2 + (b - l2) * total_sat);

                // HSL per-channel shifts
                (r, g, b) = apply_hsl_bands(r, g, b, &params.color.hsl);

                // Tone curves (per-channel then master RGB)
                r = lut_rgb[(lut_r[(r * 255.0).round() as usize] * 255.0).round() as usize];
                g = lut_rgb[(lut_g[(g * 255.0).round() as usize] * 255.0).round() as usize];
                b = lut_rgb[(lut_b[(b * 255.0).round() as usize] * 255.0).round() as usize];

                // Filter preset
                (r, g, b) = apply_filter_preset(r, g, b, params.filter.id, filter_amt);

                // Vignette
                if vig_amt.abs() > 0.005 {
                    let nx = (x as f32 - half_w) / half_w;
                    let dist = (nx * nx + ny * ny).sqrt() / std::f32::consts::SQRT_2;
                    let t = ((dist - vig_mid) / vig_feather).clamp(0.0, 1.0);
                    let smooth = t * t * (3.0 - 2.0 * t);
                    let factor = 1.0 + vig_amt * smooth;
                    r = clamp01(r * factor);
                    g = clamp01(g * factor);
                    b = clamp01(b * factor);
                }

                // Deterministic film grain
                if grain_amt > 0.001 {
                    let seed = ((x as u32).wrapping_mul(374_761_393))
                        ^ ((y as u32).wrapping_mul(668_265_263));
                    let hashed = seed.wrapping_mul(1_274_126_177);
                    let noise = ((hashed & 0xFFFF) as f32 / 65535.0) - 0.5;
                    let delta = noise * grain_amt;
                    r = clamp01(r + delta);
                    g = clamp01(g + delta);
                    b = clamp01(b + delta);
                }

                row[off] = (r * 255.0).round() as u8;
                row[off + 1] = (g * 255.0).round() as u8;
                row[off + 2] = (b * 255.0).round() as u8;
            }
        });

    // 3. Spatial Detail (Clarity / Sharpen / Noise reduction)
    apply_spatial_detail(
        &mut rgba,
        params.detail.clarity,
        params.detail.sharpen,
        params.detail.noise_reduction,
    );

    // 4. Retouch (Red-eye, Spot heal, Clone)
    apply_retouch_ops(&mut rgba, &params.retouch);

    // 5. Markup layers (strokes, shapes, text)
    apply_markup_layers(&mut rgba, &params.markup);

    let out = DynamicImage::ImageRgba8(
        ImageBuffer::from_raw(pw, ph, rgba.into_raw()).unwrap_or_default(),
    );

    // 6. Optional Resize
    if params.resize.enabled && params.resize.width > 0 && params.resize.height > 0 {
        apply_resize(&out, &params.resize)
    } else {
        out
    }
}

fn parse_hex_rgba(hex: &str, opacity: f32) -> [u8; 4] {
    let clean = hex.trim().trim_start_matches('#');
    let (r, g, b) = if clean.len() >= 6 {
        (
            u8::from_str_radix(&clean[0..2], 16).unwrap_or(255),
            u8::from_str_radix(&clean[2..4], 16).unwrap_or(255),
            u8::from_str_radix(&clean[4..6], 16).unwrap_or(255),
        )
    } else {
        (255, 255, 255)
    };
    let a = (opacity.clamp(0.0, 1.0) * 255.0).round() as u8;
    [r, g, b, a]
}

fn blend_pixel(buf: &mut RgbaImage, x: i32, y: i32, src: [u8; 4]) {
    let (w, h) = buf.dimensions();
    if x < 0 || y < 0 || x >= w as i32 || y >= h as i32 {
        return;
    }
    let dst = buf.get_pixel_mut(x as u32, y as u32);
    let sa = f32::from(src[3]) / 255.0;
    let inv = 1.0 - sa;
    dst[0] = (f32::from(src[0]) * sa + f32::from(dst[0]) * inv).round() as u8;
    dst[1] = (f32::from(src[1]) * sa + f32::from(dst[1]) * inv).round() as u8;
    dst[2] = (f32::from(src[2]) * sa + f32::from(dst[2]) * inv).round() as u8;
}

fn draw_thick_segment(
    buf: &mut RgbaImage,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    radius: f32,
    color: [u8; 4],
) {
    let steps = ((x1 - x0).hypot(y1 - y0).ceil() as i32).max(1);
    let r_i = radius.ceil() as i32;
    let r2 = radius * radius;
    for s in 0..=steps {
        let t = s as f32 / steps as f32;
        let cx = x0 + (x1 - x0) * t;
        let cy = y0 + (y1 - y0) * t;
        for dy in -r_i..=r_i {
            for dx in -r_i..=r_i {
                if (dx * dx + dy * dy) as f32 <= r2 {
                    blend_pixel(buf, cx.round() as i32 + dx, cy.round() as i32 + dy, color);
                }
            }
        }
    }
}

pub fn apply_retouch_ops(buf: &mut RgbaImage, ops: &[RetouchOp]) {
    if ops.is_empty() {
        return;
    }
    let (w, h) = buf.dimensions();
    let max_dim = w.max(h) as f32;
    for op in ops {
        let cx = (op.x * w as f32).round() as i32;
        let cy = (op.y * h as f32).round() as i32;
        let r = (op.radius * max_dim).max(2.0);
        let r_i = r.ceil() as i32;
        let sx_center = op.source_x.map(|v| (v * w as f32).round() as i32);
        let sy_center = op.source_y.map(|v| (v * h as f32).round() as i32);

        // [OPTIMASI-#3] Salin hanya ROI sumber (bukan clone seluruh gambar) untuk menghemat RAM saat retouch.
        let roi: Option<(i32, i32, u32, u32, Vec<u8>)> = if op.kind == RetouchKind::RedEye {
            None
        } else {
            let (rx0, ry0, rx1, ry1) = if op.kind == RetouchKind::Clone {
                let scx = sx_center.unwrap_or(cx - r_i);
                let scy = sy_center.unwrap_or(cy - r_i);
                (
                    (scx - r_i).clamp(0, w as i32 - 1),
                    (scy - r_i).clamp(0, h as i32 - 1),
                    (scx + r_i).clamp(0, w as i32 - 1),
                    (scy + r_i).clamp(0, h as i32 - 1),
                )
            } else {
                let spread = (r * 1.65).ceil() as i32;
                (
                    (cx - spread).clamp(0, w as i32 - 1),
                    (cy - spread).clamp(0, h as i32 - 1),
                    (cx + spread).clamp(0, w as i32 - 1),
                    (cy + spread).clamp(0, h as i32 - 1),
                )
            };
            let rw = (rx1 - rx0 + 1).max(1) as u32;
            let rh = (ry1 - ry0 + 1).max(1) as u32;
            let cropped = image::imageops::crop_imm(buf, rx0 as u32, ry0 as u32, rw, rh).to_image();
            Some((rx0, ry0, rw, rh, cropped.into_raw()))
        };

        for dy in -r_i..=r_i {
            for dx in -r_i..=r_i {
                let px = cx + dx;
                let py = cy + dy;
                if px < 0 || py < 0 || px >= w as i32 || py >= h as i32 {
                    continue;
                }
                let dist = ((dx * dx + dy * dy) as f32).sqrt();
                if dist > r {
                    continue;
                }
                let t = 1.0 - (dist / r);
                let weight = t * t * (3.0 - 2.0 * t);

                match op.kind {
                    RetouchKind::RedEye => {
                        let p = buf.get_pixel_mut(px as u32, py as u32);
                        let pr = f32::from(p[0]);
                        let pg = f32::from(p[1]);
                        let pb = f32::from(p[2]);
                        // Preserve bright white corneal catchlights while darkening red iris
                        if pr > pg * 1.28 && pr > pb * 1.28 && pr > 45.0 && !(pg > 190.0 && pb > 190.0)
                        {
                            let pupil = ((pg + pb) * 0.28).min(85.0);
                            let blend = weight * 0.92;
                            p[0] = (pr * (1.0 - blend) + pupil * blend)
                                .round()
                                .clamp(0.0, 255.0) as u8;
                            p[1] = (pg * (1.0 - blend * 0.5) + pupil * (blend * 0.5))
                                .round()
                                .clamp(0.0, 255.0) as u8;
                            p[2] = (pb * (1.0 - blend * 0.5) + pupil * (blend * 0.5))
                                .round()
                                .clamp(0.0, 255.0) as u8;
                        }
                    }
                    RetouchKind::SpotHeal => {
                        if let Some((rx0, ry0, rw, rh, ref raw)) = roi {
                            let sample_rgb = |sx_f: f32, sy_f: f32| -> [f32; 3] {
                                let sx = (sx_f.round() as i32).clamp(rx0, rx0 + rw as i32 - 1);
                                let sy = (sy_f.round() as i32).clamp(ry0, ry0 + rh as i32 - 1);
                                let off = (((sy - ry0) as usize) * (rw as usize)
                                    + (sx - rx0) as usize)
                                    * 4;
                                [
                                    f32::from(raw[off]),
                                    f32::from(raw[off + 1]),
                                    f32::from(raw[off + 2]),
                                ]
                            };

                            let ring_r = r * 1.25;
                            let heal_rgb = if dist < 0.75 {
                                // Center: average 8 clean ring samples outside the blemish radius
                                let mut acc = [0.0f32; 3];
                                for k in 0..8 {
                                    let ang = (k as f32 / 8.0) * std::f32::consts::TAU;
                                    let s = sample_rgb(
                                        cx as f32 + ang.cos() * ring_r,
                                        cy as f32 + ang.sin() * ring_r,
                                    );
                                    acc[0] += s[0];
                                    acc[1] += s[1];
                                    acc[2] += s[2];
                                }
                                [acc[0] / 8.0, acc[1] / 8.0, acc[2] / 8.0]
                            } else {
                                // Outward radial ring sampling blended with orthogonal neighbors
                                let ux = dx as f32 / dist;
                                let uy = dy as f32 / dist;
                                let radial_dist = r * 1.15 + (r - dist) * 0.28;
                                let s_main = sample_rgb(
                                    cx as f32 + ux * radial_dist,
                                    cy as f32 + uy * radial_dist,
                                );
                                let s_opp = sample_rgb(
                                    cx as f32 - ux * ring_r,
                                    cy as f32 - uy * ring_r,
                                );
                                let opp_w = (1.0 - dist / r) * 0.35;
                                [
                                    s_main[0] * (1.0 - opp_w) + s_opp[0] * opp_w,
                                    s_main[1] * (1.0 - opp_w) + s_opp[1] * opp_w,
                                    s_main[2] * (1.0 - opp_w) + s_opp[2] * opp_w,
                                ]
                            };

                            let dst = buf.get_pixel_mut(px as u32, py as u32);
                            for c in 0..3 {
                                dst[c] = (f32::from(dst[c]) * (1.0 - weight)
                                    + heal_rgb[c] * weight)
                                    .round()
                                    .clamp(0.0, 255.0) as u8;
                            }
                        }
                    }
                    RetouchKind::Clone => {
                        if let Some((rx0, ry0, rw, rh, ref raw)) = roi {
                            let sx = (sx_center.unwrap_or(cx - r_i) + dx)
                                .clamp(rx0, rx0 + rw as i32 - 1);
                            let sy = (sy_center.unwrap_or(cy - r_i) + dy)
                                .clamp(ry0, ry0 + rh as i32 - 1);
                            let off =
                                (((sy - ry0) as usize) * (rw as usize) + (sx - rx0) as usize) * 4;
                            let dst = buf.get_pixel_mut(px as u32, py as u32);
                            for c in 0..3 {
                                dst[c] = (f32::from(dst[c]) * (1.0 - weight)
                                    + f32::from(raw[off + c]) * weight)
                                    .round()
                                    .clamp(0.0, 255.0) as u8;
                            }
                        }
                    }
                }
            }
        }
    }
}

pub fn apply_markup_layers(buf: &mut RgbaImage, layers: &[MarkupLayer]) {
    if layers.is_empty() {
        return;
    }
    let (w, h) = buf.dimensions();
    let wf = w as f32;
    let hf = h as f32;
    let dim_scale = (wf.max(hf) / 1280.0).max(0.25);

    for layer in layers {
        let color = parse_hex_rgba(&layer.color, layer.opacity);
        let radius = ((layer.stroke_width * dim_scale) * 0.5).max(1.0);
        match layer.kind {
            MarkupKind::Pen | MarkupKind::Highlighter => {
                for seg in layer.points.windows(2) {
                    let a = seg[0];
                    let b = seg[1];
                    draw_thick_segment(buf, a.x * wf, a.y * hf, b.x * wf, b.y * hf, radius, color);
                }
            }
            MarkupKind::Line | MarkupKind::Arrow => {
                let x0 = layer.x * wf;
                let y0 = layer.y * hf;
                let x1 = (layer.x + layer.width) * wf;
                let y1 = (layer.y + layer.height) * hf;
                draw_thick_segment(buf, x0, y0, x1, y1, radius, color);
                if layer.kind == MarkupKind::Arrow {
                    let ang = (y1 - y0).atan2(x1 - x0);
                    let head = (radius * 4.0).max(10.0 * dim_scale);
                    let a1 = ang + 2.6;
                    let a2 = ang - 2.6;
                    draw_thick_segment(
                        buf,
                        x1,
                        y1,
                        x1 + a1.cos() * head,
                        y1 + a1.sin() * head,
                        radius,
                        color,
                    );
                    draw_thick_segment(
                        buf,
                        x1,
                        y1,
                        x1 + a2.cos() * head,
                        y1 + a2.sin() * head,
                        radius,
                        color,
                    );
                }
            }
            MarkupKind::Rect => {
                let x0 = layer.x * wf;
                let y0 = layer.y * hf;
                let x1 = (layer.x + layer.width) * wf;
                let y1 = (layer.y + layer.height) * hf;
                draw_thick_segment(buf, x0, y0, x1, y0, radius, color);
                draw_thick_segment(buf, x1, y0, x1, y1, radius, color);
                draw_thick_segment(buf, x1, y1, x0, y1, radius, color);
                draw_thick_segment(buf, x0, y1, x0, y0, radius, color);
            }
            MarkupKind::Ellipse => {
                let cx = (layer.x + layer.width * 0.5) * wf;
                let cy = (layer.y + layer.height * 0.5) * hf;
                let rx = (layer.width * 0.5 * wf).abs().max(1.0);
                let ry = (layer.height * 0.5 * hf).abs().max(1.0);
                let steps = 72;
                for i in 0..steps {
                    let t0 = (i as f32 / steps as f32) * std::f32::consts::TAU;
                    let t1 = ((i + 1) as f32 / steps as f32) * std::f32::consts::TAU;
                    draw_thick_segment(
                        buf,
                        cx + t0.cos() * rx,
                        cy + t0.sin() * ry,
                        cx + t1.cos() * rx,
                        cy + t1.sin() * ry,
                        radius,
                        color,
                    );
                }
            }
            MarkupKind::Text => {
                let label = layer.text.as_deref().unwrap_or("Teks");
                let font_size = layer.font_size.unwrap_or(28.0) * dim_scale;
                crate::imaging::text_render::draw_text_rgba(
                    buf,
                    layer.x * wf,
                    layer.y * hf,
                    label,
                    font_size,
                    color,
                );
            }
        }
    }
}

pub fn apply_resize(src: &DynamicImage, resize: &ResizeParams) -> DynamicImage {
    let dst_w = resize.width.max(1);
    let dst_h = resize.height.max(1);
    let rgba = src.to_rgba8();
    let Ok(src_img) = fr::images::Image::from_vec_u8(
        src.width(),
        src.height(),
        rgba.into_raw(),
        fr::PixelType::U8x4,
    ) else {
        return src.clone();
    };
    let mut dst_img = fr::images::Image::new(dst_w, dst_h, fr::PixelType::U8x4);
    let alg = match resize.resample {
        ResampleMethod::Lanczos3 => fr::ResizeAlg::Convolution(fr::FilterType::Lanczos3),
        ResampleMethod::CatmullRom => fr::ResizeAlg::Convolution(fr::FilterType::CatmullRom),
        ResampleMethod::Bilinear => fr::ResizeAlg::Convolution(fr::FilterType::Bilinear),
        ResampleMethod::Nearest => fr::ResizeAlg::Nearest,
    };
    let mut resizer = fr::Resizer::new();
    let options = fr::ResizeOptions::new().resize_alg(alg);
    if resizer.resize(&src_img, &mut dst_img, &options).is_err() {
        return src.clone();
    }
    ImageBuffer::from_raw(dst_w, dst_h, dst_img.into_vec())
        .map(DynamicImage::ImageRgba8)
        .unwrap_or_else(|| src.clone())
}

fn extract_raw_tiff_from_source(path: &Path) -> Option<Vec<u8>> {
    let data = fs::read(path).ok()?;
    // JPEG: FF D8 ... FF E1 <len> "Exif\0\0" <tiff>
    if data.len() >= 4 && data[0] == 0xFF && data[1] == 0xD8 {
        let mut pos = 2usize;
        while pos + 4 <= data.len() {
            if data[pos] != 0xFF {
                break;
            }
            let marker = data[pos + 1];
            if marker == 0xDA || marker == 0xD9 {
                break;
            }
            if marker == 0x00 || (0xD0..=0xD7).contains(&marker) {
                pos += 2;
                continue;
            }
            let seg_len = u16::from_be_bytes([data[pos + 2], data[pos + 3]]) as usize;
            if seg_len < 2 || pos + 2 + seg_len > data.len() {
                break;
            }
            let payload = &data[pos + 4..pos + 2 + seg_len];
            if marker == 0xE1 && payload.starts_with(b"Exif\0\0") && payload.len() > 14 {
                return Some(payload[6..].to_vec());
            }
            pos += 2 + seg_len;
        }
    }
    // WebP RIFF: "RIFF" <size> "WEBP" ... "EXIF" <size> <tiff>
    if data.len() >= 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP" {
        let mut pos = 12usize;
        while pos + 8 <= data.len() {
            let chunk_id = &data[pos..pos + 4];
            let chunk_len = u32::from_le_bytes([
                data[pos + 4],
                data[pos + 5],
                data[pos + 6],
                data[pos + 7],
            ]) as usize;
            let end = pos + 8 + chunk_len;
            if end > data.len() {
                break;
            }
            if chunk_id == b"EXIF" && chunk_len >= 8 {
                let raw = &data[pos + 8..end];
                return Some(if raw.starts_with(b"Exif\0\0") {
                    raw[6..].to_vec()
                } else {
                    raw.to_vec()
                });
            }
            pos = end + (chunk_len % 2);
        }
    }
    // PNG: 8-byte signature + chunks ... "eXIf"
    if data.len() >= 8 && &data[0..8] == b"\x89PNG\r\n\x1a\n" {
        let mut pos = 8usize;
        while pos + 12 <= data.len() {
            let chunk_len = u32::from_be_bytes([
                data[pos],
                data[pos + 1],
                data[pos + 2],
                data[pos + 3],
            ]) as usize;
            let chunk_type = &data[pos + 4..pos + 8];
            let data_start = pos + 8;
            let data_end = data_start.saturating_add(chunk_len);
            if data_end + 4 > data.len() {
                break;
            }
            if chunk_type == b"eXIf" && chunk_len >= 8 {
                return Some(data[data_start..data_end].to_vec());
            }
            pos = data_end + 4;
        }
    }
    None
}

fn normalize_tiff_orientation(tiff: &mut [u8]) {
    if tiff.len() < 10 {
        return;
    }
    let little = match &tiff[0..2] {
        b"II" => true,
        b"MM" => false,
        _ => return,
    };
    let read_u16 = |b: &[u8]| -> u16 {
        if little {
            u16::from_le_bytes([b[0], b[1]])
        } else {
            u16::from_be_bytes([b[0], b[1]])
        }
    };
    let read_u32 = |b: &[u8]| -> u32 {
        if little {
            u32::from_le_bytes([b[0], b[1], b[2], b[3]])
        } else {
            u32::from_be_bytes([b[0], b[1], b[2], b[3]])
        }
    };
    if read_u16(&tiff[2..4]) != 0x002A {
        return;
    }
    let ifd0 = read_u32(&tiff[4..8]) as usize;
    if ifd0 + 2 > tiff.len() {
        return;
    }
    let count = read_u16(&tiff[ifd0..ifd0 + 2]) as usize;
    for i in 0..count {
        let off = ifd0 + 2 + i * 12;
        if off + 12 > tiff.len() {
            break;
        }
        let tag = read_u16(&tiff[off..off + 2]);
        let typ = read_u16(&tiff[off + 2..off + 4]);
        if tag == 0x0112 && typ == 3 {
            let one = if little {
                1u16.to_le_bytes()
            } else {
                1u16.to_be_bytes()
            };
            tiff[off + 8] = one[0];
            tiff[off + 9] = one[1];
            break;
        }
    }
}

fn crc32_ieee(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in bytes {
        crc ^= u32::from(b);
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

pub fn export_image_with_options(
    img: &DynamicImage,
    dest_path: &Path,
    options: &ExportOptions,
) -> AppResult<()> {
    export_image_with_options_and_exif(img, dest_path, options, None)
}

pub fn export_image_with_options_and_exif(
    img: &DynamicImage,
    dest_path: &Path,
    options: &ExportOptions,
    source_path: Option<&Path>,
) -> AppResult<()> {
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent)?;
    }

    let exif_tiff = if options.preserve_exif {
        source_path
            .and_then(extract_raw_tiff_from_source)
            .map(|mut tiff| {
                normalize_tiff_orientation(&mut tiff);
                tiff
            })
    } else {
        None
    };

    // [OPTIMASI-#1] Temp file unik agar ekspor paralel Rayon tidak bertabrakan.
    let tmp = make_unique_temp_path(dest_path, "exp");
    match options.format {
        ExportFormat::Jpeg => {
            let mut raw_jpg = Vec::new();
            {
                let mut writer = BufWriter::new(&mut raw_jpg);
                let rgb = img.to_rgb8();
                let mut encoder =
                    JpegEncoder::new_with_quality(&mut writer, options.quality.clamp(10, 100));
                encoder.encode_image(&rgb)?;
            }
            if let Some(ref tiff) = exif_tiff {
                if raw_jpg.len() >= 2 && tiff.len() + 8 <= usize::from(u16::MAX) {
                    let seg_len = (tiff.len() + 8) as u16;
                    let mut out = Vec::with_capacity(raw_jpg.len() + tiff.len() + 10);
                    out.extend_from_slice(&raw_jpg[..2]);
                    out.extend_from_slice(&[0xFF, 0xE1]);
                    out.extend_from_slice(&seg_len.to_be_bytes());
                    out.extend_from_slice(b"Exif\0\0");
                    out.extend_from_slice(tiff);
                    out.extend_from_slice(&raw_jpg[2..]);
                    fs::write(&tmp, out)?;
                } else {
                    fs::write(&tmp, raw_jpg)?;
                }
            } else {
                fs::write(&tmp, raw_jpg)?;
            }
        }
        ExportFormat::Png => {
            let mut raw_png = Vec::new();
            {
                let mut cursor = std::io::Cursor::new(&mut raw_png);
                img.write_to(&mut cursor, ImageFormat::Png)?;
            }
            if let Some(ref tiff) = exif_tiff {
                if raw_png.len() >= 12 {
                    let iend_pos = raw_png.len() - 12;
                    let mut out = Vec::with_capacity(raw_png.len() + tiff.len() + 12);
                    out.extend_from_slice(&raw_png[..iend_pos]);
                    out.extend_from_slice(&(tiff.len() as u32).to_be_bytes());
                    let mut crc_buf = Vec::with_capacity(4 + tiff.len());
                    crc_buf.extend_from_slice(b"eXIf");
                    crc_buf.extend_from_slice(tiff);
                    let crc = crc32_ieee(&crc_buf);
                    out.extend_from_slice(&crc_buf);
                    out.extend_from_slice(&crc.to_be_bytes());
                    out.extend_from_slice(&raw_png[iend_pos..]);
                    fs::write(&tmp, out)?;
                } else {
                    fs::write(&tmp, raw_png)?;
                }
            } else {
                fs::write(&tmp, raw_png)?;
            }
        }
        ExportFormat::Webp => {
            let mut raw_webp = Vec::new();
            {
                let mut cursor = std::io::Cursor::new(&mut raw_webp);
                img.write_to(&mut cursor, ImageFormat::WebP)?;
            }
            if let Some(ref tiff) = exif_tiff {
                if raw_webp.len() >= 12 && &raw_webp[0..4] == b"RIFF" && &raw_webp[8..12] == b"WEBP"
                {
                    let mut out = Vec::with_capacity(raw_webp.len() + tiff.len() + 28);
                    out.extend_from_slice(&raw_webp[0..12]);
                    if raw_webp.len() >= 16 && &raw_webp[12..16] != b"VP8X" {
                        // Insert VP8X header with EXIF flag (bit 3 = 0x08) and 24-bit canvas dimensions
                        let w_m1 = img.width().saturating_sub(1);
                        let h_m1 = img.height().saturating_sub(1);
                        out.extend_from_slice(b"VP8X");
                        out.extend_from_slice(&10u32.to_le_bytes());
                        out.extend_from_slice(&[0x08, 0, 0, 0]);
                        out.extend_from_slice(&w_m1.to_le_bytes()[0..3]);
                        out.extend_from_slice(&h_m1.to_le_bytes()[0..3]);
                    }
                    out.extend_from_slice(&raw_webp[12..]);
                    out.extend_from_slice(b"EXIF");
                    out.extend_from_slice(&(tiff.len() as u32).to_le_bytes());
                    out.extend_from_slice(tiff);
                    if tiff.len() % 2 == 1 {
                        out.push(0);
                    }
                    let riff_size = (out.len().saturating_sub(8)) as u32;
                    out[4..8].copy_from_slice(&riff_size.to_le_bytes());
                    fs::write(&tmp, out)?;
                } else {
                    fs::write(&tmp, raw_webp)?;
                }
            } else {
                fs::write(&tmp, raw_webp)?;
            }
        }
    }
    fs::rename(&tmp, dest_path)?;
    Ok(())
}

pub fn sidecar_path_for(photo_path: &Path) -> PathBuf {
    let name = photo_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("photo");
    photo_path.with_file_name(format!("{name}.vistra.json"))
}

fn legacy_sidecar_paths_for(photo_path: &Path) -> [PathBuf; 2] {
    let name = photo_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("photo");
    [
        photo_path.with_file_name(format!("{name}.mediapeak.json")),
        photo_path.with_file_name(format!("{name}.photopeak.json")),
    ]
}

// [OPTIMASI-#4] Batas ukuran file sidecar (4 MiB) + atomic write mencegah file korup/OOM.
const MAX_SIDECAR_BYTES: u64 = 4 * 1024 * 1024;

pub fn write_sidecar(photo_path: &Path, params: &EditParams) -> AppResult<()> {
    let path = sidecar_path_for(photo_path);
    let json = serde_json::to_string_pretty(params)
        .map_err(|e| AppError::Internal(format!("Sidecar serialize error: {e}")))?;
    let tmp = make_unique_temp_path(&path, "sidecar");
    fs::write(&tmp, json)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

pub fn read_sidecar(photo_path: &Path) -> AppResult<Option<EditParams>> {
    let primary = sidecar_path_for(photo_path);
    let legacy = legacy_sidecar_paths_for(photo_path);
    let path = if primary.is_file() {
        primary
    } else if legacy[0].is_file() {
        legacy[0].clone()
    } else if legacy[1].is_file() {
        legacy[1].clone()
    } else {
        return Ok(None);
    };
    let meta = fs::metadata(&path)?;
    if meta.len() > MAX_SIDECAR_BYTES {
        return Err(AppError::InvalidPath(
            "Sidecar JSON exceeds maximum allowed size (4 MiB)".to_string(),
        ));
    }
    let raw = fs::read_to_string(path)?;
    let parsed = serde_json::from_str::<EditParams>(&raw)
        .map_err(|e| AppError::Internal(format!("Sidecar parse error: {e}")))?;
    Ok(Some(parsed))
}

pub fn remove_sidecar(photo_path: &Path) -> AppResult<()> {
    let path = sidecar_path_for(photo_path);
    if path.is_file() {
        fs::remove_file(path)?;
    }
    for legacy in legacy_sidecar_paths_for(photo_path) {
        if legacy.is_file() {
            fs::remove_file(legacy)?;
        }
    }
    Ok(())
}

/// Computes automatic light enhancements from luminance statistics.
pub fn compute_auto_enhance(img: &DynamicImage) -> LightParams {
    let thumb = img.thumbnail(128, 128).to_rgb8();
    let mut sum_lum = 0.0f64;
    let mut min_lum = 1.0f32;
    let mut max_lum = 0.0f32;
    let count = thumb.pixels().len().max(1) as f64;

    for p in thumb.pixels() {
        let lum =
            (0.299 * f32::from(p[0]) + 0.587 * f32::from(p[1]) + 0.114 * f32::from(p[2])) / 255.0;
        sum_lum += f64::from(lum);
        min_lum = min_lum.min(lum);
        max_lum = max_lum.max(lum);
    }

    let avg = (sum_lum / count) as f32;
    let exposure = ((0.5 - avg) * 1.4).clamp(-0.8, 0.8);
    let span = (max_lum - min_lum).max(0.1);
    let contrast = ((0.85 - span) * 45.0).clamp(0.0, 28.0);
    let shadows = if avg < 0.42 { 18.0 } else { 8.0 };
    let highlights = if max_lum > 0.92 { -15.0 } else { 0.0 };

    LightParams {
        exposure: (exposure * 10.0).round() / 10.0,
        brightness: (exposure * 12.0).round(),
        contrast: contrast.round(),
        highlights,
        shadows,
        whites: 6.0,
        blacks: -4.0,
    }
}

/// Computes automatic Gray-World white balance (temperature, tint).
pub fn compute_auto_white_balance(img: &DynamicImage) -> (f32, f32) {
    let thumb = img.thumbnail(128, 128).to_rgb8();
    let mut sr = 0.0f64;
    let mut sg = 0.0f64;
    let mut sb = 0.0f64;
    let count = thumb.pixels().len().max(1) as f64;

    for p in thumb.pixels() {
        sr += f64::from(p[0]);
        sg += f64::from(p[1]);
        sb += f64::from(p[2]);
    }
    let avg_r = (sr / count).max(1.0);
    let avg_g = (sg / count).max(1.0);
    let avg_b = (sb / count).max(1.0);
    let gray = (avg_r + avg_g + avg_b) / 3.0;

    let temp = (((gray / avg_r) - (gray / avg_b)) * 45.0) as f32;
    let tint = ((gray - avg_g) / 255.0 * 90.0) as f32;
    (
        temp.clamp(-60.0, 60.0).round(),
        tint.clamp(-60.0, 60.0).round(),
    )
}

pub fn batch_export_edited_sync<F>(
    db: &crate::library::db::LibraryDb,
    photo_ids: &[i64],
    params: &EditParams,
    dest_dir: &Path,
    options: &ExportOptions,
    on_progress: F,
) -> AppResult<usize>
where
    F: Fn(usize, usize) + Send + Sync,
{
    use std::collections::HashSet;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;

    fs::create_dir_all(dest_dir)?;
    let ext = match options.format {
        ExportFormat::Jpeg => "jpg",
        ExportFormat::Png => "png",
        ExportFormat::Webp => "webp",
    };

    let records: Vec<_> = photo_ids
        .iter()
        .filter_map(|id| db.get_photo_path_record(*id).ok())
        .collect();
    let total = records.len();
    let done = AtomicUsize::new(0);
    // [OPTIMASI-#1] Reservasi nama tujuan unik agar batch paralel tidak menimpa file bernama stem identik.
    let reserved_names: Mutex<HashSet<PathBuf>> = Mutex::new(HashSet::with_capacity(total));

    let results: Vec<AppResult<()>> = records
        .par_iter()
        .map(|rec| {
            let decoded = crate::library::thumbnail::decode_image_flex(&rec.path)?;
            let oriented =
                crate::library::thumbnail::apply_exif_orientation(decoded, rec.orientation);
            let rendered = apply_edit_pipeline(&oriented, params);
            let stem = rec
                .path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("photo");
            let base_name = format!("{stem}_edited.{ext}");
            let dest_path = {
                let mut guard = reserved_names
                    .lock()
                    .map_err(|e| AppError::Internal(format!("Mutex lock failed: {e}")))?;
                let mut candidate = unique_dest_path_in_dir(dest_dir, &base_name);
                let mut seq = 1usize;
                while guard.contains(&candidate) || candidate.exists() {
                    candidate = dest_dir.join(format!("{stem}_edited ({seq}).{ext}"));
                    seq += 1;
                }
                guard.insert(candidate.clone());
                candidate
            };
            export_image_with_options_and_exif(&rendered, &dest_path, options, Some(&rec.path))?;
            let cur = done.fetch_add(1, Ordering::Relaxed) + 1;
            on_progress(cur, total);
            Ok(())
        })
        .collect();

    let mut count = 0usize;
    for res in results {
        res?;
        count += 1;
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};
    use tempfile::TempDir;

    #[test]
    fn test_straighten_auto_zooms_without_edge_bleed() {
        let mut rgba = RgbaImage::from_pixel(120, 80, Rgba([255, 255, 255, 255]));
        for x in 0..120 {
            rgba.put_pixel(x, 0, Rgba([255, 0, 0, 255]));
            rgba.put_pixel(x, 79, Rgba([255, 0, 0, 255]));
        }
        for y in 0..80 {
            rgba.put_pixel(0, y, Rgba([255, 0, 0, 255]));
            rgba.put_pixel(119, y, Rgba([255, 0, 0, 255]));
        }
        let mut params = EditParams::default();
        params.crop.straighten_deg = 15.0;
        let out = apply_edit_pipeline(&DynamicImage::ImageRgba8(rgba), &params).to_rgba8();
        let corner = out.get_pixel(0, 0);
        assert!(
            corner[1] > 230 && corner[2] > 230,
            "corner pixel {:?} bled from outer edge instead of auto-zooming inside white interior",
            corner
        );
    }

    #[test]
    fn test_spot_heal_heals_blemish_center() {
        let mut rgba = RgbaImage::from_pixel(64, 64, Rgba([220, 220, 220, 255]));
        for y in 29..=35 {
            for x in 29..=35 {
                rgba.put_pixel(x, y, Rgba([20, 20, 20, 255]));
            }
        }
        let ops = vec![RetouchOp {
            id: "spot1".to_string(),
            kind: RetouchKind::SpotHeal,
            x: 0.5,
            y: 0.5,
            radius: 0.08,
            source_x: None,
            source_y: None,
        }];
        apply_retouch_ops(&mut rgba, &ops);
        let center = rgba.get_pixel(32, 32);
        assert!(
            center[0] > 180 && center[1] > 180 && center[2] > 180,
            "spot heal center {:?} was not healed from surrounding clean pixels",
            center
        );
    }

    #[test]
    fn test_markup_text_renders_glyph_strokes() {
        let mut rgba = RgbaImage::from_pixel(640, 480, Rgba([0, 0, 0, 255]));
        let layers = vec![MarkupLayer {
            id: "txt1".to_string(),
            kind: MarkupKind::Text,
            color: "#FFFFFF".to_string(),
            stroke_width: 4.0,
            opacity: 1.0,
            x: 0.2,
            y: 0.25,
            width: 0.3,
            height: 0.15,
            points: vec![],
            text: Some("HI".to_string()),
            font_size: Some(48.0),
        }];
        apply_markup_layers(&mut rgba, &layers);
        let lit_rows: usize = (0..480)
            .filter(|&y| (0..640).any(|x| rgba.get_pixel(x, y)[0] > 150))
            .count();
        assert!(
            lit_rows >= 14,
            "expected text glyph to span >= 14 rows, got only {lit_rows} rows"
        );
    }

    fn build_minimal_exif_app1(make: &str, orientation: u16) -> Vec<u8> {
        let mut tiff = Vec::new();
        // Little-endian TIFF header: "II", 0x002A, IFD0 offset = 8
        tiff.extend_from_slice(b"II\x2A\x00\x08\x00\x00\x00");
        // 2 IFD entries: Make (0x010F), Orientation (0x0112)
        tiff.extend_from_slice(&2u16.to_le_bytes());
        let mut make_bytes = make.as_bytes().to_vec();
        make_bytes.push(0);
        let make_offset = 8u32 + 2 + 2 * 12 + 4;
        // Entry 1: Make (ASCII=2)
        tiff.extend_from_slice(&0x010Fu16.to_le_bytes());
        tiff.extend_from_slice(&2u16.to_le_bytes());
        tiff.extend_from_slice(&(make_bytes.len() as u32).to_le_bytes());
        tiff.extend_from_slice(&make_offset.to_le_bytes());
        // Entry 2: Orientation (SHORT=3)
        tiff.extend_from_slice(&0x0112u16.to_le_bytes());
        tiff.extend_from_slice(&3u16.to_le_bytes());
        tiff.extend_from_slice(&1u32.to_le_bytes());
        tiff.extend_from_slice(&orientation.to_le_bytes());
        tiff.extend_from_slice(&0u16.to_le_bytes());
        // Next IFD offset = 0
        tiff.extend_from_slice(&0u32.to_le_bytes());
        tiff.extend_from_slice(&make_bytes);

        let mut payload = Vec::from(&b"Exif\0\0"[..]);
        payload.extend_from_slice(&tiff);
        payload
    }

    #[test]
    fn test_export_preserve_exif_copies_and_strips_metadata() {
        let dir = TempDir::new().unwrap();
        let src_path = dir.path().join("src.jpg");
        let dst_keep = dir.path().join("keep.jpg");
        let dst_strip = dir.path().join("strip.jpg");

        let img = DynamicImage::ImageRgba8(RgbaImage::from_pixel(32, 24, Rgba([100, 150, 200, 255])));
        let mut raw_jpg = Vec::new();
        {
            let mut cursor = std::io::Cursor::new(&mut raw_jpg);
            let rgb = img.to_rgb8();
            let mut enc = JpegEncoder::new_with_quality(&mut cursor, 90);
            enc.encode_image(&rgb).unwrap();
        }
        let app1 = build_minimal_exif_app1("PeakCam", 6);
        let seg_len = (app1.len() + 2) as u16;
        let mut src_jpg = Vec::with_capacity(raw_jpg.len() + app1.len() + 4);
        src_jpg.extend_from_slice(&raw_jpg[..2]);
        src_jpg.extend_from_slice(&[0xFF, 0xE1]);
        src_jpg.extend_from_slice(&seg_len.to_be_bytes());
        src_jpg.extend_from_slice(&app1);
        src_jpg.extend_from_slice(&raw_jpg[2..]);
        fs::write(&src_path, src_jpg).unwrap();

        export_image_with_options_and_exif(
            &img,
            &dst_keep,
            &ExportOptions {
                format: ExportFormat::Jpeg,
                quality: 90,
                preserve_exif: true,
            },
            Some(&src_path),
        )
        .unwrap();
        let meta_keep = crate::metadata::extract_metadata(&dst_keep).unwrap();
        assert_eq!(meta_keep.camera_make.as_deref(), Some("PeakCam"));
        assert_eq!(meta_keep.orientation, 1);

        export_image_with_options_and_exif(
            &img,
            &dst_strip,
            &ExportOptions {
                format: ExportFormat::Jpeg,
                quality: 90,
                preserve_exif: false,
            },
            Some(&src_path),
        )
        .unwrap();
        let meta_strip = crate::metadata::extract_metadata(&dst_strip).unwrap();
        assert_eq!(meta_strip.camera_make, None);
    }
}

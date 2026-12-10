use std::fs;
use std::path::{Path, PathBuf};

use fast_image_resize as fr;
use image::{DynamicImage, ImageFormat};
use rayon::prelude::*;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};
use crate::library::indexer::is_supported_video;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheInfo {
    pub file_count: usize,
    pub total_bytes: u64,
    pub cache_dir: String,
}

/// Applies EXIF orientation tag (1..=8) to a decoded DynamicImage.
pub fn apply_exif_orientation(img: DynamicImage, orientation: u8) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

fn cache_key(source_path: &Path, max_edge: u32) -> String {
    let mut hasher = Sha256::new();
    hasher.update(source_path.to_string_lossy().as_bytes());
    hasher.update(max_edge.to_le_bytes());
    let modified_ns = fs::metadata(source_path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    hasher.update(modified_ns.to_le_bytes());
    let digest = hasher.finalize();
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

pub fn thumbnail_cache_path(source_path: &Path, cache_dir: &Path, max_edge: u32) -> PathBuf {
    let key = cache_key(source_path, max_edge);
    let shard = &key[..2];
    cache_dir
        .join("thumbs")
        .join(shard)
        .join(format!("{key}.webp"))
}

fn resize_with_fast_image_resize(
    src: &DynamicImage,
    dst_w: u32,
    dst_h: u32,
) -> AppResult<DynamicImage> {
    let rgba = src.to_rgba8();
    let src_image = fr::images::Image::from_vec_u8(
        src.width(),
        src.height(),
        rgba.into_raw(),
        fr::PixelType::U8x4,
    )
    .map_err(|e| AppError::Internal(format!("Resize source error: {e}")))?;

    let mut dst_image = fr::images::Image::new(dst_w, dst_h, fr::PixelType::U8x4);
    let mut resizer = fr::Resizer::new();
    let options =
        fr::ResizeOptions::new().resize_alg(fr::ResizeAlg::Convolution(fr::FilterType::Bilinear));

    resizer
        .resize(&src_image, &mut dst_image, &options)
        .map_err(|e| AppError::Internal(format!("Resize error: {e}")))?;

    let buf = image::RgbaImage::from_raw(dst_w, dst_h, dst_image.into_vec())
        .ok_or_else(|| AppError::Internal("Failed to construct resized RGBA buffer".to_string()))?;
    Ok(DynamicImage::ImageRgba8(buf))
}

/// Decodes an image file by content signature when extension alone is non-standard (e.g. .jfif, .aviv).
pub fn decode_image_flex(path: &Path) -> AppResult<DynamicImage> {
    let reader = image::ImageReader::open(path)?.with_guessed_format()?;
    Ok(reader.decode()?)
}

#[cfg(target_os = "windows")]
mod win_video_thumb {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    use image::{DynamicImage, RgbaImage};

    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Size {
        cx: i32,
        cy: i32,
    }

    #[repr(C)]
    struct Bitmap {
        bm_type: i32,
        bm_width: i32,
        bm_height: i32,
        bm_width_bytes: i32,
        bm_planes: u16,
        bm_bits_pixel: u16,
        bm_bits: *mut c_void,
    }

    #[repr(C)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[repr(C)]
    struct BitmapInfo {
        bmi_header: BitmapInfoHeader,
        bmi_colors: [u32; 1],
    }

    #[repr(C)]
    struct IShellItemImageFactoryVtbl {
        query_interface:
            unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32,
        add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
        release: unsafe extern "system" fn(*mut c_void) -> u32,
        get_image: unsafe extern "system" fn(
            *mut c_void,
            Size,
            u32,
            *mut *mut c_void,
        ) -> i32,
    }

    #[repr(C)]
    struct IShellItemImageFactory {
        vtbl: *const IShellItemImageFactoryVtbl,
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
        fn CoUninitialize();
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHCreateItemFromParsingName(
            psz_path: *const u16,
            pbc: *mut c_void,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn GetObjectW(h: *mut c_void, c: i32, pv: *mut c_void) -> i32;
        fn CreateCompatibleDC(hdc: *mut c_void) -> *mut c_void;
        fn DeleteDC(hdc: *mut c_void) -> i32;
        fn DeleteObject(ho: *mut c_void) -> i32;
        fn GetDIBits(
            hdc: *mut c_void,
            hbm: *mut c_void,
            start: u32,
            c_lines: u32,
            lpv_bits: *mut c_void,
            lpbmi: *mut BitmapInfo,
            usage: u32,
        ) -> i32;
    }

    const IID_ISHELL_ITEM_IMAGE_FACTORY: Guid = Guid {
        data1: 0xbcc1_8b79,
        data2: 0xba16,
        data3: 0x442f,
        data4: [0x80, 0xc4, 0x8a, 0x59, 0xc3, 0x0c, 0x46, 0x3b],
    };

    pub fn extract_shell_thumbnail(path: &Path, max_edge: u32) -> Option<DynamicImage> {
        let clean_path = crate::library::path_util::normalize_windows_path(path);
        let wide: Vec<u16> = clean_path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let edge = (max_edge.clamp(64, 1024)) as i32;

        // SAFETY: Win32 COM and GDI calls use stack-allocated structs and release all handles.
        unsafe {
            let co_hr = CoInitializeEx(std::ptr::null_mut(), 0x2);
            let need_uninit = co_hr == 0 || co_hr == 1;

            let mut factory_ptr: *mut c_void = std::ptr::null_mut();
            let hr = SHCreateItemFromParsingName(
                wide.as_ptr(),
                std::ptr::null_mut(),
                &IID_ISHELL_ITEM_IMAGE_FACTORY,
                &mut factory_ptr,
            );
            if hr < 0 || factory_ptr.is_null() {
                crate::logging::log_warn(&format!(
                    "SHCreateItemFromParsingName failed hr=0x{:08X} path={}",
                    hr as u32,
                    clean_path.display()
                ));
                if need_uninit {
                    CoUninitialize();
                }
                return None;
            }

            let factory = &*(factory_ptr as *const IShellItemImageFactory);
            let mut hbm: *mut c_void = std::ptr::null_mut();
            // SIIGBF_BIGGERSIZEOK (0x01) | SIIGBF_THUMBNAILONLY (0x08) = 0x09
            let img_hr = ((*factory.vtbl).get_image)(
                factory_ptr,
                Size { cx: edge, cy: edge },
                0x09,
                &mut hbm,
            );
            ((*factory.vtbl).release)(factory_ptr);

            if img_hr < 0 || hbm.is_null() {
                crate::logging::log_warn(&format!(
                    "IShellItemImageFactory::GetImage failed hr=0x{:08X} path={}",
                    img_hr as u32,
                    clean_path.display()
                ));
                if need_uninit {
                    CoUninitialize();
                }
                return None;
            }

            let mut bmp: Bitmap = std::mem::zeroed();
            let got = GetObjectW(
                hbm,
                std::mem::size_of::<Bitmap>() as i32,
                (&mut bmp as *mut Bitmap).cast(),
            );
            if got == 0 || bmp.bm_width <= 0 || bmp.bm_height <= 0 {
                DeleteObject(hbm);
                if need_uninit {
                    CoUninitialize();
                }
                return None;
            }

            let w = bmp.bm_width as u32;
            let h = bmp.bm_height as u32;
            let mut bmi = BitmapInfo {
                bmi_header: BitmapInfoHeader {
                    bi_size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                    bi_width: bmp.bm_width,
                    bi_height: -bmp.bm_height,
                    bi_planes: 1,
                    bi_bit_count: 32,
                    bi_compression: 0,
                    bi_size_image: 0,
                    bi_x_pels_per_meter: 0,
                    bi_y_pels_per_meter: 0,
                    bi_clr_used: 0,
                    bi_clr_important: 0,
                },
                bmi_colors: [0],
            };

            let mut pixels = vec![0u8; (w as usize) * (h as usize) * 4];
            let hdc = CreateCompatibleDC(std::ptr::null_mut());
            let lines = if hdc.is_null() {
                0
            } else {
                GetDIBits(
                    hdc,
                    hbm,
                    0,
                    h,
                    pixels.as_mut_ptr().cast(),
                    &mut bmi,
                    0,
                )
            };
            if !hdc.is_null() {
                DeleteDC(hdc);
            }
            DeleteObject(hbm);
            if need_uninit {
                CoUninitialize();
            }

            if lines <= 0 {
                return None;
            }

            for chunk in pixels.as_chunks_mut::<4>().0 {
                chunk.swap(0, 2);
                if chunk[3] == 0 {
                    chunk[3] = 255;
                }
            }
            RgbaImage::from_raw(w, h, pixels).map(DynamicImage::ImageRgba8)
        }
    }
}

fn has_ffmpeg() -> bool {
    static FFMPEG_AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *FFMPEG_AVAILABLE.get_or_init(|| {
        let mut cmd = std::process::Command::new("ffmpeg");
        cmd.arg("-version")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        cmd.status().is_ok_and(|s| s.success())
    })
}

fn extract_video_thumbnail(source_path: &Path, max_edge: u32) -> Option<DynamicImage> {
    #[cfg(target_os = "windows")]
    if let Some(img) = win_video_thumb::extract_shell_thumbnail(source_path, max_edge) {
        return Some(img);
    }

    if !has_ffmpeg() {
        return None;
    }

    let clean_source = crate::library::path_util::normalize_windows_path(source_path);
    let mut cmd = std::process::Command::new("ffmpeg");
    cmd.args(["-y", "-ss", "00:00:01", "-i"])
        .arg(&clean_source)
        .args(["-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let output = cmd.output().ok()?;
    if !output.status.success() || output.stdout.is_empty() {
        return None;
    }
    image::load_from_memory(&output.stdout).ok()
}

/// Returns an existing cached WebP thumbnail or generates one with SIMD fast_image_resize.
pub fn get_or_create_thumbnail(
    source_path: &Path,
    orientation: u8,
    cache_dir: &Path,
    max_edge: u32,
) -> AppResult<PathBuf> {
    let ext = source_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if ext == "svg" {
        return Ok(source_path.to_path_buf());
    }

    let thumb_path = thumbnail_cache_path(source_path, cache_dir, max_edge);
    if thumb_path.exists() {
        return Ok(thumb_path);
    }

    if let Some(parent) = thumb_path.parent() {
        fs::create_dir_all(parent)?;
    }

    if is_supported_video(source_path) {
        if let Some(frame_img) = extract_video_thumbnail(source_path, max_edge) {
            let (w, h) = (frame_img.width().max(1), frame_img.height().max(1));
            let resized = if w <= max_edge && h <= max_edge {
                frame_img
            } else {
                let scale = f64::from(max_edge) / f64::from(w.max(h));
                let dst_w = ((f64::from(w) * scale).round() as u32).max(1);
                let dst_h = ((f64::from(h) * scale).round() as u32).max(1);
                resize_with_fast_image_resize(&frame_img, dst_w, dst_h)?
            };
            let tmp_path = thumb_path.with_extension("webp.tmp");
            resized.save_with_format(&tmp_path, ImageFormat::WebP)?;
            fs::rename(&tmp_path, &thumb_path)?;
            return Ok(thumb_path);
        }
        return Ok(source_path.to_path_buf());
    }

    let decoded = match decode_image_flex(source_path) {
        Ok(img) => img,
        Err(err) => {
            // For AVIF/AVIV containers without native dav1d C decoder, serve original bytes to WebView2 directly.
            if ext == "avif" || ext == "aviv" {
                return Ok(source_path.to_path_buf());
            }
            return Err(err);
        }
    };
    let oriented = apply_exif_orientation(decoded, orientation);
    let (w, h) = (oriented.width().max(1), oriented.height().max(1));

    let resized = if w <= max_edge && h <= max_edge {
        oriented
    } else {
        let scale = f64::from(max_edge) / f64::from(w.max(h));
        let dst_w = ((f64::from(w) * scale).round() as u32).max(1);
        let dst_h = ((f64::from(h) * scale).round() as u32).max(1);
        resize_with_fast_image_resize(&oriented, dst_w, dst_h)?
    };

    let tmp_path = thumb_path.with_extension("webp.tmp");
    resized.save_with_format(&tmp_path, ImageFormat::WebP)?;
    fs::rename(&tmp_path, &thumb_path)?;
    Ok(thumb_path)
}

/// Generates thumbnails in parallel using Rayon.
pub fn generate_thumbnails_batch(
    items: &[(PathBuf, u8)],
    cache_dir: &Path,
    max_edge: u32,
) -> Vec<AppResult<PathBuf>> {
    items
        .par_iter()
        .map(|(path, orientation)| get_or_create_thumbnail(path, *orientation, cache_dir, max_edge))
        .collect()
}

pub fn get_cache_stats(cache_dir: &Path) -> AppResult<CacheInfo> {
    let thumbs_dir = cache_dir.join("thumbs");
    let mut file_count = 0usize;
    let mut total_bytes = 0u64;

    if thumbs_dir.exists() {
        for entry in walkdir::WalkDir::new(&thumbs_dir).into_iter().flatten() {
            if entry.file_type().is_file() {
                file_count += 1;
                if let Ok(meta) = entry.metadata() {
                    total_bytes += meta.len();
                }
            }
        }
    }

    Ok(CacheInfo {
        file_count,
        total_bytes,
        cache_dir: thumbs_dir.to_string_lossy().to_string(),
    })
}

pub fn clear_cache_dir(cache_dir: &Path) -> AppResult<()> {
    for sub in ["thumbs", "subtitles"] {
        let dir = cache_dir.join(sub);
        if dir.exists() {
            fs::remove_dir_all(&dir)?;
        }
        fs::create_dir_all(&dir)?;
    }
    Ok(())
}

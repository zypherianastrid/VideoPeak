use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use image::ImageFormat;

use crate::error::{AppError, AppResult};
use crate::library::db::{LibraryDb, PhotoItem};
use crate::library::indexer::{is_supported_media, DEFAULT_THUMB_MAX_EDGE};
use crate::library::path_util::{canonicalize_clean, normalize_windows_path};
use crate::library::thumbnail::{apply_exif_orientation, get_or_create_thumbnail};
use crate::metadata::extract_metadata;

// [OPTIMASI-#1] Counter global untuk nama file sementara unik bebas race condition.
static TEMP_FILE_SEQ: AtomicU64 = AtomicU64::new(0);

// [OPTIMASI-#1] Validasi path untuk mencegah directory traversal via komponen '..'.
pub fn validate_safe_path(path: &Path) -> AppResult<()> {
    if path.as_os_str().is_empty() {
        return Err(AppError::InvalidPath(
            "Empty path is not allowed".to_string(),
        ));
    }
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(AppError::InvalidPath(format!(
            "Parent traversal '..' is not allowed: {}",
            path.display()
        )));
    }
    Ok(())
}

// [OPTIMASI-#1] Validasi target file export agar hanya menulis format gambar yang didukung.
pub fn validate_writable_image_path(path: &Path) -> AppResult<()> {
    validate_safe_path(path)?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(
        ext.as_str(),
        "jpg"
            | "jpeg"
            | "jpe"
            | "jfif"
            | "png"
            | "apng"
            | "webp"
            | "avif"
            | "aviv"
            | "bmp"
            | "dib"
            | "tif"
            | "tiff"
            | "ico"
            | "svg"
            | "tga"
            | "qoi"
    ) {
        return Err(AppError::InvalidPath(format!(
            "Unsupported target image extension: {}",
            path.display()
        )));
    }
    Ok(())
}

// [OPTIMASI-#1] Buat path temp unik di direktori yang sama untuk atomic write.
pub fn make_unique_temp_path(target: &Path, tag: &str) -> PathBuf {
    let seq = TEMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    target.with_file_name(format!(".{name}.{pid}.{seq}.{tag}.tmp"))
}

// [OPTIMASI-#1] Helper public untuk menghasilkan path unik tanpa menimpa file yang sudah ada.
pub fn unique_dest_path_in_dir(dest_dir: &Path, file_name: &str) -> PathBuf {
    unique_dest_path(dest_dir, file_name)
}

fn sanitize_filename(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return Err(AppError::InvalidPath(format!("Invalid file name: {name}")));
    }
    Ok(trimmed.to_string())
}

fn unique_dest_path(dest_dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dest_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("photo");
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    for idx in 1..10_000 {
        let next_name = if ext.is_empty() {
            format!("{stem} ({idx})")
        } else {
            format!("{stem} ({idx}).{ext}")
        };
        let next_path = dest_dir.join(next_name);
        if !next_path.exists() {
            return next_path;
        }
    }
    candidate
}

pub fn delete_photos_to_trash_sync(db: &LibraryDb, photo_ids: &[i64]) -> AppResult<usize> {
    let mut paths: Vec<PathBuf> = Vec::with_capacity(photo_ids.len());
    for id in photo_ids {
        if let Ok(rec) = db.get_photo_path_record(*id) {
            if rec.path.exists() {
                paths.push(rec.path);
            }
        }
    }
    if !paths.is_empty() {
        trash::delete_all(&paths)
            .map_err(|e| AppError::Internal(format!("Recycle Bin delete failed: {e}")))?;
    }
    db.delete_photos_by_ids(photo_ids)
}

pub fn rename_photo_sync(db: &LibraryDb, photo_id: i64, new_name: &str) -> AppResult<PathBuf> {
    let clean = sanitize_filename(new_name)?;
    let record = db.get_photo_path_record(photo_id)?;
    let parent = record
        .path
        .parent()
        .ok_or_else(|| AppError::InvalidPath("Missing parent directory".to_string()))?;

    let final_name = if Path::new(&clean).extension().is_some() {
        clean
    } else if let Some(ext) = record.path.extension().and_then(|e| e.to_str()) {
        format!("{clean}.{ext}")
    } else {
        clean
    };

    let target = parent.join(&final_name);
    if target.exists() && target != record.path {
        return Err(AppError::InvalidPath(format!(
            "Target already exists: {}",
            target.display()
        )));
    }
    fs::rename(&record.path, &target)?;
    db.update_photo_path(photo_id, &target, None)?;
    Ok(target)
}

pub fn batch_rename_photos_sync(
    db: &LibraryDb,
    photo_ids: &[i64],
    prefix: &str,
) -> AppResult<usize> {
    let clean_prefix = sanitize_filename(prefix)?;
    let mut count = 0usize;
    for (idx, photo_id) in photo_ids.iter().enumerate() {
        let record = db.get_photo_path_record(*photo_id)?;
        let parent = record
            .path
            .parent()
            .ok_or_else(|| AppError::InvalidPath("Missing parent directory".to_string()))?;
        let ext = record
            .path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("");
        let seq = idx + 1;
        let base_name = if ext.is_empty() {
            format!("{clean_prefix}_{seq:03}")
        } else {
            format!("{clean_prefix}_{seq:03}.{ext}")
        };
        let target = unique_dest_path(parent, &base_name);
        fs::rename(&record.path, &target)?;
        db.update_photo_path(*photo_id, &target, None)?;
        count += 1;
    }
    Ok(count)
}

pub fn copy_photos_to_dir_sync(
    db: &LibraryDb,
    photo_ids: &[i64],
    dest_dir: &Path,
) -> AppResult<usize> {
    validate_safe_path(dest_dir)?;
    if !dest_dir.is_dir() {
        return Err(AppError::InvalidPath(format!(
            "Destination directory not found: {}",
            dest_dir.display()
        )));
    }
    let mut count = 0usize;
    for photo_id in photo_ids {
        let record = db.get_photo_path_record(*photo_id)?;
        let file_name = record
            .path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| AppError::InvalidPath("Invalid source filename".to_string()))?;
        let target = unique_dest_path(dest_dir, file_name);
        fs::copy(&record.path, &target)?;
        count += 1;
    }
    Ok(count)
}

pub fn move_photos_to_dir_sync(
    db: &LibraryDb,
    photo_ids: &[i64],
    dest_dir: &Path,
    dest_folder_id: Option<i64>,
) -> AppResult<usize> {
    validate_safe_path(dest_dir)?;
    if !dest_dir.is_dir() {
        return Err(AppError::InvalidPath(format!(
            "Destination directory not found: {}",
            dest_dir.display()
        )));
    }
    let mut count = 0usize;
    for photo_id in photo_ids {
        let record = db.get_photo_path_record(*photo_id)?;
        let file_name = record
            .path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| AppError::InvalidPath("Invalid source filename".to_string()))?;
        let target = unique_dest_path(dest_dir, file_name);
        if fs::rename(&record.path, &target).is_err() {
            fs::copy(&record.path, &target)?;
            fs::remove_file(&record.path)?;
        }
        if let Some(fid) = dest_folder_id {
            db.update_photo_path(*photo_id, &target, Some(fid))?;
        } else {
            db.delete_photos_by_ids(&[*photo_id])?;
        }
        count += 1;
    }
    Ok(count)
}

pub fn save_viewer_transform_sync(
    db: &LibraryDb,
    cache_dir: &Path,
    photo_id: i64,
    rotate_quarter_turns: i32,
    flip_h: bool,
    flip_v: bool,
) -> AppResult<PhotoItem> {
    let record = db.get_photo_path_record(photo_id)?;
    let decoded = crate::library::thumbnail::decode_image_flex(&record.path)?;
    let mut img = apply_exif_orientation(decoded, record.orientation);

    let turns = rotate_quarter_turns.rem_euclid(4);
    img = match turns {
        1 => img.rotate90(),
        2 => img.rotate180(),
        3 => img.rotate270(),
        _ => img,
    };
    if flip_h {
        img = img.fliph();
    }
    if flip_v {
        img = img.flipv();
    }

    let ext = record
        .path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    let fmt = match ext.as_str() {
        "png" => ImageFormat::Png,
        "webp" => ImageFormat::WebP,
        "bmp" => ImageFormat::Bmp,
        "tif" | "tiff" => ImageFormat::Tiff,
        _ => ImageFormat::Jpeg,
    };

    // [OPTIMASI-#1] Gunakan temp file unik PID+seq sebelum atomic rename.
    let tmp = make_unique_temp_path(&record.path, &ext);
    img.save_with_format(&tmp, fmt)?;
    fs::rename(&tmp, &record.path)?;

    let meta = extract_metadata(&record.path)?;
    let folder = db
        .find_folder_for_path(&record.path)?
        .ok_or_else(|| AppError::NotFound("Parent folder not indexed".to_string()))?;
    let thumb = get_or_create_thumbnail(
        &record.path,
        meta.orientation,
        cache_dir,
        DEFAULT_THUMB_MAX_EDGE,
    )?;
    let id = db.upsert_photo(folder.id, &record.path, &meta, Some(&thumb))?;
    db.get_photo_item(id)
}

pub fn export_photo_copy_sync(db: &LibraryDb, photo_id: i64, dest_path: &Path) -> AppResult<()> {
    validate_writable_image_path(dest_path)?;
    let record = db.get_photo_path_record(photo_id)?;
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::copy(&record.path, dest_path)?;
    Ok(())
}

pub fn open_external_path_sync(
    db: &LibraryDb,
    cache_dir: &Path,
    file_path: &Path,
) -> AppResult<PhotoItem> {
    let canonical = canonicalize_clean(file_path);
    if !canonical.is_file() || !is_supported_media(&canonical) {
        return Err(AppError::InvalidPath(format!(
            "Unsupported or missing image file: {}",
            canonical.display()
        )));
    }
    let parent = canonical
        .parent()
        .ok_or_else(|| AppError::InvalidPath("Image has no parent folder".to_string()))?;
    // Opening an external photo registers ONLY its direct parent folder (non-recursive)
    // so nested subfolders inside e.g. Documents/A are never scanned automatically.
    let folder = db.add_folder_with_mode(parent, false, "external")?;
    let meta = extract_metadata(&canonical)?;
    let thumb = get_or_create_thumbnail(
        &canonical,
        meta.orientation,
        cache_dir,
        DEFAULT_THUMB_MAX_EDGE,
    )?;
    let id = db.upsert_photo(folder.id, &canonical, &meta, Some(&thumb))?;
    db.get_photo_item(id)
}

pub fn set_wallpaper_sync(db: &LibraryDb, photo_id: i64) -> AppResult<()> {
    let record = db.get_photo_path_record(photo_id)?;
    if !record.path.is_file() {
        return Err(AppError::NotFound(format!(
            "Image missing: {}",
            record.path.display()
        )));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "user32")]
        extern "system" {
            fn SystemParametersInfoW(
                ui_action: u32,
                ui_param: u32,
                pv_param: *const u16,
                f_win_ini: u32,
            ) -> i32;
        }
        const SPI_SETDESKWALLPAPER: u32 = 0x0014;
        const SPIF_UPDATEINIFILE: u32 = 0x01;
        const SPIF_SENDCHANGE: u32 = 0x02;

        let clean_wallpaper_path = normalize_windows_path(&record.path);
        let wide: Vec<u16> = clean_wallpaper_path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        // SAFETY: wide is a valid null-terminated UTF-16 string pointer for the duration of this call.
        let ok = unsafe {
            SystemParametersInfoW(
                SPI_SETDESKWALLPAPER,
                0,
                wide.as_ptr(),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            )
        };
        if ok == 0 {
            return Err(AppError::Internal(
                "Failed to set desktop wallpaper".to_string(),
            ));
        }
    }

    Ok(())
}

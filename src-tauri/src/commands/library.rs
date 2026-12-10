use std::path::PathBuf;
use std::sync::atomic::Ordering;

use tauri::{AppHandle, Emitter, State};

use crate::error::{AppError, AppResult};
use crate::library::db::{
    AlbumItem, LibraryDb, LibraryFolder, PhotoDetail, PhotoItem, PhotoQuery, PhotoQueryResult,
    VideoBookmark, VideoPlaybackState,
};
use crate::library::file_assoc::{
    get_file_association_status as get_file_assoc_status_sync,
    register_current_exe_file_associations, FileAssociationStatus,
};
use crate::library::file_ops::{
    batch_rename_photos_sync, copy_photos_to_dir_sync, delete_photos_to_trash_sync,
    export_photo_copy_sync, move_photos_to_dir_sync, open_external_path_sync, rename_photo_sync,
    save_viewer_transform_sync, set_wallpaper_sync, validate_safe_path,
};
use crate::library::indexer::{
    discover_pc_photo_roots, is_supported_media, scan_folder_sync, scan_roots_for_photos_sync,
    ScanSummary,
};
use crate::library::path_util::{canonicalize_clean, normalize_windows_path};
use crate::library::subtitle::{
    extract_video_chapters_cached, extract_video_subtitles_cached, load_external_subtitle_track,
    SubtitleTrack, VideoChapter,
};
use crate::library::thumbnail::{
    apply_exif_orientation, clear_cache_dir, decode_image_flex, get_cache_stats, CacheInfo,
};
use crate::state::AppState;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

#[tauri::command]
pub async fn add_library_folder(
    path: String,
    state: State<'_, AppState>,
) -> AppResult<LibraryFolder> {
    let db = state.db.clone();
    let folder_path = PathBuf::from(path);
    let folder = tokio::task::spawn_blocking(move || db.add_folder(&folder_path))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))??;

    if let Ok(mut guard) = state.watcher.lock() {
        if let Some(ref mut watcher) = *guard {
            let _ = watcher.watch(std::path::Path::new(&folder.path));
        }
    }

    Ok(folder)
}

#[tauri::command]
pub async fn remove_library_folder(folder_id: i64, state: State<'_, AppState>) -> AppResult<()> {
    let db = state.db.clone();
    let folders = db.list_folders()?;
    if let Some(target) = folders.into_iter().find(|f| f.id == folder_id) {
        if let Ok(mut guard) = state.watcher.lock() {
            if let Some(ref mut watcher) = *guard {
                let _ = watcher.unwatch(std::path::Path::new(&target.path));
            }
        }
    }

    tokio::task::spawn_blocking(move || db.remove_folder(folder_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn list_library_folders(state: State<'_, AppState>) -> AppResult<Vec<LibraryFolder>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_folders())
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn scan_library(
    folder_id: Option<i64>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<ScanSummary> {
    let db = state.db.clone();
    let cache_dir = state.cache_dir.clone();

    tokio::task::spawn_blocking(move || {
        let folders = db.list_folders()?;
        let targets: Vec<LibraryFolder> = match folder_id {
            Some(id) => folders.into_iter().filter(|f| f.id == id).collect(),
            None => folders,
        };

        let mut total_summary = ScanSummary {
            indexed: 0,
            removed: 0,
            thumbnails_generated: 0,
        };

        for folder in &targets {
            let summary = scan_folder_sync(&db, folder, &cache_dir, |progress| {
                let _ = app.emit("vistra://index-progress", progress);
            })?;
            total_summary.indexed += summary.indexed;
            total_summary.removed += summary.removed;
            total_summary.thumbnails_generated += summary.thumbnails_generated;
        }

        Ok(total_summary)
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn query_library_photos(
    query: PhotoQuery,
    state: State<'_, AppState>,
) -> AppResult<PhotoQueryResult> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.query_photos(&query))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn get_photo_detail(photo_id: i64, state: State<'_, AppState>) -> AppResult<PhotoDetail> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.get_photo_detail(photo_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn toggle_favorite(
    photo_id: i64,
    favorite: bool,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.set_favorite(photo_id, favorite))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn set_photo_rating(
    photo_id: i64,
    rating: i64,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.set_rating(photo_id, rating))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn set_photo_tags(
    photo_id: i64,
    tags: Vec<String>,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.set_tags(photo_id, &tags))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn list_albums(state: State<'_, AppState>) -> AppResult<Vec<AlbumItem>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_albums())
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn create_album(name: String, state: State<'_, AppState>) -> AppResult<AlbumItem> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.create_album(&name))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn rename_album(
    album_id: i64,
    name: String,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.rename_album(album_id, &name))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn delete_album(album_id: i64, state: State<'_, AppState>) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_album(album_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn add_to_album(
    album_id: i64,
    photo_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.add_photos_to_album(album_id, &photo_ids))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn remove_from_album(
    album_id: i64,
    photo_ids: Vec<i64>,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.remove_photos_from_album(album_id, &photo_ids))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn get_cache_info(state: State<'_, AppState>) -> AppResult<CacheInfo> {
    let cache_dir = state.cache_dir.clone();
    tokio::task::spawn_blocking(move || get_cache_stats(&cache_dir))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn clear_cache(state: State<'_, AppState>) -> AppResult<()> {
    let cache_dir = state.cache_dir.clone();
    let db = state.db.clone();
    if let Ok(mut neg) = state.unavailable_video_thumbs.lock() {
        neg.clear();
    }
    tokio::task::spawn_blocking(move || {
        clear_cache_dir(&cache_dir)?;
        db.clear_all_thumb_paths()?;
        Ok(())
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn set_album_cover(
    album_id: i64,
    photo_id: Option<i64>,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.set_album_cover(album_id, photo_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn delete_photos(photo_ids: Vec<i64>, state: State<'_, AppState>) -> AppResult<usize> {
    if let Ok(mut g) = state.image_path_cache.write() {
        for id in &photo_ids {
            g.remove(id);
        }
    }
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || delete_photos_to_trash_sync(&db, &photo_ids))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn rename_photo(
    photo_id: i64,
    new_name: String,
    state: State<'_, AppState>,
) -> AppResult<String> {
    if let Ok(mut g) = state.image_path_cache.write() {
        g.remove(&photo_id);
    }
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        rename_photo_sync(&db, photo_id, &new_name).map(|p| p.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn batch_rename_photos(
    photo_ids: Vec<i64>,
    prefix: String,
    state: State<'_, AppState>,
) -> AppResult<usize> {
    if let Ok(mut g) = state.image_path_cache.write() {
        for id in &photo_ids {
            g.remove(id);
        }
    }
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || batch_rename_photos_sync(&db, &photo_ids, &prefix))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn copy_photos_to_dir(
    photo_ids: Vec<i64>,
    dest_dir: String,
    state: State<'_, AppState>,
) -> AppResult<usize> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        copy_photos_to_dir_sync(&db, &photo_ids, std::path::Path::new(&dest_dir))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn move_photos_to_dir(
    photo_ids: Vec<i64>,
    dest_dir: String,
    state: State<'_, AppState>,
) -> AppResult<usize> {
    if let Ok(mut g) = state.image_path_cache.write() {
        for id in &photo_ids {
            g.remove(id);
        }
    }
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        let dest = PathBuf::from(dest_dir);
        let dest_folder_id = db.find_folder_for_path(&dest)?.map(|f| f.id);
        move_photos_to_dir_sync(&db, &photo_ids, &dest, dest_folder_id)
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

pub fn save_video_frame_sync(path: PathBuf, png_bytes: &[u8]) -> AppResult<String> {
    validate_safe_path(&path)?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if ext != "png" {
        return Err(AppError::InvalidPath(
            "Video frame export only permits .png files".to_string(),
        ));
    }
    if png_bytes.len() < 8 || &png_bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err(AppError::InvalidPath(
            "Invalid PNG payload for video frame export".to_string(),
        ));
    }
    if png_bytes.len() > 32 * 1024 * 1024 {
        return Err(AppError::InvalidPath(
            "Video frame payload exceeds 32 MiB limit".to_string(),
        ));
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&path, png_bytes)?;
    Ok(normalize_windows_path(&path).to_string_lossy().to_string())
}

pub fn resolve_verified_explorer_target(
    db: &LibraryDb,
    photo_id: Option<i64>,
    folder_id: Option<i64>,
    path: Option<&str>,
) -> AppResult<PathBuf> {
    if let Some(id) = photo_id {
        let rec = db.get_photo_path_record(id)?;
        let clean = normalize_windows_path(&PathBuf::from(&rec.path));
        validate_safe_path(&clean)?;
        if !clean.exists() {
            return Err(AppError::NotFound(format!(
                "Path does not exist: {}",
                clean.display()
            )));
        }
        return Ok(clean);
    }
    if let Some(fid) = folder_id {
        let folders = db.list_folders()?;
        let folder = folders
            .into_iter()
            .find(|f| f.id == fid)
            .ok_or_else(|| AppError::NotFound(format!("Library folder not found: {fid}")))?;
        let clean = normalize_windows_path(&PathBuf::from(&folder.path));
        validate_safe_path(&clean)?;
        if !clean.exists() {
            return Err(AppError::NotFound(format!(
                "Folder does not exist: {}",
                clean.display()
            )));
        }
        return Ok(clean);
    }
    if let Some(raw_path) = path {
        let input = PathBuf::from(raw_path);
        validate_safe_path(&input)?;
        let clean = canonicalize_clean(&input);
        if !clean.exists() {
            return Err(AppError::NotFound(format!(
                "Path does not exist: {}",
                clean.display()
            )));
        }
        let folders = db.list_folders()?;
        let in_registered = folders.iter().any(|f| {
            let fp = canonicalize_clean(&PathBuf::from(&f.path));
            clean == fp || clean.starts_with(&fp)
        });
        if !in_registered {
            return Err(AppError::InvalidPath(
                "Path is outside registered Vistra folders".to_string(),
            ));
        }
        return Ok(clean);
    }
    Err(AppError::InvalidPath(
        "Missing verified explorer target identifier".to_string(),
    ))
}

pub fn resolve_verified_external_media(db: &LibraryDb, photo_id: i64) -> AppResult<PathBuf> {
    let rec = db.get_photo_path_record(photo_id)?;
    let clean = normalize_windows_path(&PathBuf::from(&rec.path));
    validate_safe_path(&clean)?;
    if !is_supported_media(&clean) {
        return Err(AppError::InvalidPath(format!(
            "Unsupported media file for external player: {}",
            clean.display()
        )));
    }
    if !clean.exists() {
        return Err(AppError::NotFound(format!(
            "Media does not exist: {}",
            clean.display()
        )));
    }
    Ok(clean)
}

#[tauri::command]
pub async fn save_video_frame(path: String, bytes: Vec<u8>) -> AppResult<String> {
    let target = PathBuf::from(&path);
    tokio::task::spawn_blocking(move || save_video_frame_sync(target, &bytes))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn open_in_explorer(
    photo_id: Option<i64>,
    folder_id: Option<i64>,
    path: Option<String>,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    let target = tokio::task::spawn_blocking(move || {
        resolve_verified_explorer_target(&db, photo_id, folder_id, path.as_deref())
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))??;
    #[cfg(target_os = "windows")]
    {
        if target.is_file() {
            std::process::Command::new("explorer")
                .arg("/select,")
                .arg(&target)
                .spawn()?;
        } else {
            std::process::Command::new("explorer")
                .arg(&target)
                .spawn()?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn open_external_player(
    photo_id: i64,
    state: State<'_, AppState>,
    app: AppHandle,
) -> AppResult<()> {
    let db = state.db.clone();
    let target =
        tokio::task::spawn_blocking(move || resolve_verified_external_media(&db, photo_id))
            .await
            .map_err(|e| AppError::Internal(format!("Task join error: {e}")))??;
    app.opener()
        .open_path(target.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| AppError::Internal(format!("Failed to open external player: {e}")))?;
    Ok(())
}

#[tauri::command]
pub async fn get_video_subtitles(
    photo_id: i64,
    state: State<'_, AppState>,
) -> AppResult<Vec<SubtitleTrack>> {
    let db = state.db.clone();
    let cache_dir = state.cache_dir.clone();
    tokio::task::spawn_blocking(move || {
        let record = db.get_photo_path_record(photo_id)?;
        extract_video_subtitles_cached(&record.path, &cache_dir)
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn get_video_chapters(
    photo_id: i64,
    state: State<'_, AppState>,
) -> AppResult<Vec<VideoChapter>> {
    let db = state.db.clone();
    let cache_dir = state.cache_dir.clone();
    tokio::task::spawn_blocking(move || {
        let record = db.get_photo_path_record(photo_id)?;
        extract_video_chapters_cached(&record.path, &cache_dir)
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn load_subtitle_file(path: String) -> AppResult<SubtitleTrack> {
    let target = PathBuf::from(&path);
    validate_safe_path(&target)?;
    if !target.exists() || !target.is_file() {
        return Err(AppError::NotFound(format!(
            "Subtitle file does not exist: {path}"
        )));
    }
    tokio::task::spawn_blocking(move || load_external_subtitle_track(&target))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn get_file_association_status() -> AppResult<FileAssociationStatus> {
    tokio::task::spawn_blocking(get_file_assoc_status_sync)
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn register_file_associations() -> AppResult<FileAssociationStatus> {
    tokio::task::spawn_blocking(register_current_exe_file_associations)
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn open_windows_default_apps(app: AppHandle) -> AppResult<FileAssociationStatus> {
    let status = tokio::task::spawn_blocking(register_current_exe_file_associations)
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))??;

    #[cfg(target_os = "windows")]
    {
        if app
            .opener()
            .open_url("ms-settings:defaultapps?registeredAppUser=Vistra", None::<&str>)
            .is_err()
        {
            let _ = app
                .opener()
                .open_url("ms-settings:defaultapps", None::<&str>);
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }

    Ok(status)
}

#[tauri::command]
pub async fn save_viewer_transform(
    photo_id: i64,
    rotate_quarter_turns: i32,
    flip_h: bool,
    flip_v: bool,
    state: State<'_, AppState>,
) -> AppResult<PhotoItem> {
    let db = state.db.clone();
    let cache_dir = state.cache_dir.clone();
    tokio::task::spawn_blocking(move || {
        save_viewer_transform_sync(
            &db,
            &cache_dir,
            photo_id,
            rotate_quarter_turns,
            flip_h,
            flip_v,
        )
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn export_photo_copy(
    photo_id: i64,
    dest_path: String,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || {
        export_photo_copy_sync(&db, photo_id, std::path::Path::new(&dest_path))
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn open_external_path(
    path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<PhotoItem> {
    let target = PathBuf::from(&path);
    validate_safe_path(&target)?;
    let db = state.db.clone();
    let cache_dir = state.cache_dir.clone();
    let item = tokio::task::spawn_blocking({
        let db_open = db.clone();
        let cache_open = cache_dir.clone();
        let target_open = target.clone();
        move || open_external_path_sync(&db_open, &cache_open, &target_open)
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))??;

    // Ensure watcher watches this parent folder strictly in its configured mode (non-recursive for external open).
    if let Ok(Some(folder)) = db.find_folder_for_path(std::path::Path::new(&item.path)) {
        if let Ok(mut guard) = state.watcher.lock() {
            if let Some(ref mut watcher) = *guard {
                let _ =
                    watcher.watch_with_mode(std::path::Path::new(&folder.path), folder.recursive);
            }
        }
    }

    // Automatically index top-level sibling photos inside the opened photo's direct parent folder
    let opened_path = item.path.clone();
    tauri::async_runtime::spawn(async move {
        let _ = tokio::task::spawn_blocking(move || {
            if let Ok(Some(folder)) = db.find_folder_for_path(std::path::Path::new(&opened_path)) {
                let _ = scan_folder_sync(&db, &folder, &cache_dir, |_| {});
                let _ = app.emit(
                    "vistra://library-changed",
                    crate::library::watcher::LibraryChangedEvent {
                        kind: crate::library::watcher::LibraryChangedKind::Created,
                        paths: vec![opened_path],
                    },
                );
            }
        })
        .await;
    });

    Ok(item)
}

#[tauri::command]
pub async fn set_desktop_wallpaper(photo_id: i64, state: State<'_, AppState>) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || set_wallpaper_sync(&db, photo_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn copy_image_to_clipboard(
    photo_id: i64,
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    let (rgba, width, height) =
        tokio::task::spawn_blocking(move || -> AppResult<(Vec<u8>, u32, u32)> {
            let record = db.get_photo_path_record(photo_id)?;
            let decoded = decode_image_flex(&record.path)?;
            let oriented = apply_exif_orientation(decoded, record.orientation);
            let rgba = oriented.to_rgba8();
            let (w, h) = rgba.dimensions();
            Ok((rgba.into_raw(), w, h))
        })
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))??;

    let img = tauri::image::Image::new_owned(rgba, width, height);
    app.clipboard()
        .write_image(&img)
        .map_err(|e| AppError::Internal(format!("Clipboard write failed: {e}")))?;
    Ok(())
}

#[tauri::command]
pub async fn copy_rgba_to_clipboard(
    width: u32,
    height: u32,
    rgba: Vec<u8>,
    app: AppHandle,
) -> AppResult<()> {
    if width == 0 || height == 0 || width > 16_384 || height > 16_384 {
        return Err(AppError::InvalidPath(
            "Invalid image dimensions for clipboard".to_string(),
        ));
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|px| px.checked_mul(4))
        .ok_or_else(|| AppError::Internal("Clipboard dimension overflow".to_string()))?;
    if rgba.len() != expected {
        return Err(AppError::InvalidPath(
            "RGBA byte buffer length mismatch".to_string(),
        ));
    }
    let img = tauri::image::Image::new_owned(rgba, width, height);
    app.clipboard()
        .write_image(&img)
        .map_err(|e| AppError::Internal(format!("Clipboard write failed: {e}")))?;
    Ok(())
}

#[tauri::command]
pub async fn scan_all_pc_photos(
    app: AppHandle,
    state: State<'_, AppState>,
) -> AppResult<ScanSummary> {
    let db = state.db.clone();
    let cache_dir = state.cache_dir.clone();
    let cancel = state.pc_scan_cancel.clone();
    cancel.store(false, Ordering::Relaxed);

    tokio::task::spawn_blocking(move || {
        let roots = discover_pc_photo_roots();
        scan_roots_for_photos_sync(&db, &cache_dir, &roots, &cancel, |progress| {
            let _ = app.emit("vistra://pc-scan-progress", progress);
        })
    })
    .await
    .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn cancel_pc_scan(state: State<'_, AppState>) -> AppResult<()> {
    state.pc_scan_cancel.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub async fn set_video_duration_ms(
    photo_id: i64,
    duration_ms: i64,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.update_video_duration_ms(photo_id, duration_ms))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn get_video_playback_state(
    photo_id: i64,
    state: State<'_, AppState>,
) -> AppResult<Option<VideoPlaybackState>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.get_video_playback_state(photo_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn save_video_playback_state(
    playback_state: VideoPlaybackState,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.save_video_playback_state(&playback_state))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn list_video_bookmarks(
    photo_id: i64,
    state: State<'_, AppState>,
) -> AppResult<Vec<VideoBookmark>> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.list_video_bookmarks(photo_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn add_video_bookmark(
    photo_id: i64,
    time_sec: f64,
    label: String,
    state: State<'_, AppState>,
) -> AppResult<VideoBookmark> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.add_video_bookmark(photo_id, time_sec, &label))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn rename_video_bookmark(
    bookmark_id: i64,
    label: String,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.rename_video_bookmark(bookmark_id, &label))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

#[tauri::command]
pub async fn delete_video_bookmark(
    bookmark_id: i64,
    state: State<'_, AppState>,
) -> AppResult<()> {
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.delete_video_bookmark(bookmark_id))
        .await
        .map_err(|e| AppError::Internal(format!("Task join error: {e}")))?
}

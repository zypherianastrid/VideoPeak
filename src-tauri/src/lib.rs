pub mod commands;
pub mod error;
pub mod imaging;
pub mod library;
pub mod logging;
pub mod metadata;
pub mod protocol;
pub mod state;
pub mod theme;

use std::path::Path;

use library::db::LibraryDb;
use library::path_util::canonicalize_clean;
use library::watcher::{LibraryChangedKind, LibraryWatcher};
use state::AppState;
use tauri::{Emitter, Manager};

pub fn allowed_cors_origin(origin: Option<&str>) -> Option<&'static str> {
    match origin?.trim() {
        "http://tauri.localhost" => Some("http://tauri.localhost"),
        "https://tauri.localhost" => Some("https://tauri.localhost"),
        "http://vistra.localhost" => Some("http://vistra.localhost"),
        "https://vistra.localhost" => Some("https://vistra.localhost"),
        #[cfg(debug_assertions)]
        "http://127.0.0.1:1420" => Some("http://127.0.0.1:1420"),
        #[cfg(debug_assertions)]
        "http://localhost:1420" => Some("http://localhost:1420"),
        _ => None,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_args: Vec<String> = std::env::args().skip(1).collect();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["pip"])
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        .difference(tauri_plugin_window_state::StateFlags::VISIBLE),
                )
                .build(),
        )
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if window.label() == "main" {
                    if let Some(pip) = window.app_handle().get_webview_window("pip") {
                        let _ = pip.close();
                    }
                } else if window.label() == "pip" {
                    let _ = window.app_handle().emit_to("main", "vistra://pip-destroyed", ());
                }
            }
        });

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        let extra_args: Vec<String> = argv.into_iter().skip(1).collect();
        if !extra_args.is_empty() {
            let _ = app.emit("vistra://open-args", extra_args);
        }
    }));

    builder
        .register_asynchronous_uri_scheme_protocol("vistra", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            let method = request.method().as_str().to_string();
            let uri_path = request.uri().path().to_string();
            let range_header = request
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            let cors_origin = allowed_cors_origin(
                request.headers().get("origin").and_then(|v| v.to_str().ok()),
            );

            tauri::async_runtime::spawn(async move {
                if method.eq_ignore_ascii_case("OPTIONS") {
                    let mut builder = tauri::http::Response::builder()
                        .status(204)
                        .header("Access-Control-Allow-Methods", "GET, OPTIONS")
                        .header("Access-Control-Allow-Headers", "Range, Content-Type")
                        .header("Vary", "Origin");
                    if let Some(origin) = cors_origin {
                        builder = builder.header("Access-Control-Allow-Origin", origin);
                    }
                    if let Ok(resp) = builder.body(Vec::new()) {
                        responder.respond(resp);
                    }
                    return;
                }

                let state = app_handle.state::<AppState>();
                let db = state.db.clone();
                let cache_dir = state.cache_dir.clone();
                let path_cache = state.image_path_cache.clone();
                let unavailable_thumbs = state.unavailable_video_thumbs.clone();
                let is_thumb = uri_path.trim_start_matches('/').starts_with("thumb/");
                // Bound concurrent cold thumbnail generation so scrolling thousands of photos stays lightweight.
                let _permit = if is_thumb {
                    state.thumb_semaphore.acquire().await.ok()
                } else {
                    None
                };

                let result = tokio::task::spawn_blocking(move || {
                    protocol::resolve_protocol_response_cached(
                        &db,
                        &cache_dir,
                        &uri_path,
                        range_header.as_deref(),
                        Some(&path_cache),
                        Some(&unavailable_thumbs),
                    )
                })
                .await;

                match result {
                    Ok(Ok(payload)) => {
                        let mut builder = tauri::http::Response::builder()
                            .status(payload.status)
                            .header("Content-Type", payload.mime_type)
                            .header("Accept-Ranges", "bytes")
                            .header("Content-Length", payload.bytes.len().to_string())
                            .header("Cache-Control", "public, max-age=31536000")
                            .header("Access-Control-Allow-Methods", "GET, OPTIONS")
                            .header("Access-Control-Allow-Headers", "Range, Content-Type")
                            .header("Vary", "Origin");
                        if let Some(origin) = cors_origin {
                            builder = builder.header("Access-Control-Allow-Origin", origin);
                        }
                        if let Some(ref cr) = payload.content_range {
                            builder = builder.header("Content-Range", cr.as_str());
                        }
                        if let Ok(resp) = builder.body(payload.bytes) {
                            responder.respond(resp);
                        }
                    }
                    _ => {
                        let mut builder = tauri::http::Response::builder()
                            .status(404)
                            .header("Content-Type", "text/plain")
                            .header("Vary", "Origin");
                        if let Some(origin) = cors_origin {
                            builder = builder.header("Access-Control-Allow-Origin", origin);
                        }
                        if let Ok(resp) = builder.body(b"Not found".to_vec()) {
                            responder.respond(resp);
                        }
                    }
                }
            });
        })
        .setup(|app| {
            let data_dir = if commands::is_e2e_active() {
                std::env::var("APP_E2E_DATA_DIR")
                    .map(std::path::PathBuf::from)
                    .unwrap_or_else(|_| std::env::temp_dir().join("vistra-e2e-data"))
            } else {
                app.path()
                    .app_local_data_dir()
                    .unwrap_or_else(|_| std::env::temp_dir().join("vistra"))
            };
            let db_path = data_dir.join("vistra.db");
            let legacy_mediapeak_db = data_dir.join("mediapeak.db");
            let legacy_photopeak_db = data_dir.join("photopeak.db");
            if !db_path.exists() {
                if legacy_mediapeak_db.exists() {
                    let _ = std::fs::copy(&legacy_mediapeak_db, &db_path);
                } else if legacy_photopeak_db.exists() {
                    let _ = std::fs::copy(&legacy_photopeak_db, &db_path);
                }
            }
            let cache_dir = data_dir.join("cache");
            logging::init_logging(&data_dir.join("logs"));
            logging::log_info("Vistra backend starting");

            let db = LibraryDb::open(&db_path)?;
            let app_state = AppState::new(initial_args, db.clone(), cache_dir.clone());

            // Register existing library folders in background so startup window & WebView never block
            let watcher_for_bg = app_state.watcher.clone();
            let db_for_watch_bg = db.clone();
            let app_for_watch_bg = app.handle().clone();
            let db_prune = db.clone();
            let app_prune = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let _ = tokio::task::spawn_blocking(move || {
                    let db_inner_cb = db_for_watch_bg.clone();
                    let handle = app_for_watch_bg.clone();
                    if let Ok(mut watcher) = LibraryWatcher::new(move |evt| {
                        let db_inner = db_inner_cb.clone();
                        let handle_emit = handle.clone();
                        tauri::async_runtime::spawn(async move {
                            let evt_clone = evt.clone();
                            let changed = tokio::task::spawn_blocking(move || {
                                let mut any_changed = false;
                                for p in &evt_clone.paths {
                                    let path = Path::new(p);
                                    if evt_clone.kind == LibraryChangedKind::Removed
                                        || !path.exists()
                                    {
                                        let mut removed =
                                            db_inner.remove_photo_by_path(path).unwrap_or(0);
                                        if removed == 0 {
                                            removed =
                                                db_inner.remove_photos_in_dir(path).unwrap_or(0);
                                        }
                                        if removed > 0 {
                                            any_changed = true;
                                        }
                                    } else {
                                        let canonical = canonicalize_clean(path);
                                        if let Ok(Some(folder)) =
                                            db_inner.find_folder_for_path(&canonical)
                                        {
                                            if let Ok(meta) = metadata::extract_metadata(&canonical)
                                            {
                                                if db_inner
                                                    .upsert_photo(
                                                        folder.id,
                                                        &canonical,
                                                        &meta,
                                                        None,
                                                    )
                                                    .is_ok()
                                                {
                                                    any_changed = true;
                                                }
                                            }
                                        }
                                    }
                                }
                                any_changed
                            })
                            .await
                            .unwrap_or(false);
                            if changed {
                                let _ = handle_emit.emit("vistra://library-changed", evt);
                            }
                        });
                    }) {
                        if let Ok(folders) = db_for_watch_bg.list_folders() {
                            for f in folders {
                                let _ = watcher.watch_with_mode(Path::new(&f.path), f.recursive);
                            }
                        }
                        if let Ok(mut guard) = watcher_for_bg.lock() {
                            *guard = Some(watcher);
                        }
                    }
                })
                .await;

                // Delay startup stale-file pruning so initial gallery render & first scroll never contend with disk stat I/O
                tokio::time::sleep(std::time::Duration::from_millis(3500)).await;
                let removed = tokio::task::spawn_blocking(move || db_prune.prune_missing_photos())
                    .await
                    .ok()
                    .and_then(|r| r.ok())
                    .unwrap_or(0);
                if removed > 0 {
                    let _ = app_prune.emit(
                        "vistra://library-changed",
                        library::watcher::LibraryChangedEvent {
                            kind: LibraryChangedKind::Removed,
                            paths: Vec::new(),
                        },
                    );
                }
            });

            app.manage(app_state);
            theme::spawn_windows_accent_watcher(app.handle().clone());

            // Auto-register Vistra file associations (33 image/video formats) in HKCU on startup
            if !commands::is_e2e_active() {
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1800)).await;
                    if let Err(err) = tokio::task::spawn_blocking(
                        library::file_assoc::register_current_exe_file_associations,
                    )
                    .await
                    {
                        logging::log_warn(&format!("Startup file_assoc join failed: {err}"));
                    }
                });
            }

            // Safety fallback: reveal window if WebView mount ever takes longer than expected
            let safety_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(1800)).await;
                if let Some(win) = safety_app.get_webview_window("main") {
                    if !win.is_visible().unwrap_or(true) {
                        if let Err(err) = win.show() {
                            logging::log_warn(&format!("Safety reveal show failed: {err}"));
                        }
                        if let Err(err) = win.set_focus() {
                            logging::log_warn(&format!("Safety reveal focus failed: {err}"));
                        }
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_launch_args,
            commands::get_windows_accent_color,
            commands::set_window_mica,
            commands::get_e2e_config,
            commands::reveal_main_window,
            commands::open_pip_window,
            commands::close_pip_window,
            commands::library::add_library_folder,
            commands::library::remove_library_folder,
            commands::library::list_library_folders,
            commands::library::scan_library,
            commands::library::query_library_photos,
            commands::library::get_photo_detail,
            commands::library::toggle_favorite,
            commands::library::set_photo_rating,
            commands::library::set_photo_tags,
            commands::library::list_albums,
            commands::library::create_album,
            commands::library::rename_album,
            commands::library::delete_album,
            commands::library::add_to_album,
            commands::library::remove_from_album,
            commands::library::get_cache_info,
            commands::library::clear_cache,
            commands::library::set_album_cover,
            commands::library::delete_photos,
            commands::library::rename_photo,
            commands::library::batch_rename_photos,
            commands::library::copy_photos_to_dir,
            commands::library::move_photos_to_dir,
            commands::library::open_in_explorer,
            commands::library::open_external_player,
            commands::library::save_video_frame,
            commands::library::get_video_subtitles,
            commands::library::get_video_chapters,
            commands::library::load_subtitle_file,
            commands::library::get_file_association_status,
            commands::library::register_file_associations,
            commands::library::open_windows_default_apps,
            commands::library::save_viewer_transform,
            commands::library::export_photo_copy,
            commands::library::open_external_path,
            commands::library::set_desktop_wallpaper,
            commands::library::copy_image_to_clipboard,
            commands::library::copy_rgba_to_clipboard,
            commands::library::scan_all_pc_photos,
            commands::library::cancel_pc_scan,
            commands::library::set_video_duration_ms,
            commands::library::get_video_playback_state,
            commands::library::save_video_playback_state,
            commands::library::list_video_bookmarks,
            commands::library::add_video_bookmark,
            commands::library::rename_video_bookmark,
            commands::library::delete_video_bookmark,
            commands::imaging::auto_enhance_photo,
            commands::imaging::auto_white_balance_photo,
            commands::imaging::render_edited_photo,
            commands::imaging::load_edit_sidecar,
            commands::imaging::save_edit_sidecar,
            commands::imaging::revert_photo_edits,
            commands::imaging::batch_export_edited,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Vistra tauri application");
}

#[cfg(test)]
mod tests {
    use super::error::AppError;
    use super::library::db::LibraryDb;
    use super::state::AppState;

    #[test]
    fn app_error_serializes_with_code_and_message() {
        let err = AppError::InvalidPath("missing.jpg".to_string());
        let json = serde_json::to_value(&err).expect("AppError should serialize");
        assert_eq!(json["code"], "INVALID_PATH");
        assert_eq!(json["message"], "Invalid path: missing.jpg");
    }

    #[tokio::test]
    async fn app_state_stores_initial_launch_args() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = LibraryDb::open(&dir.path().join("test.db")).expect("db");
        let state = AppState::new(vec!["photo.jpg".to_string()], db, dir.path().join("cache"));
        let args = state.launch_args.read().await;
        assert_eq!(args.as_slice(), &["photo.jpg".to_string()]);
    }

    #[test]
    fn e2e_mode_is_disabled_by_default_and_never_compiled_in_prod() {
        // When APP_E2E is not "1", is_e2e_active() must be false even in debug builds.
        if std::env::var("APP_E2E").as_deref() != Ok("1") {
            assert!(!super::commands::is_e2e_active());
        }
        // In release builds without the `e2e` feature, is_e2e_active() is statically false.
        #[cfg(not(any(debug_assertions, feature = "e2e")))]
        assert!(!super::commands::is_e2e_active());
    }

    #[test]
    fn cors_origin_allows_only_tauri_and_vistra_origins() {
        assert_eq!(
            super::allowed_cors_origin(Some("http://tauri.localhost")),
            Some("http://tauri.localhost")
        );
        assert_eq!(
            super::allowed_cors_origin(Some("https://tauri.localhost")),
            Some("https://tauri.localhost")
        );
        assert_eq!(
            super::allowed_cors_origin(Some("http://vistra.localhost")),
            Some("http://vistra.localhost")
        );
        assert_eq!(super::allowed_cors_origin(Some("https://evil.example")), None);
        assert_eq!(super::allowed_cors_origin(None), None);
    }
}

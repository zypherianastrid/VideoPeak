pub mod imaging;
pub mod library;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{error::{AppError, AppResult}, state::AppState};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub platform: String,
    pub arch: String,
}

/// Returns application metadata and runtime target information.
#[tauri::command]
pub async fn get_app_info() -> AppResult<AppInfo> {
    Ok(AppInfo {
        name: "Vistra".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    })
}

/// Returns CLI arguments passed at startup or via single-instance activation.
#[tauri::command]
pub async fn get_launch_args(state: State<'_, AppState>) -> AppResult<Vec<String>> {
    let args = state.launch_args.read().await;
    Ok(args.clone())
}

/// Reads the live Windows DWM accent color (tracks dynamic wallpaper colorization).
#[tauri::command]
pub async fn get_windows_accent_color() -> AppResult<Option<String>> {
    Ok(crate::theme::read_windows_accent_color())
}

/// Applies native Windows 11 DWM Mica backdrop and dark frame state to the main window.
#[tauri::command]
pub async fn set_window_mica(app: AppHandle, enabled: bool, dark: bool) -> AppResult<()> {
    if let Some(window) = app.get_webview_window("main") {
        crate::theme::apply_window_mica(&window, enabled, dark);
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct E2eConfig {
    pub enabled: bool,
    pub fixtures_dir: String,
    pub open_folder_path: String,
    pub save_file_path: String,
    pub batch_out_dir: String,
}

/// Returns true only when compiled in debug/e2e mode AND `APP_E2E=1` is set.
/// Production release builds compile this out completely so test hooks can never activate.
#[inline]
pub fn is_e2e_active() -> bool {
    #[cfg(any(debug_assertions, feature = "e2e"))]
    {
        std::env::var("APP_E2E").as_deref() == Ok("1")
    }
    #[cfg(not(any(debug_assertions, feature = "e2e")))]
    {
        false
    }
}

/// Returns E2E harness configuration for `APP_E2E=1` mode (always disabled in production builds).
#[tauri::command]
pub async fn get_e2e_config() -> AppResult<E2eConfig> {
    if !is_e2e_active() {
        return Ok(E2eConfig {
            enabled: false,
            fixtures_dir: String::new(),
            open_folder_path: String::new(),
            save_file_path: String::new(),
            batch_out_dir: String::new(),
        });
    }

    let cwd = std::env::current_dir().unwrap_or_else(|_| std::path::PathBuf::from("."));
    let root = if cwd.join("qa").exists() {
        cwd
    } else if cwd.parent().is_some_and(|p| p.join("qa").exists()) {
        cwd.parent().unwrap().to_path_buf()
    } else {
        cwd
    };
    let fixtures_dir = std::env::var("APP_E2E_FIXTURES_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| root.join("qa").join("fixtures"));
    let open_folder_path = std::env::var("APP_E2E_OPEN_FOLDER")
        .unwrap_or_else(|_| fixtures_dir.join("photos").to_string_lossy().to_string());
    let save_file_path = std::env::var("APP_E2E_SAVE_FILE")
        .unwrap_or_else(|_| fixtures_dir.join("out").join("saved.jpg").to_string_lossy().to_string());
    let batch_out_dir = std::env::var("APP_E2E_BATCH_OUT")
        .unwrap_or_else(|_| fixtures_dir.join("out").join("batch").to_string_lossy().to_string());

    Ok(E2eConfig {
        enabled: true,
        fixtures_dir: fixtures_dir.to_string_lossy().to_string(),
        open_folder_path,
        save_file_path,
        batch_out_dir,
    })
}

/// Reveals the main window once the frontend has painted its first complete UI frame.
#[tauri::command]
pub async fn reveal_main_window(app: AppHandle) -> AppResult<()> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
    }
    Ok(())
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipWindowOptions {
    pub photo_id: i64,
    pub file_name: String,
    pub current_time: f64,
    pub playback_rate: f64,
    pub playing: bool,
    pub muted: bool,
    pub loop_video: bool,
    pub sub_track_id: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipSyncPayload {
    pub photo_id: i64,
    pub current_time: f64,
    pub playing: bool,
    pub muted: bool,
    pub playback_rate: f64,
    pub restore_main: bool,
}

fn percent_encode_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let ch = *byte;
        if ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'_' | b'.' | b'~') {
            out.push(ch as char);
        } else {
            use std::fmt::Write;
            let _ = write!(&mut out, "%{ch:02X}");
        }
    }
    out
}

pub(crate) fn compute_pip_window_geometry(
    video_width: Option<u32>,
    video_height: Option<u32>,
    work_origin: (f64, f64),
    work_size: (f64, f64),
) -> ((f64, f64), (f64, f64)) {
    let ratio = match (video_width, video_height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => (w as f64 / h as f64).clamp(0.5, 2.5),
        _ => 16.0 / 9.0,
    };

    let target_width = 432.0_f64.min((work_size.0 - 48.0).max(280.0));
    let raw_height = (target_width / ratio).round();
    let height = raw_height.clamp(160.0, 340.0);
    let width = if (raw_height - height).abs() >= 1.0 {
        (height * ratio).round().clamp(240.0, 640.0)
    } else {
        target_width.round()
    };

    let margin = 24.0;
    let x = (work_origin.0 + work_size.0 - width - margin).max(work_origin.0 + 8.0);
    let y = (work_origin.1 + work_size.1 - height - margin).max(work_origin.1 + 8.0);
    ((x, y), (width, height))
}

fn build_pip_app_url(options: &PipWindowOptions) -> String {
    let safe_time = if options.current_time.is_finite() && options.current_time >= 0.0 {
        options.current_time
    } else {
        0.0
    };
    let safe_rate = if options.playback_rate.is_finite() && options.playback_rate > 0.0 {
        options.playback_rate
    } else {
        1.0
    };
    let sub_param = options
        .sub_track_id
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(percent_encode_component)
        .unwrap_or_default();

    format!(
        "index.html?mode=pip&photoId={}&fileName={}&currentTime={:.3}&rate={:.3}&playing={}&muted={}&loop={}&subTrackId={}",
        options.photo_id,
        percent_encode_component(&options.file_name),
        safe_time,
        safe_rate,
        options.playing,
        options.muted,
        options.loop_video,
        sub_param,
    )
}

/// Opens (or updates) Vistra's native always-on-top Picture-in-Picture mini-window
/// so taskbar icon and window identity belong to Vistra instead of msedgewebview2.
#[tauri::command]
pub async fn open_pip_window(app: AppHandle, options: PipWindowOptions) -> AppResult<()> {
    let title = format!("{} — Vistra", options.file_name);

    let (work_origin, work_size) = app
        .get_webview_window("main")
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
        .map(|monitor| {
            let scale = monitor.scale_factor().max(1.0);
            let wa = monitor.work_area();
            (
                (wa.position.x as f64 / scale, wa.position.y as f64 / scale),
                (wa.size.width as f64 / scale, wa.size.height as f64 / scale),
            )
        })
        .unwrap_or(((0.0, 0.0), (1280.0, 720.0)));

    let ((pos_x, pos_y), (win_w, win_h)) =
        compute_pip_window_geometry(options.width, options.height, work_origin, work_size);

    if let Some(existing) = app.get_webview_window("pip") {
        let _ = existing.set_title(&title);
        let _ = existing.set_always_on_top(true);
        let _ = existing.set_size(tauri::LogicalSize::new(win_w, win_h));
        let _ = existing.show();
        let _ = existing.set_focus();
        let _ = app.emit_to("pip", "vistra://pip-update", &options);
        return Ok(());
    }

    let pip_url = build_pip_app_url(&options);
    let mut builder =
        tauri::WebviewWindowBuilder::new(&app, "pip", tauri::WebviewUrl::App(pip_url.into()))
            .title(title)
            .always_on_top(true)
            .decorations(false)
            .shadow(false)
            .resizable(true)
            .skip_taskbar(false)
            .inner_size(win_w, win_h)
            .min_inner_size(240.0, 136.0)
            .position(pos_x, pos_y)
            .background_color(tauri::window::Color(9, 11, 16, 255))
            .visible(true)
            .focused(true);

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone()).map_err(|e| {
            AppError::Internal(format!("Failed to attach Vistra icon to PiP window: {e}"))
        })?;
    }

    builder.build().map_err(|e| {
        AppError::Internal(format!("Failed to create Picture-in-Picture window: {e}"))
    })?;

    Ok(())
}

/// Closes Vistra's Picture-in-Picture mini-window and optionally syncs playback back to main.
#[tauri::command]
pub async fn close_pip_window(app: AppHandle, sync: Option<PipSyncPayload>) -> AppResult<()> {
    let restore_main = sync.as_ref().is_some_and(|s| s.restore_main);
    if let Some(payload) = sync {
        let _ = app.emit_to("main", "vistra://pip-closed", payload);
    }
    if restore_main {
        if let Some(main_win) = app.get_webview_window("main") {
            let _ = main_win.unminimize();
            let _ = main_win.show();
            let _ = main_win.set_focus();
        }
    }
    if let Some(pip_win) = app.get_webview_window("pip") {
        let _ = pip_win.close();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pip_geometry_preserves_landscape_aspect_and_fits_bottom_right() {
        let ((x, y), (w, h)) =
            compute_pip_window_geometry(Some(1920), Some(1080), (0.0, 0.0), (1920.0, 1032.0));
        assert_eq!((w, h), (432.0, 243.0));
        assert_eq!(x, 1920.0 - 432.0 - 24.0);
        assert_eq!(y, 1032.0 - 243.0 - 24.0);
    }

    #[test]
    fn pip_url_encodes_filename_and_subtitle_id() {
        let url = build_pip_app_url(&PipWindowOptions {
            photo_id: 42,
            file_name: "clip 1 & 2.mkv".to_string(),
            current_time: 12.5,
            playback_rate: 1.25,
            playing: true,
            muted: false,
            loop_video: true,
            sub_track_id: Some("emb:0".to_string()),
            width: Some(1280),
            height: Some(720),
        });
        assert!(url.starts_with("index.html?mode=pip&photoId=42"));
        assert!(url.contains("fileName=clip%201%20%26%202.mkv"));
        assert!(url.contains("subTrackId=emb%3A0"));
    }
}

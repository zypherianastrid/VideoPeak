//! Live Windows accent color detection and change watcher (follows wallpaper-derived DWM accent).

use tauri::{AppHandle, Emitter};

#[cfg(any(target_os = "windows", test))]
pub fn format_abgr_accent_hex(abgr: u32) -> String {
    let r = abgr & 0xFF;
    let g = (abgr >> 8) & 0xFF;
    let b = (abgr >> 16) & 0xFF;
    format!("#{r:02x}{g:02x}{b:02x}")
}

#[cfg(any(target_os = "windows", test))]
pub fn format_argb_colorization_hex(argb: u32) -> String {
    let r = (argb >> 16) & 0xFF;
    let g = (argb >> 8) & 0xFF;
    let b = argb & 0xFF;
    format!("#{r:02x}{g:02x}{b:02x}")
}

#[cfg(target_os = "windows")]
mod win {
    use std::ffi::c_void;
    use std::ptr;

    use super::{format_abgr_accent_hex, format_argb_colorization_hex};

    type Hkey = isize;
    const HKEY_CURRENT_USER: Hkey = -0x7FFF_FFFF_isize; // 0x80000001
    const KEY_NOTIFY: u32 = 0x0010;
    const KEY_QUERY_VALUE: u32 = 0x0001;
    const RRF_RT_REG_DWORD: u32 = 0x0000_0010;
    const REG_NOTIFY_CHANGE_LAST_SET: u32 = 0x0000_0004;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegGetValueW(
            hkey: Hkey,
            lp_sub_key: *const u16,
            lp_value: *const u16,
            dw_flags: u32,
            pdw_type: *mut u32,
            pv_data: *mut c_void,
            pcb_data: *mut u32,
        ) -> i32;

        fn RegOpenKeyExW(
            hkey: Hkey,
            lp_sub_key: *const u16,
            ul_options: u32,
            sam_desired: u32,
            phk_result: *mut Hkey,
        ) -> i32;

        fn RegNotifyChangeKeyValue(
            hkey: Hkey,
            watch_subtree: i32,
            notify_filter: u32,
            h_event: isize,
            asynchronous: i32,
        ) -> i32;

        fn RegCloseKey(hkey: Hkey) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetColorizationColor(pcr_colorization: *mut u32, pf_opaque_blend: *mut i32) -> i32;
        fn DwmSetWindowAttribute(
            hwnd: isize,
            dw_attribute: u32,
            pv_attribute: *const std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    const DWMWA_SYSTEMBACKDROP_TYPE: u32 = 38;
    const DWMSBT_NONE: i32 = 1;
    const DWMSBT_MAINWINDOW: i32 = 2;

    pub fn set_mica_backdrop(hwnd: isize, enabled: bool, dark: bool) {
        let use_dark: i32 = if dark { 1 } else { 0 };
        let backdrop: i32 = if enabled {
            DWMSBT_MAINWINDOW
        } else {
            DWMSBT_NONE
        };
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                (&use_dark as *const i32).cast(),
                std::mem::size_of::<i32>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_SYSTEMBACKDROP_TYPE,
                (&backdrop as *const i32).cast(),
                std::mem::size_of::<i32>() as u32,
            );
        }
    }

    fn to_wide(s: &str) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn read_hkcu_dword(subkey: &str, value_name: &str) -> Option<u32> {
        let sub_w = to_wide(subkey);
        let val_w = to_wide(value_name);
        let mut data: u32 = 0;
        let mut size: u32 = std::mem::size_of::<u32>() as u32;
        // SAFETY: Valid pointers to null-terminated UTF-16 strings and stack u32 output buffer.
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                sub_w.as_ptr(),
                val_w.as_ptr(),
                RRF_RT_REG_DWORD,
                ptr::null_mut(),
                (&mut data as *mut u32).cast::<c_void>(),
                &mut size,
            )
        };
        if status == 0 {
            Some(data)
        } else {
            None
        }
    }

    pub fn read_accent_hex() -> Option<String> {
        if let Some(abgr) = read_hkcu_dword("Software\\Microsoft\\Windows\\DWM", "AccentColor") {
            return Some(format_abgr_accent_hex(abgr));
        }
        if let Some(abgr) = read_hkcu_dword(
            "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent",
            "AccentColorMenu",
        ) {
            return Some(format_abgr_accent_hex(abgr));
        }
        let mut argb: u32 = 0;
        let mut opaque: i32 = 0;
        // SAFETY: Valid stack output pointers for DwmGetColorizationColor.
        let hr = unsafe { DwmGetColorizationColor(&mut argb, &mut opaque) };
        if hr >= 0 && (argb & 0x00FF_FFFF) != 0 {
            return Some(format_argb_colorization_hex(argb));
        }
        None
    }

    pub fn watch_dwm_key_loop<F: Fn(String)>(on_change: F) {
        let sub_w = to_wide("Software\\Microsoft\\Windows\\DWM");
        let mut hkey: Hkey = 0;
        // SAFETY: Opens HKCU DWM key for registry change notification.
        let status = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                sub_w.as_ptr(),
                0,
                KEY_NOTIFY | KEY_QUERY_VALUE,
                &mut hkey,
            )
        };
        if status != 0 || hkey == 0 {
            return;
        }

        let mut last = read_accent_hex();
        loop {
            // SAFETY: Synchronous wait until HKCU\Software\Microsoft\Windows\DWM value changes.
            let res = unsafe { RegNotifyChangeKeyValue(hkey, 0, REG_NOTIFY_CHANGE_LAST_SET, 0, 0) };
            if res != 0 {
                break;
            }
            // Brief coalesce delay while Windows writes companion DWM values
            std::thread::sleep(std::time::Duration::from_millis(60));
            if let Some(next) = read_accent_hex() {
                if last.as_deref() != Some(next.as_str()) {
                    last = Some(next.clone());
                    on_change(next);
                }
            }
        }

        // SAFETY: Closing opened registry key handle on watcher exit.
        unsafe {
            RegCloseKey(hkey);
        }
    }
}

/// Applies native Windows 11 DWM Mica backdrop and immersive dark window frame attribute.
pub fn apply_window_mica(window: &tauri::WebviewWindow, enabled: bool, dark: bool) {
    #[cfg(target_os = "windows")]
    {
        if let Ok(hwnd) = window.hwnd() {
            win::set_mica_backdrop(hwnd.0 as isize, enabled, dark);
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, enabled, dark);
    }
}

pub fn read_windows_accent_color() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        win::read_accent_hex()
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

pub fn spawn_windows_accent_watcher(app: AppHandle) {
    #[cfg(target_os = "windows")]
    {
        let _ = std::thread::Builder::new()
            .name("vistra-accent-watch".to_string())
            .spawn(move || {
                win::watch_dwm_key_loop(move |hex| {
                    let _ = app.emit("vistra://system-accent-changed", hex);
                });
            });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_windows_dwm_abgr_and_argb_hex_accurately() {
        assert_eq!(format_abgr_accent_hex(0xFF99_6B54), "#546b99");
        assert_eq!(format_argb_colorization_hex(0xFF33_77CC), "#3377cc");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn reads_current_windows_accent_color_valid_hex() {
        if let Some(hex) = read_windows_accent_color() {
            assert_eq!(hex.len(), 7);
            assert!(hex.starts_with('#'));
            assert!(hex[1..].chars().all(|c| c.is_ascii_hexdigit()));
        }
    }
}

use serde::Serialize;

use crate::error::{AppError, AppResult};

pub const IMAGE_FORMATS: &[&str] = &[
    "jpg", "jpeg", "jpe", "jfif", "png", "apng", "gif", "webp", "avif", "aviv", "bmp", "dib",
    "tif", "tiff", "ico", "svg", "tga", "qoi",
];

pub const VIDEO_FORMATS: &[&str] = &[
    "mp4", "m4v", "webm", "mkv", "mov", "avi", "wmv", "flv", "ogv", "3gp", "ts", "mts", "m2ts",
    "mpg", "mpeg",
];

pub const PROG_ID: &str = "MediaPeak Media";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatAssociationInfo {
    pub ext: String,
    pub kind: String,
    pub registered: bool,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileAssociationStatus {
    pub total_count: usize,
    pub registered_count: usize,
    pub default_count: usize,
    pub formats: Vec<FormatAssociationInfo>,
}

#[cfg(target_os = "windows")]
mod win {
    use std::ffi::c_void;
    use std::path::Path;
    use std::ptr;

    use super::{
        FileAssociationStatus, FormatAssociationInfo, IMAGE_FORMATS, PROG_ID, VIDEO_FORMATS,
    };
    use crate::error::{AppError, AppResult};

    type Hkey = isize;
    const HKEY_CURRENT_USER: Hkey = -0x7FFF_FFFF_isize;
    const KEY_READ: u32 = 0x0002_0019;
    const KEY_WRITE: u32 = 0x0002_0006;
    const REG_SZ: u32 = 1;
    const RRF_RT_REG_SZ: u32 = 0x0000_0002;
    const SHCNE_ASSOCCHANGED: i32 = 0x0800_0000;
    const SHCNF_IDLIST: u32 = 0x0000;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegCreateKeyExW(
            hkey: Hkey,
            lp_sub_key: *const u16,
            reserved: u32,
            lp_class: *const u16,
            dw_options: u32,
            sam_desired: u32,
            lp_security_attributes: *const c_void,
            phk_result: *mut Hkey,
            lpdw_disposition: *mut u32,
        ) -> i32;

        fn RegSetValueExW(
            hkey: Hkey,
            lp_value_name: *const u16,
            reserved: u32,
            dw_type: u32,
            lp_data: *const u8,
            cb_data: u32,
        ) -> i32;

        fn RegGetValueW(
            hkey: Hkey,
            lp_sub_key: *const u16,
            lp_value: *const u16,
            dw_flags: u32,
            pdw_type: *mut u32,
            pv_data: *mut c_void,
            pcb_data: *mut u32,
        ) -> i32;

        fn RegCloseKey(hkey: Hkey) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHChangeNotify(w_event_id: i32, u_flags: u32, dw_item1: *const c_void, dw_item2: *const c_void);
    }

    fn to_wide(s: &str) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn write_hkcu_sz(subkey: &str, value_name: Option<&str>, data: &str) -> AppResult<()> {
        let sub_w = to_wide(subkey);
        let mut hkey: Hkey = 0;
        let status = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                sub_w.as_ptr(),
                0,
                ptr::null(),
                0,
                KEY_WRITE | KEY_READ,
                ptr::null(),
                &mut hkey,
                ptr::null_mut(),
            )
        };
        if status != 0 || hkey == 0 {
            return Err(AppError::Internal(format!(
                "Failed to open registry key HKCU\\{subkey} (code {status})"
            )));
        }

        let name_w = value_name.map(to_wide);
        let data_w = to_wide(data);
        let byte_len = (data_w.len() * std::mem::size_of::<u16>()) as u32;
        let set_status = unsafe {
            RegSetValueExW(
                hkey,
                name_w.as_ref().map_or(ptr::null(), |w| w.as_ptr()),
                0,
                REG_SZ,
                data_w.as_ptr().cast::<u8>(),
                byte_len,
            )
        };
        unsafe {
            RegCloseKey(hkey);
        }
        if set_status != 0 {
            return Err(AppError::Internal(format!(
                "Failed to write registry value in HKCU\\{subkey} (code {set_status})"
            )));
        }
        Ok(())
    }

    fn read_hkcu_sz(subkey: &str, value_name: Option<&str>) -> Option<String> {
        let sub_w = to_wide(subkey);
        let val_w = value_name.map(to_wide);
        let mut buf = vec![0u16; 512];
        let mut size = (buf.len() * std::mem::size_of::<u16>()) as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                sub_w.as_ptr(),
                val_w.as_ref().map_or(ptr::null(), |w| w.as_ptr()),
                RRF_RT_REG_SZ,
                ptr::null_mut(),
                buf.as_mut_ptr().cast::<c_void>(),
                &mut size,
            )
        };
        if status != 0 {
            return None;
        }
        let u16_len = (size as usize) / std::mem::size_of::<u16>();
        let trimmed = &buf[..u16_len.min(buf.len())];
        let s = String::from_utf16_lossy(trimmed)
            .trim_end_matches('\0')
            .to_string();
        if s.is_empty() {
            None
        } else {
            Some(s)
        }
    }

    pub fn register_associations(exe_path: &Path) -> AppResult<FileAssociationStatus> {
        let exe_str = exe_path.to_string_lossy().to_string();
        let exe_name = exe_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("MediaPeak.exe");

        // ProgId + Application capabilities
        let prog_key = format!("Software\\Classes\\{PROG_ID}");
        write_hkcu_sz(&prog_key, None, "MediaPeak Media File")?;
        write_hkcu_sz(&format!("{prog_key}\\DefaultIcon"), None, &format!("{exe_str},0"))?;
        write_hkcu_sz(
            &format!("{prog_key}\\shell\\open\\command"),
            None,
            &format!("\"{exe_str}\" \"%1\""),
        )?;

        write_hkcu_sz(
            &format!("Software\\Classes\\Applications\\{exe_name}\\shell\\open\\command"),
            None,
            &format!("\"{exe_str}\" \"%1\""),
        )?;

        write_hkcu_sz("Software\\MediaPeak\\Capabilities", Some("ApplicationName"), "MediaPeak")?;
        write_hkcu_sz(
            "Software\\MediaPeak\\Capabilities",
            Some("ApplicationDescription"),
            "Fast photo & video viewer, advanced video player, and non-destructive photo editor for Windows.",
        )?;
        write_hkcu_sz(
            "Software\\RegisteredApplications",
            Some("MediaPeak"),
            "Software\\MediaPeak\\Capabilities",
        )?;

        for (ext, perceived) in IMAGE_FORMATS
            .iter()
            .map(|e| (*e, "image"))
            .chain(VIDEO_FORMATS.iter().map(|e| (*e, "video")))
        {
            let dot_ext = format!(".{ext}");
            write_hkcu_sz(
                "Software\\MediaPeak\\Capabilities\\FileAssociations",
                Some(&dot_ext),
                PROG_ID,
            )?;
            write_hkcu_sz(
                &format!("Software\\Classes\\{dot_ext}\\OpenWithProgids"),
                Some(PROG_ID),
                "",
            )?;
            write_hkcu_sz(
                &format!("Software\\Classes\\Applications\\{exe_name}\\SupportedTypes"),
                Some(&dot_ext),
                "",
            )?;
            if read_hkcu_sz(&format!("Software\\Classes\\{dot_ext}"), Some("PerceivedType")).is_none()
            {
                let _ = write_hkcu_sz(
                    &format!("Software\\Classes\\{dot_ext}"),
                    Some("PerceivedType"),
                    perceived,
                );
            }

            // Set HKCU default handler for any extension not yet locked by UserChoice
            let user_choice = read_hkcu_sz(
                &format!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{dot_ext}\\UserChoice"),
                Some("ProgId"),
            );
            if user_choice.is_none() {
                let _ = write_hkcu_sz(&format!("Software\\Classes\\{dot_ext}"), None, PROG_ID);
            }
        }

        unsafe {
            SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, ptr::null(), ptr::null());
        }

        get_status()
    }

    pub fn get_status() -> AppResult<FileAssociationStatus> {
        let mut formats = Vec::with_capacity(IMAGE_FORMATS.len() + VIDEO_FORMATS.len());
        let mut registered_count = 0usize;
        let mut default_count = 0usize;

        for (ext, kind) in IMAGE_FORMATS
            .iter()
            .map(|e| (*e, "image"))
            .chain(VIDEO_FORMATS.iter().map(|e| (*e, "video")))
        {
            let dot_ext = format!(".{ext}");
            let cap_val = read_hkcu_sz(
                "Software\\MediaPeak\\Capabilities\\FileAssociations",
                Some(&dot_ext),
            );
            let registered = cap_val.as_deref() == Some(PROG_ID);

            let user_choice_latest = read_hkcu_sz(
                &format!(
                    "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{dot_ext}\\UserChoiceLatest\\ProgId"
                ),
                Some("ProgId"),
            );
            let user_choice = read_hkcu_sz(
                &format!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\{dot_ext}\\UserChoice"),
                Some("ProgId"),
            );
            let hkcu_class = read_hkcu_sz(&format!("Software\\Classes\\{dot_ext}"), None);
            let is_default = super::is_default_prog_id(
                user_choice_latest.as_deref(),
                user_choice.as_deref(),
                hkcu_class.as_deref(),
            );

            if registered {
                registered_count += 1;
            }
            if is_default {
                default_count += 1;
            }
            formats.push(FormatAssociationInfo {
                ext: (*ext).to_string(),
                kind: kind.to_string(),
                registered,
                is_default,
            });
        }

        Ok(FileAssociationStatus {
            total_count: formats.len(),
            registered_count,
            default_count,
            formats,
        })
    }
}

pub fn register_current_exe_file_associations() -> AppResult<FileAssociationStatus> {
    #[cfg(target_os = "windows")]
    {
        let exe = std::env::current_exe()
            .map_err(|e| AppError::Internal(format!("Cannot resolve current_exe: {e}")))?;
        win::register_associations(&exe)
    }
    #[cfg(not(target_os = "windows"))]
    {
        get_file_association_status()
    }
}

pub fn get_file_association_status() -> AppResult<FileAssociationStatus> {
    #[cfg(target_os = "windows")]
    {
        win::get_status()
    }
    #[cfg(not(target_os = "windows"))]
    {
        let mut formats = Vec::new();
        for (ext, kind) in IMAGE_FORMATS
            .iter()
            .map(|e| (*e, "image"))
            .chain(VIDEO_FORMATS.iter().map(|e| (*e, "video")))
        {
            formats.push(FormatAssociationInfo {
                ext: (*ext).to_string(),
                kind: kind.to_string(),
                registered: false,
                is_default: false,
            });
        }
        Ok(FileAssociationStatus {
            total_count: formats.len(),
            registered_count: 0,
            default_count: 0,
            formats,
        })
    }
}

pub(crate) fn is_default_prog_id(
    user_choice_latest: Option<&str>,
    user_choice: Option<&str>,
    hkcu_class: Option<&str>,
) -> bool {
    user_choice_latest
        .or(user_choice)
        .or(hkcu_class)
        .is_some_and(|p| p.eq_ignore_ascii_case(PROG_ID))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn supported_format_list_covers_33_image_and_video_extensions() {
        assert_eq!(IMAGE_FORMATS.len(), 18);
        assert_eq!(VIDEO_FORMATS.len(), 15);
        assert_eq!(IMAGE_FORMATS.len() + VIDEO_FORMATS.len(), 33);
        assert!(IMAGE_FORMATS.contains(&"svg"));
        assert!(IMAGE_FORMATS.contains(&"png"));
        assert!(VIDEO_FORMATS.contains(&"mp4"));
        assert!(VIDEO_FORMATS.contains(&"mkv"));
    }

    #[test]
    fn user_choice_latest_takes_precedence_over_legacy_user_choice_and_class() {
        assert!(is_default_prog_id(
            Some("MediaPeak Media"),
            Some("PhotoViewer.FileAssoc.Tiff"),
            Some("MediaPeak Media"),
        ));
        assert!(!is_default_prog_id(
            Some("MSEdgeHTM"),
            Some("MediaPeak Media"),
            Some("MediaPeak Media"),
        ));
        assert!(is_default_prog_id(
            None,
            None,
            Some("MediaPeak Media"),
        ));
    }
}

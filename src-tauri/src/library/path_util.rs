use std::path::{Path, PathBuf};

/// Strips Windows verbatim (`\\?\` and `\\?\UNC\`) prefixes from a path string.
pub fn normalize_windows_path_str(raw: &str) -> String {
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        raw.to_string()
    }
}

/// Returns a Win32-safe path without verbatim `\\?\` prefix on Windows.
pub fn normalize_windows_path(path: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        PathBuf::from(normalize_windows_path_str(&path.to_string_lossy()))
    }
    #[cfg(not(target_os = "windows"))]
    {
        path.to_path_buf()
    }
}

/// Canonicalizes `path` (falling back to `path` itself) and removes any `\\?\` prefix on Windows.
pub fn canonicalize_clean(path: &Path) -> PathBuf {
    let resolved = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    normalize_windows_path(&resolved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_windows_verbatim_and_unc_prefixes() {
        assert_eq!(
            normalize_windows_path_str(r"\\?\C:\Users\Demo\video.mp4"),
            r"C:\Users\Demo\video.mp4"
        );
        assert_eq!(
            normalize_windows_path_str(r"\\?\UNC\server\share\video.mkv"),
            r"\\server\share\video.mkv"
        );
        assert_eq!(
            normalize_windows_path_str(r"D:\Media\clip.mp4"),
            r"D:\Media\clip.mp4"
        );
    }
}

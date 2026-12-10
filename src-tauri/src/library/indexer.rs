use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use walkdir::WalkDir;

use crate::error::AppResult;
use crate::library::db::{LibraryDb, LibraryFolder};
use crate::library::path_util::canonicalize_clean;
use crate::library::thumbnail::generate_thumbnails_batch;
use crate::metadata::extract_metadata;

pub const DEFAULT_THUMB_MAX_EDGE: u32 = 256;
const EAGER_THUMB_CAP: usize = 64;

const SUPPORTED_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "jpe", "jfif", "png", "apng", "gif", "webp", "avif", "aviv", "bmp", "dib",
    "tif", "tiff", "ico", "svg", "tga", "qoi",
];

const SUPPORTED_VIDEO_EXTENSIONS: &[&str] = &[
    "mp4", "m4v", "webm", "mkv", "mov", "avi", "wmv", "flv", "ogv", "3gp", "ts", "mts", "m2ts",
    "mpg", "mpeg",
];

const SKIPPED_PC_DIRS: &[&str] = &[
    "windows",
    "program files",
    "program files (x86)",
    "programdata",
    "$recycle.bin",
    "system volume information",
    "appdata",
    "node_modules",
    ".git",
    "target",
    ".venv",
    "venv",
    ".cache",
    "recovery",
    "msocache",
    "winsxs",
    "perflogs",
    "$windows.~bt",
    "$windows.~ws",
    "boot",
    "efi",
    "temp",
    "tmp",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PcScanProgress {
    pub scanned_dirs: usize,
    pub found_photos: usize,
    pub indexed: usize,
    pub current_path: String,
    pub done: bool,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgress {
    pub scanned: usize,
    pub total: usize,
    pub folder_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub indexed: usize,
    pub removed: usize,
    pub thumbnails_generated: usize,
}

pub fn is_supported_image(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| SUPPORTED_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

pub fn is_supported_video(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| SUPPORTED_VIDEO_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

pub fn is_supported_media(path: &Path) -> bool {
    is_supported_image(path) || is_supported_video(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_video_extensions_supported() {
        for ext in ["mp4", "m4v", "webm", "mkv", "mov", "avi", "wmv", "flv", "ogv", "3gp", "ts", "mts", "m2ts", "mpg", "mpeg"] {
            let p = PathBuf::from(format!("clip.{ext}"));
            assert!(is_supported_video(&p), "expected .{ext} to be supported video");
            assert!(is_supported_media(&p), "expected .{ext} to be supported media");
        }
        assert!(!is_supported_video(Path::new("photo.jpg")));
        assert!(is_supported_media(Path::new("photo.jpg")));
    }
}

fn is_hidden_entry(entry: &walkdir::DirEntry) -> bool {
    entry
        .file_name()
        .to_str()
        .is_some_and(|name| name.starts_with('.'))
}

/// Scans a folder recursively, extracts EXIF metadata into SQLite, removes stale rows,
/// and generates cached thumbnails in parallel via Rayon.
pub fn scan_folder_sync<F>(
    db: &LibraryDb,
    folder: &LibraryFolder,
    cache_dir: &Path,
    mut on_progress: F,
) -> AppResult<ScanSummary>
where
    F: FnMut(IndexProgress),
{
    let root = PathBuf::from(&folder.path);
    if !root.exists() {
        return Ok(ScanSummary {
            indexed: 0,
            removed: 0,
            thumbnails_generated: 0,
        });
    }

    let mut walker = WalkDir::new(&root).follow_links(false);
    if !folder.recursive {
        walker = walker.max_depth(1);
    }

    let files: Vec<PathBuf> = walker
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !is_hidden_entry(e))
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file() && is_supported_media(e.path()))
        .map(|e| e.into_path())
        .collect();

    let total = files.len();
    let existing_sync = db.list_sync_info_for_folder(folder.id)?;

    // Resolve canonical paths + skip unchanged metadata in parallel via Rayon
    use rayon::prelude::*;
    enum ScanItem {
        Unchanged(String, Option<(i64, PathBuf, u8)>),
        Updated(String, PathBuf, Box<crate::metadata::ExtractedMetadata>),
    }

    let prepared: Vec<ScanItem> = files
        .par_iter()
        .filter_map(|path| {
            let canonical = canonicalize_clean(path);
            let canonical_str = canonical.to_string_lossy().to_string();
            if let Some(prev) = existing_sync.get(&canonical_str) {
                if let Ok(fs_meta) = std::fs::metadata(&canonical) {
                    let modified_at = fs_meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as i64)
                        .unwrap_or(0);
                    let size_bytes = fs_meta.len() as i64;
                    if prev.modified_at == modified_at && prev.size_bytes == size_bytes {
                        let thumb_job = if prev.thumb_path.as_ref().is_none_or(|tp| !tp.exists()) {
                            Some((prev.id, canonical, prev.orientation))
                        } else {
                            None
                        };
                        return Some(ScanItem::Unchanged(canonical_str, thumb_job));
                    }
                }
            }
            extract_metadata(&canonical)
                .ok()
                .map(|meta| ScanItem::Updated(canonical_str, canonical, Box::new(meta)))
        })
        .collect();

    let mut seen_paths: HashSet<String> = HashSet::with_capacity(prepared.len());
    let mut thumb_jobs: Vec<(i64, PathBuf, u8)> = Vec::new();
    let mut to_upsert: Vec<(i64, PathBuf, crate::metadata::ExtractedMetadata)> = Vec::new();
    let mut indexed = 0usize;

    for item in prepared {
        match item {
            ScanItem::Unchanged(c_str, job) => {
                seen_paths.insert(c_str);
                indexed += 1;
                if let Some(j) = job {
                    thumb_jobs.push(j);
                }
            }
            ScanItem::Updated(c_str, path, meta) => {
                seen_paths.insert(c_str);
                to_upsert.push((folder.id, path, *meta));
            }
        }
    }

    for chunk in to_upsert.chunks(256) {
        let inserted = db.upsert_photos_batch(chunk)?;
        indexed += inserted.len();
        thumb_jobs.extend(inserted);
        on_progress(IndexProgress {
            scanned: indexed.min(total),
            total,
            folder_path: folder.path.clone(),
        });
    }
    if to_upsert.is_empty() && total > 0 {
        on_progress(IndexProgress {
            scanned: total,
            total,
            folder_path: folder.path.clone(),
        });
    }

    // Remove entries that no longer exist on disk in a single transaction
    let stale_paths: Vec<String> = existing_sync
        .keys()
        .filter(|old| !seen_paths.contains(*old))
        .cloned()
        .collect();
    let removed = db.remove_photos_by_paths_batch(&stale_paths)?;

    // Eagerly pre-generate up to EAGER_THUMB_CAP thumbnails; remaining tiles load lazily on scroll
    let eager_count = thumb_jobs.len().min(EAGER_THUMB_CAP);
    let batch_inputs: Vec<(PathBuf, u8)> = thumb_jobs[..eager_count]
        .iter()
        .map(|(_, p, ori)| (p.clone(), *ori))
        .collect();
    let thumb_results = generate_thumbnails_batch(&batch_inputs, cache_dir, DEFAULT_THUMB_MAX_EDGE);

    let mut thumb_updates: Vec<(i64, PathBuf)> = Vec::with_capacity(eager_count);
    for ((photo_id, _, _), res) in thumb_jobs[..eager_count].iter().zip(thumb_results) {
        if let Ok(thumb_path) = res {
            thumb_updates.push((*photo_id, thumb_path));
        }
    }
    let thumbnails_generated = thumb_updates.len();
    db.update_thumb_paths_batch(&thumb_updates)?;

    Ok(ScanSummary {
        indexed,
        removed,
        thumbnails_generated,
    })
}

fn should_skip_pc_entry(entry: &walkdir::DirEntry) -> bool {
    if entry.depth() == 0 {
        return false;
    }
    if is_hidden_entry(entry) {
        return true;
    }
    if entry.file_type().is_dir() {
        if let Some(name) = entry.file_name().to_str() {
            let lower = name.to_ascii_lowercase();
            return SKIPPED_PC_DIRS.contains(&lower.as_str());
        }
    }
    false
}

/// Discovers user profile image folders and accessible Windows drive roots for PC-wide photo detection.
pub fn discover_pc_photo_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut push_unique = |p: PathBuf| {
        if p.is_dir() {
            let canonical = canonicalize_clean(&p);
            let key = canonical.to_string_lossy().to_lowercase();
            if seen.insert(key) {
                roots.push(canonical);
            }
        }
    };

    if let Ok(profile) = std::env::var("USERPROFILE") {
        let base = PathBuf::from(profile);
        for sub in [
            "Pictures",
            "Downloads",
            "Desktop",
            "Documents",
            "OneDrive\\Pictures",
        ] {
            push_unique(base.join(sub));
        }
    }

    #[cfg(target_os = "windows")]
    {
        for letter in b'C'..=b'Z' {
            let drive = PathBuf::from(format!("{}:\\", letter as char));
            if drive.is_dir() {
                push_unique(drive);
            }
        }
    }

    roots
}

fn pick_library_root_for_photo(root: &Path, photo_path: &Path) -> PathBuf {
    // If root is a drive root (e.g. D:\), group under its immediate top-level folder when nested.
    if root.parent().is_none() {
        if let Ok(rel) = photo_path.strip_prefix(root) {
            if let Some(std::path::Component::Normal(first)) = rel.components().next() {
                let candidate = root.join(first);
                if candidate.is_dir() {
                    return candidate;
                }
            }
        }
    }
    if root.is_dir() {
        root.to_path_buf()
    } else {
        photo_path.parent().unwrap_or(root).to_path_buf()
    }
}

/// Flushes one batch of discovered PC photos into SQLite and generates eager thumbnails
/// within the remaining `eager_thumbs_left` budget. Returns `(indexed_count, thumbs_count)`.
fn flush_pc_upsert_batch(
    db: &LibraryDb,
    cache_dir: &Path,
    batch: &mut Vec<(i64, PathBuf, crate::metadata::ExtractedMetadata)>,
    eager_thumbs_left: &mut usize,
) -> (usize, usize) {
    if batch.is_empty() {
        return (0, 0);
    }
    let mut indexed_delta = 0usize;
    let mut thumbs_delta = 0usize;
    if let Ok(inserted) = db.upsert_photos_batch(batch) {
        indexed_delta = inserted.len();
        if *eager_thumbs_left > 0 {
            let take = inserted.len().min(*eager_thumbs_left);
            *eager_thumbs_left -= take;
            let inputs: Vec<(PathBuf, u8)> = inserted[..take]
                .iter()
                .map(|(_, p, o)| (p.clone(), *o))
                .collect();
            let results = generate_thumbnails_batch(&inputs, cache_dir, DEFAULT_THUMB_MAX_EDGE);
            let mut updates: Vec<(i64, PathBuf)> = Vec::with_capacity(take);
            for ((photo_id, _, _), res) in inserted[..take].iter().zip(results) {
                if let Ok(tp) = res {
                    updates.push((*photo_id, tp));
                }
            }
            thumbs_delta = updates.len();
            let _ = db.update_thumb_paths_batch(&updates);
        }
    }
    batch.clear();
    (indexed_delta, thumbs_delta)
}

/// Scans discovered directories across the PC (skipping OS/system folders), indexes photos,
/// and supports cancellation + live progress reporting.
pub fn scan_roots_for_photos_sync<F>(
    db: &LibraryDb,
    cache_dir: &Path,
    roots: &[PathBuf],
    cancel: &AtomicBool,
    mut on_progress: F,
) -> AppResult<ScanSummary>
where
    F: FnMut(PcScanProgress),
{
    let mut scanned_dirs = 0usize;
    let mut found_photos = 0usize;
    let mut indexed = 0usize;
    let mut thumbnails_generated = 0usize;
    let mut seen_photos: HashSet<String> = HashSet::new();
    let mut folder_cache: HashMap<String, LibraryFolder> = HashMap::new();
    for existing in db.list_folders()? {
        folder_cache.insert(existing.path.to_lowercase(), existing);
    }

    let mut upsert_batch: Vec<(i64, PathBuf, crate::metadata::ExtractedMetadata)> =
        Vec::with_capacity(128);
    let mut eager_thumbs_left = EAGER_THUMB_CAP;

    for root in roots {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        if !root.is_dir() {
            continue;
        }

        let walker = WalkDir::new(root)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| !should_skip_pc_entry(e));

        for entry_res in walker {
            if cancel.load(Ordering::Relaxed) {
                break;
            }
            let Ok(entry) = entry_res else {
                continue;
            };
            if entry.file_type().is_dir() {
                scanned_dirs += 1;
                if scanned_dirs.is_multiple_of(40) {
                    on_progress(PcScanProgress {
                        scanned_dirs,
                        found_photos,
                        indexed,
                        current_path: entry.path().to_string_lossy().to_string(),
                        done: false,
                        cancelled: false,
                    });
                }
                continue;
            }
            if !entry.file_type().is_file() || !is_supported_media(entry.path()) {
                continue;
            }

            let canonical = canonicalize_clean(entry.path());
            let c_str = canonical.to_string_lossy().to_string();
            let c_lower = c_str.to_lowercase();
            if !seen_photos.insert(c_lower.clone()) {
                continue;
            }
            found_photos += 1;

            // Find existing matching folder or add tidy root folder
            let canonical_parent_lower = canonical
                .parent()
                .map(|p| p.to_string_lossy().to_lowercase());
            let mut matched_folder: Option<LibraryFolder> = None;
            for (f_key, f_val) in &folder_cache {
                let matches = if f_val.recursive {
                    c_lower.starts_with(f_key)
                } else {
                    canonical_parent_lower.as_deref() == Some(f_key.as_str())
                };
                if matches
                    && matched_folder
                        .as_ref()
                        .is_none_or(|b| f_val.path.len() > b.path.len())
                {
                    matched_folder = Some(f_val.clone());
                }
            }
            let folder = match matched_folder {
                Some(f) => f,
                None => {
                    let target_root = pick_library_root_for_photo(root, &canonical);
                    if let Ok(added) = db.add_folder(&target_root) {
                        folder_cache.insert(added.path.to_lowercase(), added.clone());
                        added
                    } else {
                        continue;
                    }
                }
            };

            if let Ok(meta) = extract_metadata(&canonical) {
                upsert_batch.push((folder.id, canonical, meta));
                if upsert_batch.len() >= 128 {
                    let (i_delta, t_delta) = flush_pc_upsert_batch(
                        db,
                        cache_dir,
                        &mut upsert_batch,
                        &mut eager_thumbs_left,
                    );
                    indexed += i_delta;
                    thumbnails_generated += t_delta;
                    on_progress(PcScanProgress {
                        scanned_dirs,
                        found_photos,
                        indexed,
                        current_path: folder.path.clone(),
                        done: false,
                        cancelled: false,
                    });
                }
            }
        }
    }

    let (i_delta, t_delta) =
        flush_pc_upsert_batch(db, cache_dir, &mut upsert_batch, &mut eager_thumbs_left);
    indexed += i_delta;
    thumbnails_generated += t_delta;
    let cancelled = cancel.load(Ordering::Relaxed);
    on_progress(PcScanProgress {
        scanned_dirs,
        found_photos,
        indexed,
        current_path: String::new(),
        done: true,
        cancelled,
    });

    Ok(ScanSummary {
        indexed,
        removed: 0,
        thumbnails_generated,
    })
}

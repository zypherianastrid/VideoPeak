use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};

use crate::error::{AppError, AppResult};
use crate::library::db::LibraryDb;
use crate::library::indexer::{is_supported_video, DEFAULT_THUMB_MAX_EDGE};
use crate::library::thumbnail::get_or_create_thumbnail;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProtocolRoute {
    Thumb(i64),
    Image(i64),
}

#[derive(Debug, Clone)]
pub struct ProtocolPayload {
    pub mime_type: &'static str,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct ProtocolRangePayload {
    pub status: u16,
    pub mime_type: &'static str,
    pub bytes: Vec<u8>,
    pub content_range: Option<String>,
    pub total_size: u64,
}

pub fn parse_protocol_route(uri_path: &str) -> Option<ProtocolRoute> {
    if uri_path.contains("..") {
        return None;
    }
    let clean = uri_path.trim_start_matches('/');
    let mut parts = clean.split('/');
    let kind = parts.next()?;
    let id_str = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    let id = id_str.parse::<i64>().ok()?;
    if id <= 0 {
        return None;
    }
    match kind {
        "thumb" => Some(ProtocolRoute::Thumb(id)),
        "image" => Some(ProtocolRoute::Image(id)),
        _ => None,
    }
}

pub fn mime_from_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg" | "jpeg" | "jpe" | "jfif") => "image/jpeg",
        Some("png" | "apng") => "image/png",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("avif" | "aviv") => "image/avif",
        Some("bmp" | "dib") => "image/bmp",
        Some("tif" | "tiff") => "image/tiff",
        Some("ico") => "image/x-icon",
        Some("svg") => "image/svg+xml",
        Some("tga") => "image/x-tga",
        Some("qoi") => "image/qoi",
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("mov") => "video/quicktime",
        Some("avi") => "video/x-msvideo",
        Some("wmv") => "video/x-ms-wmv",
        Some("flv") => "video/x-flv",
        Some("ogv") => "video/ogg",
        Some("3gp") => "video/3gpp",
        Some("ts" | "mts" | "m2ts") => "video/mp2t",
        Some("mpg" | "mpeg") => "video/mpeg",
        _ => "application/octet-stream",
    }
}

pub fn sniff_mime_from_bytes(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() >= 3 && bytes[0..3] == [0xFF, 0xD8, 0xFF] {
        return Some("image/jpeg");
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("image/png");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"BM") {
        return Some("image/bmp");
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        if brand == b"avif" || brand == b"avis" || brand == b"mif1" {
            return Some("image/avif");
        }
    }
    if let Ok(head) = std::str::from_utf8(&bytes[..bytes.len().min(512)]) {
        let trimmed = head.trim_start();
        if trimmed.starts_with("<svg") || (trimmed.starts_with("<?xml") && trimmed.contains("<svg"))
        {
            return Some("image/svg+xml");
        }
    }
    None
}

const MAX_RANGE_CHUNK_BYTES: u64 = 1024 * 1024;
const MAX_NON_RANGE_FULL_READ_BYTES: u64 = 32 * 1024 * 1024;

fn parse_byte_range(header: &str, total: u64) -> Option<(u64, u64)> {
    let clean = header.trim();
    let rest = clean.strip_prefix("bytes=")?;
    let first_spec = rest.split(',').next()?.trim();
    let (start_str, end_str) = first_spec.split_once('-')?;
    if total == 0 {
        return None;
    }
    if start_str.is_empty() {
        let suffix = end_str.trim().parse::<u64>().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        return Some((start, total - 1));
    }
    let start = start_str.trim().parse::<u64>().ok()?;
    if start >= total {
        return None;
    }
    let end = if end_str.trim().is_empty() {
        (start + MAX_RANGE_CHUNK_BYTES - 1).min(total - 1)
    } else {
        end_str.trim().parse::<u64>().ok()?.min(total - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

pub fn resolve_protocol_response_with_range(
    db: &LibraryDb,
    cache_dir: &Path,
    uri_path: &str,
    range_header: Option<&str>,
) -> AppResult<ProtocolRangePayload> {
    resolve_protocol_response_cached(db, cache_dir, uri_path, range_header, None, None)
}

pub fn resolve_protocol_response_cached(
    db: &LibraryDb,
    cache_dir: &Path,
    uri_path: &str,
    range_header: Option<&str>,
    image_path_cache: Option<&RwLock<HashMap<i64, PathBuf>>>,
    unavailable_video_thumbs: Option<&Mutex<HashSet<i64>>>,
) -> AppResult<ProtocolRangePayload> {
    let route = parse_protocol_route(uri_path)
        .ok_or_else(|| AppError::InvalidPath(format!("Invalid protocol route: {uri_path}")))?;

    match route {
        ProtocolRoute::Thumb(photo_id) => {
            if let Some(neg) = unavailable_video_thumbs {
                if neg.lock().map(|g| g.contains(&photo_id)).unwrap_or(false) {
                    return Err(AppError::NotFound(
                        "Video thumbnail unavailable".to_string(),
                    ));
                }
            }
            let record = db.get_photo_path_record(photo_id)?;
            let thumb_path = match record.thumb_path {
                Some(ref existing) if existing.exists() && !is_supported_video(existing) => {
                    existing.clone()
                }
                _ => {
                    let generated = get_or_create_thumbnail(
                        &record.path,
                        record.orientation,
                        cache_dir,
                        DEFAULT_THUMB_MAX_EDGE,
                    )?;
                    if !is_supported_video(&generated) {
                        let _ = db.update_thumb_path(photo_id, &generated);
                    }
                    generated
                }
            };
            if is_supported_video(&thumb_path) {
                if let Some(neg) = unavailable_video_thumbs {
                    if let Ok(mut g) = neg.lock() {
                        if g.len() < 4096 {
                            g.insert(photo_id);
                        }
                    }
                }
                return Err(AppError::NotFound(
                    "Video thumbnail unavailable".to_string(),
                ));
            }
            let bytes = fs::read(&thumb_path)?;
            let total_size = bytes.len() as u64;
            let mime_type =
                sniff_mime_from_bytes(&bytes).unwrap_or_else(|| mime_from_path(&thumb_path));
            Ok(ProtocolRangePayload {
                status: 200,
                mime_type,
                bytes,
                content_range: None,
                total_size,
            })
        }
        ProtocolRoute::Image(photo_id) => {
            let mut file_path = image_path_cache
                .and_then(|c| c.read().ok().and_then(|g| g.get(&photo_id).cloned()))
                .filter(|p| p.is_file());
            if file_path.is_none() {
                let record = db.get_photo_path_record(photo_id)?;
                if !record.path.is_file() {
                    return Err(AppError::NotFound(format!(
                        "Media file missing: {}",
                        record.path.display()
                    )));
                }
                if let Some(c) = image_path_cache {
                    if let Ok(mut g) = c.write() {
                        if g.len() >= 2048 {
                            g.clear();
                        }
                        g.insert(photo_id, record.path.clone());
                    }
                }
                file_path = Some(record.path);
            }
            let path = file_path.unwrap();
            let total_size = fs::metadata(&path)?.len();
            if let Some((start, end)) = range_header.and_then(|h| parse_byte_range(h, total_size)) {
                let chunk_len = (end - start + 1) as usize;
                let mut file = File::open(&path)?;
                file.seek(SeekFrom::Start(start))?;
                let mut bytes = vec![0u8; chunk_len];
                file.read_exact(&mut bytes)?;
                let mime_type = mime_from_path(&path);
                return Ok(ProtocolRangePayload {
                    status: 206,
                    mime_type,
                    bytes,
                    content_range: Some(format!("bytes {start}-{end}/{total_size}")),
                    total_size,
                });
            }
            if total_size > 0 && (is_supported_video(&path) || total_size > MAX_NON_RANGE_FULL_READ_BYTES) {
                let end = (MAX_RANGE_CHUNK_BYTES - 1).min(total_size - 1);
                let chunk_len = (end + 1) as usize;
                let mut file = File::open(&path)?;
                let mut bytes = vec![0u8; chunk_len];
                file.read_exact(&mut bytes)?;
                let mime_type = mime_from_path(&path);
                return Ok(ProtocolRangePayload {
                    status: 206,
                    mime_type,
                    bytes,
                    content_range: Some(format!("bytes 0-{end}/{total_size}")),
                    total_size,
                });
            }
            let bytes = fs::read(&path)?;
            let mime_type =
                sniff_mime_from_bytes(&bytes).unwrap_or_else(|| mime_from_path(&path));
            Ok(ProtocolRangePayload {
                status: 200,
                mime_type,
                bytes,
                content_range: None,
                total_size,
            })
        }
    }
}

pub fn resolve_protocol_response(
    db: &LibraryDb,
    cache_dir: &Path,
    uri_path: &str,
) -> AppResult<ProtocolPayload> {
    let ranged = resolve_protocol_response_with_range(db, cache_dir, uri_path, None)?;
    Ok(ProtocolPayload {
        mime_type: ranged.mime_type,
        bytes: ranged.bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::extract_metadata;
    use tempfile::TempDir;

    #[test]
    fn test_protocol_range_206_partial_content() {
        let dir = TempDir::new().unwrap();
        let folder = dir.path().join("media");
        fs::create_dir_all(&folder).unwrap();
        let vid = folder.join("clip.mp4");
        fs::write(&vid, b"0123456789ABCDEF").unwrap();

        let db = LibraryDb::open(&dir.path().join("test.db")).unwrap();
        let f = db.add_folder(&folder).unwrap();
        let meta = extract_metadata(&vid).unwrap();
        let id = db.upsert_photo(f.id, &vid, &meta, None).unwrap();

        let resp = resolve_protocol_response_with_range(
            &db,
            dir.path(),
            &format!("/image/{id}"),
            Some("bytes=4-9"),
        )
        .unwrap();
        assert_eq!(resp.status, 206);
        assert_eq!(resp.content_range.as_deref(), Some("bytes 4-9/16"));
        assert_eq!(resp.total_size, 16);
        assert_eq!(resp.mime_type, "video/mp4");
        assert_eq!(resp.bytes, b"456789");
    }

    #[test]
    fn non_range_video_request_returns_capped_206_chunk() {
        let dir = TempDir::new().unwrap();
        let folder = dir.path().join("media");
        fs::create_dir_all(&folder).unwrap();
        let vid = folder.join("big.mp4");
        let big_len = (MAX_RANGE_CHUNK_BYTES as usize) + 4096;
        fs::write(&vid, vec![0xABu8; big_len]).unwrap();

        let db = LibraryDb::open(&dir.path().join("test.db")).unwrap();
        let f = db.add_folder(&folder).unwrap();
        let meta = extract_metadata(&vid).unwrap();
        let id = db.upsert_photo(f.id, &vid, &meta, None).unwrap();

        let resp =
            resolve_protocol_response_with_range(&db, dir.path(), &format!("/image/{id}"), None)
                .unwrap();
        assert_eq!(resp.status, 206);
        assert_eq!(resp.bytes.len(), MAX_RANGE_CHUNK_BYTES as usize);
        assert_eq!(
            resp.content_range.as_deref(),
            Some(format!("bytes 0-{}/{}", MAX_RANGE_CHUNK_BYTES - 1, big_len).as_str())
        );
    }
}

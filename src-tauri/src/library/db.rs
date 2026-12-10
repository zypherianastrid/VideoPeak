use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::library::path_util::{canonicalize_clean, normalize_windows_path, normalize_windows_path_str};
use crate::metadata::ExtractedMetadata;

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFolder {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub added_at: i64,
    pub photo_count: i64,
    #[serde(default = "default_true")]
    pub recursive: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoItem {
    pub id: i64,
    pub folder_id: i64,
    pub path: String,
    pub file_name: String,
    pub extension: String,
    pub size_bytes: i64,
    pub width: i64,
    pub height: i64,
    pub orientation: i64,
    pub taken_at: i64,
    pub modified_at: i64,
    pub duration_ms: Option<i64>,
    pub is_favorite: bool,
    pub rating: i64,
    pub camera_make: Option<String>,
    pub camera_model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoDetail {
    #[serde(flatten)]
    pub item: PhotoItem,
    pub lens_model: Option<String>,
    pub iso: Option<i64>,
    pub aperture: Option<String>,
    pub shutter_speed: Option<String>,
    pub focal_length: Option<String>,
    pub gps_lat: Option<f64>,
    pub gps_lng: Option<f64>,
    pub description: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PhotoSortField {
    TakenAt,
    ModifiedAt,
    FileName,
    SizeBytes,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SortDirection {
    Asc,
    Desc,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoQuery {
    pub folder_id: Option<i64>,
    pub album_id: Option<i64>,
    pub favorites_only: Option<bool>,
    pub search: Option<String>,
    pub extensions: Option<Vec<String>>,
    pub min_rating: Option<i64>,
    pub tag: Option<String>,
    pub sort_by: Option<PhotoSortField>,
    pub sort_dir: Option<SortDirection>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoQueryResult {
    pub items: Vec<PhotoItem>,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumItem {
    pub id: i64,
    pub name: String,
    pub cover_photo_id: Option<i64>,
    pub photo_count: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone)]
pub struct PhotoPathRecord {
    pub id: i64,
    pub path: PathBuf,
    pub orientation: u8,
    pub thumb_path: Option<PathBuf>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoPlaybackState {
    pub photo_id: i64,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub playback_rate: f64,
    pub aspect_ratio: String,
    pub crop_mode: String,
    pub sub_track_id: Option<String>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoBookmark {
    pub id: i64,
    pub photo_id: i64,
    pub time_sec: f64,
    pub label: String,
    pub created_at: i64,
}

// [OPTIMASI-#2] Ringkasan metadata untuk skip re-scan file yang tidak berubah.
#[derive(Debug, Clone)]
pub struct ExistingPhotoSyncInfo {
    pub id: i64,
    pub orientation: u8,
    pub size_bytes: i64,
    pub modified_at: i64,
    pub thumb_path: Option<PathBuf>,
}

fn escape_like_pattern(raw: &str) -> String {
    raw.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn windows_path_variants(path: &Path) -> (String, String) {
    let raw = path.to_string_lossy().to_string();
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        (stripped.to_string(), raw)
    } else if raw.len() >= 2 && raw.as_bytes()[1] == b':' {
        (raw.clone(), format!(r"\\?\{raw}"))
    } else {
        (raw.clone(), raw)
    }
}

#[derive(Clone)]
pub struct LibraryDb {
    write_conn: Arc<Mutex<Connection>>,
    read_conn: Arc<Mutex<Connection>>,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl LibraryDb {
    pub fn open(db_path: &Path) -> AppResult<Self> {
        if let Some(parent) = db_path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let write_conn = Connection::open(db_path)?;
        // [OPTIMASI-#2] Busy timeout mencegah error SQLITE_BUSY saat watcher, indexer, dan UI bersamaan.
        write_conn.busy_timeout(Duration::from_millis(5000))?;
        write_conn.pragma_update(None, "journal_mode", "WAL")?;
        write_conn.pragma_update(None, "foreign_keys", "ON")?;
        write_conn.pragma_update(None, "synchronous", "NORMAL")?;

        let write_arc = Arc::new(Mutex::new(write_conn));
        let is_memory = db_path.to_str() == Some(":memory:");
        let read_arc = if is_memory {
            write_arc.clone()
        } else {
            let rconn = Connection::open(db_path)?;
            rconn.busy_timeout(Duration::from_millis(5000))?;
            rconn.pragma_update(None, "journal_mode", "WAL")?;
            rconn.pragma_update(None, "foreign_keys", "ON")?;
            rconn.pragma_update(None, "synchronous", "NORMAL")?;
            rconn.pragma_update(None, "query_only", "ON")?;
            Arc::new(Mutex::new(rconn))
        };

        let db = Self {
            write_conn: write_arc,
            read_conn: read_arc,
        };
        db.init_schema()?;
        Ok(db)
    }

    fn lock(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.write_conn
            .lock()
            .map_err(|e| AppError::Internal(format!("DB write mutex poisoned: {e}")))
    }

    fn read_lock(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.read_conn
            .lock()
            .map_err(|e| AppError::Internal(format!("DB read mutex poisoned: {e}")))
    }

    fn init_schema(&self) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS folders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                path TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                added_at INTEGER NOT NULL,
                recursive INTEGER NOT NULL DEFAULT 1,
                origin TEXT NOT NULL DEFAULT 'legacy'
            );

            CREATE TABLE IF NOT EXISTS photos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
                path TEXT NOT NULL UNIQUE,
                file_name TEXT NOT NULL,
                extension TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                width INTEGER NOT NULL,
                height INTEGER NOT NULL,
                orientation INTEGER NOT NULL DEFAULT 1,
                taken_at INTEGER NOT NULL,
                modified_at INTEGER NOT NULL,
                camera_make TEXT,
                camera_model TEXT,
                lens_model TEXT,
                iso INTEGER,
                aperture TEXT,
                shutter_speed TEXT,
                focal_length TEXT,
                gps_lat REAL,
                gps_lng REAL,
                is_favorite INTEGER NOT NULL DEFAULT 0,
                rating INTEGER NOT NULL DEFAULT 0,
                description TEXT,
                thumb_path TEXT,
                indexed_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_photos_taken_at ON photos(taken_at DESC);
            CREATE INDEX IF NOT EXISTS idx_photos_modified_at ON photos(modified_at DESC);
            CREATE INDEX IF NOT EXISTS idx_photos_folder_id ON photos(folder_id);
            CREATE INDEX IF NOT EXISTS idx_photos_fav ON photos(is_favorite);
            CREATE INDEX IF NOT EXISTS idx_photos_name ON photos(file_name);

            CREATE TABLE IF NOT EXISTS tags (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE
            );

            CREATE TABLE IF NOT EXISTS photo_tags (
                photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
                tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (photo_id, tag_id)
            );

            CREATE TABLE IF NOT EXISTS albums (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                cover_photo_id INTEGER REFERENCES photos(id) ON DELETE SET NULL,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS album_photos (
                album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
                photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
                position INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (album_id, photo_id)
            );

            CREATE INDEX IF NOT EXISTS idx_photo_tags_tag_id ON photo_tags(tag_id);
            CREATE INDEX IF NOT EXISTS idx_album_photos_photo_id ON album_photos(photo_id);
            CREATE INDEX IF NOT EXISTS idx_photos_taken_id ON photos(taken_at DESC, id DESC);

            CREATE TABLE IF NOT EXISTS video_playback_state (
                photo_id INTEGER PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
                position_sec REAL NOT NULL DEFAULT 0,
                duration_sec REAL NOT NULL DEFAULT 0,
                playback_rate REAL NOT NULL DEFAULT 1.0,
                aspect_ratio TEXT NOT NULL DEFAULT 'default',
                crop_mode TEXT NOT NULL DEFAULT 'default',
                sub_track_id TEXT,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS video_bookmarks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
                time_sec REAL NOT NULL,
                label TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_video_bookmarks_photo ON video_bookmarks(photo_id, time_sec ASC);
            ",
        )?;

        // Migrate legacy databases to store per-folder recursive scanning and origin metadata.
        let mut has_recursive = false;
        let mut has_origin = false;
        {
            let mut stmt = conn.prepare("PRAGMA table_info(folders)")?;
            let cols = stmt.query_map([], |row| row.get::<_, String>(1))?;
            for col in cols.flatten() {
                if col == "recursive" {
                    has_recursive = true;
                } else if col == "origin" {
                    has_origin = true;
                }
            }
        }
        if !has_recursive {
            conn.execute(
                "ALTER TABLE folders ADD COLUMN recursive INTEGER NOT NULL DEFAULT 1",
                [],
            )?;
        }
        if !has_origin {
            conn.execute(
                "ALTER TABLE folders ADD COLUMN origin TEXT NOT NULL DEFAULT 'legacy'",
                [],
            )?;
        }

        let mut has_duration_ms = false;
        {
            let mut stmt = conn.prepare("PRAGMA table_info(photos)")?;
            let cols = stmt.query_map([], |row| row.get::<_, String>(1))?;
            for col in cols.flatten() {
                if col == "duration_ms" {
                    has_duration_ms = true;
                    break;
                }
            }
        }
        if !has_duration_ms {
            conn.execute("ALTER TABLE photos ADD COLUMN duration_ms INTEGER", [])?;
        }

        // Normalize legacy verbatim \\?\ paths stored in folders and photos
        let legacy_folders: Vec<(i64, String)> = {
            let mut stmt = conn.prepare(
                "SELECT id, path FROM folders WHERE path LIKE '\\\\?\\\\%'",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.flatten().collect()
        };
        for (fid, raw_path) in legacy_folders {
            let clean = normalize_windows_path_str(&raw_path);
            if clean != raw_path {
                let existing_id: Option<i64> = conn
                    .query_row("SELECT id FROM folders WHERE path = ?1", params![clean], |r| {
                        r.get(0)
                    })
                    .optional()?;
                if let Some(target_id) = existing_id {
                    let _ = conn.execute(
                        "UPDATE OR IGNORE photos SET folder_id = ?1 WHERE folder_id = ?2",
                        params![target_id, fid],
                    );
                    let _ = conn.execute("DELETE FROM folders WHERE id = ?1", params![fid]);
                } else {
                    let _ = conn.execute(
                        "UPDATE folders SET path = ?1 WHERE id = ?2",
                        params![clean, fid],
                    );
                }
            }
        }

        let legacy_photos: Vec<(i64, String)> = {
            let mut stmt = conn.prepare(
                "SELECT id, path FROM photos WHERE path LIKE '\\\\?\\\\%'",
            )?;
            let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.flatten().collect()
        };
        for (pid, raw_path) in legacy_photos {
            let clean = normalize_windows_path_str(&raw_path);
            if clean != raw_path {
                let exists_clean: Option<i64> = conn
                    .query_row("SELECT id FROM photos WHERE path = ?1", params![clean], |r| {
                        r.get(0)
                    })
                    .optional()?;
                if exists_clean.is_some() {
                    let _ = conn.execute("DELETE FROM photos WHERE id = ?1", params![pid]);
                } else {
                    let _ = conn.execute(
                        "UPDATE photos SET path = ?1 WHERE id = ?2",
                        params![clean, pid],
                    );
                }
            }
        }

        Ok(())
    }

    pub fn add_folder(&self, path: &Path) -> AppResult<LibraryFolder> {
        self.add_folder_with_mode(path, true, "manual")
    }

    pub fn add_folder_with_mode(
        &self,
        path: &Path,
        recursive: bool,
        origin: &str,
    ) -> AppResult<LibraryFolder> {
        let canonical = canonicalize_clean(path);
        if !canonical.is_dir() {
            return Err(AppError::InvalidPath(format!(
                "Folder not found: {}",
                canonical.display()
            )));
        }
        let path_str = canonical.to_string_lossy().to_string();
        let name = canonical
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string)
            .unwrap_or_else(|| path_str.clone());
        let now = now_ms();
        let rec_int: i64 = if recursive { 1 } else { 0 };

        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO folders (path, name, added_at, recursive, origin)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(path) DO UPDATE SET
               recursive = CASE
                 WHEN ?5 = 'external' THEN 0
                 ELSE excluded.recursive
               END,
               origin = excluded.origin",
            params![path_str, name, now, rec_int, origin],
        )?;
        let folder = conn.query_row(
            "SELECT f.id, f.path, f.name, f.added_at,
                    (SELECT COUNT(*) FROM photos p WHERE p.folder_id = f.id) as photo_count,
                    f.recursive
             FROM folders f WHERE f.path = ?1",
            params![path_str],
            |row| {
                let rec: i64 = row.get(5)?;
                Ok(LibraryFolder {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    name: row.get(2)?,
                    added_at: row.get(3)?,
                    photo_count: row.get(4)?,
                    recursive: rec != 0,
                })
            },
        )?;
        Ok(folder)
    }

    pub fn remove_folder(&self, folder_id: i64) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM folders WHERE id = ?1", params![folder_id])?;
        Ok(())
    }

    pub fn list_folders(&self) -> AppResult<Vec<LibraryFolder>> {
        let conn = self.read_lock()?;
        let mut stmt = conn.prepare(
            "SELECT f.id, f.path, f.name, f.added_at,
                    (SELECT COUNT(*) FROM photos p WHERE p.folder_id = f.id) as photo_count,
                    f.recursive
             FROM folders f ORDER BY f.added_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            let rec: i64 = row.get(5)?;
            Ok(LibraryFolder {
                id: row.get(0)?,
                path: row.get(1)?,
                name: row.get(2)?,
                added_at: row.get(3)?,
                photo_count: row.get(4)?,
                recursive: rec != 0,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn find_folder_for_path(&self, file_path: &Path) -> AppResult<Option<LibraryFolder>> {
        let folders = self.list_folders()?;
        let canonical = canonicalize_clean(file_path);
        let file_str = canonical.to_string_lossy().to_lowercase();
        let file_parent = canonical
            .parent()
            .map(|p| p.to_string_lossy().to_lowercase());
        let mut best: Option<LibraryFolder> = None;
        for f in folders {
            let f_norm = f.path.to_lowercase();
            let matches = if f.recursive {
                file_str == f_norm
                    || file_str.strip_prefix(&f_norm).is_some_and(|rest| {
                        f_norm.ends_with(['\\', '/']) || rest.starts_with(['\\', '/'])
                    })
            } else {
                file_parent.as_deref() == Some(f_norm.as_str())
            };
            if matches && best.as_ref().is_none_or(|b| f.path.len() > b.path.len()) {
                best = Some(f);
            }
        }
        Ok(best)
    }

    pub fn upsert_photo(
        &self,
        folder_id: i64,
        path: &Path,
        meta: &ExtractedMetadata,
        thumb_path: Option<&Path>,
    ) -> AppResult<i64> {
        let clean_path = normalize_windows_path(path);
        let path_str = clean_path.to_string_lossy().to_string();
        let file_name = clean_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();
        let extension = clean_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let thumb_str = thumb_path.map(|p| p.to_string_lossy().to_string());
        let now = now_ms();

        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO photos (
                folder_id, path, file_name, extension, size_bytes, width, height, orientation,
                taken_at, modified_at, duration_ms, camera_make, camera_model, lens_model, iso, aperture,
                shutter_speed, focal_length, gps_lat, gps_lng, thumb_path, indexed_at
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                ?17, ?18, ?19, ?20, ?21, ?22
            )
            ON CONFLICT(path) DO UPDATE SET
                folder_id = excluded.folder_id,
                file_name = excluded.file_name,
                extension = excluded.extension,
                size_bytes = excluded.size_bytes,
                width = excluded.width,
                height = excluded.height,
                orientation = excluded.orientation,
                taken_at = excluded.taken_at,
                modified_at = excluded.modified_at,
                duration_ms = COALESCE(excluded.duration_ms, photos.duration_ms),
                camera_make = excluded.camera_make,
                camera_model = excluded.camera_model,
                lens_model = excluded.lens_model,
                iso = excluded.iso,
                aperture = excluded.aperture,
                shutter_speed = excluded.shutter_speed,
                focal_length = excluded.focal_length,
                gps_lat = excluded.gps_lat,
                gps_lng = excluded.gps_lng,
                thumb_path = COALESCE(excluded.thumb_path, photos.thumb_path),
                indexed_at = excluded.indexed_at",
            params![
                folder_id,
                path_str,
                file_name,
                extension,
                meta.size_bytes as i64,
                meta.width as i64,
                meta.height as i64,
                i64::from(meta.orientation),
                meta.taken_at,
                meta.modified_at,
                meta.duration_ms,
                meta.camera_make,
                meta.camera_model,
                meta.lens_model,
                meta.iso.map(i64::from),
                meta.aperture,
                meta.shutter_speed,
                meta.focal_length,
                meta.gps_lat,
                meta.gps_lng,
                thumb_str,
                now
            ],
        )?;

        let id: i64 = conn.query_row(
            "SELECT id FROM photos WHERE path = ?1",
            params![path_str],
            |row| row.get(0),
        )?;
        Ok(id)
    }

    /// Batches multiple photo metadata upserts inside a single SQLite transaction for fast 1000+ photo indexing.
    pub fn upsert_photos_batch(
        &self,
        items: &[(i64, PathBuf, ExtractedMetadata)],
    ) -> AppResult<Vec<(i64, PathBuf, u8)>> {
        if items.is_empty() {
            return Ok(Vec::new());
        }
        let now = now_ms();
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        let mut out = Vec::with_capacity(items.len());
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO photos (
                    folder_id, path, file_name, extension, size_bytes, width, height, orientation,
                    taken_at, modified_at, duration_ms, camera_make, camera_model, lens_model, iso, aperture,
                    shutter_speed, focal_length, gps_lat, gps_lng, thumb_path, indexed_at
                ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                    ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                    ?17, ?18, ?19, ?20, NULL, ?21
                )
                ON CONFLICT(path) DO UPDATE SET
                    folder_id = excluded.folder_id,
                    file_name = excluded.file_name,
                    extension = excluded.extension,
                    size_bytes = excluded.size_bytes,
                    width = excluded.width,
                    height = excluded.height,
                    orientation = excluded.orientation,
                    taken_at = excluded.taken_at,
                    modified_at = excluded.modified_at,
                    duration_ms = COALESCE(excluded.duration_ms, photos.duration_ms),
                    camera_make = excluded.camera_make,
                    camera_model = excluded.camera_model,
                    lens_model = excluded.lens_model,
                    iso = excluded.iso,
                    aperture = excluded.aperture,
                    shutter_speed = excluded.shutter_speed,
                    focal_length = excluded.focal_length,
                    gps_lat = excluded.gps_lat,
                    gps_lng = excluded.gps_lng,
                    indexed_at = excluded.indexed_at
                RETURNING id",
            )?;
            for (folder_id, path, meta) in items {
                let clean_path = normalize_windows_path(path);
                let path_str = clean_path.to_string_lossy().to_string();
                let file_name = clean_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("unknown")
                    .to_string();
                let extension = clean_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                let id: i64 = stmt.query_row(
                    params![
                        folder_id,
                        path_str,
                        file_name,
                        extension,
                        meta.size_bytes as i64,
                        meta.width as i64,
                        meta.height as i64,
                        i64::from(meta.orientation),
                        meta.taken_at,
                        meta.modified_at,
                        meta.duration_ms,
                        meta.camera_make,
                        meta.camera_model,
                        meta.lens_model,
                        meta.iso.map(i64::from),
                        meta.aperture,
                        meta.shutter_speed,
                        meta.focal_length,
                        meta.gps_lat,
                        meta.gps_lng,
                        now
                    ],
                    |row| row.get(0),
                )?;
                out.push((id, clean_path, meta.orientation));
            }
        }
        tx.commit()?;
        Ok(out)
    }

    pub fn update_thumb_path(&self, photo_id: i64, thumb_path: &Path) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE photos SET thumb_path = ?1 WHERE id = ?2",
            params![thumb_path.to_string_lossy().to_string(), photo_id],
        )?;
        Ok(())
    }

    /// Batches thumbnail path updates inside one transaction for large folder scans.
    pub fn update_thumb_paths_batch(&self, pairs: &[(i64, PathBuf)]) -> AppResult<()> {
        if pairs.is_empty() {
            return Ok(());
        }
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare_cached("UPDATE photos SET thumb_path = ?1 WHERE id = ?2")?;
            for (photo_id, thumb_path) in pairs {
                stmt.execute(params![thumb_path.to_string_lossy().to_string(), photo_id])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn remove_photos_by_paths_batch(&self, paths: &[String]) -> AppResult<usize> {
        if paths.is_empty() {
            return Ok(0);
        }
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        let mut removed = 0usize;
        {
            let mut stmt = tx.prepare_cached("DELETE FROM photos WHERE path = ?1")?;
            for path in paths {
                removed += stmt.execute(params![path])?;
            }
        }
        tx.commit()?;
        Ok(removed)
    }

    pub fn clear_all_thumb_paths(&self) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute("UPDATE photos SET thumb_path = NULL", [])?;
        Ok(())
    }

    pub fn remove_photo_by_path(&self, path: &Path) -> AppResult<usize> {
        let (plain, unc) = windows_path_variants(path);
        let conn = self.lock()?;
        let affected = conn.execute(
            "DELETE FROM photos WHERE path COLLATE NOCASE = ?1 OR path COLLATE NOCASE = ?2",
            params![plain, unc],
        )?;
        Ok(affected)
    }

    pub fn remove_photos_in_dir(&self, dir: &Path) -> AppResult<usize> {
        let (plain, unc) = windows_path_variants(dir);
        let sep = std::path::MAIN_SEPARATOR;
        let plain_prefix = format!(
            "{}%",
            escape_like_pattern(&format!("{}{}", plain.trim_end_matches(['\\', '/']), sep))
        );
        let unc_prefix = format!(
            "{}%",
            escape_like_pattern(&format!("{}{}", unc.trim_end_matches(['\\', '/']), sep))
        );
        let conn = self.lock()?;
        let affected = conn.execute(
            "DELETE FROM photos WHERE path COLLATE NOCASE LIKE ?1 ESCAPE '\\' OR path COLLATE NOCASE LIKE ?2 ESCAPE '\\'",
            params![plain_prefix, unc_prefix],
        )?;
        Ok(affected)
    }

    /// Removes indexed photos whose original files no longer exist on disk,
    /// skipping folders whose root directory is currently unreachable (e.g. unplugged drive).
    pub fn prune_missing_photos(&self) -> AppResult<usize> {
        let folders = self.list_folders()?;
        let mut stale_ids: Vec<i64> = Vec::new();

        for folder in folders {
            if !Path::new(&folder.path).exists() {
                continue;
            }
            let sync_map = self.list_sync_info_for_folder(folder.id)?;
            for (path_str, info) in sync_map {
                if !Path::new(&path_str).exists() {
                    stale_ids.push(info.id);
                }
            }
        }

        if stale_ids.is_empty() {
            return Ok(0);
        }
        self.delete_photos_by_ids(&stale_ids)
    }

    pub fn list_paths_for_folder(&self, folder_id: i64) -> AppResult<Vec<String>> {
        let conn = self.read_lock()?;
        let mut stmt = conn.prepare("SELECT path FROM photos WHERE folder_id = ?1")?;
        let rows = stmt.query_map(params![folder_id], |row| row.get(0))?;
        rows.collect::<Result<Vec<String>, _>>()
            .map_err(AppError::from)
    }

    // [OPTIMASI-#2] Ambil map path -> (id, orientation, size, modified_at, thumb_path) untuk skip re-scan file utuh.
    pub fn list_sync_info_for_folder(
        &self,
        folder_id: i64,
    ) -> AppResult<HashMap<String, ExistingPhotoSyncInfo>> {
        let conn = self.read_lock()?;
        let mut stmt = conn.prepare(
            "SELECT path, id, orientation, size_bytes, modified_at, thumb_path FROM photos WHERE folder_id = ?1",
        )?;
        let rows = stmt.query_map(params![folder_id], |row| {
            let path: String = row.get(0)?;
            let ori: i64 = row.get(2)?;
            let thumb: Option<String> = row.get(5)?;
            Ok((
                path,
                ExistingPhotoSyncInfo {
                    id: row.get(1)?,
                    orientation: ori.clamp(1, 8) as u8,
                    size_bytes: row.get(3)?,
                    modified_at: row.get(4)?,
                    thumb_path: thumb.map(PathBuf::from),
                },
            ))
        })?;
        let mut map = HashMap::new();
        for item in rows {
            let (path, info) = item?;
            map.insert(path, info);
        }
        Ok(map)
    }

    pub fn get_photo_path_record(&self, photo_id: i64) -> AppResult<PhotoPathRecord> {
        let conn = self.read_lock()?;
        conn.query_row(
            "SELECT id, path, orientation, thumb_path FROM photos WHERE id = ?1",
            params![photo_id],
            |row| {
                let path: String = row.get(1)?;
                let orientation: i64 = row.get(2)?;
                let thumb: Option<String> = row.get(3)?;
                Ok(PhotoPathRecord {
                    id: row.get(0)?,
                    path: normalize_windows_path(Path::new(&path)),
                    orientation: orientation.clamp(1, 8) as u8,
                    thumb_path: thumb.map(PathBuf::from),
                })
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Photo {photo_id} not found")))
    }

    pub fn query_photos(&self, query: &PhotoQuery) -> AppResult<PhotoQueryResult> {
        let mut clauses: Vec<String> = Vec::new();
        let mut sql_params: Vec<rusqlite::types::Value> = Vec::new();

        if let Some(folder_id) = query.folder_id {
            clauses.push("p.folder_id = ?".to_string());
            sql_params.push(folder_id.into());
        }
        if let Some(album_id) = query.album_id {
            clauses.push(
                "EXISTS (SELECT 1 FROM album_photos ap WHERE ap.photo_id = p.id AND ap.album_id = ?)"
                    .to_string(),
            );
            sql_params.push(album_id.into());
        }
        if query.favorites_only == Some(true) {
            clauses.push("p.is_favorite = 1".to_string());
        }
        if let Some(min_rating) = query.min_rating {
            clauses.push("p.rating >= ?".to_string());
            sql_params.push(min_rating.into());
        }
        if let Some(ref tag) = query.tag {
            let trimmed = tag.trim().to_lowercase();
            if !trimmed.is_empty() {
                clauses.push(
                    "EXISTS (SELECT 1 FROM photo_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.photo_id = p.id AND LOWER(t.name) = ?)"
                        .to_string(),
                );
                sql_params.push(trimmed.into());
            }
        }
        if let Some(ref exts) = query.extensions {
            if exts.is_empty() {
                clauses.push("1 = 0".to_string());
            } else {
                let placeholders = vec!["?"; exts.len()].join(", ");
                clauses.push(format!("p.extension IN ({placeholders})"));
                for ext in exts {
                    sql_params.push(ext.trim().to_ascii_lowercase().into());
                }
            }
        }
        if let Some(ref search) = query.search {
            let trimmed = search.trim();
            if !trimmed.is_empty() {
                // [OPTIMASI-#2] Escape wildcard LIKE agar input '%' atau '_' dicocokkan literal.
                let pattern = format!("%{}%", escape_like_pattern(trimmed));
                clauses.push(
                    "(p.file_name LIKE ? ESCAPE '\\' OR COALESCE(p.camera_make, '') LIKE ? ESCAPE '\\' OR COALESCE(p.camera_model, '') LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM photo_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.photo_id = p.id AND t.name LIKE ? ESCAPE '\\'))"
                        .to_string(),
                );
                sql_params.push(pattern.clone().into());
                sql_params.push(pattern.clone().into());
                sql_params.push(pattern.clone().into());
                sql_params.push(pattern.into());
            }
        }

        let where_sql = if clauses.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", clauses.join(" AND "))
        };

        let order_col = match query.sort_by.unwrap_or(PhotoSortField::TakenAt) {
            PhotoSortField::TakenAt => "p.taken_at",
            PhotoSortField::ModifiedAt => "p.modified_at",
            PhotoSortField::FileName => "p.file_name COLLATE NOCASE",
            PhotoSortField::SizeBytes => "p.size_bytes",
        };
        let order_dir = match query.sort_dir.unwrap_or(SortDirection::Desc) {
            SortDirection::Asc => "ASC",
            SortDirection::Desc => "DESC",
        };

        let conn = self.read_lock()?;
        let count_sql = format!("SELECT COUNT(*) FROM photos p {where_sql}");
        let total: i64 = conn.query_row(
            &count_sql,
            rusqlite::params_from_iter(sql_params.iter()),
            |row| row.get(0),
        )?;

        let limit = query.limit.unwrap_or(500).clamp(1, 50_000);
        let offset = query.offset.unwrap_or(0).max(0);
        let mut page_params = sql_params;
        page_params.push(limit.into());
        page_params.push(offset.into());

        let select_sql = format!(
            "SELECT p.id, p.folder_id, p.path, p.file_name, p.extension, p.size_bytes,
                    p.width, p.height, p.orientation, p.taken_at, p.modified_at,
                    p.is_favorite, p.rating, p.camera_make, p.camera_model, p.duration_ms
             FROM photos p
             {where_sql}
             ORDER BY {order_col} {order_dir}, p.id {order_dir}
             LIMIT ? OFFSET ?"
        );

        let mut stmt = conn.prepare(&select_sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(page_params.iter()), |row| {
            let fav_int: i64 = row.get(11)?;
            Ok(PhotoItem {
                id: row.get(0)?,
                folder_id: row.get(1)?,
                path: row.get(2)?,
                file_name: row.get(3)?,
                extension: row.get(4)?,
                size_bytes: row.get(5)?,
                width: row.get(6)?,
                height: row.get(7)?,
                orientation: row.get(8)?,
                taken_at: row.get(9)?,
                modified_at: row.get(10)?,
                duration_ms: row.get(15)?,
                is_favorite: fav_int != 0,
                rating: row.get(12)?,
                camera_make: row.get(13)?,
                camera_model: row.get(14)?,
            })
        })?;
        let items = rows.collect::<Result<Vec<_>, _>>()?;
        Ok(PhotoQueryResult { items, total })
    }

    pub fn get_photo_item(&self, photo_id: i64) -> AppResult<PhotoItem> {
        Ok(self.get_photo_detail(photo_id)?.item)
    }

    pub fn get_photo_detail(&self, photo_id: i64) -> AppResult<PhotoDetail> {
        let conn = self.read_lock()?;
        let mut detail = conn
            .query_row(
                "SELECT id, folder_id, path, file_name, extension, size_bytes,
                        width, height, orientation, taken_at, modified_at,
                        is_favorite, rating, camera_make, camera_model,
                        lens_model, iso, aperture, shutter_speed, focal_length,
                        gps_lat, gps_lng, description, duration_ms
                 FROM photos WHERE id = ?1",
                params![photo_id],
                |row| {
                    let fav_int: i64 = row.get(11)?;
                    Ok(PhotoDetail {
                        item: PhotoItem {
                            id: row.get(0)?,
                            folder_id: row.get(1)?,
                            path: row.get(2)?,
                            file_name: row.get(3)?,
                            extension: row.get(4)?,
                            size_bytes: row.get(5)?,
                            width: row.get(6)?,
                            height: row.get(7)?,
                            orientation: row.get(8)?,
                            taken_at: row.get(9)?,
                            modified_at: row.get(10)?,
                            duration_ms: row.get(23)?,
                            is_favorite: fav_int != 0,
                            rating: row.get(12)?,
                            camera_make: row.get(13)?,
                            camera_model: row.get(14)?,
                        },
                        lens_model: row.get(15)?,
                        iso: row.get(16)?,
                        aperture: row.get(17)?,
                        shutter_speed: row.get(18)?,
                        focal_length: row.get(19)?,
                        gps_lat: row.get(20)?,
                        gps_lng: row.get(21)?,
                        description: row.get(22)?,
                        tags: Vec::new(),
                    })
                },
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("Photo {photo_id} not found")))?;

        let mut stmt = conn.prepare(
            "SELECT t.name FROM tags t
             JOIN photo_tags pt ON pt.tag_id = t.id
             WHERE pt.photo_id = ?1
             ORDER BY t.name ASC",
        )?;
        let tag_rows = stmt.query_map(params![photo_id], |row| row.get(0))?;
        detail.tags = tag_rows.collect::<Result<Vec<String>, _>>()?;
        Ok(detail)
    }

    pub fn set_favorite(&self, photo_id: i64, favorite: bool) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE photos SET is_favorite = ?1 WHERE id = ?2",
            params![i64::from(favorite), photo_id],
        )?;
        Ok(())
    }

    pub fn set_rating(&self, photo_id: i64, rating: i64) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE photos SET rating = ?1 WHERE id = ?2",
            params![rating.clamp(0, 5), photo_id],
        )?;
        Ok(())
    }

    pub fn set_tags(&self, photo_id: i64, tags: &[String]) -> AppResult<()> {
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM photo_tags WHERE photo_id = ?1",
            params![photo_id],
        )?;
        for raw in tags {
            let name = raw.trim();
            if name.is_empty() {
                continue;
            }
            tx.execute(
                "INSERT OR IGNORE INTO tags (name) VALUES (?1)",
                params![name],
            )?;
            let tag_id: i64 =
                tx.query_row("SELECT id FROM tags WHERE name = ?1", params![name], |r| {
                    r.get(0)
                })?;
            tx.execute(
                "INSERT OR IGNORE INTO photo_tags (photo_id, tag_id) VALUES (?1, ?2)",
                params![photo_id, tag_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn list_albums(&self) -> AppResult<Vec<AlbumItem>> {
        let conn = self.read_lock()?;
        let mut stmt = conn.prepare(
            "SELECT a.id, a.name,
                    COALESCE(a.cover_photo_id, (SELECT ap.photo_id FROM album_photos ap WHERE ap.album_id = a.id ORDER BY ap.position ASC LIMIT 1)) as cover,
                    (SELECT COUNT(*) FROM album_photos ap WHERE ap.album_id = a.id) as photo_count,
                    a.created_at
             FROM albums a ORDER BY a.created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(AlbumItem {
                id: row.get(0)?,
                name: row.get(1)?,
                cover_photo_id: row.get(2)?,
                photo_count: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn create_album(&self, name: &str) -> AppResult<AlbumItem> {
        let clean = name.trim();
        if clean.is_empty() {
            return Err(AppError::InvalidPath(
                "Album name cannot be empty".to_string(),
            ));
        }
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO albums (name, created_at) VALUES (?1, ?2)",
            params![clean, now],
        )?;
        let id = conn.last_insert_rowid();
        Ok(AlbumItem {
            id,
            name: clean.to_string(),
            cover_photo_id: None,
            photo_count: 0,
            created_at: now,
        })
    }

    pub fn rename_album(&self, album_id: i64, name: &str) -> AppResult<()> {
        let clean = name.trim();
        if clean.is_empty() {
            return Err(AppError::InvalidPath(
                "Album name cannot be empty".to_string(),
            ));
        }
        let conn = self.lock()?;
        conn.execute(
            "UPDATE albums SET name = ?1 WHERE id = ?2",
            params![clean, album_id],
        )?;
        Ok(())
    }

    pub fn delete_album(&self, album_id: i64) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM albums WHERE id = ?1", params![album_id])?;
        Ok(())
    }

    pub fn add_photos_to_album(&self, album_id: i64, photo_ids: &[i64]) -> AppResult<()> {
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        for (idx, photo_id) in photo_ids.iter().enumerate() {
            tx.execute(
                "INSERT OR IGNORE INTO album_photos (album_id, photo_id, position) VALUES (?1, ?2, ?3)",
                params![album_id, photo_id, idx as i64],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn remove_photos_from_album(&self, album_id: i64, photo_ids: &[i64]) -> AppResult<()> {
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        for photo_id in photo_ids {
            tx.execute(
                "DELETE FROM album_photos WHERE album_id = ?1 AND photo_id = ?2",
                params![album_id, photo_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn set_album_cover(&self, album_id: i64, photo_id: Option<i64>) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "UPDATE albums SET cover_photo_id = ?1 WHERE id = ?2",
            params![photo_id, album_id],
        )?;
        Ok(())
    }

    pub fn update_photo_path(
        &self,
        photo_id: i64,
        new_path: &Path,
        new_folder_id: Option<i64>,
    ) -> AppResult<()> {
        let clean = normalize_windows_path(new_path);
        let path_str = clean.to_string_lossy().to_string();
        let file_name = clean
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();
        let conn = self.lock()?;
        if let Some(fid) = new_folder_id {
            conn.execute(
                "UPDATE photos SET path = ?1, file_name = ?2, folder_id = ?3 WHERE id = ?4",
                params![path_str, file_name, fid, photo_id],
            )?;
        } else {
            conn.execute(
                "UPDATE photos SET path = ?1, file_name = ?2 WHERE id = ?3",
                params![path_str, file_name, photo_id],
            )?;
        }
        Ok(())
    }

    pub fn delete_photos_by_ids(&self, photo_ids: &[i64]) -> AppResult<usize> {
        let mut conn = self.lock()?;
        let tx = conn.transaction()?;
        let mut removed = 0usize;
        for id in photo_ids {
            removed += tx.execute("DELETE FROM photos WHERE id = ?1", params![id])?;
        }
        tx.commit()?;
        Ok(removed)
    }

    pub fn update_video_duration_ms(&self, photo_id: i64, duration_ms: i64) -> AppResult<()> {
        if duration_ms <= 0 {
            return Ok(());
        }
        let conn = self.lock()?;
        conn.execute(
            "UPDATE photos SET duration_ms = ?1 WHERE id = ?2",
            params![duration_ms, photo_id],
        )?;
        Ok(())
    }

    pub fn save_video_playback_state(&self, state: &VideoPlaybackState) -> AppResult<()> {
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO video_playback_state (
                photo_id, position_sec, duration_sec, playback_rate, aspect_ratio, crop_mode, sub_track_id, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(photo_id) DO UPDATE SET
                position_sec = excluded.position_sec,
                duration_sec = excluded.duration_sec,
                playback_rate = excluded.playback_rate,
                aspect_ratio = excluded.aspect_ratio,
                crop_mode = excluded.crop_mode,
                sub_track_id = excluded.sub_track_id,
                updated_at = excluded.updated_at",
            params![
                state.photo_id,
                state.position_sec.max(0.0),
                state.duration_sec.max(0.0),
                state.playback_rate.clamp(0.1, 16.0),
                state.aspect_ratio,
                state.crop_mode,
                state.sub_track_id,
                now
            ],
        )?;
        Ok(())
    }

    pub fn get_video_playback_state(&self, photo_id: i64) -> AppResult<Option<VideoPlaybackState>> {
        let conn = self.read_lock()?;
        conn.query_row(
            "SELECT photo_id, position_sec, duration_sec, playback_rate, aspect_ratio, crop_mode, sub_track_id, updated_at
             FROM video_playback_state WHERE photo_id = ?1",
            params![photo_id],
            |row| {
                Ok(VideoPlaybackState {
                    photo_id: row.get(0)?,
                    position_sec: row.get(1)?,
                    duration_sec: row.get(2)?,
                    playback_rate: row.get(3)?,
                    aspect_ratio: row.get(4)?,
                    crop_mode: row.get(5)?,
                    sub_track_id: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            },
        )
        .optional()
        .map_err(AppError::from)
    }

    pub fn list_video_bookmarks(&self, photo_id: i64) -> AppResult<Vec<VideoBookmark>> {
        let conn = self.read_lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, photo_id, time_sec, label, created_at
             FROM video_bookmarks WHERE photo_id = ?1 ORDER BY time_sec ASC, id ASC",
        )?;
        let rows = stmt.query_map(params![photo_id], |row| {
            Ok(VideoBookmark {
                id: row.get(0)?,
                photo_id: row.get(1)?,
                time_sec: row.get(2)?,
                label: row.get(3)?,
                created_at: row.get(4)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(AppError::from)
    }

    pub fn add_video_bookmark(
        &self,
        photo_id: i64,
        time_sec: f64,
        label: &str,
    ) -> AppResult<VideoBookmark> {
        let now = now_ms();
        let clean = label.trim();
        let final_label = if clean.is_empty() {
            "Bookmark".to_string()
        } else {
            clean.to_string()
        };
        let safe_time = if time_sec.is_finite() && time_sec >= 0.0 {
            time_sec
        } else {
            0.0
        };
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO video_bookmarks (photo_id, time_sec, label, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![photo_id, safe_time, final_label, now],
        )?;
        let id = conn.last_insert_rowid();
        Ok(VideoBookmark {
            id,
            photo_id,
            time_sec: safe_time,
            label: final_label,
            created_at: now,
        })
    }

    pub fn rename_video_bookmark(&self, bookmark_id: i64, label: &str) -> AppResult<()> {
        let clean = label.trim();
        if clean.is_empty() {
            return Err(AppError::InvalidPath(
                "Bookmark label cannot be empty".to_string(),
            ));
        }
        let conn = self.lock()?;
        conn.execute(
            "UPDATE video_bookmarks SET label = ?1 WHERE id = ?2",
            params![clean, bookmark_id],
        )?;
        Ok(())
    }

    pub fn delete_video_bookmark(&self, bookmark_id: i64) -> AppResult<()> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM video_bookmarks WHERE id = ?1",
            params![bookmark_id],
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::ExtractedMetadata;

    fn dummy_meta() -> ExtractedMetadata {
        ExtractedMetadata {
            width: 100,
            height: 100,
            orientation: 1,
            taken_at: 1000,
            modified_at: 1000,
            duration_ms: None,
            size_bytes: 123,
            camera_make: None,
            camera_model: None,
            lens_model: None,
            iso: None,
            aperture: None,
            shutter_speed: None,
            focal_length: None,
            gps_lat: None,
            gps_lng: None,
        }
    }

    #[test]
    fn remove_photo_by_path_matches_unc_and_plain_variants() {
        let dir = std::env::temp_dir().join(format!("vistra_test_{}", now_ms()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = LibraryDb::open(&dir.join("test.db")).unwrap();
        let folder = db.add_folder(&dir).unwrap();

        let photo_path = PathBuf::from(r"\\?\C:\FakePictures\photo.jpg");
        db.upsert_photo(folder.id, &photo_path, &dummy_meta(), None).unwrap();

        let plain_path = PathBuf::from(r"C:\fakepictures\photo.jpg");
        let removed = db.remove_photo_by_path(&plain_path).unwrap();
        assert_eq!(removed, 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn remove_photos_in_dir_and_prune_missing_photos_work() {
        let dir = std::env::temp_dir().join(format!("vistra_prune_{}", now_ms()));
        let sub = dir.join("sub");
        std::fs::create_dir_all(&sub).unwrap();
        let existing_file = dir.join("keep.jpg");
        let missing_file = dir.join("gone.jpg");
        let sub_file = sub.join("nested.jpg");
        std::fs::write(&existing_file, b"ok").unwrap();

        let db = LibraryDb::open(&dir.join("test.db")).unwrap();
        let folder = db.add_folder(&dir).unwrap();

        let can_keep = std::fs::canonicalize(&existing_file).unwrap();
        db.upsert_photo(folder.id, &can_keep, &dummy_meta(), None).unwrap();
        db.upsert_photo(folder.id, &missing_file, &dummy_meta(), None).unwrap();
        db.upsert_photo(folder.id, &sub_file, &dummy_meta(), None).unwrap();

        let dir_removed = db.remove_photos_in_dir(&sub).unwrap();
        assert_eq!(dir_removed, 1);

        let pruned = db.prune_missing_photos().unwrap();
        assert_eq!(pruned, 1);

        let remaining = db.list_paths_for_folder(folder.id).unwrap();
        assert_eq!(remaining.len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn query_photos_empty_extensions_returns_empty_not_all() {
        let dir = std::env::temp_dir().join(format!("vistra_empty_ext_{}", now_ms()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = LibraryDb::open(&dir.join("test.db")).unwrap();
        let folder = db.add_folder(&dir).unwrap();
        db.upsert_photo(folder.id, &dir.join("a.jpg"), &dummy_meta(), None).unwrap();
        db.upsert_photo(folder.id, &dir.join("b.mp4"), &dummy_meta(), None).unwrap();

        let res = db
            .query_photos(&PhotoQuery {
                extensions: Some(Vec::new()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(res.total, 0);
        assert!(res.items.is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn playback_state_and_bookmarks_roundtrip() {
        let dir = std::env::temp_dir().join(format!("vistra_vlc_db_{}", now_ms()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = LibraryDb::open(&dir.join("test.db")).unwrap();
        let folder = db.add_folder(&dir).unwrap();
        let pid = db
            .upsert_photo(folder.id, &dir.join("clip.mp4"), &dummy_meta(), None)
            .unwrap();

        db.save_video_playback_state(&VideoPlaybackState {
            photo_id: pid,
            position_sec: 42.5,
            duration_sec: 120.0,
            playback_rate: 1.5,
            aspect_ratio: "16:9".to_string(),
            crop_mode: "default".to_string(),
            sub_track_id: Some("emb-0".to_string()),
            updated_at: 0,
        })
        .unwrap();

        let loaded = db.get_video_playback_state(pid).unwrap().expect("saved state");
        assert!((loaded.position_sec - 42.5).abs() < 0.01);
        assert_eq!(loaded.aspect_ratio, "16:9");

        let bm = db.add_video_bookmark(pid, 15.25, "Intro").unwrap();
        assert_eq!(bm.label, "Intro");
        db.rename_video_bookmark(bm.id, "Opening").unwrap();
        let list = db.list_video_bookmarks(pid).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].label, "Opening");
        db.delete_video_bookmark(bm.id).unwrap();
        assert!(db.list_video_bookmarks(pid).unwrap().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }
}

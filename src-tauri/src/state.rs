use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, RwLock as StdRwLock};
use tokio::sync::{RwLock, Semaphore};

use crate::library::db::LibraryDb;
use crate::library::watcher::LibraryWatcher;

/// Shared application state managed by Tauri.
pub struct AppState {
    pub launch_args: Arc<RwLock<Vec<String>>>,
    pub db: LibraryDb,
    pub cache_dir: PathBuf,
    pub watcher: Arc<Mutex<Option<LibraryWatcher>>>,
    pub pc_scan_cancel: Arc<AtomicBool>,
    pub thumb_semaphore: Arc<Semaphore>,
    pub image_path_cache: Arc<StdRwLock<HashMap<i64, PathBuf>>>,
    pub unavailable_video_thumbs: Arc<Mutex<HashSet<i64>>>,
}

impl AppState {
    pub fn new(initial_args: Vec<String>, db: LibraryDb, cache_dir: PathBuf) -> Self {
        let concurrency = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4)
            .clamp(2, 8);
        Self {
            launch_args: Arc::new(RwLock::new(initial_args)),
            db,
            cache_dir,
            watcher: Arc::new(Mutex::new(None)),
            pc_scan_cancel: Arc::new(AtomicBool::new(false)),
            thumb_semaphore: Arc::new(Semaphore::new(concurrency)),
            image_path_cache: Arc::new(StdRwLock::new(HashMap::new())),
            unavailable_video_thumbs: Arc::new(Mutex::new(HashSet::new())),
        }
    }
}

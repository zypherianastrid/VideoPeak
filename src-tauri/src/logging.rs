use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;

struct LoggerState {
    path: PathBuf,
    file: Mutex<File>,
}

static LOGGER: OnceLock<LoggerState> = OnceLock::new();

pub fn init_logging(log_dir: &Path) {
    if LOGGER.get().is_some() {
        return;
    }
    if fs::create_dir_all(log_dir).is_err() {
        return;
    }
    let path = log_dir.join("vistra.log");
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() >= MAX_LOG_BYTES {
            let rotated = log_dir.join("vistra.log.1");
            let _ = fs::remove_file(&rotated);
            let _ = fs::rename(&path, &rotated);
        }
    }
    if let Ok(file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = LOGGER.set(LoggerState {
            path,
            file: Mutex::new(file),
        });
    }
}

fn write_log(level: &str, message: &str) {
    let Some(state) = LOGGER.get() else {
        return;
    };
    let ts_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    if let Ok(mut guard) = state.file.lock() {
        if guard.metadata().is_ok_and(|m| m.len() >= MAX_LOG_BYTES) {
            let backup = state.path.with_extension("log.1");
            let _ = fs::remove_file(&backup);
            let _ = fs::rename(&state.path, &backup);
            if let Ok(fresh) = OpenOptions::new().create(true).append(true).open(&state.path) {
                *guard = fresh;
            }
        }
        let _ = writeln!(guard, "[{ts_ms}] [{level}] {message}");
    }
}

pub fn log_info(message: &str) {
    write_log("INFO", message);
}

pub fn log_warn(message: &str) {
    write_log("WARN", message);
}

pub fn log_error(message: &str) {
    write_log("ERROR", message);
}

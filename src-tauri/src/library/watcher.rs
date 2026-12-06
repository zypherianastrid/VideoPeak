use std::collections::HashSet;
use std::path::{Path, PathBuf};

use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;

use crate::error::AppResult;
use crate::library::indexer::is_supported_media;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LibraryChangedKind {
    Created,
    Modified,
    Removed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryChangedEvent {
    pub kind: LibraryChangedKind,
    pub paths: Vec<String>,
}

pub struct LibraryWatcher {
    watcher: RecommendedWatcher,
    watched: HashSet<PathBuf>,
}

impl LibraryWatcher {
    pub fn new<F>(on_change: F) -> AppResult<Self>
    where
        F: Fn(LibraryChangedEvent) + Send + Sync + 'static,
    {
        let watcher = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                if let Ok(event) = res {
                    let kind = match event.kind {
                        EventKind::Create(_) => Some(LibraryChangedKind::Created),
                        EventKind::Modify(notify::event::ModifyKind::Name(
                            notify::event::RenameMode::From,
                        )) => Some(LibraryChangedKind::Removed),
                        EventKind::Modify(notify::event::ModifyKind::Name(
                            notify::event::RenameMode::To,
                        )) => Some(LibraryChangedKind::Created),
                        EventKind::Modify(_) => Some(LibraryChangedKind::Modified),
                        EventKind::Remove(_) => Some(LibraryChangedKind::Removed),
                        _ => None,
                    };
                    if let Some(kind) = kind {
                        let paths: Vec<String> = event
                            .paths
                            .into_iter()
                            .filter(|p| {
                                is_supported_media(p)
                                    || (kind != LibraryChangedKind::Created && !p.exists())
                            })
                            .map(|p| p.to_string_lossy().to_string())
                            .collect();
                        if !paths.is_empty() {
                            on_change(LibraryChangedEvent { kind, paths });
                        }
                    }
                }
            },
            Config::default(),
        )?;

        Ok(Self {
            watcher,
            watched: HashSet::new(),
        })
    }

    pub fn watch(&mut self, dir: &Path) -> AppResult<()> {
        self.watch_with_mode(dir, true)
    }

    pub fn watch_with_mode(&mut self, dir: &Path, recursive: bool) -> AppResult<()> {
        let canonical = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
        if canonical.is_dir() {
            if self.watched.contains(&canonical) {
                let _ = self.watcher.unwatch(&canonical);
            }
            let mode = if recursive {
                RecursiveMode::Recursive
            } else {
                RecursiveMode::NonRecursive
            };
            self.watcher.watch(&canonical, mode)?;
            self.watched.insert(canonical);
        }
        Ok(())
    }

    pub fn unwatch(&mut self, dir: &Path) -> AppResult<()> {
        let canonical = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
        if self.watched.remove(&canonical) {
            let _ = self.watcher.unwatch(&canonical);
        }
        Ok(())
    }
}

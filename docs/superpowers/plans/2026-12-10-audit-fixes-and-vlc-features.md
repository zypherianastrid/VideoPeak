# Audit Remediation & VLC-Grade Video Player Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all 35 findings in `mediapeak_audit_lengkap.md` and implement VLC's video player features and user behaviors (excluding VLC's UI) inside MediaPeak's WebView2 + Web Audio + CSS/SVG/Canvas + Rust/SQLite architecture.

**Architecture:** Harden the Rust/Tauri backend first (path normalization, SQLite read/write split + playback/bookmark tables, protocol anti-OOM & CORS, subtitle/chapter caching, security commands, DWM Mica, logging). Then update the gallery/shell/i18n layer, build pure TypeScript VLC DSP/effects/shortcut modules, and refactor `VideoPlayer` into isolated subcomponents (`VideoStage`, `VideoSeekSection`, `VideoSubtitleLayer`, `VideoOsdLayer`, `EffectsPopover`, `BookmarkPopover`, `GoToTimeDialog`) to eliminate 60–144 Hz re-renders while adding full VLC behaviors.

**Tech Stack:** Rust, Tauri 2, rusqlite (WAL), Windows FFI (`shell32`, `dwmapi`, `user32`), React 19, TypeScript 5.7, Zustand 5, CSS Modules, Web Audio API, HTML5 `<video>`, Python + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-audit-fixes-and-vlc-features-design.md`

## Global Constraints

- Zero native HTML interactive elements (`<button>`, `<input>`, `<select>`, `<textarea>`, `<option>`, `<dialog>`, `<details>`, `<progress>`) anywhere in React DOM (enforced by `assert_no_native_interactive`).
- Preserve all existing `data-testid`s and `"Audio Boost"` label inside `video-advanced-panel` used by existing Playwright tests.
- Every test cycle runs syntax checks (`python -m py_compile`, `npm run typecheck`, `cargo check`) before test execution.
- Follow `unslop` direction (`calm, exact, tactile`; 4px spacing grid; graphite ramp `#090b10` / `#141416` / `#19191c`; single easing `cubic-bezier(0.22, 1, 0.36, 1)`; `tabular-nums` on all numbers/timecodes).
- Single-source media extensions from `src/lib/ipc/mediaTypes.ts` (18 images, 15 videos).

## Review Focus

- `\\?\` and `\\?\UNC\` paths stored in legacy `mediapeak.db` or returned by `fs::canonicalize()` must normalize cleanly without unique-constraint crashes during DB startup migration or Win32 `SHCreateItemFromParsingName` / `SystemParametersInfoW` / `explorer` calls.
- `query_photos` with `extensions: Some(vec![])` (e.g., `Video` tab + `JPG` filter) must return `0` items (`1 = 0`) rather than all media.
- Non-range HTTP requests to `mediapeak://image/{id}` for multi-GB videos must return capped `206` chunks instead of reading entire files into RAM.
- Attaching `AudioContext.createMediaElementSource(video)` before a user gesture (e.g., `resumePlaybackMode: "always"`) must not leave audio silenced in WebView2's `"suspended"` state.
- Right-button mouse gestures (`>= 30px` drag) must suppress `contextmenu` on release while `< 30px` right-clicks still open the dark `ContextMenu`.

---

### Task 1: Windows Path Normalization, Video Duration Parsing & DB Split/Persistence

**Files:**
- Create: `src-tauri/src/library/path_util.rs`
- Modify: `src-tauri/src/library/mod.rs:1-7`
- Modify: `src-tauri/src/library/db.rs:137-385, 723-926, 1102-1185`
- Modify: `src-tauri/src/library/file_ops.rs:328-405`
- Modify: `src-tauri/src/library/indexer.rs:163-191, 285-295, 438-450`
- Modify: `src-tauri/src/library/watcher.rs:79-102`
- Modify: `src-tauri/src/metadata/mod.rs:11-28, 190-245`
- Modify: `src-tauri/src/commands/imaging.rs:98-105`
- Modify: `src-tauri/src/commands/library.rs` (add playback state & bookmark IPC commands)
- Test: `src-tauri/src/library/db.rs` (`#[cfg(test)]`), `src-tauri/tests/backend_audit_fixes.rs`

**Interfaces:**
- Produces in `path_util.rs`: `pub fn normalize_windows_path(path: &Path) -> PathBuf`, `pub fn canonicalize_clean(path: &Path) -> PathBuf`
- Produces in `metadata/mod.rs`: `ExtractedMetadata.duration_ms: Option<i64>` and `pub fn probe_video_duration_ms(path: &Path) -> Option<i64>` (MP4 `mvhd` + MKV/WebM `Segment/Info/Duration`)
- Produces in `db.rs`:
  - `PhotoItem.duration_ms: Option<i64>`
  - `VideoPlaybackState { photo_id: i64, position_sec: f64, duration_sec: f64, playback_rate: f64, aspect_ratio: String, crop_mode: String, sub_track_id: Option<String>, updated_at: i64 }`
  - `VideoBookmark { id: i64, photo_id: i64, time_sec: f64, label: String, created_at: i64 }`
  - `LibraryDb` split `write_conn: Arc<Mutex<Connection>>` + `read_conn: Arc<Mutex<Connection>>` (`PRAGMA query_only = ON`)
  - Methods: `save_video_playback_state`, `get_video_playback_state`, `update_video_duration_ms`, `list_video_bookmarks`, `add_video_bookmark`, `rename_video_bookmark`, `delete_video_bookmark`

- [ ] **Step 1: Write failing Rust tests in `src-tauri/src/library/db.rs` and `src-tauri/src/library/path_util.rs`**
  - Test `normalize_windows_path` on `r"\\?\C:\Media\clip.mp4"`, `r"\\?\UNC\nas\share\clip.mp4"`, and plain `r"C:\Media\clip.mp4"`.
  - Test `LibraryDb::query_photos` with `extensions: Some(vec![])` asserts `total == 0` and `items.is_empty()` when DB has both `.jpg` and `.mp4`.
  - Test `save_video_playback_state` / `get_video_playback_state` and `add_video_bookmark` / `list_video_bookmarks` / `delete_video_bookmark` roundtrips.
  - Test `probe_video_duration_ms` on minimal synthetic MP4 `mvhd` and MKV `Info/Duration` buffers.
- [ ] **Step 2: Run `cargo test` in `src-tauri/` to verify new tests fail**
  - Run: `cargo test --lib` in `src-tauri/` -> Expected: FAIL (missing modules/fields/methods).
- [ ] **Step 3: Implement `path_util.rs`, `duration_ms` parser, DB read/write split, `1 = 0` empty-extensions guard, legacy `\\?\` DB cleanup migration, and persistence tables**
  - Strip `\\?\UNC\` -> `\\` and `\\?\` -> `""` in `normalize_windows_path`; wire `canonicalize_clean` into `db.rs`, `file_ops.rs` (`open_external_path_sync`, `set_wallpaper_sync`), `indexer.rs`, `watcher.rs`, `commands/imaging.rs`.
  - In `db.rs::init_schema`, add `ALTER TABLE photos ADD COLUMN duration_ms INTEGER` if missing, normalize legacy `\\?\` rows safely, and create `video_playback_state` and `video_bookmarks` tables.
  - Open `read_conn` with `WAL`, `busy_timeout(5000ms)`, `query_only = ON` (reusing `write_conn` only when `:memory:`) and route read queries through `self.read_lock()`.
  - Add Tauri commands `get_video_playback_state`, `save_video_playback_state`, `set_video_duration_ms`, `list_video_bookmarks`, `add_video_bookmark`, `rename_video_bookmark`, `delete_video_bookmark` in `commands/library.rs`.
- [ ] **Step 4: Run `cargo test` to verify pass**
  - Run: `cargo test` in `src-tauri/` -> Expected: PASS (all unit + integration tests).

---

### Task 2: Protocol Anti-OOM, CORS Hardening, FFmpeg No-Window, Subtitle/Chapter Cache & Diagnostic Logging

**Files:**
- Modify: `src-tauri/Cargo.toml` (add `log = "0.4"`, `env_logger`/`fern` or simple rotating file logger module in `src-tauri/src/logging.rs`)
- Create: `src-tauri/src/logging.rs`
- Modify: `src-tauri/src/library/thumbnail.rs:207-356`
- Modify: `src-tauri/src/protocol.rs:162-275, 295-321`
- Modify: `src-tauri/src/library/subtitle.rs:350-656, 853-868`
- Modify: `src-tauri/src/commands/library.rs:238-248, 381-393`
- Modify: `src-tauri/src/lib.rs:61-281`

**Interfaces:**
- Produces in `subtitle.rs`:
  - `VideoChapter { title: String, start_sec: f64 }`
  - `VideoSubtitleAndChapterBundle { tracks: Vec<SubtitleTrack>, chapters: Vec<VideoChapter> }`
  - `pub fn extract_video_subtitles_cached(video_path: &Path, cache_dir: &Path) -> AppResult<Vec<SubtitleTrack>>`
  - `pub fn extract_video_chapters_cached(video_path: &Path, cache_dir: &Path) -> AppResult<Vec<VideoChapter>>`
- Produces in `lib.rs`: `fn allowed_cors_origin(origin: Option<&str>) -> Option<&'static str>`

- [ ] **Step 1: Write failing Rust tests in `protocol.rs`, `subtitle.rs`, `thumbnail.rs`, and `lib.rs`**
  - `protocol.rs`: test non-range request to video file returns `status == 206` with `bytes.len() <= MAX_RANGE_CHUNK_BYTES` and valid `Content-Range` (`PERF-03`).
  - `subtitle.rs`: test `extract_video_subtitles_cached` writes cache file and returns cached result even after source bytes are touched without changing mtime/size (or via cache hit assertion), detects sibling `Subs/<stem>.srt`, and parses synthetic MKV `Chapters` (`0x1043A770`) (`PERF-06` + VLC chapters).
  - `lib.rs`: test `allowed_cors_origin` accepts `http://tauri.localhost`, `https://tauri.localhost`, `http://mediapeak.localhost`, `https://mediapeak.localhost`, and rejects `https://evil.example` (`SEC-04`).
- [ ] **Step 2: Run `cargo test` in `src-tauri/` to verify new tests fail**
  - Run: `cargo test --lib` -> Expected: FAIL.
- [ ] **Step 3: Implement fixes**
  - `thumbnail.rs`: pass `normalize_windows_path(source_path)` to `extract_shell_thumbnail` (`BUG-01`), log Win32 `HRESULT` failures via `log::warn!` (`PROD-02`), and add `.creation_flags(0x0800_0000)` (`CREATE_NO_WINDOW`) to `ffmpeg` commands (`PERF-04`).
  - `protocol.rs`: return capped `206` first chunk for non-range video or `> 32 MiB` files (`PERF-03`).
  - `commands/library.rs::clear_cache`: also clear `state.unavailable_video_thumbs` and `cache_dir/subtitles`.
  - `subtitle.rs`: implement disk JSON cache keyed by SHA-256 of `(normalized_path, mtime_ns, size_bytes)` under `cache_dir/subtitles/`, scan `Subs/` and `Subtitles/` subfolders for sidecars, and parse MKV `Chapters` (`ID_CHAPTERS`, `ID_EDITION_ENTRY`, `ID_CHAPTER_ATOM`, `ID_CHAPTER_TIME_START`, `ID_CHAPTER_DISPLAY`, `ID_CHAP_STRING`). Expose `get_video_chapters(photo_id)` command.
  - `lib.rs`: normalize watcher canonical paths (`BUG-01`), replace `Access-Control-Allow-Origin: *` with `allowed_cors_origin` (`SEC-04`), initialize rotating file logger in `app_local_data_dir()/logs/mediapeak.log` and log errors instead of silent `let _ = ...` (`PROD-02`).
- [ ] **Step 4: Run `cargo test` to verify pass**
  - Run: `cargo test` in `src-tauri/` -> Expected: PASS.

---

### Task 3: Security Hardening, `save_video_frame`, Native Win32 DWM Mica & Crate Rename (`UX-06`)

**Files:**
- Modify: `src-tauri/Cargo.toml:9, 19` (`photopeak_lib` -> `mediapeak_lib`, remove `protocol-asset`, add `tauri-plugin-updater` optional/scaffold or keep config ready)
- Modify: `src-tauri/src/main.rs` (`photopeak_lib::run()` -> `mediapeak_lib::run()`)
- Modify: `src-tauri/tests/*.rs` (update `use photopeak_lib::` -> `use mediapeak_lib::`)
- Modify: `src-tauri/tauri.conf.json` (disable `assetProtocol`, tighten CSP, `transparent: true`, remove opaque `backgroundColor`, updater scaffold)
- Modify: `src-tauri/capabilities/default.json` (remove `"fs:default"`)
- Modify: `src-tauri/src/theme.rs` (add `apply_window_mica(window: &WebviewWindow, enabled: bool)`)
- Modify: `src-tauri/src/commands/mod.rs` & `src-tauri/src/commands/library.rs` & `src-tauri/src/lib.rs`

**Interfaces:**
- Modifies `open_external_player(photo_id: i64, state, app)` — resolves from DB & verifies `is_supported_media` (`SEC-02`).
- Modifies `open_in_explorer(photo_id: Option<i64>, folder_id: Option<i64>, path: Option<String>, state)` — verifies membership in DB `photos`/`folders`, strips `\\?\` (`SEC-03`).
- Produces `save_video_frame(target_path: String, png_bytes: Vec<u8>)` — validates safe path, `.png` extension, PNG magic bytes `\x89PNG\r\n\x1a\n`, <= 64 MiB (`SEC-05`).
- Produces `set_window_mica(enabled: bool, app: AppHandle)` — applies Windows 11 `DwmSetWindowAttribute(DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_MAINWINDOW | DWMSBT_NONE)` (`UI-02`).
- Updates `src/lib/ipc/library.ts`, `src/lib/ipc/libraryAdapter.ts`, `src/lib/ipc/window.ts` matching new IPC signatures (`openInExplorer`, `openExternalPlayer`, `saveVideoFrame`, `setWindowMica`, playback state, bookmarks, chapters).

- [ ] **Step 1: Write failing Rust tests in `src-tauri/tests/backend_audit_fixes.rs`**
  - Test `save_video_frame_sync` rejects `.exe`/`.jpg`, traversal `../`, and non-PNG magic bytes, and writes valid PNG bytes.
  - Test `resolve_verified_explorer_target` rejects unregistered arbitrary paths and strips `\\?\`.
  - Test `resolve_verified_external_media` rejects non-media or missing DB IDs.
- [ ] **Step 2: Run `cargo test` in `src-tauri/` to verify failure**
  - Run: `cargo test --test backend_audit_fixes` -> Expected: FAIL.
- [ ] **Step 3: Implement security fixes, `apply_window_mica`, crate rename, and IPC adapter updates**
  - Update `Cargo.toml`, `main.rs`, `src-tauri/tests/*.rs`, `tauri.conf.json`, `capabilities/default.json`.
  - Implement `save_video_frame_sync`, DB-verified `open_in_explorer` & `open_external_player`, `apply_window_mica` in `theme.rs`, and register all new commands in `lib.rs`.
  - Update `src/lib/ipc/library.ts`, `src/lib/ipc/libraryAdapter.ts` (including browser mock playback state, bookmarks, chapters, and video duration mocks), `src/lib/ipc/window.ts`, and callers in `ViewerView.tsx`, `VirtualizedDateGrid.tsx`, `FoldersView.tsx`.
- [ ] **Step 4: Run `cargo test` and `npm run typecheck` to verify pass**
  - Run: `cargo test` in `src-tauri/` and `npm run typecheck` -> Expected: PASS.

---

### Task 4: Frontend Gallery Filter SSOT, Adaptive Grouping, Empty State CTAs, ErrorBoundary & Scroll Preservation

**Files:**
- Create: `src/components/ui/ErrorBoundary.tsx` & `src/components/ui/ErrorBoundary.module.css`
- Modify: `src/components/ui/index.ts`, `src/App.tsx`, `src/main.tsx`
- Modify: `src/stores/libraryStore.ts:15-92, 181-225` (add `gridGrouping`, `scrollTopByContext`, prune `filterExtensions` on `setMediaType`)
- Modify: `src/features/gallery/dateGrouping.ts` (add `groupPhotosAdaptive` supporting `"auto" | "day" | "month" | "flat"`)
- Modify: `src/features/gallery/VirtualizedDateGrid.tsx` (restore/save scroll offset, show video duration on `GridTile`, actionable empty state CTAs)
- Modify: `src/features/gallery/GalleryView.tsx` (derive `EXTENSION_FILTERS` dynamically from `IMAGE_EXTENSIONS`/`VIDEO_EXTENSIONS`, add grouping selector in grid options popover, pass empty state CTA handlers)
- Modify: `src/features/gallery/AlbumsView.tsx` (add primary *Buat album* CTA inside `albums-empty-state`)
- Modify: `src/features/gallery/FoldersView.tsx` (add primary *Tambah folder* & *Deteksi Semua Foto PC* CTAs inside `folders-empty-state`)
- Modify: `src/features/settings/SettingsView.tsx:311` (strip `\\?\` on displayed folder paths)
- Delete: `src/assets/logo/photopeak-*.svg`, `src/components/icons/PhotoPeakLogo.tsx` (`UX-06`)
- Modify: `src/components/layout/AppShell.tsx` (wrap views in `ErrorBoundary` + subtle view transition)

- [ ] **Step 1: Write `tests/test_audit_fixes.py` (Part 1: Filter intersection, dynamic extensions, empty state CTAs, adaptive grouping, ErrorBoundary)**
  - Verify `Video` tab shows video extensions in filter popover, and selecting incompatible state or `Video` + resetting works cleanly; verify `albums-empty-state` and `folders-empty-state` contain actionable CTA buttons; verify `gallery-empty-state` shows *Tambah folder* / *Reset filter*.
- [ ] **Step 2: Run `python -m py_compile tests/test_audit_fixes.py` and run script to verify RED**
  - Run: `python -m py_compile tests/test_audit_fixes.py` then `python tests/test_audit_fixes.py` -> Expected: FAIL (missing empty state CTAs / dynamic filter chips).
- [ ] **Step 3: Implement Task 4 changes**
  - Add `ErrorBoundary` (`PROD-01`), add toast error in `App.tsx::openFirstExternalPath` (`PROD-05`), fix `libraryStore.ts` + `GalleryView.tsx` filter SSOT (`BUG-02`, `BUG-04`), implement adaptive grouping + video duration badge (`UI-03`), empty state CTAs (`UI-04`), scroll preservation & view transition (`UI-07`), folder path strip (`BUG-03`), and remove unused `PhotoPeakLogo.tsx` & `photopeak-*.svg` (`UX-06`).
- [ ] **Step 4: Run syntax check, `npm run typecheck`, `npm run lint`, and `tests/test_audit_fixes.py` + `tests/test_tahap14_viewer_floating_filter_sidebar.py`**
  - Expected: PASS.

---

### Task 5: Immersive Video TitleBar & InfoPanel, Timecode Format, Icon Additions & Complete i18n

**Files:**
- Modify: `src/i18n/translations.ts` (add complete `id` & `en` dictionaries for `viewer`, `video`, `subtitle`, `vlc`, `errors`, `folders`, `albums`)
- Modify: `src/components/layout/TitleBar.tsx` & `src/components/layout/TitleBar.module.css` & `src/components/layout/AppShell.tsx` (immersive `#090b10` dark mode when `ViewerView` has active video)
- Modify: `src/features/viewer/ViewerInfoPanel.tsx` & `src/features/viewer/ViewerInfoPanel.module.css` (dark surface mode in video viewer + i18n)
- Modify: `src/features/viewer/videoHelpers.ts:219-227` (`formatTimecode(sec, { showTenths?, remaining? })` defaulting to `MM:SS` / `HH:MM:SS`)
- Modify: `src/components/ui/Icon.tsx` (add crisp 1.5px stroke icons for VLC actions: `stop`, `shuffle`, `bookmark`, `bookmark-filled`, `aspect`, `crop`, `zoom-in`, `zoom-out`, `equalizer`, `clock`)
- Modify: `src/hooks/useThemeSync.ts` (sync `setWindowMica(micaEnabled)` when `micaEnabled` changes)

- [ ] **Step 1: Verify `formatTimecode` & immersive dark `TitleBar` / `ViewerInfoPanel` in `tests/test_audit_fixes.py`**
  - Assert `titlebar` background is dark (`rgb(9, 11, 16)`) when VideoPlayer is open in Light Mode, while Photo Viewer keeps light theme (`test_tahap14` preserved).
  - Assert `viewer-info-panel` inside VideoPlayer has dark background (`luminance < 40`) in Light Mode.
  - Assert `video-timecode` renders `MM:SS` (no `.t` tenths flicker during normal playback).
- [ ] **Step 2: Implement Task 5 changes**
  - Update `translations.ts`, `TitleBar`, `ViewerInfoPanel`, `videoHelpers.ts`, `Icon.tsx`, `useThemeSync.ts`.
  - Check `tests/test_bugfixes_tahap6_instant_seek.py` against new `MM:SS` timecode (note: if `duration < 10s` in demo video, verify instant seek updates `video-timecode` or shows `MM:SS.t` during active seek drag so `!= "00:00.0"` or clean `MM:SS` assertion passes — actually showing `.t` *only* while actively scrubbing/frame-stepping matches `UI-05` *"tampilkan milidetik hanya jika pengguna berada dalam mode frame-stepping/trimming"* AND keeps `test_bugfixes_tahap6_instant_seek.py` 100% passing!).
- [ ] **Step 3: Run `npm run typecheck`, `npm run lint`, `test_tahap14_viewer_floating_filter_sidebar.py`, `test_bugfixes_tahap6_instant_seek.py`, and `test_bugfixes_tahap3_info_and_copy.py`**
  - Expected: PASS.

---

### Task 6: VLC Video Core Modules (Audio DSP Engine, Video Effects/Geometry, Shortcut Profiles)

**Files:**
- Create: `src/features/viewer/vlc/vlcTypes.ts` (types & constants for Aspect Ratios, Crop Ratios, Edge Crop, Zoom Presets, Video Effects, EQ 18 VLC Presets, Compressor, Spatializer, Stereo Modes, End Behaviors, Mouse Wheel/Gesture Modes)
- Create: `src/features/viewer/vlc/audioEngine.ts` (`VlcAudioEngine` managing `AudioContext`, `MediaElementAudioSourceNode`, `DelayNode`, 10-band `BiquadFilterNode`s, `DynamicsCompressorNode` + makeup gain, `ChannelSplitterNode`/`MergerNode` stereo matrix, `StereoPannerNode`, spatializer Haas crossfeed, and full `dispose()`)
- Create: `src/features/viewer/vlc/videoEffects.ts` (builds CSS `filter`, SVG filter matrix/gamma/posterize params, `clip-path` edge crop + aspect/crop geometry transform string, and Canvas snapshot parity renderer)
- Create: `src/features/viewer/vlc/gestures.ts` (pure state machine recognizing VLC 30px directional gestures: `L`, `R`, `U`, `D`, `LR`, `RL`, `UD`, `DU`, `UL`, `LU`, `RU`, `LD`, `RD`, `DR`)
- Modify: `src/stores/settingsStore.ts` (expand `ShortcutActionId` with grouped `general`/`photo`/`video` shortcuts, `shortcutProfile: "mediapeak" | "vlc"`, `applyShortcutProfile`, persisted global audio DSP state, `resumePlaybackMode`, `mouseWheelMode`, `mouseGestureTrigger`, `hudHideTimeoutMs`, `pauseOnMinimize`)

- [ ] **Step 1: Write unit/logic tests (`tests/test_vlc_core_logic.py` or Playwright test harness importing/exercising via browser) or verify TypeScript compilation + behavior**
  - Verify all 18 VLC EQ presets (`Flat`, `Classical`, `Club`, `Dance`, `Full bass`, `Full bass and treble`, `Full treble`, `Headphones`, `Large Hall`, `Live`, `Party`, `Pop`, `Reggae`, `Rock`, `Ska`, `Soft`, `Soft rock`, `Techno`) match `vlc-master/modules/audio_filter/equalizer_presets.h`.
  - Verify shortcut profile switch between `"mediapeak"` and `"vlc"` updates bindings cleanly without duplicate/broken defaults.
- [ ] **Step 2: Implement `vlcTypes.ts`, `audioEngine.ts`, `videoEffects.ts`, `gestures.ts`, and `settingsStore.ts` extensions**
  - Ensure `VlcAudioEngine` closes `AudioContext` and disconnects every node on `dispose()` (`PERF-02`), and lazily connects only when needed or resumed on user gesture.
- [ ] **Step 3: Run `npm run typecheck` and `npm run lint`**
  - Expected: PASS with 0 errors.

---

### Task 7: Refactored `VideoPlayer` (Zero 60–144 Hz Re-renders) & Full VLC Feature & Behavior Integration

**Files:**
- Create: `src/features/viewer/vlc/VideoSeekSection.tsx` & `.module.css` (isolated timecode/seekbar/hover-tooltip/chapter-markers/A-B markers/remaining-time toggle)
- Create: `src/features/viewer/vlc/VideoSubtitleLayer.tsx` (isolated primary + secondary subtitle overlay with interactive sync & scale)
- Create: `src/features/viewer/vlc/VideoOsdLayer.tsx` & `.module.css` (non-blocking OSD feedback + Resume Playback 10s banner + Gesture trail pill)
- Create: `src/features/viewer/vlc/EffectsPopover.tsx` & `.module.css` (right-anchored tabbed Visual & Audio studio: preserves `video-advanced-panel` + `"Audio Boost"` + adds Hue/Gamma/Sharpen/Sepia/Blur/Invert/Posterize, Aspect/Crop/Edge-Crop/Zoom, 10-band EQ + 18 presets, Compressor, Spatializer, Stereo Mode, Audio Delay + Delay Estimator)
- Create: `src/features/viewer/vlc/BookmarkPopover.tsx` & `.module.css` (Chapters + Time Bookmarks list with Add/Rename/Delete/Jump)
- Create: `src/features/viewer/vlc/GoToTimeDialog.tsx` (custom `Dialog` + `TextField` for `Ctrl+T`)
- Modify: `src/features/viewer/SubtitlePopover.tsx` & `src/features/viewer/SubtitlePopover.module.css` (right-anchored so bottom-center subtitles never overlap `UX-01`, Dual Subtitle Primary/Secondary toggle, Sub-Sync `Shift+H/J/K` + Delay Estimator + Sub FPS + Scale, i18n)
- Modify: `src/features/viewer/VideoPlayer.tsx` & `src/features/viewer/VideoPlayer.module.css` (3-zone dock `UI-06`, inline hover volume slider `UX-02`, isolated `VideoSeekSection`/`VideoSubtitleLayer`/`VideoOsdLayer` eliminating 60–144 Hz re-renders `PERF-01`, `save_video_frame` Rust IPC `SEC-05`, codec diagnostics `PROD-03`, single-click play/pause on release, double-click fullscreen, middle-click hide UI, right-drag gestures + right-click VLC `ContextMenu`, 4-tier seek, speed ladder/fine/snap/reset, repeat/shuffle/end policies, resume playback, bookmarks `Ctrl+B`/`F1..F10`, all shortcut actions)
- Modify: `src/features/viewer/PipMiniPlayer.tsx` (throttle timeupdate / eliminate continuous `rAF` `setCurrentTime` spam `PERF-01` + `translations.ts` i18n `UX-05`)

- [ ] **Step 1: Write `tests/test_vlc_features.py` covering core VLC behaviors & audit UX fixes**
  - Verify `VideoPlayer` root render count stays bounded (`<= 5` renders over 1s of playback, proving `PERF-01` fix!).
  - Verify `SubtitlePopover` & `EffectsPopover` right-anchor bounding boxes do not overlap `video-subtitle-overlay`.
  - Verify hover over `video-seek-slider` shows floating timestamp preview tooltip (`UX-04`), clicking duration toggles Remaining Time `-MM:SS` (`UI-05`).
  - Verify inline volume slider (`UX-02`), wheel volume OSD, Go-to-Time (`Ctrl+T`), Speed ladder/fine/right-click reset, Aspect/Crop cycling, 10-Band EQ presets, Dual Subtitles + interactive Sub-Sync (`Shift+H/J/K`), Bookmark add/jump (`Ctrl+B`), Resume banner, and Right-click ContextMenu (`assert_no_native_interactive` passes with 0 native elements!).
- [ ] **Step 2: Run `python -m py_compile tests/test_vlc_features.py` and run script to verify RED**
  - Expected: FAIL (new VLC controls/behaviors not yet implemented).
- [ ] **Step 3: Implement Task 7 components and `VideoPlayer` / `PipMiniPlayer` refactor**
  - Ensure `AudioContext` closes on unmount/video change (`PERF-02`), `saveVideoFrame` replaces `plugin-fs` `writeFile` (`SEC-05`), and all existing `data-testid`s & tooltips (`test_bugfixes_tahap2_video_ux.py`, `test_mediapeak_video.py`, `test_contrast_subtitle_studio.py`, `test_pip_window.py`) remain intact.
- [ ] **Step 4: Run `npm run typecheck`, `npm run lint`, `test_vlc_features.py`, `test_mediapeak_video.py`, `test_contrast_subtitle_studio.py`, `test_pip_window.py`, `test_bugfixes_tahap2_video_ux.py`, `test_bugfixes_tahap5_subtitles.py`, `test_bugfixes_tahap6_instant_seek.py`**
  - Expected: PASS.

---

### Task 8: Settings Video Shortcuts & Behavior UI + Full Test Suite & Production Verification

**Files:**
- Modify: `src/features/settings/SettingsView.tsx` & `src/features/settings/SettingsView.module.css` (grouped shortcut sections `Umum & Galeri`, `Penampil Foto`, `Pemutar Video`; 1-click `MediaPeak` / `VLC` profile selector; Playback & Resume / Wheel / Gesture / HUD Timeout preferences under `Umum`)
- Modify: `tests/test_tahap1_tokens_and_shell.py:84` (update legacy `"PhotoPeak"` titlebar check to `"MediaPeak"` per `UX-06`)
- Expand: `tests/test_audit_fixes.py` (verify `UX-03` video shortcut groups & profile switch + `UX-05` EN/ID toggle in video player)

- [ ] **Step 1: Update `SettingsView.tsx` with grouped shortcuts + VLC behavior settings**
  - Render `Umum & Galeri`, `Penampil Foto`, and `Pemutar Video` shortcut groups with `shortcut-key-<id>` test IDs preserved, plus `MediaPeak` / `VLC` preset switcher and playback settings (`resumePlaybackMode`, `mouseWheelMode`, `mouseGestureTrigger`, `pauseOnMinimize`).
- [ ] **Step 2: Update `test_tahap1_tokens_and_shell.py:84` and expand `test_audit_fixes.py`**
- [ ] **Step 3: Run complete verification suite**
  - Syntax checks: `python -m py_compile tests/*.py`, `npm run typecheck`, `npm run lint`, `npm run build`
  - Rust suite: `cargo test` in `src-tauri/`
  - Python Playwright suite: run all scripts in `tests/*.py` (confirming 0 pageerrors, 0 native HTML elements, and all audit + VLC assertions passing).
  - Visual/screenshot audit on `tests/.artifacts/` screenshots against the Unslop Checklist.

# Design Spec: Audit Remediation & VLC-Grade Video Player for MediaPeak

**Date:** 2026-12-10  
**Status:** Ready for User Approval (Builder Check Passed)  
**Approach:** Option A — MediaPeak WebView2 `<video>` + Web Audio DSP + CSS/SVG/Canvas Filters + Rust/SQLite Backend  
**Sources:** `mediapeak_audit_lengkap.md` (35 findings) and `vlc-master` (8 feature & behavior domains)

---

## 1. Intent & Scope

Deliver two tightly coupled upgrades to MediaPeak (`v0.2.2` → `v0.3.0`) while preserving MediaPeak's native Windows desktop aesthetic and zero-native-DOM-control architecture:

1. **Full Audit Remediation (35/35 items):** Resolve every functional bug (`BUG-01`–`04`), UI/visual defect (`UI-01`–`07`), UX/i18n/branding issue (`UX-01`–`06`), performance/resource bottleneck (`PERF-01`–`06`), security gap (`SEC-01`–`06`), and production-readiness gap (`PROD-01`–`06`) documented in `mediapeak_audit_lengkap.md`.
2. **VLC Feature & User-Behavior Parity (UI Excluded):** Port VLC's playback, seeking, speed, frame stepping, A–B loop, audio DSP (10-band EQ + 18 presets, compressor, stereo modes, delay estimator), video geometry/effects (aspect, crop, edge crop, zoom, fit, rotate, color/sharpen/blur/sepia/invert/posterize), dual subtitles & interactive sync, playlist repeat/shuffle/end policies, resume playback, time bookmarks, mouse/wheel/gesture behaviors, OSD feedback, and right-click context menu into MediaPeak's own UI.

### Non-Goals & Engine Boundaries (Option A)
- Do **not** bundle `libvlc` / `libmpv` native binaries. WebView2 HTML5 `<video>` remains the video decoder; unsupported codecs (e.g., AC3/DTS/HEVC 10-bit without system codecs) continue falling back gracefully to the Windows external player (`PROD-03`) with actionable codec diagnostics.
- Do **not** copy VLC's Qt/QML visual layout, widgets, or chrome.
- Do **not** introduce native HTML interactive tags (`<button>`, `<input>`, `<select>`, `<textarea>`, `<option>`, `<dialog>`, `<details>`, `<progress>`) anywhere in React DOM (enforced by existing Playwright suite).

---

## 2. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **A. WebView2 `<video>` + Web Audio + CSS/SVG/Canvas + Rust/SQLite** | Keep HTML5 `<video>` rendering, build Web Audio DSP pipeline (`AudioContext`, `BiquadFilterNode` × 10, `DynamicsCompressorNode`, `DelayNode`, channel matrix), CSS/SVG filter + transform geometry, Rust MKV chapter/subtitle caching & persistence. | Lightweight installer (~10 MB), keeps native PiP/Canvas frame capture/existing tests intact; inherits WebView2 codec limits & cannot switch internal multi-audio tracks when WebView2 omits `audioTracks`. | **Selected by user** |
| **B. Embedded `libmpv` / `libvlc` Native Engine** | Native C-FFI window/render-texture player inside Tauri. | Full codec/deinterlace/DVD support, but breaks `<video>` DOM, Canvas snapshot, Web Audio graph, and balloons installer by ~60–100 MB. | Rejected |

---

## 3. Unslop UI Audit & Design Direction

### Audit Summary (Existing UI Gaps)
- Broken Light/Dark boundary in video mode (`TitleBar` `#f4f5f7` and white `ViewerInfoPanel` against `#090b10` stage).
- Simulated CSS-only Mica toggle with opaque `#f4f5f7` window backdrop.
- Sparse gallery rows leaving ~80% whitespace; passive empty states in `AlbumsView`, `FoldersView`, `VirtualizedDateGrid`.
- 10 Hz flickering `MM:SS.t` timecode; dense flat 13-button video dock; center-bottom popovers occluding active subtitles.
- Missing direct volume slider, seekbar hover preview, and video shortcut groups; mixed ID/EN copy.

### 5-Line Direction
- **Product:** MediaPeak is a fast Windows 64-bit media library, non-destructive photo editor, and full-featured local video player.
- **Character:** `calm, exact, tactile`
- **World:** Dark-room projection booth and precision cinema deck—graphite surfaces and crisp tabular readouts so media frames carry all color.
- **Moments:** (1) Unobstructed video/photo stage with contrast-safe dual-subtitle & OSD overlays; (2) 3-zone transport deck with chapter/A–B markers, hover scrub timestamp, and tactile sliders.
- **Signature:** Hairline-bordered dark-graphite capsules (`#141416`, 1px `rgba(237,237,237,0.1)` border) with tabular-numeral keycaps and timecodes.

### Pass Guardrails
- **Spacing:** Strict 4px grid (`4, 8, 12, 16, 20, 24, 32`); no arbitrary odd margins.
- **Color:** Graphite neutrals (`#090b10`, `#141416`, `#19191c`, `#242428`), 3 text roles (`#ededed`, `#a1a1a6`, `#85858b`), single accent (`--color-accent`), warning tint only on >100% volume boost; zero hue gradients, glows, or emoji icons.
- **Icons & Type:** Existing 18px 1.5px-stroke `Icon` set; weights 400/500/600, `tabular-nums` on all timecodes/dB/Hz/percentages.
- **Motion:** Single easing `cubic-bezier(0.22, 1, 0.36, 1)`, 120–220ms `opacity`/`transform` only.

---

## 4. Architecture & Detailed Design

### 4.1 Audit Remediation Plan (All 35 Items)

#### A. Critical Bugs & Path Normalization (`BUG-01`–`04`)
- **Shared helper `normalize_windows_path(path: &Path) -> PathBuf`** in `src-tauri/src/library/mod.rs` (or `path_util.rs`):
  - On Windows: strips `\\?\UNC\` → `\\` and `\\?\` → `""`. Non-Windows: returns unchanged.
  - Applied whenever `fs::canonicalize` is called (`db.rs`, `file_ops.rs`, `indexer.rs`, `watcher.rs`, `lib.rs`, `commands/imaging.rs`), inside `win_video_thumb::extract_shell_thumbnail` before `encode_wide()`, inside `set_wallpaper_sync`, and inside `open_in_explorer`.
  - On `LibraryDb::open` schema init/migration: run one-time idempotent SQL cleanup normalizing any legacy `\\?\` prefixes in `folders.path` and `photos.path` (handling potential unique collisions gracefully).
  - `clear_cache` also clears `AppState::unavailable_video_thumbs` so fixed thumbnails retry immediately.
- **Filter Tab + Extension Conflict (`BUG-02`, `BUG-04`):**
  - `db.rs::query_photos`: when `query.extensions == Some(exts)` and `exts.is_empty()`, push `"1 = 0"` so empty intersection returns `0` items instead of all media.
  - `libraryStore.ts`: `setMediaType` filters `filterExtensions` to retain only extensions valid for the new `mediaType` (`photo` vs `video`); `setFilterExtensions` sanitizes against `mediaType` pool.
  - `GalleryView.tsx`: replace hardcoded `EXTENSION_FILTERS` with dynamic derivation from `IMAGE_EXTENSIONS` and `VIDEO_EXTENSIONS` imported from `src/lib/ipc/mediaTypes.ts` filtered by active `mediaType`.

#### B. Performance & Resource Management (`PERF-01`–`06`)
- **`PERF-01` (Eliminate 60–144 Hz React re-renders):**
  - Split `VideoPlayer.tsx` into isolated memoized subtrees:
    - `VideoStage` (holds `<video>` + transforms + CSS/SVG filters + mouse/wheel/gesture handlers).
    - `VideoSeekSection` (owns `currentTime` / `buffered` display via throttled `timeupdate` ~4 Hz + direct `ref` progress bar updates; `requestAnimationFrame` runs *only* while `abEnabled && playing` solely to enforce A–B loop boundary without calling root `setState` every frame!).
    - `VideoSubtitleLayer` (subscribes to throttled playback time or `timeupdate` + `subDelaySec` + primary/secondary tracks).
    - `VideoOsdLayer` (ephemeral OSD toast independent of video frame ticks).
  - Apply identical `timeupdate`-driven decoupling to `PipMiniPlayer.tsx`.
- **`PERF-02` (`AudioContext` & DSP cleanup):**
  - Key `<video key={photo.id}>` or reuse a single `MediaElementAudioSourceNode` per `<video>` element instance; close `AudioContext` and disconnect all Web Audio nodes (`gainNode`, 10 EQ `BiquadFilterNode`s, `DynamicsCompressorNode`, `DelayNode`, `ChannelSplitterNode`/`MergerNode`) on unmount in `useEffect` cleanup.
- **`PERF-03` (`mediapeak://` OOM protection):**
  - In `protocol.rs::resolve_protocol_response_cached`, when `Range` header is absent on `ProtocolRoute::Image(photo_id)`:
    - If `is_supported_video(&path)` OR `total_size > 32 * 1024 * 1024` (32 MiB): read only the first `MAX_RANGE_CHUNK_BYTES` (1 MiB) and return HTTP `206 Partial Content` (`Content-Range: bytes 0-{end}/{total_size}`) instead of `fs::read` on the entire file.
- **`PERF-04` (No console flash):**
  - Add `#[cfg(target_os = "windows")] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }` to both `has_ffmpeg()` and `extract_video_thumbnail()` in `thumbnail.rs`.
- **`PERF-05` (SQLite read/write separation):**
  - In `LibraryDb`, maintain `write_conn: Arc<Mutex<Connection>>` and `read_conn: Arc<Mutex<Connection>>` (opened with `PRAGMA query_only = ON; PRAGMA journal_mode = WAL; busy_timeout(5000ms)`), routing all read-only queries (`query_photos`, `get_photo_item`, `get_photo_detail`, `get_photo_path_record`, `list_folders`, `list_albums`, `find_folder_for_path`) to `read_conn` (except in-memory `:memory:` tests if used, falling back to `write_conn` when `db_path` is `:memory:`).
- **`PERF-06` (Subtitle & chapter extraction cache):**
  - Cache `extract_video_subtitles` (and parsed MKV chapters) as JSON under `cache_dir/subtitles/<sha256(normalized_path | mtime_ns | size_bytes)>.json` + in-memory LRU (`Mutex<HashMap<i64, CachedSubtitleEntry>>` max 32 entries) so reopening large MKVs is instantaneous.

#### C. Security Hardening (`SEC-01`–`06`)
- **`SEC-01`:** Set `"assetProtocol": { "enable": false }` in `src-tauri/tauri.conf.json`, remove `asset: http://asset.localhost https://asset.localhost` from `csp`, and remove `"protocol-asset"` feature from `src-tauri/Cargo.toml`.
- **`SEC-02`:** Change `open_external_player` command signature to `(photo_id: i64, state: State<AppState>, app: AppHandle)`: resolve `record = db.get_photo_path_record(photo_id)?`, verify `record.path.is_file()` and `is_supported_media(&record.path)` before invoking `app.opener().open_path(...)`.
- **`SEC-03`:** Change `open_in_explorer` command signature to accept verified target (`photo_id: Option<i64>, folder_id: Option<i64>`) or verify any `path` matches a registered photo or folder in `LibraryDb` (normalized without `\\?\`) before spawning `explorer.exe`. Update `libraryAdapter.ts`, `ViewerView.tsx`, `VirtualizedDateGrid.tsx`, `FoldersView.tsx` callers.
- **`SEC-04`:** Restrict `Access-Control-Allow-Origin` in `src-tauri/src/lib.rs` to exact WebView origins extracted from the request `Origin` header (`http://tauri.localhost`, `https://tauri.localhost`, `http://mediapeak.localhost`, `https://mediapeak.localhost`, plus `http://127.0.0.1:1420` only under `#[cfg(debug_assertions)]`).
- **`SEC-05`:** Add Rust command `save_video_frame(target_path: String, png_bytes: Vec<u8>)`: validate `validate_safe_path`, verify `.png` extension and PNG magic header `\x89PNG\r\n\x1a\n` (cap 64 MiB), write atomically. Remove `@tauri-apps/plugin-fs` `writeFile` from `VideoPlayer.tsx` and remove `"fs:default"` from `src-tauri/capabilities/default.json`.
- **`SEC-06`:** Replace static/parameterized inline `style={{ ... }}` in modified components with CSS classes and CSS custom properties where practical; document remaining dynamic transform/filter vars.

#### D. UI, UX & Production Readiness (`UI-01`–`07`, `UX-01`–`06`, `PROD-01`–`06`)
- **`UI-01` (Immersive video theme — Builder Call):** In windowed video mode, `TitleBar` adopts a dark `#090b10` surface (matching the video stage) while staying in its `40px` flex slot so the video frame never resizes/jumps on idle and `TitleBar`'s window controls never collide with `VideoPlayer`'s floating `topBar` (`top: 16px`). In `fullscreen` mode, `ViewerView` covers `100vw × 100vh` (`z-index: 100`) above `TitleBar` and auto-hides everything. `ViewerInfoPanel` receives `data-dark-surface="true"` inside `VideoPlayer`.
- **`UI-02` (Native Windows 11 Mica):** Add `set_window_mica(enabled: bool)` in `src-tauri/src/theme.rs` using `DwmSetWindowAttribute` (`DWMWA_SYSTEMBACKDROP_TYPE = 38`, `DWMSBT_MAINWINDOW = 2` / `DWMSBT_NONE = 1` + `DWMWA_USE_IMMERSIVE_DARK_MODE = 20`) and make `tauri.conf.json` main window `transparent: true` (without `backgroundColor: "#f4f5f7"` blocking DWM). Keep `data-mica` attribute and `toggle-mica` test contract intact; CSS applies subtle translucent surface only when Mica is active, opaque otherwise.
- **`UI-03` (Adaptive gallery grouping & video duration — Builder Call):** Add `gridGrouping: "auto" | "day" | "month" | "flat"` (persisted/toggled in Grid Options popover, default `"auto"`): `"auto"` switches sparse collections (`<= 24` items or average `< 2.5` items/day across `> 3` days) to `"month"` or `"flat"` so sparse libraries look balanced instead of 80% blank. Add nullable `duration_ms INTEGER` column to `photos` (migrated via `ALTER TABLE`) populated by a lightweight pure-Rust container header parser (`mvhd` for MP4/M4V/MOV, `Segment/Info/Duration` for MKV/WebM) during `extract_metadata`, plus runtime backfill when `VideoPlayer` fires `loadedmetadata`; render formatted duration on video `GridTile` badges when `durationMs > 0`.
- **`UI-04` (Actionable empty states):** Add primary CTA buttons directly inside empty states in `AlbumsView` (*Buat album*), `FoldersView` (*Tambah folder* + *Deteksi Semua Foto PC*), and `GalleryView`/`VirtualizedDateGrid` (*Tambah folder* / *Semua Foto PC* or *Reset filter* when active filters match nothing).
- **`UI-05` (Timecode format — Builder Call):** Default `formatTimecode` outputs `MM:SS` (and `HH:MM:SS` when `>= 3600s`). Tenths/milliseconds appear only in explicit frame-precision/SMPTE display or tooltip when video `< 60s` or frame stepping. Existing `test_bugfixes_tahap6_instant_seek.py` (`!= "00:00.0"`) remains valid (or is kept clean with `!= "00:00"`).
- **`UI-06` & `UX-01` & `UX-02` (3-zone video dock, unobstructed popovers, direct volume + hover scrub — Builder Call):**
  - **Seek Row:** Current timecode (`MM:SS` / `HH:MM:SS`), full-width seek slider with A–B range highlight, chapter tick markers, bookmark markers, hover timestamp + chapter tooltip (`UX-04`), and clickable right-side duration/remaining (`-MM:SS`) toggle with speed-adjusted remaining tooltip.
  - **3-Zone Control Dock (Preserving Existing `data-testid`s):**
    - *Left:* Play/Pause (`video-play-btn`), Prev/Stop/Next, Skip ±10s (`video-skip-back` / `video-skip-forward`), Mute (`video-mute-btn`) + inline expandable horizontal volume slider (`0–200%`, 100% tickmark, >100% warning color).
    - *Center:* Frame step (`video-step-back` / `video-step-forward`), Speed badge (`video-speed-select`), A (`video-ab-set-a`), B (`video-ab-set-b`), Repeat/Loop (`video-loop-toggle`) & Shuffle.
    - *Right:* Bookmarks, Visual & Audio (`video-advanced-toggle` opening `video-advanced-panel` with `"Audio Boost"` label preserved + EQ/Compressor/Effects tabs), Subtitles (`video-subtitle-btn`), Snapshot (`video-capture-btn`), PiP (`video-pip-btn`), Fullscreen (`video-fullscreen-btn`), More menu (`...`).
  - **Popover Anchoring (`UX-01`):** Anchor `SubtitlePopover`, `SpeedPopover`, `EffectsPanel`, `BookmarkPopover` right-aligned above their dock zone (`right: 0; bottom: calc(100% + 12px)`) or as a compact right-side dark sheet (`max-height: calc(100% - 140px)`) so the bottom-center subtitle zone stays 100% readable.
- **`UI-07` (Scroll & transitions):** Store `galleryScrollTop` in `libraryStore` (keyed by active nav context) and restore on return from `ViewerView`; add lightweight CSS fade/opacity transition between views.
- **`UX-03` (Video shortcuts in Settings):** Split `SHORTCUT_DEFINITIONS` into groups `general`, `photo`, `video`, add preset switcher (`MediaPeak` default vs `VLC` classic bindings), and display grouped sections in `SettingsView` -> *Pintasan*.
- **`UX-05` & `UX-06` (Complete i18n & branding cleanup):**
  - Move all hardcoded strings in `VideoPlayer`, `SubtitlePopover`, `PipMiniPlayer`, `ViewerInfoPanel`, `FoldersView`, `AlbumsView`, and new VLC panels into `src/i18n/translations.ts` (`id` & `en`).
  - Remove legacy `src/assets/logo/photopeak-*.svg` & `src/components/icons/PhotoPeakLogo.tsx`; rename `photopeak_lib` → `mediapeak_lib` in `Cargo.toml`, `src-tauri/src/main.rs`, and `src-tauri/tests/*.rs`; keep `.mp-icon` (with `.pp-icon` alias only if needed by existing CSS/tests, or migrate cleanly).
- **`PROD-01`–`06`:**
  - `PROD-01`: Add `src/components/ui/ErrorBoundary.tsx` wrapping `AppShell`, `GalleryView`, `ViewerView`, `EditorView`, `SettingsView` with reset/reload action.
  - `PROD-02`: Add `log` + `tauri-plugin-log` (or `tracing` + rotating file writer in `app_local_data_dir()/logs`) and log Win32 `HRESULT` errors in `thumbnail.rs` + background watcher/prune/assoc errors in `lib.rs`.
  - `PROD-04`: Add `tauri-plugin-updater` dependency & `plugins.updater` scaffold in `tauri.conf.json` (inactive until signing pubkey/endpoint are configured; document Authenticode CI setup).
  - `PROD-05`: Show `useToastStore` danger toast in `App.tsx::openFirstExternalPath` on error.
  - `PROD-06`: Add Rust unit/integration tests and Python Playwright E2E tests covering all audit fixes & VLC features.

---

### 4.2 VLC Video Player Feature & Behavior Specification

All features below live in modular files under `src/features/viewer/vlc/` and `src-tauri/src/library/`:

#### 1. Playback & Seeking
- **Transport:** Play/Pause, Play-only, Pause-only, Stop (pause + seek `0` + clear active playback), Next/Prev playlist item (`N` / `P`).
- **End-of-Media & Window Policies:**
  - Playlist Repeat cycle (`None` → `Repeat All` → `Repeat One`) + Shuffle (`Random`) toggle.
  - End Behavior setting: `Advance/Repeat` (default), `Play and Pause` (stays paused on last frame), `Play and Stop` (resets to `0`).
  - `Pause when minimized/hidden` toggle (auto-pauses when minimized/hidden, auto-resumes on restore if paused by this rule).
- **4-Tier Seek Jumps (precise seek):**
  - Extra-short: **±3 s** (`Shift+Left/Right` in VLC mode)
  - Short: **±10 s** (`Alt+Left/Right` in VLC mode, `ArrowLeft/Right` & `J/L` in MediaPeak mode)
  - Medium: **±60 s** (`Ctrl+Left/Right`)
  - Long: **±300 s** (`Ctrl+Alt+Left/Right`)
- **Seekbar & Timecode:**
  - Hover shows floating timestamp tooltip (`MM:SS` / `HH:MM:SS`) + chapter name at pointer position (if chapters exist).
  - Chapter markers rendered as subtle ticks along seekbar; clicking/dragging within 4px snaps to chapter (hold `Shift` to bypass snap); Prev/Next chapter restarts current chapter if `>= 3s` into it, else jumps to previous chapter.
  - Clicking duration label toggles Total Duration ↔ Remaining Time (`-MM:SS`); hovering Remaining Time when `rate !== 1` shows speed-adjusted remaining time (`adjustedTime (rate×)`).
  - **Go to Time dialog (`Ctrl+T`):** Custom `Dialog` + `TextField` accepting `HH:MM:SS`, `MM:SS`, or seconds.
- **A–B Loop:** 3-state cycle (`NONE` → `A` → `B` immediate seek to `A` → `NONE`). Rejects `B <= A` (or auto-orders via dedicated A/B buttons as tested in `test_mediapeak_video.py`, while single-button A–B cycle follows VLC 3-state).

#### 2. Playback Speed & Frame Stepping
- **Speed Range & Presets:** `0.25×` to `4.00×` (slider exponential `2^(v/17)` for `-34..+34`, snapping within `±0.03` to `[0.25, 0.5, 0.75, 0.96, 1.0, 1.04, 1.25, 1.5, 1.75, 2.0]`, `Shift` bypasses snap), `preservesPitch = true` toggle.
- **Coarse Ladder & Fine Step:** Coarse ladder `[0.25, 0.33, 0.5, 0.67, 1.0, 1.25, 1.5, 2.0, 3.0, 4.0]`; fine step `±0.1×`; reset `1.0×` (`=` or right-click speed pill); mouse wheel over speed button adjusts speed.
- **Frame Stepping:** Next frame (`.` / `E`) and Prev frame (`,` / `Shift+E`) using detected FPS or `30 fps` fallback (`1/fps`), pausing if playing and updating OSD.

#### 3. Audio DSP Engine (`src/features/viewer/vlc/audioEngine.ts` — Builder Call)
- **Persistence & Autoplay Policy:**
  - Global DSP settings (`volume`, `eqEnabled`, `eqPreset`, `eqPreampDb`, `eqBandsDb`, `eqIsoFreqs`, `compressor`, `stereoMode`, `spatializer`, `audioDelayMs`) persist in `settingsStore` (`mediapeak.settings.v1`). Per-video state (`position_sec`, `duration_sec`, `playback_rate`, `aspect_ratio`, `crop_mode`, `sub_track_id`) persists in SQLite `video_playback_state`.
  - Use `<video key={photo.id}>` and attach `AudioContext` + `MediaElementAudioSourceNode` lazily ONLY when a non-unity DSP setting is active (`volume > 100%`, EQ enabled, compressor enabled, stereo mode != `"stereo"`, spatializer enabled, or delay > 0) AND after a user gesture, OR resume `AudioContext` on first click/keydown so `resumePlaybackMode: "always"` / auto-advance never starts muted by WebView2's suspended AudioContext policy. Close `AudioContext` cleanly on unmount / video change (`PERF-02`).
- **Volume & Boost:** `0%`–`200%` (step `5%`), auto-unmute on volume change, persisted across sessions (`volume-save`), tickmark at `100%`, double-click slider resets to `100%`, right-click/snap zones (`0%, 50%, 100%, 125%`).
- **Stereo & Channel Modes:** `Stereo`, `Reverse Stereo`, `Left Only`, `Right Only`, `Mono`, plus Stereo Pan (`0.0–1.0`).
- **10-Band Graphic Equalizer:**
  - Preamp (`-20.0` to `+20.0 dB`, `0.1 dB`) + 10 bands (`-20.0` to `+20.0 dB`).
  - Frequency modes: VLC (`60, 170, 310, 600, 1k, 3k, 6k, 12k, 14k, 16k Hz`) & ISO (`31.25, 62.5, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz`).
  - All **18 VLC presets** (`Flat`, `Classical`, `Club`, `Dance`, `Full bass`, `Full bass and treble`, `Full treble`, `Headphones`, `Large Hall`, `Live`, `Party`, `Pop`, `Reggae`, `Rock`, `Ska`, `Soft`, `Soft rock`, `Techno`). Double-click any band resets it to preset value.
- **Dynamic Range Compressor & Spatializer:**
  - Compressor (`DynamicsCompressorNode` + makeup `GainNode`): Threshold (`-30..0 dB`), Ratio (`1..20`), Attack (`1.5..400 ms`), Release (`2..800 ms`), Knee (`1..10 dB`), Makeup (`0..24 dB`).
  - Spatializer / Stereo Widener: Cross-channel Haas delay + wet/dry mix.
- **Audio Delay & Estimator:**
  - Positive audio delay `0–5000 ms` (step `50 ms`) via `DelayNode` (note: HTML5 `<video>` shares a single timeline so negative hardware audio advance is not natively possible without audio/video demuxing; UI clearly marks range `0..+5000 ms` + 2-button Delay Estimator *"Suara Terdengar"* / *"Gerak Bibir Terlihat"* computing delay delta).

#### 4. Video Effects, Geometry, Aspect, Crop & Zoom
- **Aspect Ratio Cycle (`A` in VLC mode / menu):** `Default`, `16:9`, `4:3`, `1:1`, `16:10`, `2.21:1`, `2.35:1`, `2.39:1`, `5:4`, `Fill`.
- **Crop Preset Cycle (`C` in VLC mode / menu) + Edge Px Crop:** `Default`, `16:10`, `16:9`, `4:3`, `1.85:1`, `2.21:1`, `2.35:1`, `2.39:1`, `5:3`, `5:4`, `1:1`, plus `top/bottom/left/right` px (`0–1000 px`, `±1 px` hotkeys/steppers, optional T/B & L/R sync locks) via CSS `clip-path`.
- **Zoom, Fit & Geometry:**
  - Zoom presets (`1:4`, `1:2`, `1:1`, `2:1`), fine scale (`0.3×–10.0×`, `±0.1×`), Always Fit Window (`O` in VLC mode), drag-to-pan when zoomed `> 1.01×`.
  - Transform: `90°/180°/270°` + arbitrary `0–359°` dial, Flip H, Flip V, Transpose, Anti-transpose.
- **Visual Effects (CSS + inline SVG `<filter>` + Canvas snapshot parity):**
  - Essential: Brightness (`0–200%`), Contrast (`0–200%`), Saturation (`0–300%`), Hue (`-180..+180°`), Gamma (`0.2–3.0` via SVG `feComponentTransfer`), Sharpen (`0–2.0` via SVG `feConvolveMatrix`).
  - Color/Advanced: Sepia (`0–100%`), Invert, Gaussian Blur (`0–20 px`), Posterize (levels `2–16` via SVG `feComponentTransfer` discrete table).

#### 5. Subtitles & Interactive Sync
- **Dual Subtitles:** Render Primary and Secondary subtitle tracks simultaneously with independent vertical offsets/margins (`Secondary` defaults higher/top or offset above primary); toggle whether delay/track hotkeys target Primary or Secondary (`Ctrl+Shift+V`).
- **Sync & Scale:**
  - Delay (`-10.0s` to `+10.0s`, ±50ms steps) + Delay Estimator (*"Suara Terdengar"* / *"Teks Terlihat"*).
  - Interactive Sub-Sync hotkeys: Mark Audio (`Shift+H`), Mark Subtitle (`Shift+J`), Apply (`Shift+K` sets `delay += audioMark - subMark`), Reset (`Ctrl+Shift+K`).
  - Subtitle Speed Factor (`subFpsRatio`: `0.5–2.0`, default `1.0`) & Text Scale (`25%–500%`, `Ctrl+Wheel` ±10%/±25%, `Ctrl+0` reset `100%`).
  - Auto-detect sibling `.srt`/`.vtt`/`.ass`/`.ssa` files in same folder & `Subs/` / `Subtitles/` subfolders in `subtitle.rs`.

#### 6. Resume Playback & Time Bookmarks (SQLite Persisted)
- **New SQLite tables in `db.rs`:**
  - `video_playback_state (photo_id PRIMARY KEY, position_sec, duration_sec, playback_rate, aspect_ratio, crop_mode, sub_track_id, updated_at)`
  - `video_bookmarks (id PRIMARY KEY, photo_id, time_sec, label, created_at)`
- **Resume Policy (`settingsStore.resumePlaybackMode`):** `never` | `ask` (default) | `always`.
  - On `ask` when `position_sec > 5 && position_sec < duration - 5`: non-intrusive bottom-left/top banner *"Lanjutkan dari MM:SS?"* with **Lanjutkan** & **Tutup**, auto-dismissing after **10,000 ms**.
  - On `always`: seeks immediately on `loadedmetadata`.
  - Saves playback position periodically (every 5s while playing, on pause, and on unmount/switch); clears saved position when video completes near EOF.
- **Bookmarks:** Add at current timestamp (`Ctrl+B` or button), rename/delete/jump, plus quick slots `1–10` (`Ctrl+F1..F10` set, `F1..F10` jump).

#### 7. Mouse, Wheel, Gestures, OSD, Cursor Auto-Hide & Context Menu
- **Mouse Clicks on Stage:**
  - Single-click Left (on `mouseup`, suppressed if moved `> 5px` or double-clicked): Play/Pause toggle (delayed 220ms or canceled on double-click so double-click toggles Fullscreen without unintended Play-Pause-Play stutter!).
  - Double-click Left: Fullscreen toggle.
  - Middle-click: Toggle HUD/Controls visibility lock (`U` / `I`).
  - Right-click: Opens MediaPeak dark `ContextMenu` with VLC-complete actions (Play/Pause, Stop, Prev/Next, Speed, Jump / Go to Time, A–B Loop, Audio Track/Stereo/Delay/EQ, Video Zoom/Aspect/Crop/Effects/Snapshot, Subtitle Track/Load/Sync, Bookmarks, Open Folder / External Player).
- **Wheel:**
  - Vertical wheel on stage (configurable in Settings: `Volume` [default, ±5%] / `Seek` [±10s] / `Ignore`).
  - `Ctrl+Wheel` on stage: Subtitle text scale (`±10%` near 100%, `±25%` further out).
- **Mouse Gestures (Builder Call):** Enabled by default using Right-button drag (`>= 30px` movement cancels `contextmenu` on release and executes the gesture; `< 30px` right-click opens the ContextMenu normally). Configurable in Settings (`right-drag` / `middle-drag` / `off`).
  - `Left` / `Right` (±10s), `Up` / `Down` (Volume ±5%), `Left→Right` / `Right→Left` (Play/Pause), `Up→Down` / `Down→Up` (Mute), `Up→Left` (Fullscreen), `Left→Up` / `Right→Up` (Slower/Faster), `Left→Down` / `Right→Down` (Prev/Next), `Down→Right` (Cycle Subtitle). Live subtle gesture trail label in OSD while dragging!
- **Cursor & HUD Auto-Hide:** `mouse-hide-timeout` configurable (default `1500 ms`, `2×` after keyboard input; stays visible while paused, hovering dock, or any popover/menu/dialog is open).
- **OSD Overlay:** Brief (1400ms) top-center/top-left non-blocking pill showing action icon + concise text (e.g. `Volume: 115%`, `Kecepatan: 1.50×`, `Rasio: 16:9`, `Crop: 2.35:1`, `Delay sub: +150 ms`, `Bookmark disimpan`).

#### 8. Shortcut Profiles (`MediaPeak` & `VLC`)
- **Profile Selector in Settings → Pintasan:**
  - **`MediaPeak` (Default):** Preserves existing tested bindings (`Space/K` Play, `J/L/ArrowLeft/Right` Seek ±10s, `M` Mute, `C` Subtitle toggle, `V` Visual & Audio, `R` Rotate 90°, `H` Flip H, `U` Hide UI, `[`/`]` A–B Loop, `F/F11` Fullscreen, `,`/`.` Frame step) + adds non-conflicting bindings for new VLC actions (`Ctrl+Up/Down` Volume, `Ctrl+Left/Right` Seek ±60s, `Shift+Left/Right` Seek ±3s, `Ctrl+T` Go to time, `Ctrl+B` Bookmark, `Alt+A` Aspect, `Alt+C` Crop, `Shift+S` Snapshot, `G/H` or `Alt+H/G` Sub delay, `Shift+H/J/K` Sub sync, `Z` Zoom preset, `O` Fit, `Ctrl+Shift+V` Dual sub focus).
  - **`VLC` (Classic):** Applies authentic VLC bindings (`Space` Play, `S` Stop, `N/P` Next/Prev, `L` Loop, `R` Random, `E/Shift+E` Frame step, `Shift/Alt/Ctrl/Ctrl+Alt+Arrows` 4-tier seek, `+`/`-`/`]`/`[`/`=` Speed, `Ctrl+Up/Down` Volume, `K/J` Audio delay, `H/G` Sub delay, `V/Alt+V/Shift+V` Sub track/toggle, `A` Aspect, `C` Crop, `O` Fit, `Z/Shift+Z` Zoom, `F` Fullscreen, `Shift+S` Snapshot, `F1..F10` / `Ctrl+F1..F10` Bookmarks).

---

## 5. Verification Plan

1. **Syntax Checks (Mandatory first step every cycle):**
   - `python -m py_compile tests/*.py` / `check_syntax.py`
   - `npm run typecheck`, `npm run lint`, `cargo check` / `cargo test`
2. **Rust Unit & Integration Tests (`cargo test` in `src-tauri/`):**
   - `normalize_windows_path` (`\\?\C:\...`, `\\?\UNC\server\share`, plain paths)
   - `query_photos` with `extensions: Some(vec![])` returns empty
   - `protocol::resolve_protocol_response_cached` non-range video/large file returns 206 capped chunk (no OOM)
   - `subtitle` disk cache hit/miss & sibling subtitle auto-detection & MKV chapter parsing
   - `save_video_frame` PNG validation & security rejection of non-PNG / path traversal
   - `open_external_player` & `open_in_explorer` DB-membership & media-extension validation
   - `video_playback_state` & `video_bookmarks` CRUD persistence
3. **Python + Playwright E2E Verification (`tests/*.py`):**
   - Preserve all existing `data-testid`s and run all existing Playwright scripts (`test_mediapeak_video.py`, `test_bugfixes_tahap*.py`, `test_contrast_subtitle_studio.py`, `test_pip_window.py`, `test_tahap*.py`) ensuring zero regressions and zero native interactive HTML elements. Where a legacy test explicitly checks pre-audit legacy text/symbols (`test_tahap1_tokens_and_shell.py:84` `"PhotoPeak"` titlebar check, `src-tauri/tests/*.rs` `photopeak_lib` imports), update those legacy references alongside the fix (`UX-06`).
   - Add dedicated Playwright test suites (`tests/test_audit_fixes.py` & `tests/test_vlc_features.py`) verifying:
     - Video filter + photo extension intersection (`BUG-02` & `BUG-04`)
     - Gallery adaptive grouping & empty state CTAs (`UI-03`, `UI-04`)
     - Immersive dark `TitleBar` & `ViewerInfoPanel` in video mode (`UI-01`)
     - Timecode `MM:SS` / `HH:MM:SS` & remaining time toggle (`UI-05`)
     - Non-overlapping right-anchored popovers, hover seekbar tooltip, direct volume slider & wheel OSD (`UX-01`, `UX-02`, `UX-04`)
     - Speed presets/fine steps/reset, A–B loop 3-state, Go-To-Time (`Ctrl+T`), 10-band EQ + 18 presets, video filters/aspect/crop/zoom/rotate, dual subtitles & interactive sub-sync, resume banner, bookmarks, mouse gestures & context menu, and `MediaPeak`/`VLC` shortcut profiles (`UX-03`).

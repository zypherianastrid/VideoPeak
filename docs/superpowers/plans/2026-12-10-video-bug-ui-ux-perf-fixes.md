# MediaPeak Video Bug, UI/UX & Performance Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix all performance bugs and UI/UX pain points identified from `bug/Rekaman 2026-12-10 125233.mp4` across grid virtualization, video RAM preloading, video thumbnails/codec fallback, VideoPlayer controls, ViewerInfoPanel, selection/terminology, and Settings.

**Architecture:** Fix the CSS/DOM flex-container nesting around `ContextMenu` + `VirtualizedDateGrid` so the inner grid is the bounded scroll viewport, guard `new Image()` preloading/histogram paths against video items, add a Tauri `open_external_player` command via `tauri_plugin_opener`, propagate runtime video metadata (`videoWidth`, `videoHeight`, `duration`) to `ViewerInfoPanel`, and clean up UI/copy inconsistencies following `unslop`.

**Tech Stack:** React 19, TypeScript, CSS Modules, Zustand, Tauri 2 (Rust), Python + Playwright.

## Unslop Direction
- **Product.** A fast, quiet Windows desktop media viewer, video player, and non-destructive photo editor for browsing local photo/video collections by date.
- **Character.** Crisp, restrained, utilitarian, quiet-chrome.
- **World.** Precision darkroom light-table & calibrated instrument monitor — neutral slate/graphite surfaces with hairlines and one purposeful accent.
- **Moments.** The media canvas itself (photo/video stage) and the real luminance histogram (for photos only).
- **Signature.** Clean hairline-framed media tiles with quiet corner format chips and tabular timecodes.

## Global Constraints
- Zero native HTML interactive elements (`button`, `input`, `select`, `textarea`, `option`, `dialog`, `details`, `progress`) — use custom `src/components/ui` components (`assert_no_native_interactive` invariant).
- Preserve all existing `data-testid` attributes used by `tests/*.py`.
- TDD: Write failing Python + Playwright test reproducing each stage's bug first, verify RED, implement minimal fix, verify GREEN, run syntax checks (`python -m py_compile`) and full regression tests.

## Review Focus
- Scrolling a collection with 100+ items keeps rendered DOM tiles bounded (`<= 90`), fires `onScroll`, updates `sticky-date-header`, and syncs `TimelineScrubber`.
- Opening a video or opening `ViewerInfoPanel` on a video never creates an `<img>` request to the video URL (preventing `fs::read()` full-file RAM spike).
- When a video thumbnail fails to load in Tauri runtime, the grid renders a visible placeholder with filename & icon (no blank white card, no `<video>` decoder spawned in grid).
- Clicking `"Buka di pemutar eksternal"` on codec error invokes `open_external_player` (not `open_in_explorer`), and playback controls are hidden while `codecError` is active.
- `ViewerInfoPanel` on video shows real `videoWidth × videoHeight` and duration, omits EXIF camera/lens/exposure and fake SVG histogram, and `SettingsView` Appearance tab does not duplicate `Pustaka`.

---

### Task 1: Fix Grid Virtualization, Sticky Header, Scrubber Sync & Video Full-File RAM Leaks
**Files:**
- Modify: `src/features/gallery/VirtualizedDateGrid.tsx`
- Modify: `src/features/gallery/VirtualizedDateGrid.module.css`
- Modify: `src/features/viewer/ViewerView.tsx`
- Modify: `src/features/viewer/ViewerInfoPanel.tsx`
- Test: `tests/test_bugfixes_tahap1_perf.py`

- [ ] **Step 1:** Write failing Playwright test `tests/test_bugfixes_tahap1_perf.py` verifying:
  - With `mockCount=3500` (100 items loaded), `scrollTop` scrolls `virtual-photo-grid`, DOM tile count stays `<= 80`, `sticky-date-header` updates to an older date after scrolling, and `TimelineScrubber` active stop updates.
  - Opening a video and toggling `ViewerInfoPanel` triggers zero `<img>` loads against video URLs and renders no fake histogram SVG on video.
- [ ] **Step 2:** Run `python -m py_compile tests/test_bugfixes_tahap1_perf.py` and `python tests/test_bugfixes_tahap1_perf.py` to verify RED.
- [ ] **Step 3:** Fix `VirtualizedDateGrid.tsx` (`ContextMenu` wrapper class uses non-scrolling flex container `.contextWrap`, `scrollContainerRef` keeps `.container` with `overflow-y: auto`), add hairline `border: 1px solid var(--color-border-subtle)` on `.tile` and remove `scale(1.035)` hover slop in `VirtualizedDateGrid.module.css`, and guard `new Image()` in `ViewerView.tsx` (`!isVideoItem(neighbor)`) and `ViewerInfoPanel.tsx` (`!isVideoItem(photo)`).
- [ ] **Step 4:** Run `npm run typecheck` and `python tests/test_bugfixes_tahap1_perf.py` to verify GREEN.

### Task 2: Fix Video Grid Placeholder, External Player Command & VideoPlayer UX
**Files:**
- Modify: `src-tauri/src/commands/library.rs`
- Modify: `src-tauri/src/lib.rs`
- Modify: `src/lib/ipc/library.ts`
- Modify: `src/lib/ipc/libraryAdapter.ts`
- Modify: `src/features/gallery/VirtualizedDateGrid.tsx`
- Modify: `src/features/gallery/VirtualizedDateGrid.module.css`
- Modify: `src/features/viewer/VideoPlayer.tsx`
- Modify: `src/features/viewer/VideoPlayer.module.css`
- Modify: `src/features/viewer/ViewerView.tsx`
- Test: `tests/test_bugfixes_tahap2_video_ux.py`

- [ ] **Step 1:** Write failing Playwright test `tests/test_bugfixes_tahap2_video_ux.py` verifying:
  - When a video thumbnail fails (`onError`), tile renders a non-blank video placeholder (`data-testid="video-thumb-placeholder-<id>"`) with visible filename and zero `<video>` tags in the grid.
  - All `VideoPlayer` icon/shortcut buttons (`video-ab-set-a`, `video-ab-set-b`, `video-step-back`, `video-step-forward`, `video-advanced-toggle`, `video-capture-btn`, `video-pip-btn`, `video-hide-ui-btn`) expose descriptive `title` tooltips.
  - When `codecError` is triggered, `video-codec-fallback` is visible and the bottom playback dock (`video-play-btn`, `video-seek-slider`) is hidden.
- [ ] **Step 2:** Run `python -m py_compile tests/test_bugfixes_tahap2_video_ux.py` and `python tests/test_bugfixes_tahap2_video_ux.py` to verify RED.
- [ ] **Step 3:** Implement `open_external_player` in Rust (`tauri_plugin_opener::OpenerExt::opener().open_path(...)` with `validate_safe_path`), expose it via `library.ts` / `libraryAdapter.ts` / `ViewerView.tsx`, replace grid `<video>` error fallback with clean `.videoPlaceholder` card, hide `bottomOverlay` when `codecError` is true, add `title` tooltips and clean `unslop` dock styling in `VideoPlayer`.
- [ ] **Step 4:** Run `cargo check` (in `src-tauri`), `npm run typecheck`, and `python tests/test_bugfixes_tahap2_video_ux.py` to verify GREEN.

### Task 3: Fix Video Info Panel Metadata, Selection Toolbar Guards, Terminology & Albums Empty State
**Files:**
- Modify: `src/features/viewer/VideoPlayer.tsx`
- Modify: `src/features/viewer/ViewerView.tsx`
- Modify: `src/features/viewer/ViewerInfoPanel.tsx`
- Modify: `src/features/viewer/ViewerInfoPanel.module.css`
- Modify: `src/features/gallery/SelectionToolbar.tsx`
- Modify: `src/features/gallery/GalleryView.tsx`
- Modify: `src/features/gallery/VirtualizedDateGrid.tsx`
- Modify: `src/features/gallery/AlbumsView.tsx`
- Test: `tests/test_bugfixes_tahap3_info_and_copy.py`

- [ ] **Step 1:** Write failing Playwright test `tests/test_bugfixes_tahap3_info_and_copy.py` verifying:
  - Opening `ViewerInfoPanel` on a playing video shows real dimensions (`160 × 120`, never `0 × 0`), shows `Durasi` & `Format`, and hides `Kamera`, `Lensa`, `Eksposur`, and `Histogram`.
  - Selecting 2 videos hides/disables `bulk-compare-btn` and `bulk-batch-edit-btn`, and delete confirmation/toast uses `"item"` / `"video"` rather than `"foto"`.
  - `AlbumsView` empty state displays `"Belum ada album"`.
- [ ] **Step 2:** Run `python -m py_compile tests/test_bugfixes_tahap3_info_and_copy.py` and `python tests/test_bugfixes_tahap3_info_and_copy.py` to verify RED.
- [ ] **Step 3:** Implement `onVideoMeta` callback in `VideoPlayer` -> `ViewerView` -> `ViewerInfoPanel`, conditional video vs photo info rows, `SelectionToolbar` `hasVideo` guard, context-aware `"foto"` vs `"item"`/`"video"` copy, and `AlbumsView` empty state copy.
- [ ] **Step 4:** Run `npm run typecheck` and `python tests/test_bugfixes_tahap3_info_and_copy.py` to verify GREEN.

### Task 4: Fix Settings Duplicated Pustaka Section & Final Full Verification
**Files:**
- Modify: `src/features/settings/SettingsView.tsx`
- Test: `tests/test_bugfixes_tahap4_settings.py`

- [ ] **Step 1:** Write failing Playwright test `tests/test_bugfixes_tahap4_settings.py` verifying `settings-tab-appearance` does NOT contain `Pustaka` folder/cache controls, while `settings-tab-library` DOES, and initial `cacheLabel` is not `"412 MB"`.
- [ ] **Step 2:** Run `python -m py_compile tests/test_bugfixes_tahap4_settings.py` and `python tests/test_bugfixes_tahap4_settings.py` to verify RED.
- [ ] **Step 3:** Remove duplicated `Pustaka` block from `tab === "appearance"` in `SettingsView.tsx`, initialize `cacheLabel` to `"—"` and reset to `"0.0 MB (0)"`.
- [ ] **Step 4:** Run `npm run typecheck`, `npm run build`, `npm run lint`, `cargo test` (in `src-tauri`), and all Playwright tests (`tests/test_bugfixes_*.py` + existing `tests/test_mediapeak_video.py`, `tests/test_tahap4_gallery.py`, `tests/test_tahap8_features.py`, `tests/test_tahap9_polish_and_smoke.py`).

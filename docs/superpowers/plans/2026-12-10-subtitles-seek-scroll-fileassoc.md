# VideoPeak Subtitles, Instant Seek, Startup Scroll & Windows File Associations Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix embedded MKV/sidecar subtitles, eliminate multi-second video seek lag, eliminate startup scroll lag, and automate Windows file associations + Default Apps UX for all 33 supported image/video formats.

**Architecture:** Implement a pure-Rust EBML/Matroska subtitle extractor (`subtitle.rs`) paired with a 60fps React caption overlay in `VideoPlayer.tsx`, separate UI preview time from throttled `fastSeek` + 1 MB lock-free Range streaming in `protocol.rs`, defer startup `prune_missing_photos()` and memoize grid tiles (`GridTile`), and add runtime `HKCU` Windows file association registration (`file_assoc.rs`) + interactive Default Apps controls in `SettingsView.tsx`.

**Tech Stack:** Rust (`std::fs`, `winreg`/Win32 FFI, `rusqlite`, `tokio`), React 19, TypeScript, CSS Modules, Python + Playwright.

## Global Constraints
- Zero native HTML interactive elements (`assert_no_native_interactive` invariant).
- Pure Rust implementation with zero external binary (`ffmpeg`) or new network crate dependencies.
- TDD: Failing unit/Playwright test before every stage, `python -m py_compile` syntax check, and fresh verification output before completion.

---

### Task 5: MKV & Sidecar Video Subtitles
**Files:**
- Create: `src-tauri/src/library/subtitle.rs`
- Modify: `src-tauri/src/library/mod.rs`, `src-tauri/src/commands/library.rs`, `src-tauri/src/lib.rs`
- Modify: `src/lib/ipc/library.ts`, `src/lib/ipc/libraryAdapter.ts`
- Modify: `src/features/viewer/VideoPlayer.tsx`, `src/features/viewer/VideoPlayer.module.css`
- Test: `tests/test_bugfixes_tahap5_subtitles.py`

### Task 6: Instant Video Seek / Scrubbing & Lock-Free Range Streaming
**Files:**
- Modify: `src-tauri/src/state.rs`, `src-tauri/src/protocol.rs`, `src-tauri/src/lib.rs`
- Modify: `src/features/viewer/VideoPlayer.tsx`
- Test: `tests/test_bugfixes_tahap6_instant_seek.py`

### Task 7: Startup & First-Scroll Lag Optimization
**Files:**
- Modify: `src-tauri/src/lib.rs`, `src-tauri/src/library/thumbnail.rs`, `src-tauri/src/protocol.rs`, `src-tauri/src/state.rs`
- Modify: `src/features/gallery/VirtualizedDateGrid.tsx`
- Test: `tests/test_bugfixes_tahap7_scroll_perf.py`

### Task 8: Windows File Associations & Default Apps UX for All 33 Supported Extensions
**Files:**
- Create: `src-tauri/src/library/file_assoc.rs`
- Modify: `src-tauri/src/library/mod.rs`, `src-tauri/src/commands/library.rs`, `src-tauri/src/lib.rs`, `src-tauri/nsis/hooks.nsh`
- Modify: `src/lib/ipc/library.ts`, `src/lib/ipc/libraryAdapter.ts`
- Modify: `src/features/settings/SettingsView.tsx`, `src/features/settings/SettingsView.module.css`
- Test: `tests/test_bugfixes_tahap8_file_assoc.py`

# Vistra Total Rebrand Implementation Plan

> **For agentic workers:** Execute steps sequentially with TDD verification (`cargo test`, `typecheck`, `lint`, `vite build`, Python `py_compile`, and Playwright E2E) plus full NSIS/MSI release build.

**Goal:** Completely rebrand **MediaPeak** to **Vistra** across logo, app/desktop/setup icons (using pure transparent `rebrand/vistra-app-icon.svg` and `rebrand/vistra-logo-and-text.svg`), Rust crate/IPC/protocol (`vistra://`, `vistra_lib`), Windows file associations & NSIS hooks, frontend components/stores/CSS/translations, and test suites — while automatically migrating legacy `mediapeak`/`photopeak` data & settings.

---

### Steps
1. **Generate Vistra Icons & Brand Assets:** Rasterize `rebrand/vistra-app-icon.svg` into a transparent 1024×1024 PNG and run `npm run tauri icon` to overwrite all Windows `.ico`, `.png`, Store, `.icns`, Android, and iOS icons under `src-tauri/icons/`. Replace `public/mediapeak-icon.svg` & `photopeak-icon.svg` with `public/vistra-icon.svg` and update `index.html`. Replace `MediaPeakLogo.tsx` with `VistraLogo.tsx` (`VistraAppIcon`, `VistraWordmark`).
2. **Rebrand Rust Backend & Installer Hooks (`src-tauri/`):** Rename crate (`Cargo.toml` -> `vistra` / `vistra_lib`, `main.rs`), `tauri.conf.json` (`Vistra`, `com.vistra.player`, `vistra:` CSP), `capabilities/default.json`, `lib.rs` (`vistra` protocol, `vistra://` events, `vistra.db` with `mediapeak.db` + `photopeak.db` migration), `logging.rs` (`vistra.log`), `theme.rs`, `commands/*`, `imaging/pipeline.rs` (`.vistra.json` with `.mediapeak.json` + `.photopeak.json` fallback), `library/file_assoc.rs` (`Vistra Media`), `library/db.rs`, `nsis/hooks.nsh`, and all `src-tauri/tests/*.rs`. Verify with `cargo test`.
3. **Rebrand Frontend Components, Stores & IPC (`src/`):** Update `package.json`, `build-installer.bat`, `src/lib/ipc/*` (`http://vistra.localhost`, `vistra://`), `src/stores/*` (`vistra.settings.v1` / `vistra.theme.v1` with fallback migration, `profile-vistra`), `TitleBar.tsx`, `ErrorBoundary.tsx`, `SettingsView.tsx`, `EditorView.tsx`, `PipMiniPlayer.tsx`, `VideoPlayer.tsx`, `ComponentShowcase.tsx`, `translations.ts`, and `styles/*`. Verify `typecheck`, `lint`, and `npm run build`.
4. **Update Tests, Visual Screenshots & Full Verification:** Rename `tests/test_mediapeak_video.py` -> `tests/test_vistra_video.py`, update `test_audit_fixes.py`, `test_pip_window.py`, `test_tahap1_tokens_and_shell.py`, `test_vlc_features.py`, and run all Python Playwright suites + `cargo test` + `build-installer.bat --no-pause`.

<div align="center">
  <img src="rebrand/vistra-logo-and-text.svg" alt="Vistra Logo" width="160" />
  <h1>Vistra Media Player</h1>
  <p>
    <strong>Modern, fast, and lightweight Photo &amp; Video Viewer, Advanced Video Player, and Non-Destructive Photo Editor for 64-bit Windows 10 &amp; 11</strong>
  </p>

  <p>
    <a href="https://github.com/zypherianastrid/Vistra/releases">
      <img src="https://img.shields.io/badge/version-0.3.0-2563eb.svg?style=for-the-badge" alt="Version 0.3.0" />
    </a>
    <a href="https://github.com/zypherianastrid/Vistra/releases">
      <img src="https://img.shields.io/badge/platform-Windows%20x64-0ea5e9.svg?style=for-the-badge&logo=windows11&logoColor=white" alt="Windows x64" />
    </a>
    <a href="#tech-stack--architecture">
      <img src="https://img.shields.io/badge/Tauri%202-FFC131?style=for-the-badge&logo=tauri&logoColor=black" alt="Tauri 2" />
    </a>
    <a href="#tech-stack--architecture">
      <img src="https://img.shields.io/badge/Rust-000000?style=for-the-badge&logo=rust&logoColor=white" alt="Rust" />
    </a>
    <a href="#tech-stack--architecture">
      <img src="https://img.shields.io/badge/React%2019-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" />
    </a>
    <a href="#tech-stack--architecture">
      <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
    </a>
  </p>

  <p>
    <a href="https://github.com/zypherianastrid/Vistra/releases/latest">
      <strong>Download Installer: Vistra_0.3.0_x64-setup.exe</strong>
    </a>
    &nbsp;|&nbsp;
    <a href="https://github.com/zypherianastrid/Vistra/releases">
      <strong>All GitHub Releases</strong>
    </a>
  </p>
</div>

> **Download Installer:** Grab [`Vistra_0.3.0_x64-setup.exe`](https://github.com/zypherianastrid/Vistra/releases/latest) (NSIS 64-bit Setup with Vistra icon & automatic Windows image + video file associations) or `Vistra_0.3.0_x64_en-US.msi` from **[GitHub Releases](https://github.com/zypherianastrid/Vistra/releases)**.

---

## Tech Stack & Architecture

<div align="center">
  <img src="https://skillicons.dev/icons?i=tauri,rust,react,ts,vite,sqlite,css,py" alt="Tech Stack Icons" />
</div>

<br />

| Layer | Technology | Icon | Role in Vistra |
| :--- | :--- | :---: | :--- |
| **Desktop Shell & IPC** | **Tauri 2** | ![Tauri](https://img.shields.io/badge/-Tauri%202-FFC131?style=flat-square&logo=tauri&logoColor=black) | Lightweight WebView2 shell, custom `vistra://` protocol with HTTP `206` Range video streaming, Win32 DWM & file associations |
| **Native Backend & Imaging** | **Rust** | ![Rust](https://img.shields.io/badge/-Rust-000000?style=flat-square&logo=rust&logoColor=white) | Multi-threaded folder indexing (`walkdir`, `notify`), parallel thumbnailing (`rayon`), EXIF parsing, non-destructive image pipeline (`image`, `fast_image_resize`) |
| **Frontend UI** | **React 19** | ![React](https://img.shields.io/badge/-React%2019-20232A?style=flat-square&logo=react&logoColor=61DAFB) | Custom zero-native-control UI design system, virtualized gallery grid, floating photo viewer, and advanced video player |
| **Type Safety** | **TypeScript** | ![TypeScript](https://img.shields.io/badge/-TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) | Strict typing (`strict`, `exactOptionalPropertyTypes`), zero `any` policy across stores, adapters, and components |
| **State Management** | **Zustand** | ![Zustand](https://img.shields.io/badge/-Zustand-443E38?style=flat-square&logo=react&logoColor=white) | Reactive library, viewer, editor undo/redo history, theme, and persisted user settings (`vistra.*.v1`) |
| **Database & Cache** | **SQLite** | ![SQLite](https://img.shields.io/badge/-SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white) | `rusqlite` bundled media index, fast search/filtering, ratings, tags, and album management |
| **Bundler & Styling** | **Vite & CSS Modules** | ![Vite](https://img.shields.io/badge/-Vite-646CFF?style=flat-square&logo=vite&logoColor=white) | Instant HMR dev server, scoped CSS Modules with Light / Dark / Windows Accent design tokens |
| **E2E Verification** | **Python & Playwright** | ![Playwright](https://img.shields.io/badge/-Playwright-2EAD33?style=flat-square&logo=playwright&logoColor=white) | Automated browser & UI E2E verification (`tests/test_vistra_video.py`, `tests/test_vlc_features.py`, `tests/test_audit_fixes.py`, `tests/test_pip_window.py`) |

---

## What's New in v0.3.0

- **Complete Rebrand to Vistra:** Brand-new transparent geometric V-play **Vistra** identity across app, desktop, taskbar, PiP, and installer icons (`src-tauri/icons/`), `VISTRA MEDIA PLAYER` horizontal wordmark in `Settings → Tentang`, `vistra://` streaming protocol & events, NSIS registry cleanup of legacy `PhotoPeak`/`MediaPeak` keys, and automatic one-way migration of existing databases (`mediapeak.db` / `photopeak.db` → `vistra.db`), settings (`vistra.*.v1`), and `.vistra.json` sidecars.
- **VLC Video Player Features & User Behaviors:** Added **10-Band Audio Equalizer** (with `Flat`, `Rock`, `Cinema`, `Bass Boost`, `Vocal`, `Classical`, `Jazz`, `Pop` presets), Stereo Pan (`L–R`), Audio Boost (`50%–200%`), Audio & Subtitle timing sync (`±10s`), Video Effects (`Hue`, `Gamma`, `Sharpen`, `Posterize`, `Brightness`, `Contrast`, `Saturation`), **Go to Time** dialog (`Ctrl+G` / `Ctrl+T`), **Time Bookmarks** & **MKV/WebM Chapters**, right-drag **Mouse Gestures**, selectable **VLC / Vistra shortcut profile**, configurable resume playback behavior, Repeat modes (`Off`/`One`/`All`), and instant **`Esc` restore** when Video Player UI is hidden via **Sembunyikan UI** (`U`).
- **35 Security, Stability & Performance Audit Fixes:** Strict CORS whitelist (`tauri.localhost` / `vistra.localhost`), UNC / `\\?\` canonical path normalization, IPC path traversal & unsafe-extension guards, SQL `LIKE` wildcard escaping, capped HTTP `206` chunk fallback, mutex poison recovery, React `ErrorBoundary`, and rotating diagnostic logs (`vistra.log`).
- **Previously in v0.2.2:** Native Always-On-Top PiP mini-window, pure-Rust EBML `.mkv` subtitle extraction + Subtitle Customization Studio (`C`), throttled `fastSeek`, and Windows 11 `UserChoiceLatest` file-association status across 33 formats.

---

## Visual Showcase

### Video Player & Mode Video Lanjutan

Frameless video stage supporting 15 video extensions with HTTP `206` range streaming, Prev/Next navigation, Favorite & Info panel, and **Mode Video Lanjutan** (`V`) featuring frame-by-frame stepping, `0.25×–4×` playback speed, `requestAnimationFrame` A–B Loop, Web Audio `GainNode` Audio Boost (`200%`), brightness/contrast/saturation filters, stage-aware rotation/flip, and PNG frame capture.

![Vistra Video Player & Mode Video Lanjutan](docs/screenshots/10-video-player-advanced.png)

### Image Viewer (Light & Dark Mode)

Minimalist fullscreen canvas with 3 floating capsule cards, a standalone **Edit** pill button, compact zoom control (`- XX% +`), center filmstrip dock, and borderless transparent rendering for PNG/SVG/WebP assets. Zooming in automatically hides all floating controls; zooming out immediately brings them back.

| Light Mode (Default) | Dark Mode |
| :---: | :---: |
| ![Vistra Viewer Light Mode](docs/screenshots/03-viewer-light.png) | ![Vistra Viewer Dark Mode](docs/screenshots/04-viewer-dark.png) |

### Photo Info & EXIF Panel

Toggle with `I` or the Info icon to inspect resolution, file size, camera/lens metadata, GPS coordinates, RGB histogram, star ratings, and custom tags.

![Vistra Viewer Info Panel](docs/screenshots/05-viewer-info-panel.png)

### Collection & Multi-Extension Filter (`Semua / Foto / Video`)

High-speed virtualized date-grouped media grid with paginated batching, `Semua / Foto / Video` media type filter, video badges, single-click open to Viewer/VideoPlayer, long-press multi-selection, and multi-select extension filtering (`JPG`, `PNG`, `WEBP`, `AVIF`, `SVG`, `MP4`, `MKV`, `WEBM`, and more).

| Collection (Light Mode) | Collection Dark + Extension Filter |
| :---: | :---: |
| ![Vistra Collection Light Mode](docs/screenshots/01-collection-light.png) | ![Vistra Collection Dark Filter](docs/screenshots/02-collection-dark-filter.png) |

### Non-Destructive Photo Editor

Interactive side-by-side split comparison, one-click Auto Enhance & Auto White Balance, RGB Tone Curve, Clarity/Sharpen/NR, 18 built-in filter presets, Crop & Straighten with auto-zoom, Markup annotations with Rust glyph text rendering, Spot Heal & Red-Eye Retouch, Post-crop Resize, and Batch Export.

| Adjustments & Split Compare | Filter Presets |
| :---: | :---: |
| ![Vistra Editor Adjust](docs/screenshots/06-editor-adjust.png) | ![Vistra Editor Filters](docs/screenshots/07-editor-filters.png) |

### Folder Management & Dynamic Windows Appearance

Scan the entire PC or manage individual folders, switch Light / Dark / System themes, and sync automatically with Windows DWM wallpaper accent color.

| Folders | Appearance & Settings | About Vistra |
| :---: | :---: | :---: |
| ![Vistra Folders](docs/screenshots/08-folders.png) | ![Vistra Settings](docs/screenshots/09-settings.png) | ![Vistra About](docs/screenshots/11-settings-about.png) |

---

## Key Features

- **Multi-Extension Video Player, Subtitle Studio & Native PiP:**
  - Native HTTP `206` Partial Content range streaming (`1 MB` chunks + path cache) via `vistra://` for **15 video formats**: `.mp4`, `.m4v`, `.webm`, `.mkv`, `.mov`, `.avi`, `.wmv`, `.flv`, `.ogv`, `.3gp`, `.ts`, `.mts`, `.m2ts`, `.mpg`, `.mpeg`.
  - **MKV, Sidecar & External Subtitles:** Pure-Rust EBML parser for embedded `.mkv`/`.webm` subtitles (`S_TEXT/ASS`, `S_TEXT/UTF8`) plus automatic sidecar discovery (`.srt`, `.vtt`, `.ass`, `.ssa`), manual external subtitle loading, and `-10.0s` to `+10.0s` timing delay sync.
  - **Subtitle Customization Studio:** Redesigned 2-column graphite popover with pinned live preview, quick presets (`Bioskop`, `Minimalis`, `Kontras Tinggi`), font family/size/weight/line-height, text & box color/opacity swatches, edge outline/shadow/raised effects, corner radius, and vertical position/alignment persisted across sessions and PiP.
  - **Native Always-On-Top Picture-in-Picture (`PiP`):** Dedicated frameless full-bleed `alwaysOnTop` Tauri mini-window with Vistra's taskbar icon, automatic video aspect-ratio fit (zero border, zero cropping), subtitle overlay, and two-way playback/timestamp sync back to the main viewer.
  - **Instant Scrubbing & Mode Video Lanjutan (`V`):** Throttled `fastSeek` timeline scrubbing, frame-by-frame step (`1/30s`), playback speed (`0.25×` – `4×`), `requestAnimationFrame` **A–B Loop**, Web Audio `GainNode` **Audio Boost (`0%–200%`)**, high-contrast Light/Dark video overlays (`Visual & Audio`), stage-aware `90°`/`270°` Rotate & Flip, PNG frame capture, and external system player fallback for unsupported codecs.
- **Minimalist Floating Photo Viewer:**
  - Fullscreen photo stage with 3 separated top cards (`< Koleksi`, centered title/metadata, action icons pill) plus a standalone primary **Edit** pill.
  - Smooth zoom state machine, transparent asset rendering, slideshow playback (`fade` / `slide`), lossless orientation saving, copy to clipboard, set as Windows desktop wallpaper, print, and export.
- **High-Performance Virtualized Library:**
  - Smooth rendering for thousands of photos and videos via row-virtualized date grouping, `Semua / Foto / Video` quick filter, and native disk thumbnail caching.
  - Real-time NTFS file & folder watcher plus automatic startup pruning so files/folders deleted on disk are immediately removed from Vistra.
  - Registered Windows file associations via NSIS for **18 image formats** + **15 video formats**.
- **Production-Ready Non-Destructive Photo Editor:**
  - **Potong (Crop & Transform):** Preset & custom aspect ratios, live straighten with auto-zoom, rotate, flip.
  - **Atur (Adjustments):** Auto Enhance, Auto WB, Exposure, Brightness, Contrast, Highlights, Shadows, Whites, Blacks, Saturation, Vibrance, RGB Tone Curve, Sharpen, Clarity, Noise Reduction, Vignette.
  - **Filter, Markup, Retouch & Resize:** 18 color presets, scaled vector/text markup, Spot Heal & Red-Eye retouch, post-crop/rotate resize, `.vistra.json` sidecar (with `.photopeak.json` fallback), and EXIF preservation/stripping on export.

---

## Keyboard Shortcuts

| Context | Shortcut | Action |
| :--- | :--- | :--- |
| Viewer | `←` / `→` | Previous / Next media |
| Viewer | `+` / `-` | Zoom In (hide UI) / Zoom Out (reveal UI) |
| Viewer | `0` / `1` | Fit to screen / 100% actual size |
| Viewer | `R` / `Shift+R` | Rotate 90° CW / Reset transform |
| Viewer | `I` | Toggle Info & EXIF panel |
| Viewer | `E` | Enter Photo Editor |
| Viewer | `Space` / `F` | Slideshow / Fullscreen |
| Video Player | `Space` / `K` | Play / Pause video |
| Video Player | `J` / `L` or `←` / `→` | Seek -10s / +10s (works even when UI is hidden) |
| Video Player | `U` / `Esc` | Hide Video Player UI (`U`) / immediately reveal hidden UI (`Esc`) |
| Video Player | `C` | Toggle / Open Subtitles & Studio |
| Video Player | `,` / `.` | Step backward / forward 1 frame |
| Video Player | `M` / `V` | Mute / Toggle Mode Video Lanjutan |
| Video Player | `[` / `]` | Set A–B Loop Start / End |
| Editor | `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| Editor | `Esc` | Exit back to Viewer (prompts if unsaved) |

---

## Development & Building

### Prerequisites

- **Node.js 20+** and **npm**
- **Rust (stable MSVC toolchain)** on Windows
- **Python 3.10+** + `playwright` (for E2E tests)

### Install & Run in Dev Mode

```powershell
npm install
npm run tauri dev
```

### Typecheck, Lint, Format & Test

```powershell
npm run format:check
npm run typecheck
npm run lint
npm run build
cargo test --manifest-path src-tauri\Cargo.toml
cargo clippy --manifest-path src-tauri\Cargo.toml -- -D warnings
```

Run the Playwright E2E tests sequentially:

```powershell
python tests/test_vistra_video.py
python tests/test_vlc_features.py
python tests/test_audit_fixes.py
python tests/test_editor_production.py
```

### Build Windows x64 Installer

```powershell
# Using the helper batch script:
.\build-installer.bat

# Or directly via npm:
npm run tauri build
```

Outputs are generated under:
- `src-tauri/target/release/bundle/nsis/Vistra_0.3.0_x64-setup.exe` (NSIS Setup 64-bit)
- `src-tauri/target/release/bundle/msi/Vistra_0.3.0_x64_en-US.msi` (MSI 64-bit)

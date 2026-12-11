<div align="center">
  <img src="rebrand/vistra-logo-and-text.svg" alt="Vistra Logo" width="180" />
  <h1>Vistra Media Player</h1>
  <p>
    <strong>All-in-One Photo &amp; Video Viewer, VLC-Grade Advanced Video Player, Side-by-Side Compare, and Non-Destructive Photo Editor for 64-bit Windows 10 &amp; 11</strong>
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
      <strong>Download Installer: Vistra_0.3.0_x64-setup.exe (~6.0 MiB)</strong>
    </a>
    &nbsp;|&nbsp;
    <a href="https://github.com/zypherianastrid/Vistra/releases">
      <strong>All GitHub Releases</strong>
    </a>
  </p>
</div>

> **Download Installer:** Grab [`Vistra_0.3.0_x64-setup.exe`](https://github.com/zypherianastrid/Vistra/releases/latest) (NSIS 64-bit Setup with transparent Vistra icon & automatic Windows 33-format associations) or `Vistra_0.3.0_x64_en-US.msi` (~8.6 MiB) from **[GitHub Releases](https://github.com/zypherianastrid/Vistra/releases)**.

---

## Why Vistra? Key Advantages

Most Windows users end up juggling three disconnected utilities: one heavy gallery app for photos, one dated media player for MKV videos, and a separate editor for quick crops, retouching, and EXIF cleanup. **Vistra unifies all of them into a single ~6 MiB native Windows installer powered by Rust + SQLite + WebView2:**

1. **Unified Photo + Video + Non-Destructive Editor + Side-by-Side Compare:** Browse thousands of photos & videos in one virtualized date-grouped timeline, watch MKV/MP4 videos with full Web Audio DSP & embedded subtitles, inspect EXIF/GPS/RGB histograms, compare two images pixel-for-pixel, or apply non-destructive edits & batch exports—without switching apps.
2. **Ultra-Compact (~6 MiB) & Rust-Accelerated:** Instead of shipping a ~150+ MiB Electron runtime, Vistra pairs a compiled Rust backend (`rayon` parallel WebP thumbnailing, `walkdir` indexing, bundled SQLite index, `notify` NTFS watcher) with the system WebView2 runtime.
3. **VLC-Grade Video Power Inside a Clean Floating Glass UI:** Keeps the distraction-free zero-chrome stage when watching, while packing **18 authentic VLC 10-band equalizer presets** (`60 Hz–16 kHz`), Dynamic Range Compressor, Spatializer, Stereo Channel Routing, `200%` Audio Boost, live Video Effects (`Hue`, `Gamma`, `Sharpen`, `Posterize`, `Rotate`, `Crop`), **A–B Loop**, Frame Stepping, Bookmarks, Chapters, Mouse Gestures, and selectable **VLC / Vistra shortcut profiles**.
4. **Pure-Rust Embedded `.mkv`/`.webm` Subtitles & Live Subtitle Studio:** Extracts embedded `S_TEXT/ASS` and `S_TEXT/UTF8` tracks directly in Rust without spawning heavy helper processes, auto-discovers sidecars, supports `±10.0s` delay sync, and lets you customize font, edge outline/shadow/raised style, corner radius, opacity, and vertical alignment live in the **Subtitle Studio (`C`)**.
5. **True Frameless Always-On-Top PiP Mini-Window:** Spawns a dedicated borderless `alwaysOnTop` Tauri mini-window (`vistra://pip`) with Vistra's taskbar icon, automatic video aspect-ratio lock (zero black bars or forced cropping), synchronized subtitles, and two-way playback/seek sync back to the main viewer.
6. **Non-Destructive Photo Editing with Metadata Privacy:** Every adjustment, curve, crop, retouch (`Spot Heal`, `Red-Eye`, `Clone`), and markup annotation saves cleanly to `.vistra.json` sidecars without touching originals, and exports let you either keep EXIF or strip camera/GPS metadata in one click.
7. **Live Windows 11 Integration & Zero Bloat:** Automatically syncs with Windows DWM wallpaper accent color changes in real time, supports Windows 11 `UserChoiceLatest` across **33 image & video formats**, has **zero ads, zero cloud account lock-in, and zero telemetry**, and seamlessly migrates existing legacy databases and sidecars (`MediaPeak` / `PhotoPeak` → `Vistra`).

---

## Vistra vs. Competitors

| Capability | **Vistra v0.3.0** | **Windows Photos + Media Player** | **VLC Media Player** | **PotPlayer** | **ImageGlass / IrfanView** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Unified Photo Gallery + Video Player + Editor** | ✅ **All-in-One** | ⚠️ Split across 2 apps | ❌ Video/Audio only | ❌ Video/Audio focus | ❌ Image focus |
| **Installer Footprint (Windows x64)** | ✅ **~6.0 MiB (NSIS)** | Bundled in OS (heavy RAM) | ~42 MiB | ~35 MiB | ~5–35 MiB |
| **Virtualized Date-Grouped Grid + Parallel SQLite Cache** | ✅ (`rayon` + `rusqlite`) | ⚠️ Sluggish on huge folders | ❌ Basic folder list | ❌ Playlist list only | ❌ Browserless / limited |
| **10-Band Audio Equalizer (18 VLC Curves) + Compressor + Spatializer** | ✅ **18 Presets + DSP** | ❌ Basic EQ only | ✅ 10-Band EQ & DSP | ✅ Audio DSP | ❌ N/A |
| **Pure-Rust Embedded MKV Subtitles + Live Styling Studio** | ✅ (`S_TEXT/ASS` & `UTF8`) | ⚠️ Basic caption render | ⚠️ Settings dialog only | ✅ Rich styling | ❌ N/A |
| **Native Frameless Always-On-Top PiP (Zero Letterbox)** | ✅ **Dedicated Tauri Window** | ❌ Fixed aspect / missing | ⚠️ Minimal view | ✅ Floating mini mode | ❌ N/A |
| **Non-Destructive Photo Editor + Retouch + Batch Export** | ✅ **6 Tabs + `.vistra.json`** | ⚠️ Basic edits, destructive | ❌ Snapshot only | ❌ N/A | ⚠️ Destructive edits |
| **Side-by-Side Zoomed Image Comparison + EXIF/GPS/Histogram** | ✅ (`CompareView` + `Info`) | ❌ Separate windows | ❌ N/A | ❌ N/A | ⚠️ Basic / plugin |
| **100% Floating Zero-Chrome UI + Live Windows DWM Accent** | ✅ **Light / Dark / DWM** | ⚠️ Partial Fluent chrome | ❌ Classic Win32 UI | ⚠️ Skinnable Win32 UI | ⚠️ Classic toolbar UI |
| **Dual Shortcut Profiles (Native + VLC Keys) & `U`/`Esc` Hide UI** | ✅ (`Vistra` + `VLC`) | ❌ Fixed | ✅ Configurable | ✅ Configurable | ⚠️ Configurable |
| **Ad-Free, Zero Account & Zero Telemetry** | ✅ **100% Local** | ❌ Telemetry / OneDrive prompts | ✅ Open & offline | ⚠️ Sponsored installer option | ✅ Clean |

### Where Vistra Wins Out of the Box
- **Versus Windows Photos & Windows Media Player:** Vistra replaces both default apps with faster SQLite-backed folder/PC scanning, a far more capable non-destructive editor (RGB Tone Curves, Spot Heal, Clone, Markup, Lanczos3 Resize, EXIF stripping), side-by-side zoomed compare, and real audio/video DSP (18 EQ presets, Audio Boost up to 200%, A–B Loop, Frame Stepping).
- **Versus VLC Media Player & PotPlayer:** Vistra brings VLC's beloved keyboard shortcuts, mouse gestures, 10-band EQ curves, bookmarks, chapters, A–B loop, and subtitle delay sync into a cohesive Light/Dark/DWM-accented desktop app that also manages, compares, and edits your entire photo collection.
- **Versus IrfanView / ImageGlass:** Alongside fast multi-format image viewing (including transparent PNG/SVG/WebP and EXIF/GPS inspection), Vistra delivers native HTTP `206` range video streaming, embedded MKV subtitle extraction, dedicated Always-On-Top PiP, and full non-destructive JSON sidecars.

---

## What's New in v0.3.0

- **Complete Rebrand to Vistra:** Brand-new transparent geometric V-play **Vistra** identity across app, desktop shortcut, taskbar, PiP, and installer icons (`src-tauri/icons/`), `VISTRA MEDIA PLAYER` horizontal wordmark in **Pengaturan → Tentang**, `vistra://` streaming protocol & events, NSIS registry cleanup of legacy `PhotoPeak`/`MediaPeak` keys, and automatic one-way migration of existing databases (`mediapeak.db` / `photopeak.db` → `vistra.db`), settings (`vistra.*.v1`), and `.vistra.json` sidecars.
- **Full VLC Video Feature Parity & User Behaviors:** Added **10-Band Audio Equalizer** with all **18 authentic VLC presets** (`Flat` to `Techno`), Preamp, **Dynamic Range Compressor**, **Spatializer**, **Stereo Channel Modes** (`Stereo`, `Left`, `Right`, `Reverse`, `Mono`), **Audio Boost (`0%–200%`)**, Audio & Subtitle timing sync (`±10.0s`), stage-aware Video Effects (`Hue`, `Gamma`, `Sharpen`, `Posterize`, `Invert`, `Sepia`, `Rotate`, `Aspect/Crop`), **Go to Time** (`Ctrl+G` / `Ctrl+T`), **Time Bookmarks** & **MKV/WebM Chapters**, right-drag **Mouse Gestures**, selectable **VLC / Vistra shortcut profile**, configurable resume behavior, Repeat (`Off`/`One`/`All`), and instant **`Esc` restore** when Video Player UI is hidden via **Sembunyikan UI** (`U`).
- **35 Security, Stability & Performance Audit Fixes + UI Polish:** Enforced strict CORS (`tauri.localhost` / `vistra.localhost`), UNC / `\\?\` canonical path normalization, IPC path traversal & unsafe-extension guards, SQL `LIKE` wildcard escaping, capped HTTP `206` chunk fallback for non-range video requests, `Mutex` poison recovery, React `ErrorBoundary`, rotating diagnostic logs (`vistra.log`), unobstructed popover anchoring above the video seekbar, and responsive filmstrip sizing when the Info drawer is open.
- **Previously in v0.2.2:** Native Always-On-Top PiP mini-window, pure-Rust EBML `.mkv` subtitle extraction + Subtitle Customization Studio (`C`), throttled `fastSeek`, and Windows 11 `UserChoiceLatest` file-association status across 33 formats.

---

## Visual Showcase

### Video Player, Mode Video Lanjutan & Subtitle Studio

Frameless video stage supporting 15 video formats with HTTP `206` range streaming, Prev/Next navigation, Favorite & Info panel, **Mode Video Lanjutan** (`V`) with 10-Band EQ + Compressor + Spatializer + Video Effects + Bookmarks/Chapters, and **Subtitle Studio** (`C`) with live preview and pure-Rust MKV subtitle extraction.

| Mode Video Lanjutan (`EQ & DSP` + Speed OSD) | Subtitle Studio (`Kustomisasi` + Top Subtitle) |
| :---: | :---: |
| ![Vistra Video Player & Mode Video Lanjutan](docs/screenshots/10-video-player-advanced.png) | ![Vistra Subtitle Studio](docs/screenshots/12-subtitle-studio.png) |

### Image Viewer, Info/EXIF Panel & Side-by-Side Compare

Minimalist fullscreen canvas with 3 floating capsule cards, standalone **Edit** pill button, borderless transparent rendering for PNG/SVG/WebP assets, responsive bottom filmstrip, rich **Info & EXIF/GPS/RGB Histogram** drawer (`I`), and synchronized zoomed **Side-by-Side Compare View**.

| Light Mode (Default) | Dark Mode |
| :---: | :---: |
| ![Vistra Viewer Light Mode](docs/screenshots/03-viewer-light.png) | ![Vistra Viewer Dark Mode](docs/screenshots/04-viewer-dark.png) |

| Photo Info, EXIF, GPS & RGB Histogram (`I`) | Side-by-Side Zoomed Compare |
| :---: | :---: |
| ![Vistra Viewer Info Panel](docs/screenshots/05-viewer-info-panel.png) | ![Vistra Side-by-Side Compare](docs/screenshots/13-compare-view.png) |

### Collection & Multi-Extension Filter (`Semua / Foto / Video`)

High-speed row-virtualized date-grouped media grid (`Otomatis / Bulan / Hari / Tanpa grup`) with timeline year/month scrubber, paginated batching, `Semua / Foto / Video` quick filter, duration & favorite badges, single-click open, long-press / `Ctrl+Click` multi-selection, and bulk toolbar (`Album`, `Compare`, `Batch Edit`, `Batch Rename`, `Copy`, `Move`, `Export`, `Delete`).

| Collection (Light Mode) | Collection Dark + Extension & Rating Filter |
| :---: | :---: |
| ![Vistra Collection Light Mode](docs/screenshots/01-collection-light.png) | ![Vistra Collection Dark Filter](docs/screenshots/02-collection-dark-filter.png) |

### Non-Destructive Photo Editor

Interactive side-by-side **Sebelum / Sesudah** split comparison, 1-click Auto Enhance & Auto White Balance, RGB Tone Curve, HSL shifts, Clarity/Sharpen/NR/Vignette, **18 color presets**, Crop & Straighten with auto-zoom, vector/text Markup (Rust glyph rendering), Spot Heal / Red-Eye / Clone Retouch, post-crop multi-algorithm Resize (`Lanczos3`, `Catmull-Rom`, `Bilinear`, `Nearest`), and EXIF-aware export.

| Adjustments & Split Compare | Filter Presets (18 Built-In Styles) |
| :---: | :---: |
| ![Vistra Editor Adjust](docs/screenshots/06-editor-adjust.png) | ![Vistra Editor Filters](docs/screenshots/07-editor-filters.png) |

### Folder Management, Appearance & About Vistra

Scan the entire PC or manage individual watched folders with real-time NTFS syncing, switch Light / Dark / System themes synced to Windows DWM wallpaper accent color, customize grouped shortcuts (`Vistra` / `VLC` profiles), and inspect build info in **Pengaturan → Tentang**.

| Folders & Whole-PC Scan | Appearance & DWM Accent | About Vistra (`v0.3.0`) |
| :---: | :---: | :---: |
| ![Vistra Folders](docs/screenshots/08-folders.png) | ![Vistra Settings](docs/screenshots/09-settings.png) | ![Vistra About](docs/screenshots/11-settings-about.png) |

---

## Supported Formats (33 Native Formats)

- **18 Image Formats:** `.jpg`, `.jpeg`, `.jpe`, `.jfif`, `.png`, `.apng`, `.gif`, `.webp`, `.avif`, `.aviv`, `.bmp`, `.dib`, `.tif`, `.tiff`, `.ico`, `.svg`, `.tga`, `.qoi`
- **15 Video Formats:** `.mp4`, `.m4v`, `.webm`, `.mkv`, `.mov`, `.avi`, `.wmv`, `.flv`, `.ogv`, `.3gp`, `.ts`, `.mts`, `.m2ts`, `.mpg`, `.mpeg`
- **4 Subtitle Formats (+ Embedded MKV/WebM):** Embedded `S_TEXT/ASS` & `S_TEXT/UTF8` + sidecar/external `.srt`, `.vtt`, `.ass`, `.ssa`

---

## Tech Stack & Architecture

<div align="center">
  <img src="https://skillicons.dev/icons?i=tauri,rust,react,ts,vite,sqlite,css,py" alt="Tech Stack Icons" />
</div>

<br />

| Layer | Technology | Role in Vistra |
| :--- | :--- | :--- |
| **Desktop Shell & IPC** | **Tauri 2** | Lightweight WebView2 shell, custom `vistra://` protocol with HTTP `206` Range streaming (`1 MB` chunks + path cache), Win32 DWM accent sync, Native Always-On-Top PiP window & NSIS file associations |
| **Native Backend & Imaging** | **Rust** | Multi-threaded folder & whole-PC indexing (`walkdir`, `notify`), parallel WebP thumbnailing (`rayon`), EXIF/GPS parsing, EBML `.mkv` subtitle extraction, non-destructive imaging pipeline (`image`, `fast_image_resize`), and path-traversal security guards |
| **Frontend UI** | **React 19** | Custom zero-native-control UI design system, virtualized date-grouped gallery, floating photo viewer, compare view, advanced video player + Web Audio DSP engine, and 6-tab photo editor |
| **Type Safety & State** | **TypeScript + Zustand** | Strict typing (`strict`, `exactOptionalPropertyTypes`), reactive stores, undo/redo editor history, and persisted user settings (`vistra.*.v1` with legacy migration) |
| **Database & Verification** | **SQLite + Python/Playwright** | Bundled `rusqlite` media index + automated Cargo (`48` Rust tests) and Playwright E2E test suites across UI, VLC behaviors, contrast, PiP, and audit security |

---

## Keyboard Shortcuts

All shortcuts can be customized in **Pengaturan → Pintasan**, with one-click switching between the **Vistra** and **VLC** preset profiles.

| Context | Shortcut (Vistra Default) | Action |
| :--- | :--- | :--- |
| Viewer | `←` / `→` | Previous / Next media |
| Viewer | `+` / `-` | Zoom In (auto-hide UI) / Zoom Out (reveal UI) |
| Viewer | `0` / `1` | Fit to screen / 100% actual size |
| Viewer | `R` / `Shift+R` | Rotate 90° CW / Counter-clockwise |
| Viewer | `I` | Toggle Info, EXIF, GPS & RGB Histogram panel |
| Viewer | `E` | Enter Non-Destructive Photo Editor |
| Viewer | `Space` / `F` | Slideshow / Fullscreen |
| Video Player | `Space` / `K` | Play / Pause video (`Space`), Audio Boost toggle (`B`) |
| Video Player | `←` / `→` (`Shift` + arrows) | Seek -5s / +5s (or -10s / +10s) — works even when UI is hidden |
| Video Player | `[` / `]` / `=` / `-` / `Backspace` | Coarse/fine playback speed (`0.25×`–`4×`) & reset `1×` |
| Video Player | `,` / `.` | Step backward / forward 1 frame |
| Video Player | `Shift+L` / `Ctrl+G` / `Ctrl+B` | A–B Loop point / Go to Time / Add Time Bookmark |
| Video Player | `PageUp` / `PageDown` | Previous / Next MKV Chapter |
| Video Player | `G` / `H` / `J` / `K` | Adjust Subtitle (`±50ms`) / Audio (`±50ms`) delay |
| Video Player | `U` / `Esc` | Lock Hide Video Player UI (`U`) / immediately reveal hidden UI (`Esc`) |
| Video Player | `C` / `V` | Open Subtitle Studio (`C`) / Toggle Mode Video Lanjutan |
| Video Player | `A` / `Shift+C` / `R` / `Shift+S` | Cycle Aspect Ratio / Crop / Rotate 90° / Capture PNG frame |
| Editor | `Ctrl+Z` / `Ctrl+Y` / `Ctrl+S` | Undo / Redo / Save edits |
| Editor | `Esc` | Exit back to Viewer (prompts if unsaved) |

---

## Development & Building

### Prerequisites

- **Node.js 20+** and **npm**
- **Rust (stable MSVC toolchain)** on Windows
- **Python 3.10+** + `playwright` (for E2E verification)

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
cargo test --manifest-path src-tauri\Cargo.toml --jobs 2
cargo clippy --manifest-path src-tauri\Cargo.toml -- -D warnings
```

Run the Playwright E2E suites sequentially:

```powershell
python tests/test_vistra_video.py
python tests/test_vlc_features.py
python tests/test_audit_fixes.py
python tests/test_contrast_subtitle_studio.py
python tests/test_pip_window.py
python tests/test_editor_production.py
```

### Build Windows x64 Installer

```powershell
# Using the helper batch script (non-interactive flag available via --no-pause):
.\build-installer.bat

# Or directly via npm:
npm run tauri build
```

Outputs are generated under:
- `src-tauri/target/release/bundle/nsis/Vistra_0.3.0_x64-setup.exe` (NSIS Setup 64-bit)
- `src-tauri/target/release/bundle/msi/Vistra_0.3.0_x64_en-US.msi` (MSI 64-bit)

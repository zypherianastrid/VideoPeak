import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";
import { save as saveDialog } from "../../lib/ipc/dialog";
import {
  Button,
  Dialog,
  Divider,
  Icon,
  IconButton,
  ListItem,
  Menu,
  Popover,
  SegmentedControl,
  Slider,
  TextField,
  type MenuItemDef,
} from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import { DEMO_VIDEO_DATA_URI } from "../../lib/ipc/demoVideo";
import type { PhotoItem } from "../../lib/ipc/library";
import {
  libraryAdapter,
  resolvePhotoFullSrc,
  resolvePhotoThumbSrc,
} from "../../lib/ipc/libraryAdapter";
import { isVideoItem } from "../../lib/ipc/mediaTypes";
import { isTauriRuntime, setWindowFullscreen } from "../../lib/ipc/window";
import { useLibraryStore } from "../../stores/libraryStore";
import { formatKeyboardEventCombo, useSettingsStore } from "../../stores/settingsStore";
import { useToastStore } from "../../stores/toastStore";
import { useViewerStore } from "../../stores/viewerStore";
import { formatBytes, formatShortDate } from "./formatters";
import { VideoPlayer } from "./VideoPlayer";
import { ViewerInfoPanel } from "./ViewerInfoPanel";
import styles from "./ViewerView.module.css";

interface ViewerViewProps {
  onEnterEditor?: (photo: PhotoItem) => void;
}

export function ViewerView({ onEnterEditor }: ViewerViewProps) {
  const pushToast = useToastStore((s) => s.push);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const mountedAtRef = useRef<number>(0);
  const [dragging, setDragging] = useState(false);
  const [zoomOutUiShown, setZoomOutUiShown] = useState(false);
  const [canvasBox, setCanvasBox] = useState({ w: 1096, h: 520 });

  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setCanvasBox({ w: rect.width, h: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const dragOrigin = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const isPointerDownRef = useRef(false);
  const pointerMovedRef = useRef(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [filmThumbFallbackIds, setFilmThumbFallbackIds] = useState<Record<number, true>>({});

  const photos = useLibraryStore((s) => s.photos);
  const togglePhotoFavorite = useLibraryStore((s) => s.togglePhotoFavorite);
  const refreshPhotos = useLibraryStore((s) => s.refreshPhotos);

  const activePhotoId = useViewerStore((s) => s.activePhotoId);
  const detail = useViewerStore((s) => s.detail);
  const imageVersion = useViewerStore((s) => s.imageVersion);
  const zoomMode = useViewerStore((s) => s.zoomMode);
  const zoomScale = useViewerStore((s) => s.zoomScale);
  const panX = useViewerStore((s) => s.panX);
  const panY = useViewerStore((s) => s.panY);
  const rotationDeg = useViewerStore((s) => s.rotationDeg);
  const flipH = useViewerStore((s) => s.flipH);
  const flipV = useViewerStore((s) => s.flipV);
  const infoOpen = useViewerStore((s) => s.infoOpen);
  const filmstripOpen = useViewerStore((s) => s.filmstripOpen);
  const distractionFree = useViewerStore((s) => s.distractionFree);
  const fullscreen = useViewerStore((s) => s.fullscreen);
  const slideshowPlaying = useViewerStore((s) => s.slideshowPlaying);
  const slideshowIntervalMs = useViewerStore((s) => s.slideshowIntervalMs);
  const slideshowTransition = useViewerStore((s) => s.slideshowTransition);

  const openViewer = useViewerStore((s) => s.openViewer);
  const closeViewer = useViewerStore((s) => s.closeViewer);
  const stepPhoto = useViewerStore((s) => s.stepPhoto);
  const setZoom = useViewerStore((s) => s.setZoom);
  const applyZoomPreset = useViewerStore((s) => s.applyZoomPreset);
  const setPan = useViewerStore((s) => s.setPan);
  const rotateCw = useViewerStore((s) => s.rotateCw);
  const rotateCcw = useViewerStore((s) => s.rotateCcw);
  const toggleFlipH = useViewerStore((s) => s.toggleFlipH);
  const toggleFlipV = useViewerStore((s) => s.toggleFlipV);
  const resetTransforms = useViewerStore((s) => s.resetTransforms);
  const bumpImageVersion = useViewerStore((s) => s.bumpImageVersion);
  const toggleInfo = useViewerStore((s) => s.toggleInfo);
  const toggleFilmstrip = useViewerStore((s) => s.toggleFilmstrip);
  const toggleDistractionFree = useViewerStore((s) => s.toggleDistractionFree);
  const setFullscreen = useViewerStore((s) => s.setFullscreen);
  const toggleSlideshow = useViewerStore((s) => s.toggleSlideshow);
  const setSlideshowIntervalMs = useViewerStore((s) => s.setSlideshowIntervalMs);
  const setSlideshowTransition = useViewerStore((s) => s.setSlideshowTransition);
  const updateRating = useViewerStore((s) => s.updateRating);
  const updateTags = useViewerStore((s) => s.updateTags);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [videoMeta, setVideoMeta] = useState<{
    width: number;
    height: number;
    duration: number;
  } | null>(null);

  useEffect(() => {
    setVideoMeta(null);
  }, [activePhotoId]);

  const activePhoto = useMemo(
    () => photos.find((p) => p.id === activePhotoId) ?? detail ?? null,
    [photos, activePhotoId, detail],
  );

  // Preload adjacent neighbor images for instant Left/Right transitions
  useEffect(() => {
    if (!activePhoto || photos.length <= 1) return;
    const idx = photos.findIndex((p) => p.id === activePhoto.id);
    if (idx === -1) return;
    const prev = photos[(idx - 1 + photos.length) % photos.length];
    const next = photos[(idx + 1) % photos.length];
    [prev, next].forEach((neighbor) => {
      if (neighbor && neighbor.id !== activePhoto.id && !isVideoItem(neighbor)) {
        const img = new Image();
        img.src = resolvePhotoFullSrc(neighbor, imageVersion);
      }
    });
  }, [activePhoto, imageVersion, photos]);

  // Sync OS window fullscreen state in Tauri desktop runtime
  useEffect(() => {
    void setWindowFullscreen(fullscreen);
    return () => {
      if (fullscreen) {
        void setWindowFullscreen(false);
      }
    };
  }, [fullscreen]);

  // Slideshow timer
  useEffect(() => {
    if (!slideshowPlaying) return;
    const timer = window.setInterval(() => {
      stepPhoto(photos, 1);
    }, slideshowIntervalMs);
    return () => window.clearInterval(timer);
  }, [slideshowPlaying, slideshowIntervalMs, photos, stepPhoto]);

  const handleDeleteCurrent = useCallback(async () => {
    if (!activePhoto) return;
    try {
      const curIdx = photos.findIndex((p) => p.id === activePhoto.id);
      const nextCandidate = photos[curIdx + 1] ?? photos[curIdx - 1] ?? null;
      await libraryAdapter.deletePhotos([activePhoto.id]);
      await refreshPhotos();
      setDeleteConfirmOpen(false);
      pushToast({ title: `"${activePhoto.fileName}" dipindahkan ke Recycle Bin`, tone: "info" });
      if (nextCandidate) {
        void openViewer(nextCandidate.id);
      } else {
        closeViewer();
      }
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal menghapus foto",
        tone: "danger",
      });
    }
  }, [activePhoto, closeViewer, openViewer, photos, pushToast, refreshPhotos]);

  const handleCopyImage = useCallback(async () => {
    if (!activePhoto) return;
    try {
      if (isTauriRuntime()) {
        try {
          await libraryAdapter.copyImageToClipboard(activePhoto.id);
          pushToast({ title: "Gambar disalin ke clipboard", tone: "success" });
          return;
        } catch {
          // Fallback rasterize via Canvas (handles .svg, .avif, .aviv rendered by WebView2)
          const src = resolvePhotoFullSrc(activePhoto, imageVersion);
          const img = new Image();
          img.crossOrigin = "anonymous";
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error("Gagal memuat gambar untuk disalin"));
            img.src = src;
          });
          const w = Math.max(1, img.naturalWidth || activePhoto.width || 768);
          const h = Math.max(1, img.naturalHeight || activePhoto.height || 768);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas context unavailable");
          ctx.drawImage(img, 0, 0, w, h);
          const rgba = ctx.getImageData(0, 0, w, h).data;
          await libraryAdapter.copyRgbaToClipboard(w, h, rgba);
          pushToast({ title: "Gambar disalin ke clipboard", tone: "success" });
          return;
        }
      }

      // Browser / Playwright fallback: render active photo onto Canvas -> ClipboardItem PNG if permitted
      const src = resolvePhotoFullSrc(activePhoto, imageVersion);
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Gagal memuat gambar untuk disalin"));
        img.src = src;
      });
      const w = Math.max(1, img.naturalWidth || activePhoto.width || 640);
      const h = Math.max(1, img.naturalHeight || activePhoto.height || 480);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
        if (blob && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).catch(() => {
            // Headless browsers may deny clipboard-write without permission
          });
        }
      }
      pushToast({ title: "Gambar disalin ke clipboard", tone: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal menyalin gambar",
        tone: "danger",
      });
    }
  }, [activePhoto, imageVersion, pushToast]);

  const handleExportCopy = useCallback(async () => {
    if (!activePhoto) return;
    try {
      if (isTauriRuntime()) {
        const target = await saveDialog({
          defaultPath: activePhoto.fileName,
          title: "Simpan salinan foto",
        });
        if (typeof target === "string") {
          await libraryAdapter.exportPhotoCopy(activePhoto.id, target);
          pushToast({ title: "Foto berhasil disimpan", tone: "success" });
        }
      } else {
        pushToast({ title: `Ekspor "${activePhoto.fileName}" siap`, tone: "success" });
      }
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal menyimpan salinan foto",
        tone: "danger",
      });
    }
  }, [activePhoto, pushToast]);

  useEffect(() => {
    setZoomOutUiShown(false);
  }, [activePhotoId]);

  const applyPresetTracked = useCallback(
    (preset: "fit" | "fill" | "100" | "200") => {
      setZoomOutUiShown(false);
      applyZoomPreset(preset);
    },
    [applyZoomPreset],
  );

  const zoomInStep = useCallback(
    (nextScale: number, nextPanX?: number, nextPanY?: number) => {
      setZoomOutUiShown(false);
      setZoom(nextScale, nextPanX, nextPanY);
    },
    [setZoom],
  );

  const zoomOutStep = useCallback(
    (nextScale: number, nextPanX?: number, nextPanY?: number) => {
      setZoomOutUiShown(true);
      if (zoomScale > 1.0 && nextScale <= 1.06) {
        applyZoomPreset("fit");
      } else {
        setZoom(nextScale, nextPanX, nextPanY);
      }
    },
    [applyZoomPreset, setZoom, zoomScale],
  );

  // Keyboard shortcuts (Section 6.5 — wired to Settings)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activePhoto && isVideoItem(activePhoto)) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;

      const combo = formatKeyboardEventCombo(e);
      if (!combo) return;
      const shortcuts = useSettingsStore.getState().shortcuts;

      if (combo === shortcuts.prevPhoto) {
        e.preventDefault();
        stepPhoto(photos, -1);
      } else if (combo === shortcuts.nextPhoto) {
        e.preventDefault();
        stepPhoto(photos, 1);
      } else if (combo === shortcuts.slideshowToggle) {
        e.preventDefault();
        if (slideshowPlaying) toggleSlideshow();
        else stepPhoto(photos, 1);
      } else if (
        combo === shortcuts.zoomIn ||
        (shortcuts.zoomIn === "+" && (combo === "=" || combo === "Shift++"))
      ) {
        e.preventDefault();
        zoomInStep(zoomScale * 1.25);
      } else if (combo === shortcuts.zoomOut) {
        e.preventDefault();
        zoomOutStep(zoomScale / 1.25);
      } else if (combo === shortcuts.zoomFit) {
        e.preventDefault();
        applyPresetTracked("fit");
      } else if (combo === shortcuts.zoom100) {
        e.preventDefault();
        applyPresetTracked("100");
      } else if (combo === `Shift+${shortcuts.rotateCw}`) {
        e.preventDefault();
        rotateCcw();
      } else if (combo === shortcuts.rotateCw) {
        e.preventDefault();
        rotateCw();
      } else if (combo === shortcuts.fullscreen || e.key === "F11") {
        e.preventDefault();
        setFullscreen(!fullscreen);
      } else if (combo === shortcuts.toggleInfo) {
        e.preventDefault();
        toggleInfo();
      } else if (combo === shortcuts.openEditor && activePhoto && onEnterEditor) {
        e.preventDefault();
        onEnterEditor(activePhoto);
      } else if (combo === shortcuts.deletePhoto) {
        e.preventDefault();
        setDeleteConfirmOpen(true);
      } else if (combo === shortcuts.copyPhoto) {
        e.preventDefault();
        void handleCopyImage();
      } else if (combo === shortcuts.print) {
        e.preventDefault();
        window.print();
      } else if (combo === shortcuts.escape) {
        e.preventDefault();
        if (distractionFree) toggleDistractionFree();
        else if (fullscreen) setFullscreen(false);
        else closeViewer();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activePhoto,
    applyPresetTracked,
    closeViewer,
    distractionFree,
    fullscreen,
    handleCopyImage,
    onEnterEditor,
    photos,
    rotateCcw,
    rotateCw,
    setFullscreen,
    slideshowPlaying,
    stepPhoto,
    toggleDistractionFree,
    toggleInfo,
    toggleSlideshow,
    zoomInStep,
    zoomOutStep,
    zoomScale,
  ]);

  if (!activePhoto) return null;

  const fullSrc = resolvePhotoFullSrc(activePhoto, imageVersion);
  const isMagnified = zoomScale > 1.015 || zoomMode === "fill" || zoomMode === "200";
  const controlsHiddenByZoom = isMagnified && !zoomOutUiShown;
  const hideAllUi = distractionFree || controlsHiddenByZoom;

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextZoom = Math.min(8, Math.max(0.2, zoomScale * factor));
    let nextPanX: number | undefined;
    let nextPanY: number | undefined;
    if (rect) {
      const cx = e.clientX - (rect.left + rect.width / 2);
      const cy = e.clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / zoomScale;
      nextPanX = panX * ratio + cx * (1 - ratio);
      nextPanY = panY * ratio + cy * (1 - ratio);
    }
    if (e.deltaY < 0) {
      if (zoomScale < 1.0 && nextZoom >= 0.96) {
        applyPresetTracked("fit");
      } else {
        zoomInStep(nextZoom, nextPanX, nextPanY);
      }
    } else if (e.deltaY > 0) {
      zoomOutStep(nextZoom, nextPanX, nextPanY);
    }
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-viewer-overlay='true']")) return;
    pointerMovedRef.current = false;
    if (!isMagnified) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isPointerDownRef.current = true;
    setDragging(true);
    dragOrigin.current = { x: e.clientX, y: e.clientY, panX, panY };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    const dx = e.clientX - dragOrigin.current.x;
    const dy = e.clientY - dragOrigin.current.y;
    if (Math.hypot(dx, dy) > 4) {
      pointerMovedRef.current = true;
    }
    setPan(dragOrigin.current.panX + dx, dragOrigin.current.panY + dy);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const handleCanvasClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (pointerMovedRef.current || isMagnified) return;
    if ((e.target as HTMLElement).closest("[data-viewer-overlay='true']")) return;
    const img = imgRef.current;
    if (img) {
      const rect = img.getBoundingClientRect();
      const swapped = rotationDeg % 180 !== 0;
      const natW =
        (swapped
          ? img.naturalHeight || activePhoto.height
          : img.naturalWidth || activePhoto.width) || rect.width;
      const natH =
        (swapped
          ? img.naturalWidth || activePhoto.width
          : img.naturalHeight || activePhoto.height) || rect.height;
      const fit = Math.min(rect.width / natW, rect.height / natH, 1);
      const paintedW = natW * fit;
      const paintedH = natH * fit;
      const left = rect.left + (rect.width - paintedW) / 2;
      const top = rect.top + (rect.height - paintedH) / 2;
      if (
        e.clientX >= left &&
        e.clientX <= left + paintedW &&
        e.clientY >= top &&
        e.clientY <= top + paintedH
      ) {
        return;
      }
    }
    closeViewer();
  };

  const availW = Math.max(160, canvasBox.w);
  const availH = Math.max(140, canvasBox.h);
  const naturalFitRatio =
    activePhoto.width > 0 && activePhoto.height > 0
      ? Math.min(availW / activePhoto.width, availH / activePhoto.height, 1)
      : 1;
  const fitPct = Math.max(10, Math.round(naturalFitRatio * 100));
  const zoomText =
    zoomMode === "fit"
      ? `${fitPct}%`
      : zoomMode === "100"
        ? "100%"
        : `${Math.round(zoomScale * 100)}%`;

  const moreMenuItems: MenuItemDef[] = [
    {
      id: "copy-img",
      label: "Salin gambar",
      icon: "copy",
      shortcut: "Ctrl+C",
      onSelect: () => void handleCopyImage(),
    },
    {
      id: "copy-path",
      label: "Salin path file",
      icon: "copy",
      onSelect: () => {
        void navigator.clipboard?.writeText(activePhoto.path);
        pushToast({ title: "Path disalin", tone: "info" });
      },
    },
    {
      id: "explorer",
      label: "Buka lokasi file",
      icon: "folder",
      onSelect: () => void libraryAdapter.openInExplorer({ photoId: activePhoto.id }),
    },
    {
      id: "rename",
      label: "Ubah nama",
      icon: "pen",
      onSelect: () => {
        setRenameDraft(activePhoto.fileName);
        setRenameOpen(true);
      },
    },
    { id: "sep1", separator: true },
    { id: "flip-h", label: "Balik horizontal", icon: "compare", onSelect: toggleFlipH },
    { id: "flip-v", label: "Balik vertikal", icon: "compare", onSelect: toggleFlipV },
    {
      id: "save-rot",
      label: "Simpan rotasi ke file",
      icon: "check",
      onSelect: () => {
        void libraryAdapter
          .saveViewerTransform(activePhoto.id, rotationDeg / 90, flipH, flipV)
          .then(async () => {
            resetTransforms();
            bumpImageVersion();
            await refreshPhotos();
            pushToast({ title: "Orientasi foto disimpan", tone: "success" });
          });
      },
    },
    { id: "sep2", separator: true },
    {
      id: "wallpaper",
      label: "Jadikan wallpaper desktop",
      icon: "maximize",
      onSelect: () => {
        void libraryAdapter
          .setDesktopWallpaper(activePhoto.id)
          .then(() => pushToast({ title: "Wallpaper desktop diperbarui", tone: "success" }));
      },
    },
    {
      id: "print",
      label: "Cetak foto",
      icon: "upload",
      shortcut: "Ctrl+P",
      onSelect: () => window.print(),
    },
    {
      id: "export",
      label: "Simpan sebagai…",
      icon: "download",
      onSelect: () => void handleExportCopy(),
    },
    { id: "sep3", separator: true },
    {
      id: "filmstrip",
      label: filmstripOpen ? "Sembunyikan filmstrip" : "Tampilkan filmstrip",
      icon: "grid",
      onSelect: toggleFilmstrip,
    },
    {
      id: "zen",
      label: "Mode tanpa gangguan",
      icon: "eye-off",
      onSelect: toggleDistractionFree,
    },
  ];

  // [OPTIMASI-#7] Pusatkan filmstrip pada foto aktif agar foto indeks > filmLimit tetap tampil.
  const filmLimit = infoOpen ? 9 : 12;
  const half = Math.floor(filmLimit / 2);
  const activeIdx = photos.findIndex((p) => p.id === activePhoto.id);
  const filmStart =
    activeIdx <= half
      ? 0
      : Math.min(Math.max(0, photos.length - filmLimit), Math.max(0, activeIdx - half));
  const filmWindow = photos.slice(filmStart, filmStart + filmLimit);

  if (isVideoItem(activePhoto)) {
    const activeIdx = photos.findIndex((p) => p.id === activePhoto.id);
    const canPrev = activeIdx > 0;
    const canNext = activeIdx >= 0 && activeIdx < photos.length - 1;
    return (
      <div
        className={cx(styles.viewer, styles.viewerVideo, fullscreen && styles.fullscreen)}
        data-testid="viewer-view"
      >
        <div className={styles.body}>
          <div className={styles.stageCol}>
            <VideoPlayer
              photo={activePhoto}
              src={fullSrc}
              fullscreen={fullscreen}
              canPrev={canPrev}
              canNext={canNext}
              onPrev={() => stepPhoto(photos, -1)}
              onNext={() => stepPhoto(photos, 1)}
              onToggleFavorite={() =>
                void togglePhotoFavorite(activePhoto.id, !activePhoto.isFavorite)
              }
              infoOpen={infoOpen}
              onToggleInfo={toggleInfo}
              onBack={closeViewer}
              onOpenExternal={() => void libraryAdapter.openExternalPlayer(activePhoto.id)}
              onOpenFolder={() => void libraryAdapter.openInExplorer({ photoId: activePhoto.id })}
              onToggleFullscreen={() => setFullscreen(!fullscreen)}
              onVideoMeta={setVideoMeta}
            />
          </div>
          {infoOpen ? (
            <ViewerInfoPanel
              photo={activePhoto}
              detail={detail}
              imageSrc={fullSrc}
              videoMeta={videoMeta}
              onUpdateRating={(r) => void updateRating(r)}
              onUpdateTags={(t) => void updateTags(t)}
            />
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className={cx(styles.viewer, fullscreen && styles.fullscreen)} data-testid="viewer-view">
      <div className={styles.body}>
        <div className={styles.stageCol}>
          <div className={styles.canvasFrame}>
            <div
              ref={canvasRef}
              data-testid="viewer-canvas"
              data-rotation={String(rotationDeg)}
              className={cx(
                styles.canvas,
                isMagnified ? styles.canvasZoomed : styles.canvasFit,
                dragging && styles.canvasDragging,
              )}
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onClick={handleCanvasClick}
              onDoubleClick={() => {
                // Ignore trailing second click from gallery double-click right as Viewer mounts
                if (Date.now() - mountedAtRef.current < 400) return;
                if (zoomMode === "fit" && zoomScale <= 1.02) applyPresetTracked("200");
                else applyPresetTracked("fit");
              }}
            >
              <img
                ref={imgRef}
                key={activePhoto.id}
                src={fullSrc}
                alt={activePhoto.fileName}
                draggable={false}
                className={cx(
                  styles.photoImg,
                  isMagnified && styles.photoImgZoomed,
                  zoomMode === "fill" && styles.photoImgFill,
                  dragging && styles.photoImgNoAnim,
                )}
                style={{
                  transform: `translate3d(${panX}px, ${panY}px, 0) scale(${
                    zoomScale * (flipH ? -1 : 1)
                  }, ${zoomScale * (flipV ? -1 : 1)}) rotate(${rotationDeg}deg)`,
                }}
              />
            </div>

            <div
              className={cx(styles.floatingHeaderRow, hideAllUi && styles.headerHidden)}
              aria-hidden={hideAllUi}
              data-testid="viewer-floating-header"
              data-zoom-hidden={String(controlsHiddenByZoom)}
              data-viewer-overlay="true"
            >
              <div
                role="button"
                tabIndex={hideAllUi ? -1 : 0}
                aria-label="Kembali ke Koleksi"
                className={cx(styles.floatingPill, styles.leftPill)}
                data-testid="viewer-back-btn"
                onClick={closeViewer}
                onKeyDown={onActivateKey(closeViewer)}
              >
                <Icon name="chevron-left" />
                <span>Koleksi</span>
              </div>

              <div
                className={cx(styles.floatingPill, styles.metaPill)}
                data-testid="viewer-pill-meta"
              >
                <div className={styles.filename} data-testid="viewer-filename">
                  {activePhoto.fileName}
                </div>
                <div className={styles.subtitle}>
                  {formatShortDate(activePhoto.takenAt)} · {activePhoto.width} ×{" "}
                  {activePhoto.height} · {formatBytes(activePhoto.sizeBytes)}
                </div>
              </div>

              <div className={styles.rightGroup}>
                <div
                  className={cx(styles.floatingPill, styles.actionsPill)}
                  data-testid="viewer-pill-actions"
                >
                  <IconButton
                    icon="copy"
                    className={styles.actionsIconBtn}
                    ariaLabel="Salin gambar (Ctrl+C)"
                    testId="viewer-copy-btn"
                    onClick={() => void handleCopyImage()}
                  />

                  <IconButton
                    icon={activePhoto.isFavorite ? "heart-filled" : "heart"}
                    className={styles.actionsIconBtn}
                    active={activePhoto.isFavorite}
                    ariaLabel="Favoritkan foto"
                    onClick={() =>
                      void togglePhotoFavorite(activePhoto.id, !activePhoto.isFavorite)
                    }
                  />

                  <IconButton
                    icon="rotate-cw"
                    className={styles.actionsIconBtn}
                    ariaLabel="Putar 90° kanan"
                    onClick={rotateCw}
                  />

                  <div data-playing={String(slideshowPlaying)} data-testid="viewer-slideshow-btn">
                    <IconButton
                      icon={slideshowPlaying ? "pause" : "play"}
                      className={styles.actionsIconBtn}
                      active={slideshowPlaying}
                      ariaLabel={slideshowPlaying ? "Hentikan slideshow" : "Mulai slideshow"}
                      onClick={toggleSlideshow}
                    />
                  </div>

                  <IconButton
                    icon="fullscreen"
                    className={styles.actionsIconBtn}
                    active={fullscreen}
                    ariaLabel="Layar penuh"
                    onClick={() => setFullscreen(!fullscreen)}
                  />

                  <IconButton
                    icon="info"
                    className={styles.actionsIconBtn}
                    active={infoOpen}
                    ariaLabel="Panel informasi"
                    testId="viewer-info-btn"
                    onClick={toggleInfo}
                  />

                  <IconButton
                    icon="trash"
                    className={styles.actionsIconBtn}
                    ariaLabel="Hapus foto"
                    onClick={() => setDeleteConfirmOpen(true)}
                  />

                  <Menu
                    align="right"
                    menuTestId="viewer-more-menu"
                    trigger={
                      <IconButton
                        icon="more-horizontal"
                        className={styles.actionsIconBtn}
                        ariaLabel="Aksi lainnya"
                      />
                    }
                    items={moreMenuItems}
                  />
                </div>

                <Button
                  variant="primary"
                  icon="sliders"
                  className={styles.editBtn}
                  testId="viewer-edit-btn"
                  onClick={() => onEnterEditor?.(activePhoto)}
                >
                  Edit
                </Button>
              </div>
            </div>

            {!distractionFree ? (
              <>
                <div
                  role="button"
                  tabIndex={controlsHiddenByZoom ? -1 : 0}
                  aria-hidden={controlsHiddenByZoom}
                  data-testid="viewer-prev-btn"
                  data-zoom-hidden={String(controlsHiddenByZoom)}
                  data-viewer-overlay="true"
                  aria-label="Foto sebelumnya"
                  className={cx(
                    styles.navBtn,
                    styles.navPrev,
                    controlsHiddenByZoom && styles.controlsZoomHidden,
                  )}
                  onClick={() => stepPhoto(photos, -1)}
                  onKeyDown={onActivateKey(() => stepPhoto(photos, -1))}
                >
                  <Icon name="chevron-left" />
                </div>

                <div
                  role="button"
                  tabIndex={controlsHiddenByZoom ? -1 : 0}
                  aria-hidden={controlsHiddenByZoom}
                  data-testid="viewer-next-btn"
                  data-zoom-hidden={String(controlsHiddenByZoom)}
                  data-viewer-overlay="true"
                  aria-label="Foto berikutnya"
                  className={cx(
                    styles.navBtn,
                    styles.navNext,
                    controlsHiddenByZoom && styles.controlsZoomHidden,
                  )}
                  onClick={() => stepPhoto(photos, 1)}
                  onKeyDown={onActivateKey(() => stepPhoto(photos, 1))}
                >
                  <Icon name="chevron-right" />
                </div>

                <div
                  className={cx(
                    styles.zoomBar,
                    filmstripOpen ? styles.zoomBarWithFilmstrip : undefined,
                    controlsHiddenByZoom && styles.controlsZoomHidden,
                  )}
                  aria-hidden={controlsHiddenByZoom}
                  data-testid="viewer-zoom-bar"
                  data-zoom-hidden={String(controlsHiddenByZoom)}
                  data-viewer-overlay="true"
                >
                  <IconButton
                    icon="minus"
                    size="sm"
                    className={styles.zoomStepBtn}
                    ariaLabel="Perkecil zoom"
                    onClick={() => zoomOutStep(zoomScale / 1.25)}
                  />
                  <Popover
                    align="center"
                    placement="top"
                    contentTestId="viewer-zoom-popover"
                    trigger={
                      <div
                        className={styles.zoomLabel}
                        data-testid="viewer-zoom-label"
                        data-zoom-mode={zoomMode}
                      >
                        {zoomText}
                      </div>
                    }
                    content={
                      <div className={styles.presetList}>
                        <ListItem label="Fit layar" onSelect={() => applyPresetTracked("fit")} />
                        <ListItem
                          label="Isi layar (Fill)"
                          onSelect={() => applyPresetTracked("fill")}
                        />
                        <ListItem label="100% asli" onSelect={() => applyPresetTracked("100")} />
                        <ListItem label="200%" onSelect={() => applyPresetTracked("200")} />
                        <Divider />
                        <Slider
                          label="Zoom"
                          value={Math.round(zoomScale * 100)}
                          min={20}
                          max={400}
                          step={5}
                          formatValue={(v) => `${v}%`}
                          onValueChange={(pct) => {
                            const next = pct / 100;
                            if (next < zoomScale) zoomOutStep(next);
                            else zoomInStep(next);
                          }}
                        />
                        <Divider />
                        <SegmentedControl
                          ariaLabel="Transisi slideshow"
                          value={slideshowTransition}
                          onValueChange={setSlideshowTransition}
                          options={[
                            { value: "fade", label: "Fade" },
                            { value: "slide", label: "Slide" },
                          ]}
                        />
                        <Slider
                          label="Interval slideshow"
                          value={slideshowIntervalMs / 1000}
                          min={1}
                          max={10}
                          step={1}
                          formatValue={(v) => `${v} dtk`}
                          onValueChange={(s) => setSlideshowIntervalMs(s * 1000)}
                        />
                      </div>
                    }
                  />
                  <IconButton
                    icon="plus"
                    size="sm"
                    className={styles.zoomStepBtn}
                    ariaLabel="Perbesar zoom"
                    onClick={() => zoomInStep(zoomScale * 1.25)}
                  />
                </div>

                {filmstripOpen ? (
                  <div
                    className={cx(
                      styles.floatingFilmstrip,
                      controlsHiddenByZoom && styles.filmstripHidden,
                    )}
                    aria-hidden={hideAllUi}
                    data-testid="viewer-filmstrip"
                    data-zoom-hidden={String(controlsHiddenByZoom)}
                    data-viewer-overlay="true"
                  >
                    {filmWindow.map((item) => {
                      const isActive = item.id === activePhoto.id;
                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          aria-label={item.fileName}
                          className={cx(styles.filmTile, isActive && styles.filmTileActive)}
                          onClick={() => void openViewer(item.id)}
                          onKeyDown={onActivateKey(() => void openViewer(item.id))}
                        >
                          {isVideoItem(item) &&
                          (!isTauriRuntime() || filmThumbFallbackIds[item.id]) ? (
                            <video
                              src={
                                isTauriRuntime()
                                  ? `${resolvePhotoFullSrc(item)}#t=0.35`
                                  : `${DEMO_VIDEO_DATA_URI}#t=0.35`
                              }
                              muted
                              playsInline
                              preload="metadata"
                              className={styles.filmImg}
                            />
                          ) : (
                            <img
                              src={resolvePhotoThumbSrc(item)}
                              alt={item.fileName}
                              className={styles.filmImg}
                              onError={() => {
                                if (isVideoItem(item)) {
                                  setFilmThumbFallbackIds((prev) =>
                                    prev[item.id] ? prev : { ...prev, [item.id]: true },
                                  );
                                }
                              }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        {infoOpen && !distractionFree ? (
          <ViewerInfoPanel
            photo={activePhoto}
            detail={detail}
            imageSrc={fullSrc}
            onUpdateRating={(r) => void updateRating(r)}
            onUpdateTags={(t) => void updateTags(t)}
          />
        ) : null}
      </div>

      <Dialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Hapus foto ke Recycle Bin?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteConfirmOpen(false)}>
              Batal
            </Button>
            <Button variant="danger" onClick={() => void handleDeleteCurrent()}>
              Hapus
            </Button>
          </>
        }
      >
        Foto "{activePhoto.fileName}" akan dipindahkan ke Recycle Bin Windows.
      </Dialog>

      <Dialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title="Ubah nama file"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              disabled={renameDraft.trim().length === 0}
              onClick={() => {
                void libraryAdapter.renamePhoto(activePhoto.id, renameDraft).then(async () => {
                  setRenameOpen(false);
                  await refreshPhotos();
                  await useViewerStore.getState().loadDetail(activePhoto.id);
                  pushToast({ title: "Nama file diperbarui", tone: "success" });
                });
              }}
            >
              Simpan
            </Button>
          </>
        }
      >
        <TextField value={renameDraft} onValueChange={setRenameDraft} ariaLabel="Nama file baru" />
      </Dialog>
    </div>
  );
}

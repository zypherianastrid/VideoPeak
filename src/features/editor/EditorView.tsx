import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { save as saveDialog } from "../../lib/ipc/dialog";
import {
  Button,
  Dialog,
  Icon,
  IconButton,
  Menu,
  SegmentedControl,
  Slider,
  Spinner,
  Switch,
  ToggleButton,
} from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import { renderEditedPhoto } from "../../lib/ipc/imaging";
import { libraryAdapter, resolvePhotoFullSrc } from "../../lib/ipc/libraryAdapter";
import { isTauriRuntime } from "../../lib/ipc/window";
import { useEditorStore } from "../../stores/editorStore";
import { useLibraryStore } from "../../stores/libraryStore";
import { formatKeyboardEventCombo, useSettingsStore } from "../../stores/settingsStore";
import { useToastStore } from "../../stores/toastStore";
import { AdjustPanel } from "./AdjustPanel";
import { CropOverlay } from "./CropOverlay";
import { CropPanel } from "./CropPanel";
import type { EditorTab, ExportFormat } from "./editTypes";
import { FilterPanel } from "./FilterPanel";
import { MarkupOverlay } from "./MarkupOverlay";
import { MarkupPanel } from "./MarkupPanel";
import {
  applyRetouchToImageData,
  drawMarkupLayersOnContext,
  processImageDataInPlace,
  renderFullEditToBlob,
  renderFullEditToCanvas,
  renderGeometryToCanvas,
} from "./previewRenderer";
import { ResizePanel } from "./ResizePanel";
import { RetouchOverlay } from "./RetouchOverlay";
import { RetouchPanel } from "./RetouchPanel";
import styles from "./EditorView.module.css";

const EDITOR_TABS: readonly { id: EditorTab; label: string }[] = [
  { id: "crop", label: "Potong" },
  { id: "adjust", label: "Atur" },
  { id: "filter", label: "Filter" },
  { id: "markup", label: "Markup" },
  { id: "retouch", label: "Retouch" },
  { id: "resize", label: "Ukuran" },
];

export function EditorView() {
  const pushToast = useToastStore((s) => s.push);
  const photos = useLibraryStore((s) => s.photos);
  const refreshPhotos = useLibraryStore((s) => s.refreshPhotos);

  const editingPhotoId = useEditorStore((s) => s.editingPhotoId);
  const present = useEditorStore((s) => s.present);
  const past = useEditorStore((s) => s.past);
  const future = useEditorStore((s) => s.future);
  const isDirty = useEditorStore((s) => s.isDirty);
  const activeTab = useEditorStore((s) => s.activeTab);
  const compareMode = useEditorStore((s) => s.compareMode);
  const holdPeekOriginal = useEditorStore((s) => s.holdPeekOriginal);
  const splitRatio = useEditorStore((s) => s.splitRatio);
  const zoomScale = useEditorStore((s) => s.zoomScale);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const cropAspect = useEditorStore((s) => s.cropAspect);
  const cropLockRatio = useEditorStore((s) => s.cropLockRatio);
  const cropGrid = useEditorStore((s) => s.cropGrid);
  const customAspectW = useEditorStore((s) => s.customAspectW);
  const customAspectH = useEditorStore((s) => s.customAspectH);
  const selectedMarkupId = useEditorStore((s) => s.selectedMarkupId);

  const closeEditor = useEditorStore((s) => s.closeEditor);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const setZoomScale = useEditorStore((s) => s.setZoomScale);
  const setPan = useEditorStore((s) => s.setPan);
  const resetViewTransform = useEditorStore((s) => s.resetViewTransform);
  const toggleCompare = useEditorStore((s) => s.toggleCompare);
  const setHoldPeekOriginal = useEditorStore((s) => s.setHoldPeekOriginal);
  const setSplitRatio = useEditorStore((s) => s.setSplitRatio);
  const setSelectedMarkupId = useEditorStore((s) => s.setSelectedMarkupId);
  const commitParams = useEditorStore((s) => s.commitParams);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const persistSidecar = useEditorStore((s) => s.persistSidecar);
  const clearSidecarAndMarkSaved = useEditorStore((s) => s.clearSidecarAndMarkSaved);
  const revertToOriginal = useEditorStore((s) => s.revertToOriginal);

  const photo = useMemo(
    () => photos.find((p) => p.id === editingPhotoId) ?? null,
    [photos, editingPhotoId],
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beforeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const afterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const panDragRef = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(
    null,
  );

  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  const [canvasSize, setCanvasSize] = useState({ w: 0, h: 0 });
  const [spacePan, setSpacePan] = useState(false);
  const [loadedState, setLoadedState] = useState<{
    src: string;
    img: HTMLImageElement;
  } | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [unsavedDialogOpen, setUnsavedDialogOpen] = useState(false);
  const [overwriteConfirmOpen, setOverwriteConfirmOpen] = useState(false);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [revertConfirmOpen, setRevertConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [exportFormat, setExportFormat] = useState<ExportFormat>("jpeg");
  const [exportQuality, setExportQuality] = useState(92);
  const [preserveExif, setPreserveExif] = useState(true);

  const photoSrc = photo ? resolvePhotoFullSrc(photo) : null;
  const loadedImg = loadedState && loadedState.src === photoSrc ? loadedState.img : null;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      // Account for stage padding cleanly via clientWidth/clientHeight
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setStageSize({ w: el.clientWidth, h: el.clientHeight });
      } else if (rect.width > 0 && rect.height > 0) {
        setStageSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [photo?.id]);

  useEffect(() => {
    if (!photoSrc) return;
    let active = true;
    let createdObjUrl: string | null = null;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (active) {
        setImgError(null);
        setLoadedState({ src: photoSrc, img });
      }
    };
    img.onerror = () => {
      if (!active) return;
      // Fallback: fetch bytes directly as Blob/ObjectURL if custom protocol CORS check fails
      fetch(photoSrc)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.blob();
        })
        .then((blob) => {
          if (!active) return;
          const objUrl = URL.createObjectURL(blob);
          createdObjUrl = objUrl;
          const fallbackImg = new Image();
          fallbackImg.onload = () => {
            if (active) {
              setImgError(null);
              setLoadedState({ src: photoSrc, img: fallbackImg });
            }
          };
          fallbackImg.onerror = () => {
            URL.revokeObjectURL(objUrl);
            createdObjUrl = null;
            if (active) setImgError("Format foto ini tidak dapat didekode di kanvas editor");
          };
          fallbackImg.src = objUrl;
        })
        .catch(() => {
          if (active) setImgError("Gagal memuat gambar untuk diedit");
        });
    };
    img.src = photoSrc;
    return () => {
      active = false;
      if (createdObjUrl) {
        URL.revokeObjectURL(createdObjUrl);
      }
    };
  }, [photoSrc]);

  // Real-time 60fps Canvas preview pipeline (Geometry + Light/Color/Filter/Detail + Retouch + Markup)
  useEffect(() => {
    if (!loadedImg || !previewCanvasRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      const outCanvas = previewCanvasRef.current;
      if (!outCanvas) return;

      const beforeCanvas =
        beforeCanvasRef.current ?? (beforeCanvasRef.current = document.createElement("canvas"));
      const afterCanvas =
        afterCanvasRef.current ?? (afterCanvasRef.current = document.createElement("canvas"));

      const applyCropNow = activeTab !== "crop";
      renderGeometryToCanvas(loadedImg, beforeCanvas, present, applyCropNow, 1280);

      const w = beforeCanvas.width;
      const h = beforeCanvas.height;
      if (w === 0 || h === 0) return;

      if (outCanvas.width !== w) outCanvas.width = w;
      if (outCanvas.height !== h) outCanvas.height = h;
      setCanvasSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      const outCtx = outCanvas.getContext("2d");
      if (!outCtx) return;

      if (holdPeekOriginal) {
        outCtx.clearRect(0, 0, w, h);
        outCtx.drawImage(beforeCanvas, 0, 0);
        return;
      }

      afterCanvas.width = w;
      afterCanvas.height = h;
      const bCtx = beforeCanvas.getContext("2d", { willReadFrequently: true });
      const aCtx = afterCanvas.getContext("2d", { willReadFrequently: true });
      if (!bCtx || !aCtx) return;

      const imgData = bCtx.getImageData(0, 0, w, h);
      processImageDataInPlace(imgData, present);
      applyRetouchToImageData(imgData, present.retouch);
      aCtx.putImageData(imgData, 0, 0);
      drawMarkupLayersOnContext(
        aCtx,
        w,
        h,
        present.markup,
        activeTab === "markup" ? selectedMarkupId : null,
      );

      if (compareMode) {
        const splitX = Math.round(w * splitRatio);
        outCtx.clearRect(0, 0, w, h);
        outCtx.drawImage(beforeCanvas, 0, 0, splitX, h, 0, 0, splitX, h);
        outCtx.drawImage(afterCanvas, splitX, 0, w - splitX, h, splitX, 0, w - splitX, h);
      } else {
        outCtx.clearRect(0, 0, w, h);
        outCtx.drawImage(afterCanvas, 0, 0);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loadedImg, present, activeTab, compareMode, holdPeekOriginal, splitRatio, selectedMarkupId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (e.code === "Space" && target?.getAttribute("role") !== "button") {
        setSpacePan(true);
      }

      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        activeTab === "markup" &&
        selectedMarkupId
      ) {
        e.preventDefault();
        const delId = selectedMarkupId;
        setSelectedMarkupId(null);
        commitParams((p) => ({
          ...p,
          markup: p.markup.filter((l) => l.id !== delId),
        }));
        return;
      }

      const combo = formatKeyboardEventCombo(e);
      if (!combo) return;
      const shortcuts = useSettingsStore.getState().shortcuts;

      if (combo === shortcuts.undo) {
        e.preventDefault();
        undo();
      } else if (combo === shortcuts.redo || combo === "Ctrl+Shift+Z") {
        e.preventDefault();
        redo();
      } else if (combo === shortcuts.savePhoto) {
        e.preventDefault();
        setOverwriteConfirmOpen(true);
      } else if (combo === shortcuts.escape) {
        e.preventDefault();
        if (isDirty) setUnsavedDialogOpen(true);
        else closeEditor();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePan(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    activeTab,
    closeEditor,
    commitParams,
    isDirty,
    redo,
    selectedMarkupId,
    setSelectedMarkupId,
    undo,
  ]);

  if (!photo) return null;

  const rotTurns = ((present.crop.rotateQuarterTurns % 4) + 4) % 4;
  const swapDims = rotTurns === 1 || rotTurns === 3;
  const rotatedW = swapDims ? photo.height : photo.width;
  const rotatedH = swapDims ? photo.width : photo.height;
  const effectiveCropW = Math.max(1, Math.round(rotatedW * present.crop.rect.width));
  const effectiveCropH = Math.max(1, Math.round(rotatedH * present.crop.rect.height));

  const fitScale =
    stageSize.w > 0 && stageSize.h > 0 && canvasSize.w > 0 && canvasSize.h > 0
      ? Math.min(1, stageSize.w / canvasSize.w, stageSize.h / canvasSize.h)
      : 1;
  const displayW = canvasSize.w > 0 ? Math.max(1, Math.round(canvasSize.w * fitScale)) : undefined;
  const displayH = canvasSize.h > 0 ? Math.max(1, Math.round(canvasSize.h * fitScale)) : undefined;

  const handleRequestClose = () => {
    if (isDirty) setUnsavedDialogOpen(true);
    else closeEditor();
  };

  const handleSaveOverwrite = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (isTauriRuntime()) {
        await renderEditedPhoto(photo.id, present, photo.path);
      } else if (loadedImg) {
        const rendered = renderFullEditToCanvas(loadedImg, present, 4096);
        const dataUrl = rendered.toDataURL("image/png");
        libraryAdapter.applyMockEditedResult(
          photo.id,
          dataUrl,
          present.resize.enabled && present.resize.width > 0
            ? present.resize.width
            : effectiveCropW,
          present.resize.enabled && present.resize.height > 0
            ? present.resize.height
            : effectiveCropH,
        );
      }
      await clearSidecarAndMarkSaved(photo.id);
      setOverwriteConfirmOpen(false);
      await refreshPhotos();
      pushToast({ title: `"${photo.fileName}" berhasil disimpan`, tone: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal menyimpan foto",
        tone: "danger",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAsWithFormat = async (): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    try {
      const ext = exportFormat === "jpeg" ? "jpg" : exportFormat;
      const dotIdx = photo.fileName.lastIndexOf(".");
      const stem = dotIdx > 0 ? photo.fileName.slice(0, dotIdx) : photo.fileName;
      if (isTauriRuntime()) {
        const target = await saveDialog({
          defaultPath: `${stem}_edited.${ext}`,
          title: "Simpan sebagai",
        });
        if (typeof target !== "string") return false;
        await renderEditedPhoto(photo.id, present, target, {
          format: exportFormat,
          quality: exportQuality,
          preserveExif,
        });
        await libraryAdapter.openExternalPath(target);
        await refreshPhotos();
      } else if (loadedImg) {
        const { blob } = await renderFullEditToBlob(
          loadedImg,
          present,
          exportFormat,
          exportQuality,
        );
        const dlUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = dlUrl;
        link.download = `${stem}_edited.${ext}`;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
      }
      await persistSidecar(photo.id);
      setSaveAsOpen(false);
      pushToast({
        title: `Disimpan sebagai ${exportFormat.toUpperCase()} (${exportQuality}%)`,
        tone: "success",
      });
      return true;
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal mengekspor foto",
        tone: "danger",
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleCopyEditedCanvas = async () => {
    const canvas = previewCanvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    try {
      if (isTauriRuntime()) {
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        await libraryAdapter.copyRgbaToClipboard(canvas.width, canvas.height, rgba);
      } else {
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
        if (blob && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).catch(() => {
            // Ignore clipboard permission denial in headless Chromium
          });
        }
      }
      pushToast({ title: "Hasil edit disalin ke clipboard", tone: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal menyalin hasil edit",
        tone: "danger",
      });
    }
  };

  const updateSplitFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box =
      canvasBoxRef.current?.getBoundingClientRect() ?? stageRef.current?.getBoundingClientRect();
    if (!box) return;
    setSplitRatio((e.clientX - box.left) / Math.max(1, box.width));
  };

  const handleStageWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.15 : -0.15;
    setZoomScale(Number((zoomScale + step).toFixed(2)));
  };

  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const canPan = e.button === 1 || (e.button === 0 && (spacePan || zoomScale > 1));
    if (!canPan) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDragRef.current = { startX: e.clientX, startY: e.clientY, panX, panY };
  };

  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!panDragRef.current) return;
    const dx = e.clientX - panDragRef.current.startX;
    const dy = e.clientY - panDragRef.current.startY;
    setPan(panDragRef.current.panX + dx, panDragRef.current.panY + dy);
  };

  const handleStagePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!panDragRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    panDragRef.current = null;
  };

  const cropAspectNumeric = !cropLockRatio
    ? null
    : cropAspect === "1:1"
      ? 1
      : cropAspect === "4:3"
        ? 4 / 3
        : cropAspect === "3:2"
          ? 3 / 2
          : cropAspect === "16:9"
            ? 16 / 9
            : cropAspect === "9:16"
              ? 9 / 16
              : cropAspect === "custom"
                ? customAspectW / Math.max(1, customAspectH)
                : rotatedW / Math.max(1, rotatedH);

  return (
    <div className={styles.editor} data-testid="editor-view">
      <div className={styles.topbar}>
        <Button
          variant="ghost"
          icon="chevron-left"
          testId="editor-cancel-btn"
          onClick={handleRequestClose}
        >
          Batal
        </Button>
        <div style={{ width: 12 }} />
        <IconButton
          icon="undo"
          ariaLabel="Urungkan (Ctrl+Z)"
          disabled={past.length === 0}
          testId="editor-undo-btn"
          onClick={undo}
        />
        <IconButton
          icon="redo"
          ariaLabel="Ulangi (Ctrl+Y)"
          disabled={future.length === 0}
          testId="editor-redo-btn"
          onClick={redo}
        />
        <ToggleButton
          icon="compare"
          pressed={compareMode}
          onPressedChange={toggleCompare}
          testId="editor-compare-btn"
        >
          Bandingkan
        </ToggleButton>

        <div
          role="button"
          tabIndex={0}
          aria-label="Tahan untuk lihat gambar asli"
          aria-pressed={holdPeekOriginal}
          data-testid="editor-peek-original"
          style={{
            height: 34,
            padding: "0 10px",
            borderRadius: 8,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            cursor: "pointer",
            color: holdPeekOriginal ? "var(--color-accent)" : "var(--color-text-secondary)",
            backgroundColor: holdPeekOriginal ? "var(--color-bg-elevated)" : "transparent",
          }}
          onPointerDown={() => setHoldPeekOriginal(true)}
          onPointerUp={() => setHoldPeekOriginal(false)}
          onPointerLeave={() => setHoldPeekOriginal(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setHoldPeekOriginal(true);
            }
          }}
          onKeyUp={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              setHoldPeekOriginal(false);
            }
          }}
          onBlur={() => setHoldPeekOriginal(false)}
        >
          <Icon name="eye" size={16} />
          <span>Asli</span>
        </div>

        <div className={styles.spacer} />

        <IconButton
          icon="copy"
          ariaLabel="Salin hasil edit"
          testId="editor-copy-btn"
          onClick={() => void handleCopyEditedCanvas()}
        />

        <Menu
          align="right"
          menuTestId="editor-more-menu"
          trigger={<IconButton icon="more-horizontal" ariaLabel="Opsi simpan lainnya" />}
          items={[
            {
              id: "save-sidecar",
              label: "Simpan edit non-destruktif (.vistra.json)",
              icon: "layers",
              onSelect: () => {
                void persistSidecar(photo.id).then(() =>
                  pushToast({ title: "Sidecar edit disimpan", tone: "success" }),
                );
              },
            },
            { id: "sep", separator: true },
            {
              id: "revert",
              label: "Kembalikan ke asli",
              icon: "undo",
              danger: true,
              onSelect: () => setRevertConfirmOpen(true),
            },
          ]}
        />

        <Button
          variant="ghost"
          size="sm"
          testId="editor-revert-btn"
          onClick={() => setRevertConfirmOpen(true)}
        >
          Kembalikan
        </Button>

        <Button variant="secondary" testId="editor-save-as-btn" onClick={() => setSaveAsOpen(true)}>
          Simpan sebagai…
        </Button>
        <Button
          variant="primary"
          testId="editor-save-btn"
          onClick={() => setOverwriteConfirmOpen(true)}
        >
          Simpan
        </Button>
      </div>

      <div className={styles.body}>
        <div className={styles.stageCol}>
          <div
            ref={stageRef}
            className={styles.canvasStage}
            style={{ cursor: spacePan || zoomScale > 1 ? "grab" : undefined }}
            onWheel={handleStageWheel}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onLostPointerCapture={handleStagePointerUp}
          >
            {imgError ? (
              <div style={{ color: "var(--color-text-muted)", textAlign: "center", padding: 24 }}>
                {imgError}
              </div>
            ) : !loadedImg ? (
              <div
                style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}
              >
                <Spinner size={28} />
              </div>
            ) : null}
            <div
              className={styles.canvasInner}
              style={{
                transform: `translate(${panX}px, ${panY}px) scale(${zoomScale})`,
                display: loadedImg ? "flex" : "none",
              }}
            >
              <div
                ref={canvasBoxRef}
                className={styles.canvasBox}
                style={{
                  width: displayW,
                  height: displayH,
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  data-testid="editor-preview-canvas"
                  className={styles.previewCanvas}
                />

                {!spacePan ? (
                  activeTab === "crop" ? (
                    <CropOverlay
                      rect={present.crop.rect}
                      grid={cropGrid}
                      aspectRatio={cropAspectNumeric}
                      onChange={(rect) =>
                        commitParams((p) => ({ ...p, crop: { ...p.crop, rect } }))
                      }
                    />
                  ) : activeTab === "markup" ? (
                    <MarkupOverlay />
                  ) : activeTab === "retouch" ? (
                    <RetouchOverlay />
                  ) : null
                ) : null}

                {compareMode ? (
                  <>
                    <div className={styles.splitLine} style={{ left: `${splitRatio * 100}%` }} />
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Pembagi Sebelum dan Sesudah"
                      aria-valuemin={5}
                      aria-valuemax={95}
                      aria-valuenow={Math.round(splitRatio * 100)}
                      data-testid="editor-split-handle"
                      className={styles.splitHandle}
                      style={{ left: `${splitRatio * 100}%` }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setDraggingSplit(true);
                      }}
                      onPointerMove={(e) => {
                        if (draggingSplit) updateSplitFromPointer(e);
                      }}
                      onPointerUp={(e) => {
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        }
                        setDraggingSplit(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowLeft") {
                          e.preventDefault();
                          setSplitRatio(Math.max(0.05, splitRatio - 0.05));
                        } else if (e.key === "ArrowRight") {
                          e.preventDefault();
                          setSplitRatio(Math.min(0.95, splitRatio + 0.05));
                        }
                      }}
                    >
                      <Icon name="compare" />
                    </div>
                    <div className={cx(styles.splitBadge, styles.splitBadgeLeft)}>Sebelum</div>
                    <div className={cx(styles.splitBadge, styles.splitBadgeRight)}>Sesudah</div>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className={styles.zoomPill}>
            <IconButton
              icon="minus"
              size="sm"
              ariaLabel="Perkecil preview"
              onClick={() => setZoomScale(zoomScale - 0.2)}
            />
            <span
              role="button"
              tabIndex={0}
              aria-label="Reset zoom ke Fit"
              data-testid="editor-zoom-reset"
              className={styles.zoomText}
              onClick={resetViewTransform}
              onKeyDown={onActivateKey(resetViewTransform)}
            >
              {zoomScale === 1 && panX === 0 && panY === 0
                ? "Fit"
                : `${Math.round(zoomScale * 100)}%`}
            </span>
            <IconButton
              icon="plus"
              size="sm"
              ariaLabel="Perbesar preview"
              onClick={() => setZoomScale(zoomScale + 0.2)}
            />
          </div>
        </div>

        <div className={styles.inspector}>
          <div className={styles.tabBar} role="tablist" aria-label="Alat editor">
            {EDITOR_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <div
                  key={tab.id}
                  role="tab"
                  tabIndex={0}
                  aria-selected={active}
                  data-testid={`editor-tab-${tab.id}`}
                  className={cx(styles.tabBtn, active && styles.tabBtnActive)}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={onActivateKey(() => setActiveTab(tab.id))}
                >
                  {tab.label}
                </div>
              );
            })}
          </div>

          {activeTab === "crop" ? (
            <CropPanel imageWidth={rotatedW} imageHeight={rotatedH} />
          ) : activeTab === "adjust" ? (
            <AdjustPanel photoId={photo.id} sourceImage={loadedImg} />
          ) : activeTab === "filter" ? (
            <FilterPanel sourceImage={loadedImg} />
          ) : activeTab === "markup" ? (
            <MarkupPanel />
          ) : activeTab === "retouch" ? (
            <RetouchPanel />
          ) : (
            <ResizePanel sourceWidth={effectiveCropW} sourceHeight={effectiveCropH} />
          )}
        </div>
      </div>

      <Dialog
        open={unsavedDialogOpen}
        onOpenChange={setUnsavedDialogOpen}
        title="Simpan perubahan sebelum keluar?"
        testId="editor-unsaved-dialog"
        footer={
          <>
            <Button variant="ghost" onClick={() => setUnsavedDialogOpen(false)}>
              Batal
            </Button>
            <Button
              variant="danger"
              testId="editor-discard-btn"
              onClick={() => {
                setUnsavedDialogOpen(false);
                closeEditor();
              }}
            >
              Buang
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                void handleSaveAsWithFormat().then((ok) => {
                  if (ok) {
                    setUnsavedDialogOpen(false);
                    closeEditor();
                  }
                });
              }}
            >
              Simpan salinan
            </Button>
          </>
        }
      >
        Anda memiliki perubahan yang belum disimpan pada foto "{photo.fileName}".
      </Dialog>

      <Dialog
        open={overwriteConfirmOpen}
        onOpenChange={setOverwriteConfirmOpen}
        title="Timpa file asli?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOverwriteConfirmOpen(false)}>
              Batal
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setOverwriteConfirmOpen(false);
                setSaveAsOpen(true);
              }}
            >
              Simpan sebagai…
            </Button>
            <Button
              variant="primary"
              testId="editor-overwrite-confirm-btn"
              onClick={() => void handleSaveOverwrite()}
            >
              Timpa file
            </Button>
          </>
        }
      >
        Menyimpan langsung akan menimpa file "{photo.fileName}" dan menghapus sidecar non-destruktif
        sebelumnya agar edit tidak diterapkan ganda.
      </Dialog>

      <Dialog
        open={saveAsOpen}
        onOpenChange={setSaveAsOpen}
        title="Simpan sebagai…"
        testId="save-as-dialog"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSaveAsOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              testId="save-as-confirm-btn"
              onClick={() => void handleSaveAsWithFormat()}
            >
              Simpan
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <div style={{ marginBottom: 8 }}>Format file</div>
            <SegmentedControl<ExportFormat>
              value={exportFormat}
              onValueChange={setExportFormat}
              ariaLabel="Format ekspor"
              options={[
                { value: "jpeg", label: "JPEG", testId: "save-as-format-jpeg" },
                { value: "png", label: "PNG", testId: "save-as-format-png" },
                { value: "webp", label: "WebP", testId: "save-as-format-webp" },
              ]}
            />
          </div>

          {exportFormat !== "png" ? (
            <Slider
              label="Kualitas"
              value={exportQuality}
              defaultValue={92}
              min={10}
              max={100}
              formatValue={(v) => `${v}%`}
              onValueChange={setExportQuality}
            />
          ) : null}

          <Switch
            checked={preserveExif}
            onCheckedChange={setPreserveExif}
            label="Pertahankan metadata EXIF"
          />
        </div>
      </Dialog>

      <Dialog
        open={revertConfirmOpen}
        onOpenChange={setRevertConfirmOpen}
        title="Kembalikan foto ke asli?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevertConfirmOpen(false)}>
              Batal
            </Button>
            <Button
              variant="danger"
              testId="editor-revert-confirm"
              onClick={() => {
                void revertToOriginal(photo.id).then(() => {
                  setRevertConfirmOpen(false);
                  pushToast({ title: "Foto dikembalikan ke setelan asli", tone: "info" });
                });
              }}
            >
              Kembalikan
            </Button>
          </>
        }
      >
        Semua penyesuaian, filter, markup, retouch, dan file sidecar `.vistra.json` akan dihapus.
      </Dialog>
    </div>
  );
}

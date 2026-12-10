import { create } from "zustand";
import {
  DEFAULT_SUBTITLE_STYLE,
  sanitizeSubtitleStyle,
  type SubtitleStyleConfig,
} from "../features/viewer/videoHelpers";
import type { Language } from "../i18n/translations";
import { readStoredJson, writeStoredJson } from "../lib/storage/prefsStorage";

export type ShortcutActionId =
  | "prevPhoto"
  | "nextPhoto"
  | "slideshowToggle"
  | "zoomIn"
  | "zoomOut"
  | "zoomFit"
  | "zoom100"
  | "rotateCw"
  | "fullscreen"
  | "toggleInfo"
  | "openEditor"
  | "deletePhoto"
  | "copyPhoto"
  | "savePhoto"
  | "undo"
  | "redo"
  | "print"
  | "search"
  | "escape";

export interface ShortcutMeta {
  readonly id: ShortcutActionId;
  readonly labelId: string;
  readonly labelEn: string;
  readonly defaultCombo: string;
}

export const SHORTCUT_DEFINITIONS: readonly ShortcutMeta[] = [
  {
    id: "prevPhoto",
    labelId: "Foto sebelumnya",
    labelEn: "Previous photo",
    defaultCombo: "ArrowLeft",
  },
  {
    id: "nextPhoto",
    labelId: "Foto berikutnya",
    labelEn: "Next photo",
    defaultCombo: "ArrowRight",
  },
  {
    id: "slideshowToggle",
    labelId: "Berikutnya / Slideshow",
    labelEn: "Next / Slideshow",
    defaultCombo: "Space",
  },
  { id: "zoomIn", labelId: "Perbesar zoom", labelEn: "Zoom in", defaultCombo: "+" },
  { id: "zoomOut", labelId: "Perkecil zoom", labelEn: "Zoom out", defaultCombo: "-" },
  { id: "zoomFit", labelId: "Zoom Fit layar", labelEn: "Fit to window", defaultCombo: "0" },
  { id: "zoom100", labelId: "Zoom 100%", labelEn: "Actual size 100%", defaultCombo: "1" },
  { id: "rotateCw", labelId: "Putar 90° kanan", labelEn: "Rotate 90° right", defaultCombo: "R" },
  { id: "fullscreen", labelId: "Layar penuh", labelEn: "Fullscreen", defaultCombo: "F" },
  { id: "toggleInfo", labelId: "Panel Info", labelEn: "Info panel", defaultCombo: "I" },
  { id: "openEditor", labelId: "Buka mode Editor", labelEn: "Open Editor", defaultCombo: "E" },
  { id: "deletePhoto", labelId: "Hapus foto", labelEn: "Delete photo", defaultCombo: "Delete" },
  { id: "copyPhoto", labelId: "Salin gambar", labelEn: "Copy image", defaultCombo: "Ctrl+C" },
  {
    id: "savePhoto",
    labelId: "Simpan di Editor",
    labelEn: "Save in Editor",
    defaultCombo: "Ctrl+S",
  },
  { id: "undo", labelId: "Urungkan (Undo)", labelEn: "Undo", defaultCombo: "Ctrl+Z" },
  { id: "redo", labelId: "Ulangi (Redo)", labelEn: "Redo", defaultCombo: "Ctrl+Y" },
  { id: "print", labelId: "Cetak foto", labelEn: "Print photo", defaultCombo: "Ctrl+P" },
  { id: "search", labelId: "Cari foto", labelEn: "Search photos", defaultCombo: "Ctrl+F" },
  { id: "escape", labelId: "Keluar mode", labelEn: "Exit mode", defaultCombo: "Escape" },
];

export function createDefaultShortcuts(): Record<ShortcutActionId, string> {
  const map = {} as Record<ShortcutActionId, string>;
  for (const def of SHORTCUT_DEFINITIONS) {
    map[def.id] = def.defaultCombo;
  }
  return map;
}

export function formatKeyboardEventCombo(e: KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.shiftKey) parts.push("Shift");
  if (e.altKey) parts.push("Alt");
  const keyName = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(keyName);
  return parts.join("+");
}

interface SettingsState {
  language: Language;
  defaultViewerZoom: "fit" | "100";
  defaultSlideshowSec: number;
  shortcuts: Record<ShortcutActionId, string>;
  subtitleStyle: SubtitleStyleConfig;
  comparePhotoIds: readonly [number, number] | null;

  setLanguage: (lang: Language) => void;
  setDefaultViewerZoom: (zoom: "fit" | "100") => void;
  setDefaultSlideshowSec: (sec: number) => void;
  updateShortcut: (id: ShortcutActionId, combo: string) => void;
  resetShortcuts: () => void;
  updateSubtitleStyle: (patch: Partial<SubtitleStyleConfig>) => void;
  resetSubtitleStyle: () => void;
  openCompare: (pair: readonly [number, number]) => void;
  closeCompare: () => void;
}

interface PersistedSettings {
  language: Language;
  defaultViewerZoom: "fit" | "100";
  defaultSlideshowSec: number;
  shortcuts: Record<ShortcutActionId, string>;
  subtitleStyle?: SubtitleStyleConfig;
}

const SETTINGS_STORAGE_KEY = "mediapeak.settings.v1";
const LEGACY_SETTINGS_STORAGE_KEY = "photopeak.settings.v1";

function loadInitialSettings(): PersistedSettings {
  const defaults = createDefaultShortcuts();
  const saved =
    readStoredJson<PersistedSettings>(SETTINGS_STORAGE_KEY) ??
    readStoredJson<PersistedSettings>(LEGACY_SETTINGS_STORAGE_KEY);
  const language: Language = saved?.language === "en" ? "en" : "id";
  const defaultViewerZoom: "fit" | "100" = saved?.defaultViewerZoom === "100" ? "100" : "fit";
  const defaultSlideshowSec =
    typeof saved?.defaultSlideshowSec === "number" &&
    saved.defaultSlideshowSec >= 1 &&
    saved.defaultSlideshowSec <= 30
      ? saved.defaultSlideshowSec
      : 3;
  const shortcuts = { ...defaults };
  if (saved?.shortcuts && typeof saved.shortcuts === "object") {
    for (const def of SHORTCUT_DEFINITIONS) {
      const candidate = saved.shortcuts[def.id];
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        shortcuts[def.id] = candidate;
      }
    }
  }
  return {
    language,
    defaultViewerZoom,
    defaultSlideshowSec,
    shortcuts,
    subtitleStyle: sanitizeSubtitleStyle(saved?.subtitleStyle),
  };
}

function saveSettingsState(s: SettingsState): void {
  writeStoredJson<PersistedSettings>(SETTINGS_STORAGE_KEY, {
    language: s.language,
    defaultViewerZoom: s.defaultViewerZoom,
    defaultSlideshowSec: s.defaultSlideshowSec,
    shortcuts: s.shortcuts,
    subtitleStyle: s.subtitleStyle,
  });
}

const initialSettings = loadInitialSettings();

export const useSettingsStore = create<SettingsState>((set, get) => ({
  language: initialSettings.language,
  defaultViewerZoom: initialSettings.defaultViewerZoom,
  defaultSlideshowSec: initialSettings.defaultSlideshowSec,
  shortcuts: initialSettings.shortcuts,
  subtitleStyle: initialSettings.subtitleStyle ?? DEFAULT_SUBTITLE_STYLE,
  comparePhotoIds: null,

  setLanguage: (language) => {
    set({ language });
    saveSettingsState(get());
  },
  setDefaultViewerZoom: (defaultViewerZoom) => {
    set({ defaultViewerZoom });
    saveSettingsState(get());
  },
  setDefaultSlideshowSec: (defaultSlideshowSec) => {
    set({ defaultSlideshowSec });
    saveSettingsState(get());
  },
  updateShortcut: (id, combo) => {
    set((s) => ({
      shortcuts: { ...s.shortcuts, [id]: combo },
    }));
    saveSettingsState(get());
  },
  resetShortcuts: () => {
    set({ shortcuts: createDefaultShortcuts() });
    saveSettingsState(get());
  },
  updateSubtitleStyle: (patch) => {
    set((s) => ({
      subtitleStyle: sanitizeSubtitleStyle({ ...s.subtitleStyle, ...patch }),
    }));
    saveSettingsState(get());
  },
  resetSubtitleStyle: () => {
    set({ subtitleStyle: DEFAULT_SUBTITLE_STYLE });
    saveSettingsState(get());
  },
  openCompare: (comparePhotoIds) => set({ comparePhotoIds }),
  closeCompare: () => set({ comparePhotoIds: null }),
}));

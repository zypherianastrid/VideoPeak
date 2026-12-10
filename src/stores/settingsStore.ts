import { create } from "zustand";
import {
  DEFAULT_AUDIO_DSP_CONFIG,
  sanitizeAudioDspConfig,
} from "../features/viewer/vlc/audioEngine";
import type {
  AudioDspConfig,
  VlcGestureTrigger,
  VlcRepeatMode,
  VlcResumeBehavior,
} from "../features/viewer/vlc/vlcTypes";
import {
  DEFAULT_SUBTITLE_STYLE,
  sanitizeSubtitleStyle,
  type SubtitleStyleConfig,
} from "../features/viewer/videoHelpers";
import type { Language } from "../i18n/translations";
import { readStoredJson, writeStoredJson } from "../lib/storage/prefsStorage";

export type ShortcutCategory = "general" | "photo" | "video";
export type ShortcutProfile = "vistra" | "vlc";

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
  | "escape"
  | "videoPlayPause"
  | "videoStop"
  | "videoMute"
  | "videoNextFrame"
  | "videoPrevFrame"
  | "videoRateUp"
  | "videoRateDown"
  | "videoRateFineUp"
  | "videoRateFineDown"
  | "videoRateReset"
  | "videoJumpBackShort"
  | "videoJumpFwdShort"
  | "videoJumpBackMed"
  | "videoJumpFwdMed"
  | "videoVolUp"
  | "videoVolDown"
  | "videoCycleAspect"
  | "videoCycleCrop"
  | "videoCycleSubTrack"
  | "videoToggleSub"
  | "videoRotate"
  | "videoSubDelayDown"
  | "videoSubDelayUp"
  | "videoAudioDelayDown"
  | "videoAudioDelayUp"
  | "videoAddBookmark"
  | "videoGoToTime"
  | "videoSnapshot"
  | "videoAbLoop"
  | "videoNextChapter"
  | "videoPrevChapter"
  | "videoHideUi"
  | "videoAudioBoost";

export interface ShortcutMeta {
  readonly id: ShortcutActionId;
  readonly category: ShortcutCategory;
  readonly labelId: string;
  readonly labelEn: string;
  readonly defaultCombo: string;
  readonly vlcCombo?: string;
}

export const SHORTCUT_DEFINITIONS: readonly ShortcutMeta[] = [
  {
    id: "prevPhoto",
    category: "photo",
    labelId: "Foto sebelumnya",
    labelEn: "Previous photo",
    defaultCombo: "ArrowLeft",
  },
  {
    id: "nextPhoto",
    category: "photo",
    labelId: "Foto berikutnya",
    labelEn: "Next photo",
    defaultCombo: "ArrowRight",
  },
  {
    id: "slideshowToggle",
    category: "photo",
    labelId: "Berikutnya / Slideshow",
    labelEn: "Next / Slideshow",
    defaultCombo: "Space",
  },
  { id: "zoomIn", category: "photo", labelId: "Perbesar zoom", labelEn: "Zoom in", defaultCombo: "+" },
  { id: "zoomOut", category: "photo", labelId: "Perkecil zoom", labelEn: "Zoom out", defaultCombo: "-" },
  { id: "zoomFit", category: "photo", labelId: "Zoom Fit layar", labelEn: "Fit to window", defaultCombo: "0" },
  { id: "zoom100", category: "photo", labelId: "Zoom 100%", labelEn: "Actual size 100%", defaultCombo: "1" },
  { id: "rotateCw", category: "photo", labelId: "Putar 90° kanan", labelEn: "Rotate 90° right", defaultCombo: "R" },
  { id: "fullscreen", category: "general", labelId: "Layar penuh", labelEn: "Fullscreen", defaultCombo: "F", vlcCombo: "F" },
  { id: "toggleInfo", category: "general", labelId: "Panel Info", labelEn: "Info panel", defaultCombo: "I", vlcCombo: "I" },
  { id: "openEditor", category: "photo", labelId: "Buka mode Editor", labelEn: "Open Editor", defaultCombo: "E" },
  { id: "deletePhoto", category: "general", labelId: "Hapus media", labelEn: "Delete media", defaultCombo: "Delete" },
  { id: "copyPhoto", category: "photo", labelId: "Salin gambar", labelEn: "Copy image", defaultCombo: "Ctrl+C" },
  {
    id: "savePhoto",
    category: "photo",
    labelId: "Simpan di Editor",
    labelEn: "Save in Editor",
    defaultCombo: "Ctrl+S",
  },
  { id: "undo", category: "general", labelId: "Urungkan (Undo)", labelEn: "Undo", defaultCombo: "Ctrl+Z" },
  { id: "redo", category: "general", labelId: "Ulangi (Redo)", labelEn: "Redo", defaultCombo: "Ctrl+Y" },
  { id: "print", category: "photo", labelId: "Cetak foto", labelEn: "Print photo", defaultCombo: "Ctrl+P" },
  { id: "search", category: "general", labelId: "Cari media", labelEn: "Search media", defaultCombo: "Ctrl+F" },
  { id: "escape", category: "general", labelId: "Keluar mode", labelEn: "Exit mode", defaultCombo: "Escape" },
  { id: "videoPlayPause", category: "video", labelId: "Putar / Jeda video", labelEn: "Play / Pause", defaultCombo: "Space", vlcCombo: "Space" },
  { id: "videoStop", category: "video", labelId: "Hentikan & ke awal", labelEn: "Stop & rewind", defaultCombo: "S", vlcCombo: "S" },
  { id: "videoMute", category: "video", labelId: "Bisukan suara", labelEn: "Mute audio", defaultCombo: "M", vlcCombo: "M" },
  { id: "videoNextFrame", category: "video", labelId: "Maju 1 frame", labelEn: "Next frame", defaultCombo: ".", vlcCombo: "E" },
  { id: "videoPrevFrame", category: "video", labelId: "Mundur 1 frame", labelEn: "Previous frame", defaultCombo: ",", vlcCombo: "," },
  { id: "videoRateUp", category: "video", labelId: "Percepat laju (+)", labelEn: "Speed up (+)", defaultCombo: "]", vlcCombo: "]" },
  { id: "videoRateDown", category: "video", labelId: "Perlambat laju (-)", labelEn: "Slow down (-)", defaultCombo: "[", vlcCombo: "[" },
  { id: "videoRateFineUp", category: "video", labelId: "Laju +0.1x (halus)", labelEn: "Fine speed +0.1x", defaultCombo: "=", vlcCombo: "=" },
  { id: "videoRateFineDown", category: "video", labelId: "Laju -0.1x (halus)", labelEn: "Fine speed -0.1x", defaultCombo: "-", vlcCombo: "-" },
  { id: "videoRateReset", category: "video", labelId: "Reset kecepatan 1.0x", labelEn: "Normal speed 1.0x", defaultCombo: "Backspace", vlcCombo: "Backspace" },
  { id: "videoJumpBackShort", category: "video", labelId: "Mundur 5d", labelEn: "Jump back short", defaultCombo: "ArrowLeft", vlcCombo: "Alt+ArrowLeft" },
  { id: "videoJumpFwdShort", category: "video", labelId: "Maju 5d", labelEn: "Jump forward short", defaultCombo: "ArrowRight", vlcCombo: "Alt+ArrowRight" },
  { id: "videoJumpBackMed", category: "video", labelId: "Mundur 10d", labelEn: "Jump back medium", defaultCombo: "Shift+ArrowLeft", vlcCombo: "Ctrl+ArrowLeft" },
  { id: "videoJumpFwdMed", category: "video", labelId: "Maju 10d", labelEn: "Jump forward medium", defaultCombo: "Shift+ArrowRight", vlcCombo: "Ctrl+ArrowRight" },
  { id: "videoVolUp", category: "video", labelId: "Volume naik (+5%)", labelEn: "Volume up (+5%)", defaultCombo: "ArrowUp", vlcCombo: "ArrowUp" },
  { id: "videoVolDown", category: "video", labelId: "Volume turun (-5%)", labelEn: "Volume down (-5%)", defaultCombo: "ArrowDown", vlcCombo: "ArrowDown" },
  { id: "videoCycleAspect", category: "video", labelId: "Ganti rasio aspek", labelEn: "Cycle aspect ratio", defaultCombo: "A", vlcCombo: "A" },
  { id: "videoCycleCrop", category: "video", labelId: "Ganti crop layar", labelEn: "Cycle crop mode", defaultCombo: "Shift+C", vlcCombo: "C" },
  { id: "videoCycleSubTrack", category: "video", labelId: "Ganti trek subtitel", labelEn: "Cycle subtitle track", defaultCombo: "V", vlcCombo: "V" },
  { id: "videoToggleSub", category: "video", labelId: "Aktif/nonaktif subtitel", labelEn: "Toggle subtitles", defaultCombo: "C", vlcCombo: "Shift+V" },
  { id: "videoRotate", category: "video", labelId: "Putar video 90°", labelEn: "Rotate video 90°", defaultCombo: "R", vlcCombo: "R" },
  { id: "videoSubDelayDown", category: "video", labelId: "Subtitel lebih awal (-50ms)", labelEn: "Subtitle delay -50ms", defaultCombo: "G", vlcCombo: "G" },
  { id: "videoSubDelayUp", category: "video", labelId: "Subtitel lebih lambat (+50ms)", labelEn: "Subtitle delay +50ms", defaultCombo: "H", vlcCombo: "H" },
  { id: "videoAudioDelayDown", category: "video", labelId: "Audio lebih awal (-50ms)", labelEn: "Audio delay -50ms", defaultCombo: "J", vlcCombo: "J" },
  { id: "videoAudioDelayUp", category: "video", labelId: "Audio lebih lambat (+50ms)", labelEn: "Audio delay +50ms", defaultCombo: "K", vlcCombo: "K" },
  { id: "videoAddBookmark", category: "video", labelId: "Tambah bookmark waktu", labelEn: "Add bookmark", defaultCombo: "Ctrl+B", vlcCombo: "Ctrl+B" },
  { id: "videoGoToTime", category: "video", labelId: "Lompat ke waktu", labelEn: "Go to time", defaultCombo: "Ctrl+G", vlcCombo: "Ctrl+T" },
  { id: "videoSnapshot", category: "video", labelId: "Ambil snapshot frame", labelEn: "Take snapshot", defaultCombo: "Shift+S", vlcCombo: "Shift+S" },
  { id: "videoAbLoop", category: "video", labelId: "Atur ulang/putaran A-B", labelEn: "A-B loop", defaultCombo: "Shift+L", vlcCombo: "L" },
  { id: "videoNextChapter", category: "video", labelId: "Bab berikutnya", labelEn: "Next chapter", defaultCombo: "PageDown", vlcCombo: "Shift+N" },
  { id: "videoPrevChapter", category: "video", labelId: "Bab sebelumnya", labelEn: "Previous chapter", defaultCombo: "PageUp", vlcCombo: "Shift+P" },
  { id: "videoHideUi", category: "video", labelId: "Sembunyikan overlay", labelEn: "Hide video overlay", defaultCombo: "U", vlcCombo: "U" },
  { id: "videoAudioBoost", category: "video", labelId: "Audio Boost (150%)", labelEn: "Audio boost (150%)", defaultCombo: "B", vlcCombo: "B" },
];

export function createDefaultShortcuts(
  profile: ShortcutProfile = "vistra",
): Record<ShortcutActionId, string> {
  const map = {} as Record<ShortcutActionId, string>;
  for (const def of SHORTCUT_DEFINITIONS) {
    map[def.id] = profile === "vlc" && def.vlcCombo ? def.vlcCombo : def.defaultCombo;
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
  shortcutProfile: ShortcutProfile;
  shortcuts: Record<ShortcutActionId, string>;
  subtitleStyle: SubtitleStyleConfig;
  audioDsp: AudioDspConfig;
  vlcGestureTrigger: VlcGestureTrigger;
  vlcResumeBehavior: VlcResumeBehavior;
  vlcDefaultRepeat: VlcRepeatMode;
  vlcVideoVolume: number;
  comparePhotoIds: readonly [number, number] | null;

  setLanguage: (lang: Language) => void;
  setDefaultViewerZoom: (zoom: "fit" | "100") => void;
  setDefaultSlideshowSec: (sec: number) => void;
  applyShortcutProfile: (profile: ShortcutProfile) => void;
  updateShortcut: (id: ShortcutActionId, combo: string) => void;
  resetShortcuts: () => void;
  updateSubtitleStyle: (patch: Partial<SubtitleStyleConfig>) => void;
  resetSubtitleStyle: () => void;
  updateAudioDsp: (patch: Partial<AudioDspConfig>) => void;
  resetAudioDsp: () => void;
  setVlcGestureTrigger: (trigger: VlcGestureTrigger) => void;
  setVlcResumeBehavior: (behavior: VlcResumeBehavior) => void;
  setVlcDefaultRepeat: (mode: VlcRepeatMode) => void;
  setVlcVideoVolume: (vol: number) => void;
  openCompare: (pair: readonly [number, number]) => void;
  closeCompare: () => void;
}

interface PersistedSettings {
  language: Language;
  defaultViewerZoom: "fit" | "100";
  defaultSlideshowSec: number;
  shortcutProfile?: ShortcutProfile;
  shortcuts: Record<ShortcutActionId, string>;
  subtitleStyle?: SubtitleStyleConfig;
  audioDsp?: AudioDspConfig;
  vlcGestureTrigger?: VlcGestureTrigger;
  vlcResumeBehavior?: VlcResumeBehavior;
  vlcDefaultRepeat?: VlcRepeatMode;
  vlcVideoVolume?: number;
}

const SETTINGS_STORAGE_KEY = "vistra.settings.v1";
const LEGACY_MEDIAPEAK_SETTINGS_KEY = "mediapeak.settings.v1";
const LEGACY_PHOTOPEAK_SETTINGS_KEY = "photopeak.settings.v1";

function loadInitialSettings(): PersistedSettings {
  const saved =
    readStoredJson<PersistedSettings>(SETTINGS_STORAGE_KEY) ??
    readStoredJson<PersistedSettings>(LEGACY_MEDIAPEAK_SETTINGS_KEY) ??
    readStoredJson<PersistedSettings>(LEGACY_PHOTOPEAK_SETTINGS_KEY);
  const shortcutProfile: ShortcutProfile = saved?.shortcutProfile === "vlc" ? "vlc" : "vistra";
  const defaults = createDefaultShortcuts(shortcutProfile);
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
  const vlcGestureTrigger: VlcGestureTrigger =
    saved?.vlcGestureTrigger === "middle-drag" || saved?.vlcGestureTrigger === "off"
      ? saved.vlcGestureTrigger
      : "right-drag";
  const vlcResumeBehavior: VlcResumeBehavior =
    saved?.vlcResumeBehavior === "always" || saved?.vlcResumeBehavior === "never"
      ? saved.vlcResumeBehavior
      : "ask";
  const vlcDefaultRepeat: VlcRepeatMode =
    saved?.vlcDefaultRepeat === "one" || saved?.vlcDefaultRepeat === "all"
      ? saved.vlcDefaultRepeat
      : "off";
  const vlcVideoVolume =
    typeof saved?.vlcVideoVolume === "number" && Number.isFinite(saved.vlcVideoVolume)
      ? Math.min(1, Math.max(0, saved.vlcVideoVolume))
      : 0.9;

  return {
    language,
    defaultViewerZoom,
    defaultSlideshowSec,
    shortcutProfile,
    shortcuts,
    subtitleStyle: sanitizeSubtitleStyle(saved?.subtitleStyle),
    audioDsp: sanitizeAudioDspConfig(saved?.audioDsp),
    vlcGestureTrigger,
    vlcResumeBehavior,
    vlcDefaultRepeat,
    vlcVideoVolume,
  };
}

function saveSettingsState(s: SettingsState): void {
  writeStoredJson<PersistedSettings>(SETTINGS_STORAGE_KEY, {
    language: s.language,
    defaultViewerZoom: s.defaultViewerZoom,
    defaultSlideshowSec: s.defaultSlideshowSec,
    shortcutProfile: s.shortcutProfile,
    shortcuts: s.shortcuts,
    subtitleStyle: s.subtitleStyle,
    audioDsp: s.audioDsp,
    vlcGestureTrigger: s.vlcGestureTrigger,
    vlcResumeBehavior: s.vlcResumeBehavior,
    vlcDefaultRepeat: s.vlcDefaultRepeat,
    vlcVideoVolume: s.vlcVideoVolume,
  });
}

const initialSettings = loadInitialSettings();

export const useSettingsStore = create<SettingsState>((set, get) => ({
  language: initialSettings.language,
  defaultViewerZoom: initialSettings.defaultViewerZoom,
  defaultSlideshowSec: initialSettings.defaultSlideshowSec,
  shortcutProfile: initialSettings.shortcutProfile ?? "vistra",
  shortcuts: initialSettings.shortcuts,
  subtitleStyle: initialSettings.subtitleStyle ?? DEFAULT_SUBTITLE_STYLE,
  audioDsp: initialSettings.audioDsp ?? DEFAULT_AUDIO_DSP_CONFIG,
  vlcGestureTrigger: initialSettings.vlcGestureTrigger ?? "right-drag",
  vlcResumeBehavior: initialSettings.vlcResumeBehavior ?? "ask",
  vlcDefaultRepeat: initialSettings.vlcDefaultRepeat ?? "off",
  vlcVideoVolume: initialSettings.vlcVideoVolume ?? 0.9,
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
  applyShortcutProfile: (shortcutProfile) => {
    set({
      shortcutProfile,
      shortcuts: createDefaultShortcuts(shortcutProfile),
    });
    saveSettingsState(get());
  },
  updateShortcut: (id, combo) => {
    set((s) => ({
      shortcuts: { ...s.shortcuts, [id]: combo },
    }));
    saveSettingsState(get());
  },
  resetShortcuts: () => {
    const profile = get().shortcutProfile;
    set({ shortcuts: createDefaultShortcuts(profile) });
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
  updateAudioDsp: (patch) => {
    set((s) => ({
      audioDsp: sanitizeAudioDspConfig({ ...s.audioDsp, ...patch }),
    }));
    saveSettingsState(get());
  },
  resetAudioDsp: () => {
    set({ audioDsp: DEFAULT_AUDIO_DSP_CONFIG });
    saveSettingsState(get());
  },
  setVlcGestureTrigger: (vlcGestureTrigger) => {
    set({ vlcGestureTrigger });
    saveSettingsState(get());
  },
  setVlcResumeBehavior: (vlcResumeBehavior) => {
    set({ vlcResumeBehavior });
    saveSettingsState(get());
  },
  setVlcDefaultRepeat: (vlcDefaultRepeat) => {
    set({ vlcDefaultRepeat });
    saveSettingsState(get());
  },
  setVlcVideoVolume: (vlcVideoVolume) => {
    const clamped = Math.min(1, Math.max(0, vlcVideoVolume));
    set({ vlcVideoVolume: clamped });
    saveSettingsState(get());
  },
  openCompare: (comparePhotoIds) => set({ comparePhotoIds }),
  closeCompare: () => set({ comparePhotoIds: null }),
}));

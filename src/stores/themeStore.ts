import { create } from "zustand";
import { readStoredJson, writeStoredJson } from "../lib/storage/prefsStorage";

export type ThemeMode = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";
export type AccentId = "system" | "blue" | "teal" | "amber" | "pink" | "purple";
export type NavSection =
  "collection" | "folders" | "albums" | "favorites" | "showcase" | "settings";

export interface AccentOption {
  readonly id: AccentId;
  readonly label: string;
  readonly hex: string;
}

export const ACCENT_OPTIONS: readonly AccentOption[] = [
  { id: "system", label: "Otomatis (Windows)", hex: "#4C8DFF" },
  { id: "blue", label: "Biru", hex: "#4C8DFF" },
  { id: "teal", label: "Hijau Toska", hex: "#2DD4A8" },
  { id: "amber", label: "Oranye", hex: "#F2994A" },
  { id: "pink", label: "Merah Muda", hex: "#E5568C" },
  { id: "purple", label: "Ungu", hex: "#9B7BFF" },
];

export function resolveSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "dark";
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

interface ThemeState {
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  themeCustomized: boolean;
  accent: AccentId;
  accentCustomized: boolean;
  systemAccentHex: string | null;
  micaEnabled: boolean;
  reducedMotion: boolean;
  activeNav: NavSection;
  sidebarCollapsed: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  syncSystemTheme: () => void;
  setAccent: (accent: AccentId) => void;
  setSystemAccentHex: (hex: string | null) => void;
  setMicaEnabled: (enabled: boolean) => void;
  toggleMica: () => void;
  setReducedMotion: (reduced: boolean) => void;
  toggleReducedMotion: () => void;
  setActiveNav: (nav: NavSection) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
}

interface PersistedTheme {
  themeMode: ThemeMode;
  themeCustomized?: boolean;
  accent: AccentId;
  accentCustomized?: boolean;
  micaEnabled: boolean;
  reducedMotion: boolean;
}

const THEME_STORAGE_KEY = "vistra.theme.v1";
const LEGACY_MEDIAPEAK_THEME_KEY = "mediapeak.theme.v1";
const LEGACY_PHOTOPEAK_THEME_KEY = "photopeak.theme.v1";

function loadInitialTheme(): PersistedTheme {
  const saved =
    readStoredJson<PersistedTheme>(THEME_STORAGE_KEY) ??
    readStoredJson<PersistedTheme>(LEGACY_MEDIAPEAK_THEME_KEY) ??
    readStoredJson<PersistedTheme>(LEGACY_PHOTOPEAK_THEME_KEY);
  const themeCustomized = saved?.themeCustomized === true;
  const themeMode: ThemeMode =
    themeCustomized &&
    (saved?.themeMode === "light" || saved?.themeMode === "dark" || saved?.themeMode === "system")
      ? saved.themeMode
      : "light";
  const accentCustomized = saved?.accentCustomized === true;
  const accent: AccentId =
    accentCustomized && saved?.accent && ACCENT_OPTIONS.some((o) => o.id === saved.accent)
      ? saved.accent
      : "system";
  return {
    themeMode,
    themeCustomized,
    accent,
    accentCustomized,
    micaEnabled: typeof saved?.micaEnabled === "boolean" ? saved.micaEnabled : true,
    reducedMotion: typeof saved?.reducedMotion === "boolean" ? saved.reducedMotion : false,
  };
}

function saveThemeState(s: ThemeState & { themeCustomized?: boolean }): void {
  writeStoredJson<PersistedTheme>(THEME_STORAGE_KEY, {
    themeMode: s.themeMode,
    themeCustomized: Boolean(s.themeCustomized),
    accent: s.accent,
    accentCustomized: s.accentCustomized,
    micaEnabled: s.micaEnabled,
    reducedMotion: s.reducedMotion,
  });
}

const initialTheme = loadInitialTheme();

export const useThemeStore = create<ThemeState>((set, get) => ({
  themeMode: initialTheme.themeMode,
  resolvedTheme:
    initialTheme.themeMode === "system" ? resolveSystemTheme() : initialTheme.themeMode,
  themeCustomized: Boolean(initialTheme.themeCustomized),
  accent: initialTheme.accent,
  accentCustomized: Boolean(initialTheme.accentCustomized),
  systemAccentHex: null,
  micaEnabled: initialTheme.micaEnabled,
  reducedMotion: initialTheme.reducedMotion,
  activeNav:
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("showcase") === "1"
      ? "showcase"
      : "collection",
  sidebarCollapsed: false,

  setThemeMode: (mode) => {
    const resolvedTheme = mode === "system" ? resolveSystemTheme() : mode;
    set({ themeMode: mode, resolvedTheme, themeCustomized: true });
    saveThemeState(get());
  },

  syncSystemTheme: () => {
    if (get().themeMode === "system") {
      set({ resolvedTheme: resolveSystemTheme() });
    }
  },

  setAccent: (accent) => {
    set({ accent, accentCustomized: true });
    saveThemeState(get());
  },
  setSystemAccentHex: (systemAccentHex) => set({ systemAccentHex }),
  setMicaEnabled: (micaEnabled) => {
    set({ micaEnabled });
    saveThemeState(get());
  },
  toggleMica: () => {
    set((s) => ({ micaEnabled: !s.micaEnabled }));
    saveThemeState(get());
  },
  setReducedMotion: (reducedMotion) => {
    set({ reducedMotion });
    saveThemeState(get());
  },
  toggleReducedMotion: () => {
    set((s) => ({ reducedMotion: !s.reducedMotion }));
    saveThemeState(get());
  },
  setActiveNav: (activeNav) => set({ activeNav }),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
}));

import { useEffect } from "react";
import { useThemeStore, type ResolvedTheme } from "../stores/themeStore";
import {
  getWindowsAccentColor,
  setWindowMica,
  subscribeWindowsAccentChange,
  syncWindowTheme,
} from "../lib/ipc/window";

interface AccentPaletteVars {
  accent: string;
  hover: string;
  pressed: string;
  fg: string;
  subtle: string;
}

function clampChannel(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const c = (n: number) => clampChannel(n).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function mixRgb(
  rgb: readonly [number, number, number],
  target: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [
    clampChannel(rgb[0] + (target[0] - rgb[0]) * t),
    clampChannel(rgb[1] + (target[1] - rgb[1]) * t),
    clampChannel(rgb[2] + (target[2] - rgb[2]) * t),
  ];
}

function relativeLuminance([r, g, b]: readonly [number, number, number]): number {
  const linearize = (ch: number) => {
    const s = ch / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** Derives accessible hover, pressed, contrast-text, and subtle tint tokens from a Windows hex. */
export function deriveAccentPalette(hex: string, theme: ResolvedTheme): AccentPaletteVars | null {
  const raw = parseHexRgb(hex);
  if (!raw) return null;

  let base: [number, number, number] = raw;
  const lum = relativeLuminance(base);

  // Keep dynamic wallpaper accents legible against dark/light UI surfaces
  if (theme === "dark" && lum < 0.12) {
    base = mixRgb(base, [255, 255, 255], 0.28);
  } else if (theme === "light" && lum > 0.42) {
    base = mixRgb(base, [0, 0, 0], 0.34);
  }

  const hoverRgb =
    theme === "dark" ? mixRgb(base, [255, 255, 255], 0.16) : mixRgb(base, [0, 0, 0], 0.12);
  const pressedRgb = mixRgb(base, [0, 0, 0], 0.2);
  const fg = relativeLuminance(base) > 0.36 ? "#0b1220" : "#ffffff";

  return {
    accent: toHex(base[0], base[1], base[2]),
    hover: toHex(hoverRgb[0], hoverRgb[1], hoverRgb[2]),
    pressed: toHex(pressedRgb[0], pressedRgb[1], pressedRgb[2]),
    fg,
    subtle: `rgba(${base[0]}, ${base[1]}, ${base[2]}, 0.16)`,
  };
}

const ACCENT_CSS_PROPS = [
  "--color-accent",
  "--color-accent-hover",
  "--color-accent-pressed",
  "--color-accent-fg",
  "--color-accent-subtle",
] as const;

/** Synchronizes Zustand theme tokens, live Windows wallpaper accent color, and Tauri window theme. */
export function useThemeSync(): void {
  const resolvedTheme = useThemeStore((s) => s.resolvedTheme);
  const accent = useThemeStore((s) => s.accent);
  const systemAccentHex = useThemeStore((s) => s.systemAccentHex);
  const micaEnabled = useThemeStore((s) => s.micaEnabled);
  const reducedMotion = useThemeStore((s) => s.reducedMotion);
  const syncSystemTheme = useThemeStore((s) => s.syncSystemTheme);
  const setSystemAccentHex = useThemeStore((s) => s.setSystemAccentHex);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", resolvedTheme);
    root.setAttribute("data-accent", accent);
    root.setAttribute("data-mica", String(micaEnabled));
    root.setAttribute("data-reduced-motion", String(reducedMotion));

    const dynamic =
      accent === "system" && systemAccentHex
        ? deriveAccentPalette(systemAccentHex, resolvedTheme)
        : null;

    if (dynamic) {
      root.style.setProperty("--color-accent", dynamic.accent);
      root.style.setProperty("--color-accent-hover", dynamic.hover);
      root.style.setProperty("--color-accent-pressed", dynamic.pressed);
      root.style.setProperty("--color-accent-fg", dynamic.fg);
      root.style.setProperty("--color-accent-subtle", dynamic.subtle);
    } else {
      for (const prop of ACCENT_CSS_PROPS) {
        root.style.removeProperty(prop);
      }
    }

    void syncWindowTheme(resolvedTheme);
    void setWindowMica(micaEnabled, resolvedTheme === "dark");
  }, [resolvedTheme, accent, systemAccentHex, micaEnabled, reducedMotion]);

  useEffect(() => {
    let active = true;
    const refreshAccent = () => {
      void getWindowsAccentColor().then((hex) => {
        if (active && hex) {
          setSystemAccentHex(hex);
        }
      });
    };

    refreshAccent();

    let unlisten: (() => void) | null = null;
    void subscribeWindowsAccentChange((hex) => {
      if (active) setSystemAccentHex(hex);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    const onVisibilityOrFocus = () => refreshAccent();
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      active = false;
      unlisten?.();
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, [setSystemAccentHex]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => syncSystemTheme();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [syncSystemTheme]);
}

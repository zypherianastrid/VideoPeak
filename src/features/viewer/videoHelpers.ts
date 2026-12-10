import type { CSSProperties } from "react";
import type { SubtitleCue } from "../../lib/ipc/library";

export type SubtitleFontFamily = "sans" | "serif" | "mono" | "display";
export type SubtitleFontWeight = 400 | 500 | 700;
export type SubtitleEdgeStyle = "none" | "shadow" | "outline" | "raised";
export type SubtitleVerticalPosition = "bottom" | "middle" | "top";
export type SubtitleTextAlign = "left" | "center" | "right";

export interface SubtitleStyleConfig {
  readonly fontSize: number;
  readonly fontFamily: SubtitleFontFamily;
  readonly fontWeight: SubtitleFontWeight;
  readonly lineHeight: number;
  readonly textColor: string;
  readonly textOpacity: number;
  readonly bgColor: string;
  readonly bgOpacity: number;
  readonly borderRadius: number;
  readonly edgeStyle: SubtitleEdgeStyle;
  readonly position: SubtitleVerticalPosition;
  readonly verticalOffsetPct: number;
  readonly textAlign: SubtitleTextAlign;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleConfig = {
  fontSize: 18,
  fontFamily: "sans",
  fontWeight: 500,
  lineHeight: 1.45,
  textColor: "#ffffff",
  textOpacity: 100,
  bgColor: "#0a0c10",
  bgOpacity: 82,
  borderRadius: 8,
  edgeStyle: "shadow",
  position: "bottom",
  verticalOffsetPct: 12,
  textAlign: "center",
};

export const SUBTITLE_STYLE_PRESETS: ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly patch: Partial<SubtitleStyleConfig>;
}> = [
  {
    id: "cinema",
    label: "Bioskop",
    patch: DEFAULT_SUBTITLE_STYLE,
  },
  {
    id: "clean",
    label: "Minimalis",
    patch: {
      fontSize: 19,
      fontFamily: "sans",
      fontWeight: 500,
      textColor: "#ffffff",
      textOpacity: 100,
      bgOpacity: 0,
      edgeStyle: "outline",
    },
  },
  {
    id: "high-contrast",
    label: "Kontras Tinggi",
    patch: {
      fontSize: 21,
      fontFamily: "sans",
      fontWeight: 700,
      textColor: "#fde047",
      textOpacity: 100,
      bgColor: "#0a0c10",
      bgOpacity: 94,
      borderRadius: 6,
      edgeStyle: "shadow",
    },
  },
];

export const SUBTITLE_TEXT_COLORS: ReadonlyArray<{ readonly hex: string; readonly label: string }> = [
  { hex: "#ffffff", label: "Putih" },
  { hex: "#fde047", label: "Kuning" },
  { hex: "#67e8f9", label: "Sian" },
  { hex: "#86efac", label: "Hijau" },
  { hex: "#fef3c7", label: "Krem" },
];

export const SUBTITLE_BG_COLORS: ReadonlyArray<{ readonly hex: string; readonly label: string }> = [
  { hex: "#0a0c10", label: "Hitam" },
  { hex: "#1e2430", label: "Arang" },
  { hex: "#0f172a", label: "Biru Malam" },
  { hex: "#1c1917", label: "Hangat" },
];

const FONT_STACKS: Record<SubtitleFontFamily, string> = {
  sans: '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Cascadia Mono", Consolas, monospace',
  display: '"Trebuchet MS", "Segoe UI", sans-serif',
};

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function sanitizeSubtitleStyle(raw: Partial<SubtitleStyleConfig> | null | undefined): SubtitleStyleConfig {
  const s = raw ?? {};
  const fontFamily: SubtitleFontFamily =
    s.fontFamily === "serif" || s.fontFamily === "mono" || s.fontFamily === "display"
      ? s.fontFamily
      : "sans";
  const fontWeight: SubtitleFontWeight =
    s.fontWeight === 400 || s.fontWeight === 700 ? s.fontWeight : 500;
  const edgeStyle: SubtitleEdgeStyle =
    s.edgeStyle === "none" || s.edgeStyle === "outline" || s.edgeStyle === "raised"
      ? s.edgeStyle
      : "shadow";
  const position: SubtitleVerticalPosition =
    s.position === "top" || s.position === "middle" ? s.position : "bottom";
  const textAlign: SubtitleTextAlign =
    s.textAlign === "left" || s.textAlign === "right" ? s.textAlign : "center";

  const isHex = (v: unknown): v is string =>
    typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

  return {
    fontSize: Math.round(clampNum(s.fontSize, 12, 44, DEFAULT_SUBTITLE_STYLE.fontSize)),
    fontFamily,
    fontWeight,
    lineHeight: Number(clampNum(s.lineHeight, 1.15, 1.9, DEFAULT_SUBTITLE_STYLE.lineHeight).toFixed(2)),
    textColor: isHex(s.textColor) ? s.textColor : DEFAULT_SUBTITLE_STYLE.textColor,
    textOpacity: Math.round(clampNum(s.textOpacity, 40, 100, DEFAULT_SUBTITLE_STYLE.textOpacity)),
    bgColor: isHex(s.bgColor) ? s.bgColor : DEFAULT_SUBTITLE_STYLE.bgColor,
    bgOpacity: Math.round(clampNum(s.bgOpacity, 0, 100, DEFAULT_SUBTITLE_STYLE.bgOpacity)),
    borderRadius: Math.round(clampNum(s.borderRadius, 0, 16, DEFAULT_SUBTITLE_STYLE.borderRadius)),
    edgeStyle,
    position,
    verticalOffsetPct: Math.round(
      clampNum(s.verticalOffsetPct, 2, 40, DEFAULT_SUBTITLE_STYLE.verticalOffsetPct),
    ),
    textAlign,
  };
}

export function hexToRgba(hex: string, alpha01: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#0a0c10";
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const a = Math.max(0, Math.min(1, alpha01));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
}

function resolveTextShadow(edge: SubtitleEdgeStyle): string {
  switch (edge) {
    case "none":
      return "none";
    case "outline":
      return [
        "-1.5px -1.5px 0 rgba(0, 0, 0, 0.96)",
        "0 -1.5px 0 rgba(0, 0, 0, 0.96)",
        "1.5px -1.5px 0 rgba(0, 0, 0, 0.96)",
        "-1.5px 0 0 rgba(0, 0, 0, 0.96)",
        "1.5px 0 0 rgba(0, 0, 0, 0.96)",
        "-1.5px 1.5px 0 rgba(0, 0, 0, 0.96)",
        "0 1.5px 0 rgba(0, 0, 0, 0.96)",
        "1.5px 1.5px 0 rgba(0, 0, 0, 0.96)",
        "0 2px 6px rgba(0, 0, 0, 0.85)",
      ].join(", ");
    case "raised":
      return "0 -1px 0 rgba(255, 255, 255, 0.28), 0 2px 4px rgba(0, 0, 0, 0.95)";
    case "shadow":
    default:
      return "0 2px 6px rgba(0, 0, 0, 0.92)";
  }
}

export function buildSubtitleOverlayStyle(
  cfg: SubtitleStyleConfig,
  opts: { readonly uiVisible?: boolean; readonly compact?: boolean } = {},
): CSSProperties {
  const compact = opts.compact ?? false;
  const scaledFont = compact ? Math.max(11, Math.round(cfg.fontSize * 0.72)) : cfg.fontSize;
  const uiReservePx = opts.uiVisible && cfg.position === "bottom" ? (compact ? 48 : 96) : 0;

  let top: string | undefined;
  let bottom: string | undefined;
  let transform = "translateX(-50%)";

  if (cfg.position === "top") {
    top = `${cfg.verticalOffsetPct}%`;
  } else if (cfg.position === "middle") {
    top = "50%";
    transform = "translate(-50%, -50%)";
  } else {
    bottom = uiReservePx > 0
      ? `calc(${cfg.verticalOffsetPct}% + ${uiReservePx}px)`
      : `${cfg.verticalOffsetPct}%`;
  }

  return {
    top,
    bottom,
    transform,
    fontFamily: FONT_STACKS[cfg.fontFamily],
    fontSize: `${scaledFont}px`,
    fontWeight: cfg.fontWeight,
    lineHeight: cfg.lineHeight,
    color: hexToRgba(cfg.textColor, cfg.textOpacity / 100),
    backgroundColor: cfg.bgOpacity > 0 ? hexToRgba(cfg.bgColor, cfg.bgOpacity / 100) : "transparent",
    borderRadius: `${cfg.borderRadius}px`,
    textShadow: resolveTextShadow(cfg.edgeStyle),
    textAlign: cfg.textAlign,
  };
}

/** Formats seconds cleanly as MM:SS or H:MM:SS (with optional .t tenths during scrubbing). */
export function formatTimecode(sec: number, includeTenths = false): string {
  if (!Number.isFinite(sec) || sec < 0) return includeTenths ? "00:00.0" : "00:00";
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const base =
    hours > 0
      ? `${hours}:${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}`
      : `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}`;
  if (!includeTenths) return base;
  const tenths = Math.floor((rem - whole) * 10);
  return `${base}.${tenths}`;
}

/** Finds all overlapping subtitle lines at `timeSec` via binary search over sorted cues. */
export function findActiveCueText(cues: readonly SubtitleCue[], timeSec: number): string | null {
  if (cues.length === 0) return null;
  let lo = 0;
  let hi = cues.length - 1;
  let upperIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (cue && cue.startSec <= timeSec) {
      upperIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (upperIdx < 0) return null;
  const lines: string[] = [];
  for (let i = upperIdx; i >= 0 && i >= upperIdx - 6; i--) {
    const c = cues[i];
    if (c && timeSec >= c.startSec && timeSec <= c.endSec) {
      lines.unshift(c.text);
    }
  }
  return lines.length > 0 ? lines.join("\n") : null;
}

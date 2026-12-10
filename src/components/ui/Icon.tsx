import type { ReactNode } from "react";
import { cx } from "./utils/keyboard";

export type IconName =
  | "grid"
  | "folder"
  | "album"
  | "heart"
  | "heart-filled"
  | "settings"
  | "search"
  | "chevron-down"
  | "chevron-up"
  | "chevron-left"
  | "chevron-right"
  | "plus"
  | "minus"
  | "close"
  | "check"
  | "rotate-cw"
  | "rotate-ccw"
  | "play"
  | "pause"
  | "maximize"
  | "minimize"
  | "info"
  | "trash"
  | "sliders"
  | "star"
  | "star-filled"
  | "sun"
  | "moon"
  | "copy"
  | "eye"
  | "eye-off"
  | "undo"
  | "redo"
  | "compare"
  | "crop"
  | "filter"
  | "pen"
  | "wand"
  | "resize"
  | "fullscreen"
  | "upload"
  | "download"
  | "more-horizontal"
  | "alert-circle"
  | "check-circle"
  | "sparkles"
  | "layers"
  | "palette"
  | "video"
  | "volume"
  | "volume-off"
  | "repeat"
  | "camera"
  | "skip-back"
  | "skip-forward"
  | "chevrons-left"
  | "chevrons-right"
  | "pip"
  | "subtitles"
  | "bookmark"
  | "bookmark-filled"
  | "chapters"
  | "aspect"
  | "equalizer"
  | "speed"
  | "shuffle"
  | "headphones"
  | "lock"
  | "unlock"
  | "clock";

const ICON_PATHS: Record<IconName, ReactNode> = {
  grid: (
    <>
      <rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1.2" />
      <rect x="10" y="2.5" width="5.5" height="5.5" rx="1.2" />
      <rect x="2.5" y="10" width="5.5" height="5.5" rx="1.2" />
      <rect x="10" y="10" width="5.5" height="5.5" rx="1.2" />
    </>
  ),
  folder: <path d="M2 5h5l1.5 2H16v7H2z" />,
  album: <path d="M3 6h12v9H3zM5 3h8" />,
  heart: <path d="M9 15s-6-3.5-6-8a3.2 3.2 0 016-1.5A3.2 3.2 0 0115 7c0 4.5-6 8-6 8z" />,
  "heart-filled": (
    <path
      d="M9 15s-6-3.5-6-8a3.2 3.2 0 016-1.5A3.2 3.2 0 0115 7c0 4.5-6 8-6 8z"
      fill="currentColor"
    />
  ),
  settings: (
    <>
      <circle cx="9" cy="9" r="2.2" />
      <path d="M13.9 10.7a1 1 0 00.2 1.1l.04.04a1.25 1.25 0 11-1.76 1.76l-.04-.04a1 1 0 00-1.1-.2 1 1 0 00-.62.94v.1a1.25 1.25 0 01-2.5 0v-.05a1 1 0 00-.68-.94 1 1 0 00-1.1.2l-.04.04a1.25 1.25 0 11-1.76-1.76l.04-.04a1 1 0 00.2-1.1 1 1 0 00-.94-.62H3.6a1.25 1.25 0 010-2.5h.05a1 1 0 00.94-.68 1 1 0 00-.2-1.1l-.04-.04a1.25 1.25 0 111.76-1.76l.04.04a1 1 0 001.1.2h.05a1 1 0 00.62-.94V3.6a1.25 1.25 0 012.5 0v.05a1 1 0 00.62.94 1 1 0 001.1-.2l.04-.04a1.25 1.25 0 111.76 1.76l-.04.04a1 1 0 00-.2 1.1v.05a1 1 0 00.94.62h.1a1.25 1.25 0 010 2.5h-.05a1 1 0 00-.94.62z" />
    </>
  ),
  search: <path d="M8 3a5 5 0 100 10 5 5 0 000-10zM12 12l4 4" />,
  "chevron-down": <path d="M5 7l4 4 4-4" />,
  "chevron-up": <path d="M5 11l4-4 4 4" />,
  "chevron-left": <path d="M11 4L6 9l5 5" />,
  "chevron-right": <path d="M7 4l5 5-5 5" />,
  plus: <path d="M9 3v12M3 9h12" />,
  minus: <path d="M4 9h10" />,
  close: <path d="M4 4l10 10M14 4L4 14" />,
  check: <path d="M4 9.5l3.5 3.5L14 5.5" />,
  "rotate-cw": <path d="M14 9a5 5 0 11-1.5-3.5M14 3v3h-3" />,
  "rotate-ccw": <path d="M4 9a5 5 0 101.5-3.5M4 3v3h3" />,
  play: <path d="M6 4l8 5-8 5z" />,
  pause: <path d="M6 4v10M12 4v10" />,
  maximize: <rect x="4" y="4" width="10" height="10" rx="1.5" />,
  minimize: <path d="M4 9h10" />,
  info: <path d="M9 3a6 6 0 100 12A6 6 0 009 3zM9 8v4M9 6h.01" />,
  trash: <path d="M4 5h10M7 5V3h4v2M5 5l1 10h6l1-10" />,
  sliders: <path d="M3 6h7M13 6h2M3 12h2M8 12h7" />,
  star: <path d="M9 2l2.2 4.6 5 .7-3.6 3.5.9 5L9 13.2 4.5 15.8l.9-5L1.8 7.3l5-.7z" />,
  "star-filled": (
    <path
      d="M9 2l2.2 4.6 5 .7-3.6 3.5.9 5L9 13.2 4.5 15.8l.9-5L1.8 7.3l5-.7z"
      fill="currentColor"
    />
  ),
  sun: <path d="M9 6a3 3 0 100 6 3 3 0 000-6zM9 1v2M9 15v2M1 9h2M15 9h2" />,
  moon: <path d="M14 10.5A5.5 5.5 0 017.5 4a5.5 5.5 0 106.5 6.5z" />,
  copy: (
    <>
      <rect x="6" y="6" width="8" height="9" rx="1.5" />
      <path d="M4 11V4.5A1.5 1.5 0 015.5 3H11" />
    </>
  ),
  eye: (
    <>
      <path d="M2 9s2.8-4.5 7-4.5S16 9 16 9s-2.8 4.5-7 4.5S2 9 2 9z" />
      <circle cx="9" cy="9" r="2" />
    </>
  ),
  "eye-off": (
    <path d="M3 3l12 12M6.5 5.3A6.8 6.8 0 019 4.5c4.2 0 7 4.5 7 4.5a11 11 0 01-2.1 2.6M4.2 6.8A11 11 0 002 9s2.8 4.5 7 4.5c1 0 2-.3 2.8-.7" />
  ),
  undo: <path d="M6 5L3 8l3 3M3 8h7a4 4 0 010 8H8" />,
  redo: <path d="M12 5l3 3-3 3M15 8H8a4 4 0 000 8h2" />,
  compare: <path d="M7 5L3 9l4 4M11 5l4 4-4 4" />,
  crop: <path d="M5 2v11h11M2 5h11v11" />,
  filter: (
    <>
      <circle cx="7" cy="10" r="4" />
      <circle cx="11.5" cy="7.5" r="4" />
    </>
  ),
  pen: <path d="M12.5 3.5l2 2L6 14H4v-2l8.5-8.5z" />,
  wand: <path d="M3 15l9-9M10 4l4 4M13 2v2M16 5h-2" />,
  resize: <path d="M11 3h4v4M7 15H3v-4M15 3l-5 5M3 15l5-5" />,
  fullscreen: <path d="M3 7V3h4M11 3h4v4M15 11v4h-4M7 15H3v-4" />,
  upload: <path d="M9 12V4M5.5 7.5L9 4l3.5 3.5M3 14h12" />,
  download: <path d="M9 4v8M5.5 8.5L9 12l3.5-3.5M3 14h12" />,
  "more-horizontal": (
    <>
      <circle cx="4.5" cy="9" r="1" fill="currentColor" />
      <circle cx="9" cy="9" r="1" fill="currentColor" />
      <circle cx="13.5" cy="9" r="1" fill="currentColor" />
    </>
  ),
  "alert-circle": <path d="M9 3a6 6 0 100 12A6 6 0 009 3zM9 6.5v3.5M9 12h.01" />,
  "check-circle": <path d="M9 3a6 6 0 100 12A6 6 0 009 3zM6.5 9.2l1.8 1.8 3.5-3.8" />,
  sparkles: (
    <path d="M9 2l1.2 3.8L14 7l-3.8 1.2L9 12 7.8 8.2 4 7l3.8-1.2zM14 12l.7 1.8L16.5 14.5l-1.8.7L14 17l-.7-1.8-1.8-.7 1.8-.7z" />
  ),
  layers: <path d="M9 3l6 3.2-6 3.3-6-3.3L9 3zM3 9.5l6 3.2 6-3.2M3 12.5l6 3.2 6-3.2" />,
  palette: (
    <>
      <path d="M9 2.5a6.5 6.5 0 00-6.5 6.5c0 3.2 2.4 5.5 5.4 5.5h1c1 0 1.6-.9 1.2-1.8a1.3 1.3 0 011.2-1.9h1.2a2.5 2.5 0 002.5-2.5A5.8 5.8 0 009 2.5z" />
      <circle cx="6.2" cy="7.2" r="0.8" fill="currentColor" />
      <circle cx="9" cy="5.7" r="0.8" fill="currentColor" />
      <circle cx="11.8" cy="7.2" r="0.8" fill="currentColor" />
      <circle cx="5.9" cy="10.2" r="0.8" fill="currentColor" />
    </>
  ),
  video: (
    <>
      <rect x="2" y="4.5" width="9.5" height="9" rx="1.8" />
      <path d="M11.5 7.5L16 5v8l-4.5-2.5z" />
    </>
  ),
  volume: (
    <>
      <path d="M3 7h3l4-3.5v11L6 11H3z" />
      <path d="M12.5 6.5a4 4 0 010 5M14.5 4.5a6.5 6.5 0 010 9" />
    </>
  ),
  "volume-off": (
    <>
      <path d="M3 7h3l4-3.5v11L6 11H3z" />
      <path d="M12.5 6.5l3.5 5M16 6.5l-3.5 5" />
    </>
  ),
  repeat: (
    <>
      <path d="M13.5 4.5H5.5a3 3 0 00-3 3v1.5M4.5 13.5h8a3 3 0 003-3V9" />
      <path d="M11.5 2.5l2 2-2 2M6.5 11.5l-2 2 2 2" />
    </>
  ),
  camera: (
    <>
      <path d="M2.5 6h3l1.2-2h4.6l1.2 2h3v8.5h-13z" />
      <circle cx="9" cy="10" r="2.5" />
    </>
  ),
  "skip-back": (
    <>
      <path d="M4 4.5v9M14 4.5L7.5 9 14 13.5z" />
    </>
  ),
  "skip-forward": (
    <>
      <path d="M14 4.5v9M4 4.5L10.5 9 4 13.5z" />
    </>
  ),
  "chevrons-left": (
    <>
      <path d="M9.5 4.5L5 9l4.5 4.5M14 4.5L9.5 9 14 13.5" />
    </>
  ),
  "chevrons-right": (
    <>
      <path d="M4 4.5L8.5 9 4 13.5M8.5 4.5L13 9l-4.5 4.5" />
    </>
  ),
  pip: (
    <>
      <rect x="2" y="3" width="14" height="12" rx="2" />
      <rect x="9" y="8" width="5.5" height="4.5" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  subtitles: (
    <>
      <rect x="2" y="3.5" width="14" height="11" rx="2" />
      <path d="M5 10.5h3M9.5 10.5h3.5M5 12.5h5" />
    </>
  ),
  bookmark: <path d="M5 3h8v12l-4-3-4 3V3z" />,
  "bookmark-filled": (
    <path d="M5 3h8v12l-4-3-4 3V3z" fill="currentColor" stroke="none" />
  ),
  chapters: (
    <>
      <circle cx="3.5" cy="5" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="9" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="13" r="0.9" fill="currentColor" stroke="none" />
      <path d="M6.5 5H15M6.5 9H15M6.5 13H12.5" />
    </>
  ),
  aspect: (
    <>
      <rect x="2" y="4" width="14" height="10" rx="1.8" />
      <path d="M4.5 7.5V6h2M13.5 10.5V12h-2" />
    </>
  ),
  equalizer: (
    <>
      <path d="M4.5 15V9.5M4.5 6.5V3M9 15V6M9 3.5V3M13.5 15v-4M13.5 8V3" />
      <circle cx="4.5" cy="8" r="1.4" />
      <circle cx="9" cy="5" r="1.4" />
      <circle cx="13.5" cy="9.5" r="1.4" />
    </>
  ),
  speed: (
    <>
      <path d="M3.5 12.5a6.2 6.2 0 1111 0" />
      <path d="M9 10.5l3.2-3.2" />
      <circle cx="9" cy="10.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  shuffle: (
    <>
      <path d="M2.5 5.5h3l7 7h3M13.5 10.5l2 2-2 2" />
      <path d="M2.5 12.5h3l2-2M10.5 7.5l2-2h3M13.5 3.5l2 2-2 2" />
    </>
  ),
  headphones: (
    <>
      <path d="M3.5 10v-1a5.5 5.5 0 0111 0v1" />
      <rect x="2.5" y="9.5" width="2.5" height="4.5" rx="1" />
      <rect x="13" y="9.5" width="2.5" height="4.5" rx="1" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="8" width="10" height="7" rx="1.6" />
      <path d="M6.5 8V5.8a2.5 2.5 0 015 0V8" />
    </>
  ),
  unlock: (
    <>
      <rect x="4" y="8" width="10" height="7" rx="1.6" />
      <path d="M6.5 8V5.8a2.5 2.5 0 014.7-1.1" />
    </>
  ),
  clock: (
    <>
      <circle cx="9" cy="9" r="6" />
      <path d="M9 5.5V9l2.4 1.6" />
    </>
  ),
};

export interface IconProps {
  name: IconName;
  size?: number;
  className?: string | undefined;
}

export function Icon({ name, size = 18, className }: IconProps) {
  return (
    <svg
      className={cx("pp-icon", className)}
      viewBox="0 0 18 18"
      width={size}
      height={size}
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

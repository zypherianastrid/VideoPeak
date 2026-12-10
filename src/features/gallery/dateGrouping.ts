import type { PhotoItem } from "../../lib/ipc/library";

export interface DateGroup {
  readonly key: string;
  readonly label: string;
  readonly year: number;
  readonly monthIndex: number;
  readonly photos: readonly PhotoItem[];
}

export type VirtualRow =
  | {
      readonly kind: "header";
      readonly key: string;
      readonly groupKey: string;
      readonly label: string;
      readonly count: number;
      readonly top: number;
      readonly height: number;
    }
  | {
      readonly kind: "thumbs";
      readonly key: string;
      readonly groupKey: string;
      readonly items: readonly PhotoItem[];
      readonly top: number;
      readonly height: number;
    };

export interface ScrubberStop {
  readonly id: string;
  readonly label: string;
  readonly groupKey: string;
  readonly targetTop: number;
}

const DATE_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

function capitalizeFirst(s: string): string {
  return s.length > 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

const DAY_LABEL_CACHE = new Map<string, string>();

const MONTH_LABEL_CACHE = new Map<string, string>();
const MONTH_FULL_FORMATTER = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
});

export type GroupingPreference = "auto" | "day" | "month" | "year" | "flat";

export function resolveGroupingGranularity(
  photos: readonly PhotoItem[],
  mode: GroupingPreference,
): Exclude<GroupingPreference, "auto"> {
  if (mode !== "auto") return mode;
  if (photos.length === 0) return "day";
  const days = new Set<string>();
  const months = new Set<string>();
  for (const photo of photos) {
    const dt = new Date(photo.takenAt);
    const y = dt.getFullYear();
    const m = dt.getMonth();
    const d = dt.getDate();
    months.add(`${y}-${m}`);
    days.add(`${y}-${m}-${d}`);
    if (months.size > 24 && days.size > 30) {
      return "year";
    }
  }
  const avgPerDay = photos.length / Math.max(1, days.size);
  if (days.size <= 30 || avgPerDay >= 4 || days.size <= 12) return "day";
  if (months.size <= 24) return "month";
  return "year";
}

export function groupPhotosByDate(
  photos: readonly PhotoItem[],
  mode: GroupingPreference = "auto",
): readonly DateGroup[] {
  if (photos.length === 0) return [];
  const granularity = resolveGroupingGranularity(photos, mode);
  if (granularity === "flat") {
    const firstDt = new Date(photos[0]?.takenAt ?? Date.now());
    return [
      {
        key: "all",
        label: "Semua Media",
        year: firstDt.getFullYear(),
        monthIndex: firstDt.getMonth(),
        photos: [...photos],
      },
    ];
  }

  const map = new Map<string, DateGroup>();

  for (const photo of photos) {
    const dt = new Date(photo.takenAt);
    const y = dt.getFullYear();
    const m = dt.getMonth();
    const d = dt.getDate();
    const key =
      granularity === "year"
        ? `${y}`
        : granularity === "month"
          ? `${y}-${m < 9 ? "0" : ""}${m + 1}`
          : `${y}-${m < 9 ? "0" : ""}${m + 1}-${d < 10 ? "0" : ""}${d}`;

    const existing = map.get(key);
    if (existing) {
      (existing.photos as PhotoItem[]).push(photo);
    } else {
      let label: string | undefined;
      if (granularity === "year") {
        label = String(y);
      } else if (granularity === "month") {
        label = MONTH_LABEL_CACHE.get(key);
        if (!label) {
          label = capitalizeFirst(MONTH_FULL_FORMATTER.format(dt));
          if (MONTH_LABEL_CACHE.size < 400) MONTH_LABEL_CACHE.set(key, label);
        }
      } else {
        label = DAY_LABEL_CACHE.get(key);
        if (!label) {
          label = capitalizeFirst(DATE_FORMATTER.format(dt));
          if (DAY_LABEL_CACHE.size < 2000) DAY_LABEL_CACHE.set(key, label);
        }
      }
      map.set(key, {
        key,
        label,
        year: y,
        monthIndex: m,
        photos: [photo],
      });
    }
  }

  return Array.from(map.values());
}

export interface VirtualLayout {
  readonly rows: readonly VirtualRow[];
  readonly totalHeight: number;
  readonly scrubberStops: readonly ScrubberStop[];
  readonly columns: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
}

export function buildVirtualLayout(
  groups: readonly DateGroup[],
  containerWidth: number,
  targetThumbSize: number,
  gap: number,
  aspectRatio: "original" | "square",
): VirtualLayout {
  const safeWidth = Math.max(240, containerWidth);
  const columns = Math.max(2, Math.floor((safeWidth + gap) / (targetThumbSize + gap)));
  const tileWidth = Math.floor((safeWidth - gap * (columns - 1)) / columns);
  const tileHeight = aspectRatio === "square" ? tileWidth : Math.round((tileWidth * 3) / 4);
  const headerHeight = 42;

  const rows: VirtualRow[] = [];
  const scrubberStops: ScrubberStop[] = [];
  let cursorTop = 0;
  let lastYear: number | null = null;
  let lastMonthKey = "";

  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx];
    if (!group) continue;
    if (gIdx > 0) cursorTop += 16;

    rows.push({
      kind: "header",
      key: `hdr-${group.key}`,
      groupKey: group.key,
      label: group.label,
      count: group.photos.length,
      top: cursorTop,
      height: headerHeight,
    });

    const monthKey = `${group.year}-${group.monthIndex}`;
    if (lastYear !== group.year) {
      scrubberStops.push({
        id: `y-${group.year}`,
        label: String(group.year),
        groupKey: group.key,
        targetTop: cursorTop,
      });
      lastYear = group.year;
      lastMonthKey = monthKey;
    } else if (lastMonthKey !== monthKey) {
      scrubberStops.push({
        id: `m-${monthKey}`,
        label: MONTH_SHORT[group.monthIndex] ?? "",
        groupKey: group.key,
        targetTop: cursorTop,
      });
      lastMonthKey = monthKey;
    }

    cursorTop += headerHeight;

    for (let i = 0; i < group.photos.length; i += columns) {
      const slice = group.photos.slice(i, i + columns);
      rows.push({
        kind: "thumbs",
        key: `row-${group.key}-${i}`,
        groupKey: group.key,
        items: slice,
        top: cursorTop,
        height: tileHeight + gap,
      });
      cursorTop += tileHeight + gap;
    }
  }

  return {
    rows,
    totalHeight: cursorTop + 24,
    scrubberStops,
    columns,
    tileWidth,
    tileHeight,
  };
}

/** O(log N) binary-search slice of rows overlapping vertical [minY, maxY]. */
export function findVisibleRowRange(
  rows: readonly VirtualRow[],
  minY: number,
  maxY: number,
): readonly VirtualRow[] {
  const n = rows.length;
  if (n === 0) return rows;

  let lo = 0;
  let hi = n - 1;
  let start = n;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid];
    if (row && row.top + row.height >= minY) {
      start = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (start >= n) return [];

  let end = start;
  while (end < n) {
    const row = rows[end];
    if (!row || row.top > maxY) break;
    end++;
  }
  return rows.slice(start, end);
}

/** O(log N) lookup of active date header at scrollTop without scanning all rows. */
export function findStickyHeaderForScroll(
  rows: readonly VirtualRow[],
  groups: readonly DateGroup[],
  scrollTop: number,
): { groupKey: string; label: string; count: number } | null {
  const n = rows.length;
  if (n === 0) return null;

  let lo = 0;
  let hi = n - 1;
  let idx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid];
    if (row && row.top <= scrollTop + 4) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  for (let i = idx; i >= 0; i--) {
    const r = rows[i];
    if (r?.kind === "header") {
      return { groupKey: r.groupKey, label: r.label, count: r.count };
    }
  }

  const first = groups[0];
  return first ? { groupKey: first.key, label: first.label, count: first.photos.length } : null;
}

/** O(log N + visible) hit-testing for marquee drag without pre-allocating 10k+ bounds objects. */
export function findTilesInBox(
  rows: readonly VirtualRow[],
  tileWidth: number,
  tileHeight: number,
  gap: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
): number[] {
  const visible = findVisibleRowRange(rows, top, bottom);
  const hits: number[] = [];
  const stepX = tileWidth + gap;
  for (const row of visible) {
    if (row.kind !== "thumbs") continue;
    if (row.top + tileHeight <= top || row.top >= bottom) continue;
    for (let colIdx = 0; colIdx < row.items.length; colIdx++) {
      const x = colIdx * stepX;
      if (x < right && x + tileWidth > left) {
        const p = row.items[colIdx];
        if (p) hits.push(p.id);
      }
    }
  }
  return hits;
}

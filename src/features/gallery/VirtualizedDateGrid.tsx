import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { Button, ContextMenu, Icon, type MenuItemDef } from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import type { PhotoItem } from "../../lib/ipc/library";
import { resolvePhotoThumbSrc } from "../../lib/ipc/libraryAdapter";
import { isVideoItem } from "../../lib/ipc/mediaTypes";
import type { DateGroupingMode, GridAspectRatio, GridDensity } from "../../stores/libraryStore";
import {
  buildVirtualLayout,
  findStickyHeaderForScroll,
  findTilesInBox,
  findVisibleRowRange,
  groupPhotosByDate,
  type ScrubberStop,
} from "./dateGrouping";
import styles from "./VirtualizedDateGrid.module.css";

interface VirtualizedDateGridProps {
  photos: readonly PhotoItem[];
  loading?: boolean;
  totalCount?: number;
  selectedIds: readonly number[];
  thumbSize: number;
  density: GridDensity;
  aspectRatio: GridAspectRatio;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  onSelectSingle: (photoId: number) => void;
  onSelectToggle: (photoId: number) => void;
  onSelectRange: (photoId: number) => void;
  onSetSelectedIds: (ids: readonly number[]) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onToggleFavorite: (photoId: number, next: boolean) => void;
  onOpenPhoto?: (photo: PhotoItem) => void;
  onRequestDeleteSelected: () => void;
  onOpenInExplorer: (photoId: number) => void;
  onScrubberSync?: (stops: readonly ScrubberStop[], activeGroupKey: string) => void;
  onLoadMore?: () => void;
  groupingMode?: DateGroupingMode;
  scrollContextKey?: string;
  initialScrollTop?: number;
  onScrollOffsetChange?: (top: number) => void;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  onAddFolder?: () => void;
  onScanPc?: () => void;
}

interface MarqueeBox {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

function formatVideoDurationBadge(durationMs: number | null | undefined, ext: string): string {
  if (!durationMs || !Number.isFinite(durationMs) || durationMs <= 0) {
    return ext.toUpperCase();
  }
  const totalSec = Math.max(1, Math.round(durationMs / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

function formatGroupCount(items: readonly PhotoItem[]): string {
  let hasVideo = false;
  let hasPhoto = false;
  for (const item of items) {
    if (isVideoItem(item)) hasVideo = true;
    else hasPhoto = true;
    if (hasVideo && hasPhoto) return `${items.length} item`;
  }
  return hasVideo ? `${items.length} video` : `${items.length} foto`;
}

interface GridTileProps {
  photo: PhotoItem;
  width: number;
  height: number;
  selected: boolean;
  pressing: boolean;
  thumbFallback: boolean;
  hasSelectionMode: boolean;
  onThumbError: (photoId: number) => void;
  onPointerDown: (e: PointerEvent<HTMLDivElement>, photo: PhotoItem) => void;
  onPointerMove: (e: PointerEvent<HTMLDivElement>) => void;
  onCancelLongPress: () => void;
  onClick: (e: MouseEvent<HTMLDivElement>, photo: PhotoItem) => void;
  onOpenPhoto?: (photo: PhotoItem) => void;
  onContextPhoto: (photo: PhotoItem) => void;
  onSelectToggle: (photoId: number) => void;
  onToggleFavorite: (photoId: number, next: boolean) => void;
}

const GridTile = memo(function GridTile({
  photo,
  width,
  height,
  selected,
  pressing,
  thumbFallback,
  hasSelectionMode,
  onThumbError,
  onPointerDown,
  onPointerMove,
  onCancelLongPress,
  onClick,
  onOpenPhoto,
  onContextPhoto,
  onSelectToggle,
  onToggleFavorite,
}: GridTileProps) {
  const video = isVideoItem(photo);
  return (
    <div
      role="listitem"
      className={styles.tileWrap}
      data-grid-tile-memo="true"
      style={{ width, height }}
    >
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        aria-selected={selected}
        aria-label={photo.fileName}
        data-photo-tile="true"
        data-testid={`photo-tile-${photo.id}`}
        className={cx(
          styles.tile,
          selected && styles.tileSelected,
          pressing && styles.tilePressing,
        )}
        onPointerDown={(e) => onPointerDown(e, photo)}
        onPointerMove={onPointerMove}
        onPointerUp={onCancelLongPress}
        onPointerCancel={onCancelLongPress}
        onPointerLeave={onCancelLongPress}
        onClick={(e) => onClick(e, photo)}
        onDoubleClick={() => {
          if (!hasSelectionMode) onOpenPhoto?.(photo);
        }}
        onContextMenu={() => onContextPhoto(photo)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onOpenPhoto?.(photo);
          } else if (e.key === " ") {
            e.preventDefault();
            onSelectToggle(photo.id);
          }
        }}
      >
        {video && thumbFallback ? (
          <div
            className={styles.videoPlaceholder}
            data-testid={`video-thumb-placeholder-${photo.id}`}
          >
            <Icon name="video" size={26} />
            <span className={styles.videoPlaceholderHint}>Pratinjau tidak tersedia</span>
          </div>
        ) : (
          <img
            src={resolvePhotoThumbSrc(photo)}
            alt={photo.fileName}
            loading="lazy"
            decoding="async"
            draggable={false}
            className={styles.tileImg}
            onError={() => {
              if (video) onThumbError(photo.id);
            }}
          />
        )}
        {video ? (
          <div className={styles.videoBadge} data-testid={`video-badge-${photo.id}`}>
            <Icon name="video" size={12} />
            <span>{formatVideoDurationBadge(photo.durationMs, photo.extension)}</span>
          </div>
        ) : null}
        <div
          className={cx(
            styles.tileLabel,
            video && thumbFallback && styles.tileLabelVisible,
          )}
        >
          {photo.fileName}
        </div>
      </div>

      <div
        role="button"
        tabIndex={-1}
        aria-label="Pilih foto"
        data-tile-control="true"
        className={cx(
          styles.checkBadge,
          selected ? styles.checkBadgeVisible : styles.checkBadgeHover,
        )}
        onClick={(e) => {
          e.stopPropagation();
          onSelectToggle(photo.id);
        }}
        onKeyDown={onActivateKey(() => onSelectToggle(photo.id))}
      >
        {selected ? <Icon name="check" size={12} /> : null}
      </div>

      <div
        role="button"
        tabIndex={-1}
        aria-label={photo.isFavorite ? "Hapus favorit" : "Favoritkan"}
        data-tile-control="true"
        className={cx(styles.favPill, photo.isFavorite && styles.favPillActive)}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(photo.id, !photo.isFavorite);
        }}
        onKeyDown={onActivateKey(() => onToggleFavorite(photo.id, !photo.isFavorite))}
      >
        <Icon name={photo.isFavorite ? "heart-filled" : "heart"} size={14} />
      </div>
    </div>
  );
});

export const VirtualizedDateGrid = memo(function VirtualizedDateGrid({
  photos,
  loading = false,
  totalCount,
  selectedIds,
  thumbSize,
  density,
  aspectRatio,
  scrollContainerRef,
  onSelectSingle,
  onSelectToggle,
  onSelectRange,
  onSetSelectedIds,
  onSelectAll,
  onClearSelection,
  onToggleFavorite,
  onOpenPhoto,
  onRequestDeleteSelected,
  onOpenInExplorer,
  onScrubberSync,
  onLoadMore,
  groupingMode = "auto",
  scrollContextKey,
  initialScrollTop = 0,
  onScrollOffsetChange,
  hasActiveFilters = false,
  onResetFilters,
  onAddFolder,
  onScanPc,
}: VirtualizedDateGridProps) {
  const [viewportWidth, setViewportWidth] = useState(960);
  const [viewportHeight, setViewportHeight] = useState(640);
  const [scrollTop, setScrollTop] = useState(0);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [videoThumbFallbackIds, setVideoThumbFallbackIds] = useState<Record<number, true>>({});
  const [ctxPhoto, setCtxPhoto] = useState<PhotoItem | null>(null);
  const [pressingPhotoId, setPressingPhotoId] = useState<number | null>(null);
  const rafScrollRef = useRef<number | null>(null);
  const pendingScrollTopRef = useRef(0);
  const longPressTimerRef = useRef<number | null>(null);
  const restoredContextRef = useRef<string | null>(null);
  const onScrollOffsetChangeRef = useRef(onScrollOffsetChange);
  onScrollOffsetChangeRef.current = onScrollOffsetChange;
  const longPressOriginRef = useRef<{ photoId: number; x: number; y: number } | null>(null);
  const suppressClickPhotoIdRef = useRef<number | null>(null);
  const lastSyncedScrubberRef = useRef<{
    stops: readonly ScrubberStop[];
    groupKey: string;
  } | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const gap = density === "compact" ? 2 : 6;

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
    setPressingPhotoId(null);
  }, []);

  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const measure = () => {
      const nextW = el.clientWidth;
      const nextH = el.clientHeight;
      if (nextW > 0) setViewportWidth((prev) => (prev === nextW ? prev : nextW));
      if (nextH > 0) setViewportHeight((prev) => (prev === nextH ? prev : nextH));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollContainerRef]);

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) {
        window.cancelAnimationFrame(rafScrollRef.current);
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const groups = useMemo(() => groupPhotosByDate(photos, groupingMode), [photos, groupingMode]);
  const groupCountLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.key, formatGroupCount(g.photos));
    }
    return map;
  }, [groups]);
  const layout = useMemo(
    () => buildVirtualLayout(groups, viewportWidth - 4, thumbSize, gap, aspectRatio),
    [groups, viewportWidth, thumbSize, gap, aspectRatio],
  );

  // Track active sticky header & visible rows using O(log N) binary search
  const overscan = 280;
  const minY = Math.max(0, scrollTop - overscan);
  const maxY = scrollTop + viewportHeight + overscan;

  const visibleRows = useMemo(
    () => findVisibleRowRange(layout.rows, minY, maxY),
    [layout.rows, minY, maxY],
  );

  const stickyGroup = useMemo(
    () => findStickyHeaderForScroll(layout.rows, groups, scrollTop),
    [layout.rows, scrollTop, groups],
  );

  useLayoutEffect(() => {
    const key = scrollContextKey ?? "__default__";
    const el = scrollContainerRef.current;
    if (!el || restoredContextRef.current === key || photos.length === 0) return;
    restoredContextRef.current = key;
    if (initialScrollTop > 0) {
      el.scrollTop = initialScrollTop;
      pendingScrollTopRef.current = el.scrollTop;
      setScrollTop(el.scrollTop);
    }
  }, [scrollContextKey, initialScrollTop, photos.length, layout.totalHeight, scrollContainerRef]);

  useLayoutEffect(() => {
    if (!stickyGroup) return;
    const prev = lastSyncedScrubberRef.current;
    if (prev && prev.groupKey === stickyGroup.groupKey && prev.stops === layout.scrubberStops) {
      return;
    }
    lastSyncedScrubberRef.current = {
      stops: layout.scrubberStops,
      groupKey: stickyGroup.groupKey,
    };
    onScrubberSync?.(layout.scrubberStops, stickyGroup.groupKey);
  }, [layout.scrubberStops, stickyGroup, onScrubberSync]);

  const handleTilePointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>, photo: PhotoItem) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement;
      if (target.closest("[data-tile-control='true']")) return;

      cancelLongPress();
      longPressOriginRef.current = { photoId: photo.id, x: e.clientX, y: e.clientY };
      setPressingPhotoId(photo.id);
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        longPressOriginRef.current = null;
        setPressingPhotoId(null);
        suppressClickPhotoIdRef.current = photo.id;
        onSelectToggle(photo.id);
      }, 420);
    },
    [cancelLongPress, onSelectToggle],
  );

  const handleTilePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const origin = longPressOriginRef.current;
      if (!origin) return;
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 6) {
        cancelLongPress();
      }
    },
    [cancelLongPress],
  );

  const handleTileClick = useCallback(
    (e: MouseEvent<HTMLDivElement>, photo: PhotoItem) => {
      e.stopPropagation();
      if (suppressClickPhotoIdRef.current === photo.id) {
        suppressClickPhotoIdRef.current = null;
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        onSelectToggle(photo.id);
      } else if (e.shiftKey) {
        onSelectRange(photo.id);
      } else if (selectedIds.length > 0) {
        // Selection mode is already active (entered via long press): click toggles selection
        onSelectToggle(photo.id);
      } else {
        // Normal single click opens photo directly in Viewer
        onOpenPhoto?.(photo);
      }
    },
    [onOpenPhoto, onSelectRange, onSelectToggle, selectedIds.length],
  );

  const handleThumbError = useCallback((photoId: number) => {
    setVideoThumbFallbackIds((prev) => (prev[photoId] ? prev : { ...prev, [photoId]: true }));
  }, []);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      onSelectAll();
    } else if (e.key === "Escape") {
      onClearSelection();
    } else if (e.key === "Delete" && selectedIds.length > 0) {
      e.preventDefault();
      onRequestDeleteSelected();
    }
  };

  const handleBgPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        "[data-photo-tile='true'], [role='button'], [data-testid='collection-load-more-bar']",
      )
    ) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const x = e.clientX - rect.left + container.scrollLeft;
    const y = e.clientY - rect.top + container.scrollTop;
    e.currentTarget.setPointerCapture(e.pointerId);
    setMarquee({ startX: x, startY: y, curX: x, curY: y });
    if (!e.ctrlKey && !e.shiftKey) {
      onClearSelection();
    }
  };

  const handleBgPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!marquee) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const curX = e.clientX - rect.left + container.scrollLeft;
    const curY = e.clientY - rect.top + container.scrollTop;
    setMarquee((m) => (m ? { ...m, curX, curY } : null));

    const left = Math.min(marquee.startX, curX);
    const right = Math.max(marquee.startX, curX);
    const top = Math.min(marquee.startY, curY);
    const bottom = Math.max(marquee.startY, curY);

    if (right - left > 6 || bottom - top > 6) {
      const hits = findTilesInBox(
        layout.rows,
        layout.tileWidth,
        layout.tileHeight,
        gap,
        left,
        right,
        top,
        bottom,
      );
      onSetSelectedIds(hits);
    }
  };

  const handleBgPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!marquee) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setMarquee(null);
  };

  const ctxMenuItems: MenuItemDef[] = useMemo(() => {
    if (!ctxPhoto) return [];
    return [
      {
        id: "open",
        label: "Buka di Viewer",
        icon: "eye",
        onSelect: () => onOpenPhoto?.(ctxPhoto),
      },
      {
        id: "fav",
        label: ctxPhoto.isFavorite ? "Hapus dari Favorit" : "Tambahkan ke Favorit",
        icon: "heart",
        onSelect: () => onToggleFavorite(ctxPhoto.id, !ctxPhoto.isFavorite),
      },
      {
        id: "explorer",
        label: "Buka lokasi file",
        icon: "folder",
        onSelect: () => onOpenInExplorer(ctxPhoto.id),
      },
      { id: "sep", separator: true },
      {
        id: "delete",
        label: "Hapus ke Recycle Bin",
        icon: "trash",
        danger: true,
        onSelect: () => {
          if (!selectedSet.has(ctxPhoto.id)) {
            onSelectSingle(ctxPhoto.id);
          }
          onRequestDeleteSelected();
        },
      },
    ];
  }, [
    ctxPhoto,
    onOpenInExplorer,
    onOpenPhoto,
    onRequestDeleteSelected,
    onSelectSingle,
    onToggleFavorite,
    selectedSet,
  ]);

  if (photos.length === 0) {
    if (loading) {
      return <div ref={scrollContainerRef} className={styles.container} />;
    }
    return (
      <div
        ref={scrollContainerRef}
        className={styles.emptyState}
        data-testid="gallery-empty-state"
      >
        <Icon name="grid" size={32} />
        <div className={styles.groupTitle}>
          {hasActiveFilters ? "Tidak ada media yang cocok" : "Tidak ada media"}
        </div>
        <div className={styles.groupCount}>
          {hasActiveFilters
            ? "Tidak ditemukan foto atau video dengan filter saat ini."
            : "Tambahkan folder sumber atau pindai perangkat untuk mengindeks media."}
        </div>
        <div className={styles.emptyActions}>
          {hasActiveFilters && onResetFilters ? (
            <Button
              variant="primary"
              icon="rotate-ccw"
              testId="gallery-empty-reset-btn"
              onClick={onResetFilters}
            >
              Reset filter
            </Button>
          ) : (
            <>
              {onScanPc ? (
                <Button variant="secondary" icon="search" onClick={onScanPc}>
                  Pindai semua folder PC
                </Button>
              ) : null}
              {onAddFolder ? (
                <Button
                  variant="primary"
                  icon="plus"
                  testId="gallery-empty-add-folder-btn"
                  onClick={onAddFolder}
                >
                  Tambah folder
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>
    );
  }

  const marqueeRect = marquee
    ? {
        left: Math.min(marquee.startX, marquee.curX),
        top: Math.min(marquee.startY, marquee.curY),
        width: Math.abs(marquee.curX - marquee.startX),
        height: Math.abs(marquee.curY - marquee.startY),
      }
    : null;

  return (
    <ContextMenu items={ctxMenuItems} className={styles.contextWrap}>
      <div
        ref={scrollContainerRef}
        role="list"
        tabIndex={0}
        aria-label="Daftar foto"
        data-testid="virtual-photo-grid"
        className={styles.container}
        onScroll={(e) => {
          cancelLongPress();
          pendingScrollTopRef.current = e.currentTarget.scrollTop;
          if (rafScrollRef.current === null) {
            rafScrollRef.current = window.requestAnimationFrame(() => {
              rafScrollRef.current = null;
              setScrollTop(pendingScrollTopRef.current);
              onScrollOffsetChangeRef.current?.(pendingScrollTopRef.current);
            });
          }
        }}
        onKeyDown={handleKeyDown}
        onPointerDown={handleBgPointerDown}
        onPointerMove={handleBgPointerMove}
        onPointerUp={handleBgPointerUp}
      >
        {stickyGroup ? (
          <div role="none" className={styles.stickySlot}>
            <div className={styles.stickyHeader} data-testid="sticky-date-header">
              <span className={styles.groupTitle}>{stickyGroup.label}</span>
              <span className={styles.groupCount}>
                {groupCountLabelMap.get(stickyGroup.groupKey) ?? `${stickyGroup.count} foto`}
              </span>
            </div>
          </div>
        ) : null}

        <div role="none" className={styles.virtualCanvas} style={{ height: layout.totalHeight }}>
          {visibleRows.map((row) => {
            if (row.kind === "header") {
              if (
                stickyGroup &&
                row.top <= scrollTop + 4 &&
                row.groupKey === stickyGroup.groupKey
              ) {
                return null;
              }
              return (
                <div
                  key={row.key}
                  role="none"
                  className={styles.rowHeader}
                  style={{ top: row.top, height: row.height }}
                >
                  <span className={styles.groupTitle}>{row.label}</span>
                  <span className={styles.groupCount}>
                    {groupCountLabelMap.get(row.groupKey) ?? `${row.count} foto`}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={row.key}
                role="none"
                className={styles.rowGrid}
                style={{ top: row.top, height: layout.tileHeight, gap }}
              >
                {row.items.map((photo) => (
                  <GridTile
                    key={photo.id}
                    photo={photo}
                    width={layout.tileWidth}
                    height={layout.tileHeight}
                    selected={selectedSet.has(photo.id)}
                    pressing={pressingPhotoId === photo.id}
                    thumbFallback={Boolean(videoThumbFallbackIds[photo.id])}
                    hasSelectionMode={selectedIds.length > 0}
                    onThumbError={handleThumbError}
                    onPointerDown={handleTilePointerDown}
                    onPointerMove={handleTilePointerMove}
                    onCancelLongPress={cancelLongPress}
                    onClick={handleTileClick}
                    {...(onOpenPhoto ? { onOpenPhoto } : {})}
                    onContextPhoto={setCtxPhoto}
                    onSelectToggle={onSelectToggle}
                    onToggleFavorite={onToggleFavorite}
                  />
                ))}
              </div>
            );
          })}

          {marqueeRect && (marqueeRect.width > 4 || marqueeRect.height > 4) ? (
            <div className={styles.marquee} style={marqueeRect} />
          ) : null}
        </div>

        {typeof totalCount === "number" && totalCount > photos.length && onLoadMore ? (
          <div
            className={styles.loadMoreBar}
            data-testid="collection-load-more-bar"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className={styles.loadMoreMeta} data-testid="collection-load-more-meta">
              Menampilkan {photos.length} dari {totalCount} foto
            </span>
            <Button
              variant="secondary"
              icon="plus"
              testId="collection-load-more-btn"
              onClick={onLoadMore}
            >
              Tampilkan 100 foto lainnya
            </Button>
          </div>
        ) : null}
      </div>
    </ContextMenu>
  );
});

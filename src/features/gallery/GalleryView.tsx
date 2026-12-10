import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { open as openDialog } from "../../lib/ipc/dialog";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  Divider,
  IconButton,
  ListItem,
  Popover,
  ProgressBar,
  RadioGroup,
  SegmentedControl,
  Select,
  Slider,
  TextField,
} from "../../components/ui";
import type { PhotoItem, PhotoSortField } from "../../lib/ipc/library";
import { libraryAdapter } from "../../lib/ipc/libraryAdapter";
import { isVideoItem } from "../../lib/ipc/mediaTypes";
import { isTauriRuntime } from "../../lib/ipc/window";
import { useTranslation } from "../../i18n/useTranslation";
import {
  useLibraryStore,
  type DateGroupingMode,
  type GridAspectRatio,
  type GridDensity,
  type MediaTypeFilter,
} from "../../stores/libraryStore";
import { formatKeyboardEventCombo, useSettingsStore } from "../../stores/settingsStore";
import { useToastStore } from "../../stores/toastStore";
import { BatchEditDialog } from "./BatchEditDialog";
import type { ScrubberStop } from "./dateGrouping";
import { SelectionToolbar } from "./SelectionToolbar";
import { TimelineScrubber } from "./TimelineScrubber";
import { VirtualizedDateGrid } from "./VirtualizedDateGrid";
import styles from "./GalleryView.module.css";

interface GalleryViewProps {
  title: string;
  favoritesMode?: boolean;
  onBackFilter?: () => void;
  onOpenPhoto?: (photo: PhotoItem) => void;
}

const EXTENSION_FILTERS = [
  "jpg",
  "jpeg",
  "jpe",
  "jfif",
  "png",
  "apng",
  "webp",
  "avif",
  "aviv",
  "gif",
  "svg",
  "bmp",
  "tif",
  "tiff",
  "ico",
  "mp4",
  "webm",
  "mkv",
  "mov",
  "avi",
  "m4v",
] as const;

export function GalleryView({
  title,
  favoritesMode = false,
  onBackFilter,
  onOpenPhoto,
}: GalleryViewProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pushToast = useToastStore((s) => s.push);

  const photos = useLibraryStore((s) => s.photos);
  const total = useLibraryStore((s) => s.total);
  const switchingContext = useLibraryStore((s) => s.switchingContext);
  const selectedFolderId = useLibraryStore((s) => s.selectedFolderId);
  const selectedAlbumId = useLibraryStore((s) => s.selectedAlbumId);
  const search = useLibraryStore((s) => s.search);
  const sortBy = useLibraryStore((s) => s.sortBy);
  const sortDir = useLibraryStore((s) => s.sortDir);
  const mediaType = useLibraryStore((s) => s.mediaType);
  const filterExtensions = useLibraryStore((s) => s.filterExtensions);
  const filterMinRating = useLibraryStore((s) => s.filterMinRating);
  const thumbSize = useLibraryStore((s) => s.thumbSize);
  const gridDensity = useLibraryStore((s) => s.gridDensity);
  const gridRatio = useLibraryStore((s) => s.gridRatio);
  const dateGroupingMode = useLibraryStore((s) => s.dateGroupingMode);
  const scrollContextKey = favoritesMode
    ? "favorites"
    : selectedAlbumId !== null
      ? `album:${selectedAlbumId}`
      : selectedFolderId !== null
        ? `folder:${selectedFolderId}`
        : "collection";
  const savedScrollTop = useLibraryStore((s) => s.scrollOffsets[scrollContextKey] ?? 0);
  const setScrollOffset = useLibraryStore((s) => s.setScrollOffset);
  const setDateGroupingMode = useLibraryStore((s) => s.setDateGroupingMode);
  const resetFilters = useLibraryStore((s) => s.resetFilters);
  const selectedIds = useLibraryStore((s) => s.selectedIds);
  const albums = useLibraryStore((s) => s.albums);
  const indexProgress = useLibraryStore((s) => s.indexProgress);
  const pcScanProgress = useLibraryStore((s) => s.pcScanProgress);
  const pcScanning = useLibraryStore((s) => s.pcScanning);

  const setSearch = useLibraryStore((s) => s.setSearch);
  const setSortBy = useLibraryStore((s) => s.setSortBy);
  const toggleSortDir = useLibraryStore((s) => s.toggleSortDir);
  const setFavoritesOnly = useLibraryStore((s) => s.setFavoritesOnly);
  const setMediaType = useLibraryStore((s) => s.setMediaType);
  const setFilterExtensions = useLibraryStore((s) => s.setFilterExtensions);
  const setFilterMinRating = useLibraryStore((s) => s.setFilterMinRating);
  const setThumbSize = useLibraryStore((s) => s.setThumbSize);
  const setGridDensity = useLibraryStore((s) => s.setGridDensity);
  const setGridRatio = useLibraryStore((s) => s.setGridRatio);
  const addFolder = useLibraryStore((s) => s.addFolder);
  const scanAllPcPhotos = useLibraryStore((s) => s.scanAllPcPhotos);
  const cancelPcScan = useLibraryStore((s) => s.cancelPcScan);
  const loadMoreCollection = useLibraryStore((s) => s.loadMoreCollection);
  const togglePhotoFavorite = useLibraryStore((s) => s.togglePhotoFavorite);
  const bulkSetFavorite = useLibraryStore((s) => s.bulkSetFavorite);
  const addSelectedToAlbum = useLibraryStore((s) => s.addSelectedToAlbum);
  const bulkRenameSelected = useLibraryStore((s) => s.bulkRenameSelected);
  const deleteSelected = useLibraryStore((s) => s.deleteSelected);
  const selectSingle = useLibraryStore((s) => s.selectSingle);
  const selectToggle = useLibraryStore((s) => s.selectToggle);
  const selectRange = useLibraryStore((s) => s.selectRange);
  const selectAll = useLibraryStore((s) => s.selectAll);
  const setSelectedIds = useLibraryStore((s) => s.setSelectedIds);
  const clearSelection = useLibraryStore((s) => s.clearSelection);

  const [scrubberStops, setScrubberStops] = useState<readonly ScrubberStop[]>([]);
  const [activeGroupKey, setActiveGroupKey] = useState("");
  const [renameOpen, setRenameOpen] = useState(false);
  const [renamePrefix, setRenamePrefix] = useState("Foto");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [albumPickerOpen, setAlbumPickerOpen] = useState(false);
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const openCompare = useSettingsStore((s) => s.openCompare);

  useLayoutEffect(() => {
    setFavoritesOnly(favoritesMode);
  }, [favoritesMode, setFavoritesOnly]);

  // Global gallery keyboard shortcuts: Ctrl+F (search), Ctrl+A (select all), Escape (clear selection)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(target?.isContentEditable);
      const inDialogOrMenu = Boolean(
        document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]'),
      );

      const combo = formatKeyboardEventCombo(e);
      const shortcuts = useSettingsStore.getState().shortcuts;

      if (combo && combo === shortcuts.search) {
        e.preventDefault();
        const el = document.querySelector<HTMLDivElement>('[data-testid="gallery-search-input"]');
        el?.focus();
        return;
      }

      if (inEditable || inDialogOrMenu || !combo) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll();
      } else if (combo === shortcuts.escape && selectedIds.length > 0) {
        e.preventDefault();
        clearSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearSelection, selectAll, selectedIds.length]);

  const handleScrubberSync = useCallback((stops: readonly ScrubberStop[], groupKey: string) => {
    setScrubberStops(stops);
    setActiveGroupKey(groupKey);
  }, []);

  const handleJumpToOffset = useCallback((top: number) => {
    scrollRef.current?.scrollTo({ top, behavior: "smooth" });
  }, []);

  const handleAddFolder = async () => {
    if (isTauriRuntime()) {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: "Pilih folder foto",
      });
      if (typeof picked === "string") {
        const folder = await addFolder(picked);
        pushToast({ title: `Folder "${folder.name}" ditambahkan`, tone: "success" });
      }
      return;
    }
    const created = await addFolder("D:\\Foto\\Baru");
    pushToast({ title: `Folder "${created.name}" ditambahkan`, tone: "success" });
  };

  const pickDestAndRun = async (action: "copy" | "move" | "export") => {
    try {
      let dest = "D:\\Foto\\Ekspor";
      if (isTauriRuntime()) {
        const picked = await openDialog({
          directory: true,
          multiple: false,
          title: "Pilih folder tujuan",
        });
        if (typeof picked !== "string") return;
        dest = picked;
      }
      if (action === "move") {
        const n = await libraryAdapter.movePhotos(selectedIds, dest);
        pushToast({ title: `${n} ${selectionUnit} dipindahkan`, tone: "success" });
        await useLibraryStore.getState().refreshPhotos();
      } else {
        const n = await libraryAdapter.copyPhotos(selectedIds, dest);
        pushToast({
          title:
            action === "export"
              ? `${n} ${selectionUnit} diekspor`
              : `${n} ${selectionUnit} disalin`,
          tone: "success",
        });
      }
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Operasi file gagal",
        tone: "danger",
      });
    }
  };

  const handleScanAllPc = async () => {
    try {
      const summary = await scanAllPcPhotos();
      pushToast({
        title: `${summary.indexed} foto terdeteksi di PC ini`,
        tone: "success",
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Pemindaian PC gagal",
        tone: "danger",
      });
    }
  };

  const toggleExtensionFilter = (ext: string, checked: boolean) => {
    if (checked) {
      setFilterExtensions([...filterExtensions, ext]);
    } else {
      setFilterExtensions(filterExtensions.filter((x) => x !== ext));
    }
  };

  const isCollectionTab = !favoritesMode && selectedFolderId === null && selectedAlbumId === null;
  const selectedIdSet = new Set(selectedIds);
  const selectedItems = photos.filter((p) => selectedIdSet.has(p.id));
  const hasSelectedVideo = selectedItems.some(isVideoItem);
  const allSelectedVideo = selectedItems.length > 0 && selectedItems.every(isVideoItem);
  const selectionUnit = allSelectedVideo ? "video" : hasSelectedVideo ? "item" : "foto";

  return (
    <div
      className={styles.wrapper}
      data-testid="gallery-view"
      data-total-count={total}
      data-loaded-count={photos.length}
    >
      <div className={styles.mainCol}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            {onBackFilter ? (
              <IconButton icon="chevron-left" ariaLabel="Kembali" onClick={onBackFilter} />
            ) : null}
            <div className={styles.title}>{title}</div>
          </div>

          <div className={styles.controlsGroup}>
            <div className={styles.searchWrap}>
              <TextField
                value={search}
                onValueChange={setSearch}
                leadingIcon="search"
                placeholder="Cari foto, video, kamera"
                ariaLabel="Cari media"
                inputTestId="gallery-search-input"
                clearTestId="gallery-search-clear"
              />
            </div>

            <SegmentedControl<MediaTypeFilter>
              value={mediaType}
              onValueChange={setMediaType}
              ariaLabel="Filter jenis media"
              options={[
                { value: "all", label: "Semua", testId: "media-filter-all" },
                { value: "photo", label: "Foto", testId: "media-filter-photo" },
                { value: "video", label: "Video", testId: "media-filter-video" },
              ]}
            />

            <Select<PhotoSortField>
              value={sortBy}
              onValueChange={setSortBy}
              ariaLabel="Urutkan foto"
              triggerTestId="gallery-sort-trigger"
              options={[
                { value: "takenAt", label: "Tanggal diambil", testId: "sort-opt-takenAt" },
                { value: "modifiedAt", label: "Tanggal diubah", testId: "sort-opt-modifiedAt" },
                { value: "fileName", label: "Nama file", testId: "sort-opt-fileName" },
                { value: "sizeBytes", label: "Ukuran", testId: "sort-opt-sizeBytes" },
              ]}
            />

            <Select<DateGroupingMode>
              value={dateGroupingMode}
              onValueChange={setDateGroupingMode}
              ariaLabel="Pengelompokan tanggal"
              triggerTestId="date-grouping-select"
              options={[
                { value: "auto", label: "Grup: Otomatis", testId: "group-opt-auto" },
                { value: "day", label: "Grup: Harian", testId: "group-opt-day" },
                { value: "month", label: "Grup: Bulanan", testId: "group-opt-month" },
                { value: "year", label: "Grup: Tahunan", testId: "group-opt-year" },
                { value: "flat", label: "Tanpa grup", testId: "group-opt-flat" },
              ]}
            />

            <IconButton
              icon={sortDir === "desc" ? "chevron-down" : "chevron-up"}
              ariaLabel="Ubah arah urutan"
              onClick={toggleSortDir}
            />

            <Popover
              align="right"
              triggerTestId="gallery-filter-btn"
              contentTestId="gallery-filter-popover"
              trigger={
                <Button
                  variant={
                    filterExtensions.length > 0 || filterMinRating > 0 ? "primary" : "secondary"
                  }
                  icon="filter"
                  ariaLabel="Filter foto berdasarkan ekstensi dan rating"
                >
                  {filterExtensions.length > 0 ? `Filter (${filterExtensions.length})` : "Filter"}
                </Button>
              }
              content={
                <div className={styles.popoverCol}>
                  <div className={styles.popoverHeaderRow}>
                    <div className={styles.popoverTitle}>Ekstensi file (pilih 1 atau lebih)</div>
                    {filterExtensions.length > 0 || filterMinRating > 0 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        testId="gallery-filter-reset-btn"
                        onClick={() => {
                          setFilterExtensions([]);
                          setFilterMinRating(0);
                        }}
                      >
                        Reset
                      </Button>
                    ) : null}
                  </div>
                  <div className={styles.chipRow}>
                    {EXTENSION_FILTERS.map((ext) => (
                      <Checkbox
                        key={ext}
                        label={ext.toUpperCase()}
                        testId={`filter-ext-${ext}`}
                        checked={filterExtensions.includes(ext)}
                        onCheckedChange={(checked) => toggleExtensionFilter(ext, checked)}
                      />
                    ))}
                  </div>
                  <Divider />
                  <div className={styles.popoverTitle}>Rating minimal</div>
                  <RadioGroup
                    value={String(filterMinRating)}
                    onValueChange={(v) => setFilterMinRating(Number(v))}
                    ariaLabel="Rating minimal"
                    options={[
                      { value: "0", label: "Semua" },
                      { value: "3", label: "3+" },
                      { value: "4", label: "4+" },
                      { value: "5", label: "5" },
                    ]}
                  />
                </div>
              }
            />

            <Popover
              align="right"
              triggerTestId="gallery-grid-options-btn"
              content={
                <div className={styles.popoverCol}>
                  <div className={styles.popoverTitle}>Kepadatan grid</div>
                  <SegmentedControl<GridDensity>
                    value={gridDensity}
                    onValueChange={setGridDensity}
                    ariaLabel="Kepadatan grid"
                    options={[
                      {
                        value: "comfortable",
                        label: "Berjarak",
                        testId: "grid-density-comfortable",
                      },
                      { value: "compact", label: "Rapat", testId: "grid-density-compact" },
                    ]}
                  />
                  <div className={styles.popoverTitle}>Rasio thumbnail</div>
                  <SegmentedControl<GridAspectRatio>
                    value={gridRatio}
                    onValueChange={setGridRatio}
                    ariaLabel="Rasio thumbnail"
                    options={[
                      { value: "original", label: "Asli (4:3)", testId: "grid-ratio-original" },
                      { value: "square", label: "Persegi (1:1)", testId: "grid-ratio-square" },
                    ]}
                  />
                </div>
              }
              trigger={<IconButton icon="grid" ariaLabel="Opsi tampilan grid" />}
            />

            <div className={styles.zoomWrap}>
              <Slider
                value={thumbSize}
                onValueChange={setThumbSize}
                min={120}
                max={320}
                step={10}
                defaultValue={210}
                ariaLabel="Ukuran thumbnail"
                testId="gallery-zoom-slider"
              />
            </div>

            <Button
              variant="secondary"
              icon="search"
              disabled={pcScanning}
              testId="scan-pc-btn"
              onClick={() => void handleScanAllPc()}
            >
              {t.gallery.scanPc}
            </Button>

            <Button
              variant="primary"
              icon="plus"
              testId="gallery-add-folder-btn"
              onClick={() => void handleAddFolder()}
            >
              {t.gallery.addFolder}
            </Button>
          </div>
        </div>

        {pcScanning ? (
          <div className={styles.progressStrip} data-testid="pc-scan-progress-strip">
            <Badge variant="accent">
              Memindai PC: {pcScanProgress?.foundPhotos ?? 0} foto (
              {pcScanProgress?.scannedDirs ?? 0} folder)
            </Badge>
            <div
              style={{
                flex: 1,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {pcScanProgress?.currentPath ?? "Mendeteksi drive dan folder pengguna..."}
            </div>
            <Button
              variant="ghost"
              size="sm"
              testId="scan-pc-cancel-btn"
              onClick={() => void cancelPcScan()}
            >
              {t.gallery.scanPcCancel}
            </Button>
          </div>
        ) : null}

        {indexProgress && indexProgress.scanned < indexProgress.total ? (
          <div className={styles.progressStrip}>
            <Badge variant="accent">
              Mengindeks {indexProgress.scanned}/{indexProgress.total}
            </Badge>
            <div style={{ flex: 1 }}>
              <ProgressBar value={indexProgress.scanned} max={indexProgress.total} />
            </div>
          </div>
        ) : null}

        <SelectionToolbar
          selectedCount={selectedIds.length}
          hasSelectedVideo={hasSelectedVideo}
          onFavoriteSelected={() => {
            void bulkSetFavorite(true).then(() =>
              pushToast({
                title: `${selectedIds.length} ${selectionUnit} difavoritkan`,
                tone: "success",
              }),
            );
          }}
          onAddToAlbum={() => setAlbumPickerOpen(true)}
          onCopySelected={() => void pickDestAndRun("copy")}
          onMoveSelected={() => void pickDestAndRun("move")}
          onExportSelected={() => void pickDestAndRun("export")}
          onRenameSelected={() => setRenameOpen(true)}
          onBatchEditSelected={() => setBatchEditOpen(true)}
          onCompareSelected={() => {
            const first = selectedIds[0];
            const second = selectedIds[1];
            if (first !== undefined && second !== undefined) {
              openCompare([first, second]);
            }
          }}
          onDeleteSelected={() => setDeleteOpen(true)}
          onClearSelection={clearSelection}
        />

        <VirtualizedDateGrid
          photos={photos}
          loading={switchingContext}
          {...(isCollectionTab
            ? { totalCount: total, onLoadMore: () => void loadMoreCollection() }
            : {})}
          groupingMode={dateGroupingMode}
          scrollContextKey={scrollContextKey}
          initialScrollTop={savedScrollTop}
          onScrollOffsetChange={(top) => setScrollOffset(scrollContextKey, top)}
          hasActiveFilters={
            search.trim().length > 0 ||
            mediaType !== "all" ||
            filterExtensions.length > 0 ||
            filterMinRating > 0
          }
          onResetFilters={resetFilters}
          onAddFolder={() => void handleAddFolder()}
          onScanPc={() => void scanAllPcPhotos()}
          selectedIds={selectedIds}
          thumbSize={thumbSize}
          density={gridDensity}
          aspectRatio={gridRatio}
          scrollContainerRef={scrollRef}
          onSelectSingle={selectSingle}
          onSelectToggle={selectToggle}
          onSelectRange={selectRange}
          onSetSelectedIds={setSelectedIds}
          onSelectAll={selectAll}
          onClearSelection={clearSelection}
          onToggleFavorite={(id, next) => void togglePhotoFavorite(id, next)}
          {...(onOpenPhoto ? { onOpenPhoto } : {})}
          onRequestDeleteSelected={() => setDeleteOpen(true)}
          onOpenInExplorer={(photoId) => void libraryAdapter.openInExplorer({ photoId })}
          onScrubberSync={handleScrubberSync}
        />
      </div>

      <TimelineScrubber
        stops={scrubberStops}
        activeGroupKey={activeGroupKey}
        onJumpToOffset={handleJumpToOffset}
      />

      <Dialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title="Rename massal"
        testId="bulk-rename-dialog"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              testId="bulk-rename-confirm"
              onClick={() => {
                void bulkRenameSelected(renamePrefix).then((count) => {
                  setRenameOpen(false);
                  pushToast({
                    title: `${count} ${selectionUnit} berhasil diubah namanya`,
                    tone: "success",
                  });
                });
              }}
            >
              Terapkan
            </Button>
          </>
        }
      >
        <div className={styles.popoverCol}>
          <div>Masukkan awalan nama file (contoh: {renamePrefix}_001.jpg):</div>
          <TextField
            value={renamePrefix}
            onValueChange={setRenamePrefix}
            ariaLabel="Awalan nama file"
            inputTestId="bulk-rename-prefix-input"
          />
        </div>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Hapus ${selectionUnit} ke Recycle Bin?`}
        testId="delete-confirm-dialog"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Batal
            </Button>
            <Button
              variant="danger"
              testId="delete-confirm-btn"
              onClick={() => {
                void deleteSelected().then((count) => {
                  setDeleteOpen(false);
                  pushToast({
                    title: `${count} ${selectionUnit} dipindahkan ke Recycle Bin`,
                    tone: "info",
                  });
                });
              }}
            >
              Hapus ({selectedIds.length})
            </Button>
          </>
        }
      >
        Item yang dipilih akan dipindahkan ke Recycle Bin Windows dan dapat dipulihkan kapan saja.
      </Dialog>

      <Dialog
        open={albumPickerOpen}
        onOpenChange={setAlbumPickerOpen}
        title="Tambahkan ke Album"
        footer={
          <Button variant="ghost" onClick={() => setAlbumPickerOpen(false)}>
            Tutup
          </Button>
        }
      >
        <div className={styles.popoverCol}>
          {albums.length === 0 ? (
            <div>Belum ada album. Buat album dari menu Album di sidebar.</div>
          ) : (
            albums.map((album) => (
              <ListItem
                key={album.id}
                label={album.name}
                meta={`${album.photoCount} foto`}
                icon="album"
                onSelect={() => {
                  void addSelectedToAlbum(album.id).then(() => {
                    setAlbumPickerOpen(false);
                    pushToast({
                      title: `${selectedIds.length} ${selectionUnit} ditambahkan ke "${album.name}"`,
                      tone: "success",
                    });
                  });
                }}
              />
            ))
          )}
        </div>
      </Dialog>

      <BatchEditDialog
        open={batchEditOpen}
        onOpenChange={setBatchEditOpen}
        selectedIds={selectedIds}
      />
    </div>
  );
}

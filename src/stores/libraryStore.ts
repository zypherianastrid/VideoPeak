import { create } from "zustand";
import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from "../lib/ipc/mediaTypes";
import { libraryAdapter } from "../lib/ipc/libraryAdapter";
import type {
  AlbumItem,
  IndexProgressEvent,
  LibraryFolder,
  PcScanProgressEvent,
  PhotoItem,
  PhotoSortField,
  ScanSummary,
  SortDirection,
} from "../lib/ipc/library";

export type GridDensity = "comfortable" | "compact";
export type GridAspectRatio = "original" | "square";
export type MediaTypeFilter = "all" | "photo" | "video";
export type DateGroupingMode = "auto" | "day" | "month" | "year" | "flat";
export const COLLECTION_PAGE_SIZE = 100;

interface LibraryState {
  photos: readonly PhotoItem[];
  total: number;
  collectionLimit: number;
  folders: readonly LibraryFolder[];
  albums: readonly AlbumItem[];
  loading: boolean;
  switchingContext: boolean;
  indexProgress: IndexProgressEvent | null;
  pcScanProgress: PcScanProgressEvent | null;
  pcScanning: boolean;

  search: string;
  sortBy: PhotoSortField;
  sortDir: SortDirection;
  favoritesOnly: boolean;
  mediaType: MediaTypeFilter;
  filterExtensions: readonly string[];
  filterMinRating: number;
  selectedFolderId: number | null;
  selectedAlbumId: number | null;

  thumbSize: number;
  gridDensity: GridDensity;
  gridRatio: GridAspectRatio;
  dateGroupingMode: DateGroupingMode;
  scrollOffsets: Record<string, number>;

  selectedIds: readonly number[];
  anchorId: number | null;

  loadInitial: () => Promise<void>;
  refreshPhotos: () => Promise<void>;
  invalidateQueryCache: () => void;
  refreshFoldersAndAlbums: () => Promise<void>;
  setSearch: (search: string) => void;
  setSortBy: (sortBy: PhotoSortField) => void;
  toggleSortDir: () => void;
  setFavoritesOnly: (fav: boolean) => void;
  syncNavContext: (favoritesOnly: boolean) => void;
  setMediaType: (mediaType: MediaTypeFilter) => void;
  setFilterExtensions: (exts: readonly string[]) => void;
  setFilterMinRating: (rating: number) => void;
  setSelectedFolderId: (id: number | null) => void;
  setSelectedAlbumId: (id: number | null) => void;
  setThumbSize: (size: number) => void;
  setGridDensity: (density: GridDensity) => void;
  setGridRatio: (ratio: GridAspectRatio) => void;
  setDateGroupingMode: (mode: DateGroupingMode) => void;
  setScrollOffset: (contextKey: string, top: number) => void;
  resetFilters: () => void;
  setIndexProgress: (progress: IndexProgressEvent | null) => void;
  setPcScanProgress: (progress: PcScanProgressEvent | null) => void;
  scanAllPcPhotos: () => Promise<ScanSummary>;
  cancelPcScan: () => Promise<void>;
  showAllPhotos: () => void;
  loadMoreCollection: () => Promise<void>;

  addFolder: (path: string) => Promise<LibraryFolder>;
  removeFolder: (folderId: number) => Promise<void>;
  togglePhotoFavorite: (photoId: number, favorite: boolean) => Promise<void>;
  bulkSetFavorite: (favorite: boolean) => Promise<void>;
  createAlbum: (name: string) => Promise<AlbumItem>;
  renameAlbum: (albumId: number, name: string) => Promise<void>;
  deleteAlbum: (albumId: number) => Promise<void>;
  setAlbumCover: (albumId: number, photoId: number | null) => Promise<void>;
  addSelectedToAlbum: (albumId: number) => Promise<void>;
  bulkRenameSelected: (prefix: string) => Promise<number>;
  deleteSelected: () => Promise<number>;

  selectSingle: (photoId: number) => void;
  selectToggle: (photoId: number) => void;
  selectRange: (photoId: number) => void;
  selectAll: () => void;
  setSelectedIds: (ids: readonly number[]) => void;
  clearSelection: () => void;
}

let searchDebounceTimer: number | null = null;
let photoQuerySeq = 0;
const photoQueryCache = new Map<string, { items: readonly PhotoItem[]; total: number }>();

function getQueryCacheKey(
  s: Pick<
    LibraryState,
    | "favoritesOnly"
    | "selectedFolderId"
    | "selectedAlbumId"
    | "search"
    | "sortBy"
    | "sortDir"
    | "mediaType"
    | "filterExtensions"
    | "filterMinRating"
    | "collectionLimit"
  >,
): string {
  const isCollectionTab =
    s.selectedFolderId === null && s.selectedAlbumId === null && !s.favoritesOnly;
  return JSON.stringify({
    f: s.favoritesOnly,
    fid: s.selectedFolderId,
    aid: s.selectedAlbumId,
    q: s.search.trim(),
    sb: s.sortBy,
    sd: s.sortDir,
    mt: s.mediaType,
    ext: s.filterExtensions,
    mr: s.filterMinRating,
    lim: isCollectionTab ? s.collectionLimit : 50_000,
  });
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  photos: [],
  total: 0,
  collectionLimit: COLLECTION_PAGE_SIZE,
  folders: [],
  albums: [],
  loading: false,
  switchingContext: false,
  indexProgress: null,
  pcScanProgress: null,
  pcScanning: false,

  search: "",
  sortBy: "takenAt",
  sortDir: "desc",
  favoritesOnly: false,
  mediaType: "all",
  filterExtensions: [],
  filterMinRating: 0,
  selectedFolderId: null,
  selectedAlbumId: null,

  thumbSize: 210,
  gridDensity: "comfortable",
  gridRatio: "original",
  dateGroupingMode: "auto",
  scrollOffsets: {},

  selectedIds: [],
  anchorId: null,

  loadInitial: async () => {
    set({ loading: true });
    const photosPromise = get().refreshPhotos();
    const metaPromise = get().refreshFoldersAndAlbums();
    try {
      await photosPromise;
    } finally {
      set({ loading: false });
    }
    void metaPromise;
  },

  refreshFoldersAndAlbums: async () => {
    const [folders, albums] = await Promise.all([
      libraryAdapter.listFolders(),
      libraryAdapter.listAlbums(),
    ]);
    set({ folders, albums });
  },

  invalidateQueryCache: () => {
    photoQueryCache.clear();
  },

  refreshPhotos: async () => {
    const seq = ++photoQuerySeq;
    const s = get();
    const cacheKey = getQueryCacheKey(s);
    const isCollectionTab =
      s.selectedFolderId === null && s.selectedAlbumId === null && !s.favoritesOnly;

    let effectiveExtensions: readonly string[] | undefined =
      s.filterExtensions.length > 0 ? s.filterExtensions : undefined;
    if (s.mediaType !== "all") {
      const pool: readonly string[] = s.mediaType === "video" ? VIDEO_EXTENSIONS : IMAGE_EXTENSIONS;
      if (effectiveExtensions) {
        const poolSet = new Set(pool);
        effectiveExtensions = effectiveExtensions.filter((e) => poolSet.has(e.toLowerCase()));
      } else {
        effectiveExtensions = pool;
      }
    }

    const res = await libraryAdapter.queryPhotos({
      ...(s.selectedFolderId !== null ? { folderId: s.selectedFolderId } : {}),
      ...(s.selectedAlbumId !== null ? { albumId: s.selectedAlbumId } : {}),
      ...(s.favoritesOnly ? { favoritesOnly: true } : {}),
      ...(s.search.trim() ? { search: s.search.trim() } : {}),
      ...(effectiveExtensions ? { extensions: effectiveExtensions } : {}),
      ...(s.filterMinRating > 0 ? { minRating: s.filterMinRating } : {}),
      sortBy: s.sortBy,
      sortDir: s.sortDir,
      limit: isCollectionTab ? s.collectionLimit : 50_000,
      offset: 0,
    });
    if (seq !== photoQuerySeq) return;
    photoQueryCache.set(cacheKey, { items: res.items, total: res.total });
    set({ photos: res.items, total: res.total, switchingContext: false });
  },

  setMediaType: (mediaType) => {
    set({ mediaType, collectionLimit: COLLECTION_PAGE_SIZE });
    void get().refreshPhotos();
  },

  setSearch: (search) => {
    set({ search, collectionLimit: COLLECTION_PAGE_SIZE });
    if (searchDebounceTimer !== null) {
      window.clearTimeout(searchDebounceTimer);
    }
    searchDebounceTimer = window.setTimeout(() => {
      searchDebounceTimer = null;
      void get().refreshPhotos();
    }, 120);
  },

  setSortBy: (sortBy) => {
    set({ sortBy, collectionLimit: COLLECTION_PAGE_SIZE });
    void get().refreshPhotos();
  },

  toggleSortDir: () => {
    set((s) => ({
      sortDir: s.sortDir === "desc" ? "asc" : "desc",
      collectionLimit: COLLECTION_PAGE_SIZE,
    }));
    void get().refreshPhotos();
  },

  setFavoritesOnly: (favoritesOnly) => {
    const cur = get();
    if (cur.favoritesOnly === favoritesOnly) return;
    const nextState = { ...cur, favoritesOnly };
    const cached = photoQueryCache.get(getQueryCacheKey(nextState));
    if (cached) {
      set({
        favoritesOnly,
        photos: cached.items,
        total: cached.total,
        switchingContext: false,
      });
    } else {
      set({ favoritesOnly, photos: [], total: 0, switchingContext: true });
    }
    void get().refreshPhotos();
  },

  syncNavContext: (favoritesOnly) => {
    const cur = get();
    if (
      cur.favoritesOnly === favoritesOnly &&
      cur.selectedFolderId === null &&
      cur.selectedAlbumId === null
    ) {
      return;
    }
    const nextState = {
      ...cur,
      favoritesOnly,
      selectedFolderId: null,
      selectedAlbumId: null,
    };
    const cached = photoQueryCache.get(getQueryCacheKey(nextState));
    if (cached) {
      set({
        favoritesOnly,
        selectedFolderId: null,
        selectedAlbumId: null,
        selectedIds: [],
        anchorId: null,
        photos: cached.items,
        total: cached.total,
        switchingContext: false,
      });
    } else {
      set({
        favoritesOnly,
        selectedFolderId: null,
        selectedAlbumId: null,
        selectedIds: [],
        anchorId: null,
        photos: [],
        total: 0,
        switchingContext: true,
      });
    }
    void get().refreshPhotos();
  },

  setFilterExtensions: (filterExtensions) => {
    set({ filterExtensions, collectionLimit: COLLECTION_PAGE_SIZE });
    void get().refreshPhotos();
  },

  setFilterMinRating: (filterMinRating) => {
    set({ filterMinRating, collectionLimit: COLLECTION_PAGE_SIZE });
    void get().refreshPhotos();
  },

  setSelectedFolderId: (selectedFolderId) => {
    const cur = get();
    if (cur.selectedFolderId === selectedFolderId) return;
    const nextState = { ...cur, selectedFolderId };
    const cached = photoQueryCache.get(getQueryCacheKey(nextState));
    if (cached) {
      set({
        selectedFolderId,
        selectedIds: [],
        anchorId: null,
        photos: cached.items,
        total: cached.total,
        switchingContext: false,
      });
    } else {
      set({
        selectedFolderId,
        selectedIds: [],
        anchorId: null,
        photos: [],
        total: 0,
        switchingContext: true,
      });
    }
    void get().refreshPhotos();
  },

  setSelectedAlbumId: (selectedAlbumId) => {
    const cur = get();
    if (cur.selectedAlbumId === selectedAlbumId) return;
    const nextState = { ...cur, selectedAlbumId };
    const cached = photoQueryCache.get(getQueryCacheKey(nextState));
    if (cached) {
      set({
        selectedAlbumId,
        selectedIds: [],
        anchorId: null,
        photos: cached.items,
        total: cached.total,
        switchingContext: false,
      });
    } else {
      set({
        selectedAlbumId,
        selectedIds: [],
        anchorId: null,
        photos: [],
        total: 0,
        switchingContext: true,
      });
    }
    void get().refreshPhotos();
  },

  setThumbSize: (thumbSize) => set({ thumbSize }),
  setGridDensity: (gridDensity) => set({ gridDensity }),
  setGridRatio: (gridRatio) => set({ gridRatio }),
  setDateGroupingMode: (dateGroupingMode) => set({ dateGroupingMode }),
  setScrollOffset: (contextKey, top) =>
    set((s) =>
      s.scrollOffsets[contextKey] === top
        ? s
        : { scrollOffsets: { ...s.scrollOffsets, [contextKey]: top } },
    ),
  resetFilters: () => {
    set({
      search: "",
      mediaType: "all",
      filterExtensions: [],
      filterMinRating: 0,
      collectionLimit: COLLECTION_PAGE_SIZE,
    });
    void get().refreshPhotos();
  },
  setIndexProgress: (indexProgress) => set({ indexProgress }),
  setPcScanProgress: (pcScanProgress) => set({ pcScanProgress }),

  scanAllPcPhotos: async () => {
    set({ pcScanning: true });
    try {
      const summary = await libraryAdapter.scanAllPcPhotos();
      photoQueryCache.clear();
      set({
        selectedFolderId: null,
        selectedAlbumId: null,
        favoritesOnly: false,
      });
      await Promise.all([get().refreshFoldersAndAlbums(), get().refreshPhotos()]);
      return summary;
    } finally {
      set({ pcScanning: false, pcScanProgress: null });
    }
  },

  cancelPcScan: async () => {
    await libraryAdapter.cancelPcScan();
  },

  showAllPhotos: () => {
    set({
      selectedFolderId: null,
      selectedAlbumId: null,
      favoritesOnly: false,
      selectedIds: [],
      anchorId: null,
      collectionLimit: COLLECTION_PAGE_SIZE,
    });
    void get().refreshPhotos();
  },

  loadMoreCollection: async () => {
    set((s) => ({ collectionLimit: s.collectionLimit + COLLECTION_PAGE_SIZE }));
    await get().refreshPhotos();
  },

  addFolder: async (path) => {
    const folder = await libraryAdapter.addFolder(path);
    await libraryAdapter.scanLibrary(folder.id);
    photoQueryCache.clear();
    await Promise.all([get().refreshFoldersAndAlbums(), get().refreshPhotos()]);
    return folder;
  },

  removeFolder: async (folderId) => {
    await libraryAdapter.removeFolder(folderId);
    photoQueryCache.clear();
    if (get().selectedFolderId === folderId) {
      set({ selectedFolderId: null });
    }
    await Promise.all([get().refreshFoldersAndAlbums(), get().refreshPhotos()]);
  },

  togglePhotoFavorite: async (photoId, favorite) => {
    await libraryAdapter.toggleFavorite(photoId, favorite);
    photoQueryCache.clear();
    await get().refreshPhotos();
  },

  bulkSetFavorite: async (favorite) => {
    const ids = get().selectedIds;
    await Promise.all(ids.map((id) => libraryAdapter.toggleFavorite(id, favorite)));
    photoQueryCache.clear();
    await get().refreshPhotos();
  },

  createAlbum: async (name) => {
    const album = await libraryAdapter.createAlbum(name);
    await get().refreshFoldersAndAlbums();
    return album;
  },

  renameAlbum: async (albumId, name) => {
    await libraryAdapter.renameAlbum(albumId, name);
    await get().refreshFoldersAndAlbums();
  },

  deleteAlbum: async (albumId) => {
    await libraryAdapter.deleteAlbum(albumId);
    if (get().selectedAlbumId === albumId) {
      set({ selectedAlbumId: null });
    }
    await get().refreshFoldersAndAlbums();
  },

  setAlbumCover: async (albumId, photoId) => {
    await libraryAdapter.setAlbumCover(albumId, photoId);
    await get().refreshFoldersAndAlbums();
  },

  addSelectedToAlbum: async (albumId) => {
    const ids = get().selectedIds;
    if (ids.length === 0) return;
    await libraryAdapter.addToAlbum(albumId, ids);
    photoQueryCache.clear();
    await get().refreshFoldersAndAlbums();
  },

  bulkRenameSelected: async (prefix) => {
    const ids = get().selectedIds;
    if (ids.length === 0) return 0;
    const count = await libraryAdapter.batchRename(ids, prefix);
    photoQueryCache.clear();
    await get().refreshPhotos();
    return count;
  },

  deleteSelected: async () => {
    const ids = get().selectedIds;
    if (ids.length === 0) return 0;
    const count = await libraryAdapter.deletePhotos(ids);
    photoQueryCache.clear();
    set({ selectedIds: [], anchorId: null });
    await Promise.all([get().refreshFoldersAndAlbums(), get().refreshPhotos()]);
    return count;
  },

  selectSingle: (photoId) => set({ selectedIds: [photoId], anchorId: photoId }),

  selectToggle: (photoId) =>
    set((s) => {
      const exists = s.selectedIds.includes(photoId);
      const next = exists
        ? s.selectedIds.filter((id) => id !== photoId)
        : [...s.selectedIds, photoId];
      return { selectedIds: next, anchorId: photoId };
    }),

  selectRange: (photoId) =>
    set((s) => {
      const anchor = s.anchorId ?? photoId;
      const list = s.photos;
      const idxA = list.findIndex((p) => p.id === anchor);
      const idxB = list.findIndex((p) => p.id === photoId);
      if (idxA === -1 || idxB === -1) return { selectedIds: [photoId], anchorId: photoId };
      const start = Math.min(idxA, idxB);
      const end = Math.max(idxA, idxB);
      const rangeIds = list.slice(start, end + 1).map((p) => p.id);
      return { selectedIds: rangeIds, anchorId: anchor };
    }),

  selectAll: () =>
    set((s) => ({
      selectedIds: s.photos.map((p) => p.id),
      anchorId: s.photos[0]?.id ?? null,
    })),

  setSelectedIds: (selectedIds) => set({ selectedIds }),
  clearSelection: () => set({ selectedIds: [], anchorId: null }),
}));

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
export const COLLECTION_PAGE_SIZE = 100;

interface LibraryState {
  photos: readonly PhotoItem[];
  total: number;
  collectionLimit: number;
  folders: readonly LibraryFolder[];
  albums: readonly AlbumItem[];
  loading: boolean;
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

  selectedIds: readonly number[];
  anchorId: number | null;

  loadInitial: () => Promise<void>;
  refreshPhotos: () => Promise<void>;
  refreshFoldersAndAlbums: () => Promise<void>;
  setSearch: (search: string) => void;
  setSortBy: (sortBy: PhotoSortField) => void;
  toggleSortDir: () => void;
  setFavoritesOnly: (fav: boolean) => void;
  setMediaType: (mediaType: MediaTypeFilter) => void;
  setFilterExtensions: (exts: readonly string[]) => void;
  setFilterMinRating: (rating: number) => void;
  setSelectedFolderId: (id: number | null) => void;
  setSelectedAlbumId: (id: number | null) => void;
  setThumbSize: (size: number) => void;
  setGridDensity: (density: GridDensity) => void;
  setGridRatio: (ratio: GridAspectRatio) => void;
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

export const useLibraryStore = create<LibraryState>((set, get) => ({
  photos: [],
  total: 0,
  collectionLimit: COLLECTION_PAGE_SIZE,
  folders: [],
  albums: [],
  loading: false,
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

  refreshPhotos: async () => {
    const s = get();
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
    set({ photos: res.items, total: res.total });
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
    set({ favoritesOnly });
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
    set({ selectedFolderId, selectedIds: [], anchorId: null });
    void get().refreshPhotos();
  },

  setSelectedAlbumId: (selectedAlbumId) => {
    set({ selectedAlbumId, selectedIds: [], anchorId: null });
    void get().refreshPhotos();
  },

  setThumbSize: (thumbSize) => set({ thumbSize }),
  setGridDensity: (gridDensity) => set({ gridDensity }),
  setGridRatio: (gridRatio) => set({ gridRatio }),
  setIndexProgress: (indexProgress) => set({ indexProgress }),
  setPcScanProgress: (pcScanProgress) => set({ pcScanProgress }),

  scanAllPcPhotos: async () => {
    set({ pcScanning: true });
    try {
      const summary = await libraryAdapter.scanAllPcPhotos();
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
    await Promise.all([get().refreshFoldersAndAlbums(), get().refreshPhotos()]);
    return folder;
  },

  removeFolder: async (folderId) => {
    await libraryAdapter.removeFolder(folderId);
    if (get().selectedFolderId === folderId) {
      set({ selectedFolderId: null });
    }
    await Promise.all([get().refreshFoldersAndAlbums(), get().refreshPhotos()]);
  },

  togglePhotoFavorite: async (photoId, favorite) => {
    await libraryAdapter.toggleFavorite(photoId, favorite);
    await get().refreshPhotos();
  },

  bulkSetFavorite: async (favorite) => {
    const ids = get().selectedIds;
    await Promise.all(ids.map((id) => libraryAdapter.toggleFavorite(id, favorite)));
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
    await get().refreshFoldersAndAlbums();
  },

  bulkRenameSelected: async (prefix) => {
    const ids = get().selectedIds;
    if (ids.length === 0) return 0;
    const count = await libraryAdapter.batchRename(ids, prefix);
    await get().refreshPhotos();
    return count;
  },

  deleteSelected: async () => {
    const ids = get().selectedIds;
    if (ids.length === 0) return 0;
    const count = await libraryAdapter.deletePhotos(ids);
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

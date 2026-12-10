import {
  addLibraryFolder,
  addToAlbum,
  addVideoBookmark,
  batchRenamePhotos,
  cancelPcScan,
  copyImageToClipboard,
  copyPhotosToDir,
  copyRgbaToClipboard,
  createAlbum,
  deleteAlbum,
  deletePhotos,
  deleteVideoBookmark,
  exportPhotoCopy,
  getFileAssociationStatus,
  getFullImageUrl,
  getPhotoDetail,
  getThumbnailUrl,
  getVideoChapters,
  getVideoPlaybackState,
  getVideoSubtitles,
  listAlbums,
  listLibraryFolders,
  listVideoBookmarks,
  loadSubtitleFile,
  movePhotosToDir,
  openExternalPath,
  openExternalPlayer,
  openInExplorer,
  openWindowsDefaultApps,
  queryLibraryPhotos,
  registerFileAssociations,
  removeFromAlbum,
  removeLibraryFolder,
  renameAlbum,
  renamePhoto,
  renameVideoBookmark,
  saveVideoFrame,
  saveVideoPlaybackState,
  saveViewerTransform,
  scanAllPcPhotos,
  scanLibrary,
  setAlbumCover,
  setDesktopWallpaper,
  setPhotoRating,
  setPhotoTags,
  setVideoDurationMs,
  toggleFavorite,
  type AlbumItem,
  type FileAssociationStatus,
  type LibraryFolder,
  type OpenInExplorerTarget,
  type PhotoDetail,
  type PhotoItem,
  type PhotoQuery,
  type PhotoQueryResult,
  type ScanSummary,
  type SubtitleTrack,
  type VideoBookmark,
  type VideoChapter,
  type VideoPlaybackState,
} from "./library";
import { DEMO_VIDEO_DATA_URI } from "./demoVideo";
import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, isVideoItem, makeVideoPosterDataUri } from "./mediaTypes";
import { isTauriRuntime } from "./window";

let mockFileAssocRegistered = false;

const DEMO_GRADIENTS: ReadonlyArray<readonly [string, string]> = [
  ["#2B5876", "#4E4376"],
  ["#F2994A", "#B24592"],
  ["#134E5E", "#71B280"],
  ["#3A1C71", "#D76D77"],
];

function makeDemoThumbDataUri(index: number): string {
  const pair = DEMO_GRADIENTS[index % DEMO_GRADIENTS.length] ?? ["#2B5876", "#4E4376"];
  const [c1, c2] = pair;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 240'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${c1}'/><stop offset='1' stop-color='${c2}'/></linearGradient></defs><rect width='320' height='240' fill='url(#g)'/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function resolvePhotoThumbSrc(photo: PhotoItem): string {
  if (isTauriRuntime()) {
    // [OPTIMASI-#5] Sertakan modifiedAt agar pembaruan foto menembus cache immutable.
    return getThumbnailUrl(photo.id, photo.modifiedAt);
  }
  if (isVideoItem(photo)) {
    return makeVideoPosterDataUri(photo.extension);
  }
  return makeDemoThumbDataUri(photo.id - 1);
}

const mockEditedDataUrls = new Map<number, string>();

/** Exact scenic landscape artwork from Vistra Viewer for browser demo mode, or WebM data URI for videos. */
export function resolvePhotoFullSrc(photo: PhotoItem, version = 0): string {
  if (isTauriRuntime()) {
    return getFullImageUrl(photo.id, photo.modifiedAt + version);
  }
  if (isVideoItem(photo)) {
    return DEMO_VIDEO_DATA_URI;
  }
  const overridden = mockEditedDataUrls.get(photo.id);
  if (overridden) return overridden;
  const pair = DEMO_GRADIENTS[(photo.id - 1) % DEMO_GRADIENTS.length] ?? ["#1F3A5F", "#F4A261"];
  const top = photo.id === 1 ? "#1F3A5F" : pair[0];
  const bottom = photo.id === 1 ? "#F4A261" : pair[1];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='1400' height='880' viewBox='0 0 700 440'><defs><linearGradient id='sk' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${top}'/><stop offset='.7' stop-color='${bottom}'/></linearGradient></defs><rect width='700' height='440' fill='url(#sk)'/><circle cx='520' cy='130' r='28' fill='#FFE3B0'/><path d='M0 440V300l120-110 90 80 130-150 160 170 70-60 130 110v100z' fill='#1B2430'/><path d='M0 440V360l160-60 140 50 150-70 250 80v80z' fill='#0F141B'/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// In-memory demo store for pure browser / Playwright verification outside Tauri desktop host
const dec3 = new Date(2026, 11, 3, 10, 30, 0).getTime();
const dec1 = new Date(2026, 11, 1, 15, 15, 0).getTime();
const nov18 = new Date(2026, 10, 18, 9, 0, 0).getTime();

let mockFolders: LibraryFolder[] = [
  { id: 1, path: "D:\\Foto\\Liburan", name: "Liburan", addedAt: dec3, photoCount: 14 },
  { id: 2, path: "C:\\Users\\Reza\\Pictures", name: "Pictures", addedAt: dec1, photoCount: 8 },
];

let mockPhotos: PhotoItem[] = [
  ...Array.from({ length: 14 }, (_, i) => ({
    id: i + 1,
    folderId: 1,
    path: `D:\\Foto\\Liburan\\IMG_${2040 + i}.jpg`,
    fileName: `IMG_${2040 + i}.jpg`,
    extension: "jpg",
    sizeBytes: 2_400_000 + i * 120_000,
    width: 4032,
    height: 3024,
    orientation: 1,
    takenAt: dec3 - i * 60_000,
    modifiedAt: dec3 - i * 60_000,
    isFavorite: i === 1 || i === 4,
    rating: i < 5 ? 5 : 4,
    cameraMake: i % 3 === 0 ? "Sony" : "Fujifilm",
    cameraModel: i % 3 === 0 ? "Sony A7 IV" : "X-T5",
  })),
  ...Array.from({ length: 5 }, (_, i) => ({
    id: 15 + i,
    folderId: 2,
    path: `C:\\Users\\Reza\\Pictures\\PANO_${101 + i}.png`,
    fileName: `PANO_${101 + i}.png`,
    extension: "png",
    sizeBytes: 3_100_000 + i * 95_000,
    width: 3840,
    height: 2160,
    orientation: 1,
    takenAt: dec1 - i * 60_000,
    modifiedAt: dec1 - i * 60_000,
    isFavorite: i === 0,
    rating: 4,
    cameraMake: "Canon",
    cameraModel: "EOS R6",
  })),
  ...Array.from({ length: 3 }, (_, i) => ({
    id: 20 + i,
    folderId: 2,
    path: `C:\\Users\\Reza\\Pictures\\SENJA_${301 + i}.webp`,
    fileName: `SENJA_${301 + i}.webp`,
    extension: "webp",
    sizeBytes: 1_850_000 + i * 70_000,
    width: 3000,
    height: 2000,
    orientation: 1,
    takenAt: nov18 - i * 60_000,
    modifiedAt: nov18 - i * 60_000,
    isFavorite: false,
    rating: 3,
    cameraMake: "Sony",
    cameraModel: "ZV-E10",
  })),
  {
    id: 23,
    folderId: 2,
    path: "C:\\Users\\Reza\\Pictures\\POTRET_401.jfif",
    fileName: "POTRET_401.jfif",
    extension: "jfif",
    sizeBytes: 1_420_000,
    width: 2400,
    height: 1600,
    orientation: 1,
    takenAt: nov18 - 300_000,
    modifiedAt: nov18 - 300_000,
    isFavorite: false,
    rating: 4,
    cameraMake: "Nikon",
    cameraModel: "Z6 II",
  },
  {
    id: 24,
    folderId: 2,
    path: "C:\\Users\\Reza\\Pictures\\HDR_402.aviv",
    fileName: "HDR_402.aviv",
    extension: "aviv",
    sizeBytes: 980_000,
    width: 3840,
    height: 2160,
    orientation: 1,
    takenAt: nov18 - 360_000,
    modifiedAt: nov18 - 360_000,
    isFavorite: true,
    rating: 5,
    cameraMake: "Apple",
    cameraModel: "iPhone 16 Pro",
  },
  {
    id: 25,
    folderId: 2,
    path: "C:\\Users\\Reza\\Pictures\\VEKTOR_403.svg",
    fileName: "VEKTOR_403.svg",
    extension: "svg",
    sizeBytes: 18_400,
    width: 1024,
    height: 768,
    orientation: 1,
    takenAt: nov18 - 420_000,
    modifiedAt: nov18 - 420_000,
    isFavorite: false,
    rating: 4,
    cameraMake: null,
    cameraModel: null,
  },
  {
    id: 26,
    folderId: 1,
    path: "D:\\Foto\\Liburan\\DEMO_CLIP_01.mp4",
    fileName: "DEMO_CLIP_01.mp4",
    extension: "mp4",
    sizeBytes: 14_200_000,
    width: 1920,
    height: 1080,
    orientation: 1,
    takenAt: dec3 - 480_000,
    modifiedAt: dec3 - 480_000,
    isFavorite: true,
    rating: 5,
    cameraMake: "Sony",
    cameraModel: "ZV-E10",
    durationMs: 92_000,
  },
  {
    id: 27,
    folderId: 2,
    path: "C:\\Users\\Reza\\Pictures\\SCREEN_REC_02.webm",
    fileName: "SCREEN_REC_02.webm",
    extension: "webm",
    sizeBytes: 8_450_000,
    width: 1920,
    height: 1080,
    orientation: 1,
    takenAt: dec1 - 540_000,
    modifiedAt: dec1 - 540_000,
    isFavorite: false,
    rating: 4,
    cameraMake: null,
    cameraModel: null,
    durationMs: 47_000,
  },
  {
    id: 28,
    folderId: 2,
    path: "C:\\Users\\Reza\\Pictures\\MOVIE_03.mkv",
    fileName: "MOVIE_03.mkv",
    extension: "mkv",
    sizeBytes: 42_600_000,
    width: 3840,
    height: 2160,
    orientation: 1,
    takenAt: nov18 - 600_000,
    modifiedAt: nov18 - 600_000,
    isFavorite: false,
    rating: 4,
    cameraMake: null,
    cameraModel: null,
    durationMs: 3_725_000,
  },
];

// Optional browser-only seed via ?mockCount=N for automated stress/performance verification
if (typeof window !== "undefined" && !isTauriRuntime()) {
  const rawCount = new URLSearchParams(window.location.search).get("mockCount");
  const requested = rawCount ? Number(rawCount) : 0;
  if (Number.isFinite(requested) && requested > mockPhotos.length && requested <= 20_000) {
    const baseLen = mockPhotos.length;
    const extra: PhotoItem[] = [];
    for (let idx = baseLen; idx < requested; idx++) {
      const dayOffset = Math.floor(idx / 30) * 86_400_000;
      extra.push({
        id: idx + 1,
        folderId: (idx % 2) + 1,
        path: `D:\\Foto\\Liburan\\BULK_${idx + 1}.jpg`,
        fileName: `BULK_${idx + 1}.jpg`,
        extension: idx % 5 === 0 ? "png" : "jpg",
        sizeBytes: 1_800_000 + (idx % 50) * 20_000,
        width: 4032,
        height: 3024,
        orientation: 1,
        takenAt: dec3 - dayOffset - (idx % 30) * 60_000,
        modifiedAt: dec3 - dayOffset,
        isFavorite: idx % 17 === 0,
        rating: (idx % 5) + 1,
        cameraMake: idx % 2 === 0 ? "Sony" : "Canon",
        cameraModel: idx % 2 === 0 ? "Sony A7 IV" : "EOS R6",
      });
    }
    mockPhotos = [...mockPhotos, ...extra];
  }
}

let mockAlbums: AlbumItem[] = [
  { id: 1, name: "Liburan Bromo", coverPhotoId: 1, photoCount: 4, createdAt: dec3 },
  { id: 2, name: "Arsitektur", coverPhotoId: 15, photoCount: 2, createdAt: dec1 },
];

const mockAlbumMembership = new Map<number, Set<number>>([
  [1, new Set([1, 2, 3, 4])],
  [2, new Set([15, 16])],
]);

function recalculateAlbumCounts(): void {
  mockAlbums = mockAlbums.map((a) => {
    const members = mockAlbumMembership.get(a.id);
    return { ...a, photoCount: members ? members.size : 0 };
  });
}

export const libraryAdapter = {
  async listFolders(): Promise<readonly LibraryFolder[]> {
    if (isTauriRuntime()) return listLibraryFolders();
    return mockFolders.map((f) => ({
      ...f,
      photoCount: mockPhotos.filter((p) => p.folderId === f.id).length,
    }));
  },

  async addFolder(path: string): Promise<LibraryFolder> {
    if (isTauriRuntime()) return addLibraryFolder(path);
    const id = mockFolders.reduce((m, f) => Math.max(m, f.id), 0) + 1;
    const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    const created: LibraryFolder = {
      id,
      path,
      name,
      addedAt: Date.now(),
      photoCount: 0,
    };
    mockFolders = [...mockFolders, created];
    return created;
  },

  async removeFolder(folderId: number): Promise<void> {
    if (isTauriRuntime()) return removeLibraryFolder(folderId);
    mockFolders = mockFolders.filter((f) => f.id !== folderId);
    mockPhotos = mockPhotos.filter((p) => p.folderId !== folderId);
  },

  async scanLibrary(folderId?: number): Promise<ScanSummary> {
    if (isTauriRuntime()) return scanLibrary(folderId);
    return { indexed: mockPhotos.length, removed: 0, thumbnailsGenerated: mockPhotos.length };
  },

  async queryPhotos(query: PhotoQuery): Promise<PhotoQueryResult> {
    if (isTauriRuntime()) return queryLibraryPhotos(query);

    let items = [...mockPhotos];
    if (query.folderId !== undefined) {
      items = items.filter((p) => p.folderId === query.folderId);
    }
    if (query.albumId !== undefined) {
      const members = mockAlbumMembership.get(query.albumId);
      items = items.filter((p) => members?.has(p.id) ?? false);
    }
    if (query.favoritesOnly) {
      items = items.filter((p) => p.isFavorite);
    }
    if (query.minRating && query.minRating > 0) {
      items = items.filter((p) => p.rating >= (query.minRating ?? 0));
    }
    if (query.extensions !== undefined) {
      const extSet = new Set(query.extensions.map((e) => e.toLowerCase()));
      items = items.filter((p) => extSet.has(p.extension.toLowerCase()));
    }
    if (query.search && query.search.trim().length > 0) {
      const q = query.search.trim().toLowerCase();
      items = items.filter(
        (p) =>
          p.fileName.toLowerCase().includes(q) ||
          (p.cameraMake ?? "").toLowerCase().includes(q) ||
          (p.cameraModel ?? "").toLowerCase().includes(q),
      );
    }

    const sortBy = query.sortBy ?? "takenAt";
    const dir = query.sortDir === "asc" ? 1 : -1;
    items.sort((a, b) => {
      if (sortBy === "fileName") return a.fileName.localeCompare(b.fileName) * dir;
      if (sortBy === "sizeBytes") return (a.sizeBytes - b.sizeBytes) * dir;
      if (sortBy === "modifiedAt") return (a.modifiedAt - b.modifiedAt) * dir;
      return (a.takenAt - b.takenAt) * dir;
    });

    const total = items.length;
    const offset = Math.max(0, query.offset ?? 0);
    const limit = query.limit ?? total;
    const sliced = items.slice(offset, offset + limit);
    return { items: sliced, total };
  },

  async toggleFavorite(photoId: number, favorite: boolean): Promise<void> {
    if (isTauriRuntime()) return toggleFavorite(photoId, favorite);
    mockPhotos = mockPhotos.map((p) => (p.id === photoId ? { ...p, isFavorite: favorite } : p));
  },

  async listAlbums(): Promise<readonly AlbumItem[]> {
    if (isTauriRuntime()) return listAlbums();
    recalculateAlbumCounts();
    return mockAlbums;
  },

  async createAlbum(name: string): Promise<AlbumItem> {
    if (isTauriRuntime()) return createAlbum(name);
    const id = mockAlbums.reduce((m, a) => Math.max(m, a.id), 0) + 1;
    const item: AlbumItem = {
      id,
      name: name.trim(),
      coverPhotoId: null,
      photoCount: 0,
      createdAt: Date.now(),
    };
    mockAlbums = [item, ...mockAlbums];
    mockAlbumMembership.set(id, new Set());
    return item;
  },

  async renameAlbum(albumId: number, name: string): Promise<void> {
    if (isTauriRuntime()) return renameAlbum(albumId, name);
    mockAlbums = mockAlbums.map((a) => (a.id === albumId ? { ...a, name: name.trim() } : a));
  },

  async deleteAlbum(albumId: number): Promise<void> {
    if (isTauriRuntime()) return deleteAlbum(albumId);
    mockAlbums = mockAlbums.filter((a) => a.id !== albumId);
    mockAlbumMembership.delete(albumId);
  },

  async setAlbumCover(albumId: number, photoId: number | null): Promise<void> {
    if (isTauriRuntime()) return setAlbumCover(albumId, photoId);
    mockAlbums = mockAlbums.map((a) => (a.id === albumId ? { ...a, coverPhotoId: photoId } : a));
  },

  async addToAlbum(albumId: number, photoIds: readonly number[]): Promise<void> {
    if (isTauriRuntime()) return addToAlbum(albumId, photoIds);
    const set = mockAlbumMembership.get(albumId) ?? new Set<number>();
    photoIds.forEach((id) => set.add(id));
    mockAlbumMembership.set(albumId, set);
    recalculateAlbumCounts();
  },

  async removeFromAlbum(albumId: number, photoIds: readonly number[]): Promise<void> {
    if (isTauriRuntime()) return removeFromAlbum(albumId, photoIds);
    const set = mockAlbumMembership.get(albumId);
    if (set) {
      photoIds.forEach((id) => set.delete(id));
      recalculateAlbumCounts();
    }
  },

  async batchRename(photoIds: readonly number[], prefix: string): Promise<number> {
    if (isTauriRuntime()) return batchRenamePhotos(photoIds, prefix);
    const idOrder = new Map<number, number>();
    photoIds.forEach((id, i) => idOrder.set(id, i + 1));
    mockPhotos = mockPhotos.map((p) => {
      const seq = idOrder.get(p.id);
      if (seq === undefined) return p;
      const newName = `${prefix}_${String(seq).padStart(3, "0")}.${p.extension}`;
      return { ...p, fileName: newName };
    });
    return photoIds.length;
  },

  async deletePhotos(photoIds: readonly number[]): Promise<number> {
    if (isTauriRuntime()) return deletePhotos(photoIds);
    const del = new Set(photoIds);
    const before = mockPhotos.length;
    mockPhotos = mockPhotos.filter((p) => !del.has(p.id));
    return before - mockPhotos.length;
  },

  async copyPhotos(photoIds: readonly number[], destDir: string): Promise<number> {
    if (isTauriRuntime()) return copyPhotosToDir(photoIds, destDir);
    return photoIds.length;
  },

  async movePhotos(photoIds: readonly number[], destDir: string): Promise<number> {
    if (isTauriRuntime()) return movePhotosToDir(photoIds, destDir);
    return photoIds.length;
  },

  async openInExplorer(target: OpenInExplorerTarget): Promise<void> {
    if (isTauriRuntime()) return openInExplorer(target);
  },

  async openExternalPlayer(photoId: number): Promise<void> {
    if (isTauriRuntime()) return openExternalPlayer(photoId);
  },

  async saveVideoFrame(path: string, bytes: Uint8Array | readonly number[]): Promise<string> {
    if (isTauriRuntime()) return saveVideoFrame(path, bytes);
    return path;
  },

  async getVideoSubtitles(photoId: number): Promise<readonly SubtitleTrack[]> {
    if (isTauriRuntime()) return getVideoSubtitles(photoId);
    const item = mockPhotos.find((p) => p.id === photoId);
    if (!item || item.extension.toLowerCase() !== "mkv") return [];
    return [
      {
        id: "mkv-2",
        label: "Indonesia (IND)",
        language: "ind",
        format: "S_TEXT/ASS",
        cues: [
          { startSec: 0.05, endSec: 0.9, text: "Subtitel MKV aktif · Contoh dialog baris pertama" },
          { startSec: 0.9, endSec: 1.5, text: "Dialog kedua pada klip video" },
        ],
      },
    ];
  },

  async getVideoChapters(photoId: number): Promise<readonly VideoChapter[]> {
    if (isTauriRuntime()) return getVideoChapters(photoId);
    const item = mockPhotos.find((p) => p.id === photoId);
    if (!item || item.extension.toLowerCase() !== "mkv") return [];
    return [
      { title: "Intro", startSec: 0 },
      { title: "Scene 1", startSec: 0.7 },
    ];
  },

  async setVideoDurationMs(photoId: number, durationMs: number): Promise<void> {
    if (isTauriRuntime()) return setVideoDurationMs(photoId, durationMs);
    mockPhotos = mockPhotos.map((p) => (p.id === photoId ? { ...p, durationMs } : p));
  },

  async getVideoPlaybackState(photoId: number): Promise<VideoPlaybackState | null> {
    if (isTauriRuntime()) return getVideoPlaybackState(photoId);
    return mockPlaybackStates.get(photoId) ?? null;
  },

  async saveVideoPlaybackState(playbackState: VideoPlaybackState): Promise<void> {
    if (isTauriRuntime()) return saveVideoPlaybackState(playbackState);
    mockPlaybackStates.set(playbackState.photoId, playbackState);
  },

  async listVideoBookmarks(photoId: number): Promise<readonly VideoBookmark[]> {
    if (isTauriRuntime()) return listVideoBookmarks(photoId);
    return [...(mockBookmarks.get(photoId) ?? [])].sort((a, b) => a.timeSec - b.timeSec);
  },

  async addVideoBookmark(photoId: number, timeSec: number, label: string): Promise<VideoBookmark> {
    if (isTauriRuntime()) return addVideoBookmark(photoId, timeSec, label);
    const next: VideoBookmark = {
      id: ++mockBookmarkSeq,
      photoId,
      timeSec,
      label: label.trim() || "Bookmark",
      createdAt: Date.now(),
    };
    const existing = mockBookmarks.get(photoId) ?? [];
    mockBookmarks.set(photoId, [...existing, next]);
    return next;
  },

  async renameVideoBookmark(bookmarkId: number, label: string): Promise<void> {
    if (isTauriRuntime()) return renameVideoBookmark(bookmarkId, label);
    for (const [pid, items] of mockBookmarks.entries()) {
      mockBookmarks.set(
        pid,
        items.map((b) => (b.id === bookmarkId ? { ...b, label } : b)),
      );
    }
  },

  async deleteVideoBookmark(bookmarkId: number): Promise<void> {
    if (isTauriRuntime()) return deleteVideoBookmark(bookmarkId);
    for (const [pid, items] of mockBookmarks.entries()) {
      mockBookmarks.set(
        pid,
        items.filter((b) => b.id !== bookmarkId),
      );
    }
  },

  async loadSubtitleFile(path: string): Promise<SubtitleTrack> {
    if (isTauriRuntime()) return loadSubtitleFile(path);
    const fileName = path.split(/[\\/]/).pop() ?? "custom.srt";
    return {
      id: `manual-${Date.now()}`,
      label: `${fileName} · .SRT`,
      language: "ext",
      format: "SRT",
      cues: [
        { startSec: 0.05, endSec: 1.2, text: `Subtitel eksternal: ${fileName}` },
      ],
    };
  },

  async getFileAssociationStatus(): Promise<FileAssociationStatus> {
    if (isTauriRuntime()) return getFileAssociationStatus();
    const formats = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS].map((ext) => ({
      ext,
      kind: (VIDEO_EXTENSIONS as readonly string[]).includes(ext)
        ? ("video" as const)
        : ("image" as const),
      registered: mockFileAssocRegistered,
      isDefault: false,
    }));
    return {
      totalCount: formats.length,
      registeredCount: mockFileAssocRegistered ? formats.length : 0,
      defaultCount: 0,
      formats,
    };
  },

  async registerFileAssociations(): Promise<FileAssociationStatus> {
    if (isTauriRuntime()) return registerFileAssociations();
    mockFileAssocRegistered = true;
    return this.getFileAssociationStatus();
  },

  async openWindowsDefaultApps(): Promise<FileAssociationStatus> {
    if (isTauriRuntime()) return openWindowsDefaultApps();
    mockFileAssocRegistered = true;
    return this.getFileAssociationStatus();
  },

  async getPhotoDetail(photoId: number): Promise<PhotoDetail> {
    if (isTauriRuntime()) return getPhotoDetail(photoId);
    const found = mockPhotos.find((p) => p.id === photoId) ?? mockPhotos[0];
    if (!found) {
      throw new Error("Photo not found");
    }
    return {
      ...found,
      lensModel: "35 mm f/1.8",
      iso: 100,
      aperture: "f/8",
      shutterSpeed: "1/250",
      focalLength: "35 mm",
      gpsLat: -7.9425,
      gpsLng: 112.953,
      description: null,
      tags: mockTags.get(found.id) ?? ["Gunung", "Liburan"],
    };
  },

  async setPhotoRating(photoId: number, rating: number): Promise<void> {
    if (isTauriRuntime()) return setPhotoRating(photoId, rating);
    mockPhotos = mockPhotos.map((p) => (p.id === photoId ? { ...p, rating } : p));
  },

  async setPhotoTags(photoId: number, tags: readonly string[]): Promise<void> {
    if (isTauriRuntime()) return setPhotoTags(photoId, tags);
    mockTags.set(photoId, [...tags]);
  },

  async renamePhoto(photoId: number, newName: string): Promise<string> {
    if (isTauriRuntime()) return renamePhoto(photoId, newName);
    mockPhotos = mockPhotos.map((p) => (p.id === photoId ? { ...p, fileName: newName } : p));
    return newName;
  },

  async saveViewerTransform(
    photoId: number,
    rotateQuarterTurns: number,
    flipH: boolean,
    flipV: boolean,
  ): Promise<PhotoItem> {
    if (isTauriRuntime()) {
      return saveViewerTransform(photoId, rotateQuarterTurns, flipH, flipV);
    }
    const found = mockPhotos.find((p) => p.id === photoId) ?? mockPhotos[0];
    if (!found) throw new Error("Photo not found");
    return found;
  },

  async exportPhotoCopy(photoId: number, destPath: string): Promise<void> {
    if (isTauriRuntime()) return exportPhotoCopy(photoId, destPath);
  },

  async openExternalPath(path: string): Promise<PhotoItem> {
    if (isTauriRuntime()) return openExternalPath(path);
    const created: PhotoItem = {
      id: Date.now(),
      folderId: 1,
      path,
      fileName: path.split(/[\\/]/).pop() ?? "external.jpg",
      extension: "jpg",
      sizeBytes: 2_000_000,
      width: 4032,
      height: 3024,
      orientation: 1,
      takenAt: Date.now(),
      modifiedAt: Date.now(),
      isFavorite: false,
      rating: 0,
      cameraMake: "Sony",
      cameraModel: "Sony A7 IV",
    };
    mockPhotos = [created, ...mockPhotos];
    return created;
  },

  async setDesktopWallpaper(photoId: number): Promise<void> {
    if (isTauriRuntime()) return setDesktopWallpaper(photoId);
  },

  async copyImageToClipboard(photoId: number): Promise<void> {
    if (isTauriRuntime()) return copyImageToClipboard(photoId);
  },

  async copyRgbaToClipboard(
    width: number,
    height: number,
    rgba: Uint8Array | Uint8ClampedArray,
  ): Promise<void> {
    if (isTauriRuntime()) return copyRgbaToClipboard(width, height, rgba);
  },

  async scanAllPcPhotos(): Promise<ScanSummary> {
    if (isTauriRuntime()) return scanAllPcPhotos();
    const downloadsId = 3;
    if (!mockFolders.some((f) => f.id === downloadsId)) {
      mockFolders = [
        ...mockFolders,
        {
          id: downloadsId,
          path: "C:\\Users\\Administrator\\Downloads",
          name: "Downloads",
          addedAt: Date.now(),
          photoCount: 3,
        },
      ];
      mockPhotos = [
        ...mockPhotos,
        {
          id: 101,
          folderId: downloadsId,
          path: "C:\\Users\\Administrator\\Downloads\\PC_SCAN_1.jfif",
          fileName: "PC_SCAN_1.jfif",
          extension: "jfif",
          sizeBytes: 1_120_000,
          width: 2048,
          height: 1365,
          orientation: 1,
          takenAt: dec3 - 900_000,
          modifiedAt: dec3 - 900_000,
          isFavorite: false,
          rating: 4,
          cameraMake: "Sony",
          cameraModel: "A7C II",
        },
        {
          id: 102,
          folderId: downloadsId,
          path: "C:\\Users\\Administrator\\Downloads\\PC_SCAN_2.aviv",
          fileName: "PC_SCAN_2.aviv",
          extension: "aviv",
          sizeBytes: 780_000,
          width: 2560,
          height: 1440,
          orientation: 1,
          takenAt: dec3 - 960_000,
          modifiedAt: dec3 - 960_000,
          isFavorite: false,
          rating: 5,
          cameraMake: "Google",
          cameraModel: "Pixel 9 Pro",
        },
        {
          id: 103,
          folderId: downloadsId,
          path: "C:\\Users\\Administrator\\Downloads\\PC_SCAN_3.svg",
          fileName: "PC_SCAN_3.svg",
          extension: "svg",
          sizeBytes: 12_200,
          width: 800,
          height: 600,
          orientation: 1,
          takenAt: dec3 - 1_020_000,
          modifiedAt: dec3 - 1_020_000,
          isFavorite: false,
          rating: 3,
          cameraMake: null,
          cameraModel: null,
        },
      ];
    }
    return {
      indexed: mockPhotos.length,
      removed: 0,
      thumbnailsGenerated: 3,
    };
  },

  async cancelPcScan(): Promise<void> {
    if (isTauriRuntime()) return cancelPcScan();
  },

  applyMockEditedResult(photoId: number, dataUrl: string, width: number, height: number): void {
    if (isTauriRuntime()) return;
    mockEditedDataUrls.set(photoId, dataUrl);
    mockPhotos = mockPhotos.map((p) =>
      p.id === photoId ? { ...p, width, height, modifiedAt: Date.now() } : p,
    );
  },
};

const mockTags = new Map<number, string[]>();
const mockPlaybackStates = new Map<number, VideoPlaybackState>();
const mockBookmarks = new Map<number, VideoBookmark[]>();
let mockBookmarkSeq = 100;

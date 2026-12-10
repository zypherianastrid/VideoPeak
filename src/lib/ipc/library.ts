import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./window";

export interface LibraryFolder {
  readonly id: number;
  readonly path: string;
  readonly name: string;
  readonly addedAt: number;
  readonly photoCount: number;
  readonly recursive?: boolean;
}

export interface PhotoItem {
  readonly id: number;
  readonly folderId: number;
  readonly path: string;
  readonly fileName: string;
  readonly extension: string;
  readonly sizeBytes: number;
  readonly width: number;
  readonly height: number;
  readonly orientation: number;
  readonly takenAt: number;
  readonly modifiedAt: number;
  readonly isFavorite: boolean;
  readonly rating: number;
  readonly cameraMake: string | null;
  readonly cameraModel: string | null;
}

export interface PhotoDetail extends PhotoItem {
  readonly lensModel: string | null;
  readonly iso: number | null;
  readonly aperture: string | null;
  readonly shutterSpeed: string | null;
  readonly focalLength: string | null;
  readonly gpsLat: number | null;
  readonly gpsLng: number | null;
  readonly description: string | null;
  readonly tags: readonly string[];
}

export type PhotoSortField = "takenAt" | "modifiedAt" | "fileName" | "sizeBytes";
export type SortDirection = "asc" | "desc";

export interface PhotoQuery {
  readonly folderId?: number;
  readonly albumId?: number;
  readonly favoritesOnly?: boolean;
  readonly search?: string;
  readonly extensions?: readonly string[];
  readonly minRating?: number;
  readonly tag?: string;
  readonly sortBy?: PhotoSortField;
  readonly sortDir?: SortDirection;
  readonly limit?: number;
  readonly offset?: number;
}

export interface PhotoQueryResult {
  readonly items: readonly PhotoItem[];
  readonly total: number;
}

export interface AlbumItem {
  readonly id: number;
  readonly name: string;
  readonly coverPhotoId: number | null;
  readonly photoCount: number;
  readonly createdAt: number;
}

export interface SubtitleCue {
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
}

export interface SubtitleTrack {
  readonly id: string;
  readonly label: string;
  readonly language: string;
  readonly format: string;
  readonly cues: readonly SubtitleCue[];
}

export interface FormatAssociationInfo {
  readonly ext: string;
  readonly kind: "image" | "video";
  readonly registered: boolean;
  readonly isDefault: boolean;
}

export interface FileAssociationStatus {
  readonly totalCount: number;
  readonly registeredCount: number;
  readonly defaultCount: number;
  readonly formats: readonly FormatAssociationInfo[];
}

export interface CacheInfo {
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly cacheDir: string;
}

export interface IndexProgressEvent {
  readonly scanned: number;
  readonly total: number;
  readonly folderPath: string;
}

export interface LibraryChangedEvent {
  readonly kind: "created" | "modified" | "removed";
  readonly paths: readonly string[];
}

export interface ScanSummary {
  readonly indexed: number;
  readonly removed: number;
  readonly thumbnailsGenerated: number;
}

export interface PcScanProgressEvent {
  readonly scannedDirs: number;
  readonly foundPhotos: number;
  readonly indexed: number;
  readonly currentPath: string;
  readonly done: boolean;
  readonly cancelled: boolean;
}

/**
 * Builds a custom-protocol URL for cached thumbnails without base64 overhead.
 * On Windows WebView2, Tauri 2 maps `photopeak://` requests to `http://photopeak.localhost/...`.
 */
export function getThumbnailUrl(photoId: number, cacheBust?: number): string {
  const query = cacheBust !== undefined ? `?v=${cacheBust}` : "";
  if (isTauriRuntime()) {
    return `http://mediapeak.localhost/thumb/${photoId}${query}`;
  }
  return `/__mock__/thumb/${photoId}${query}`;
}

/**
 * Builds a custom-protocol URL for full-resolution images and range-streamed videos.
 */
export function getFullImageUrl(photoId: number, cacheBust?: number): string {
  const query = cacheBust !== undefined ? `?v=${cacheBust}` : "";
  if (isTauriRuntime()) {
    return `http://mediapeak.localhost/image/${photoId}${query}`;
  }
  return `/__mock__/image/${photoId}${query}`;
}

export async function addLibraryFolder(path: string): Promise<LibraryFolder> {
  return invoke<LibraryFolder>("add_library_folder", { path });
}

export async function removeLibraryFolder(folderId: number): Promise<void> {
  await invoke("remove_library_folder", { folderId });
}

export async function listLibraryFolders(): Promise<readonly LibraryFolder[]> {
  return invoke<LibraryFolder[]>("list_library_folders");
}

export async function scanLibrary(folderId?: number): Promise<ScanSummary> {
  return invoke<ScanSummary>("scan_library", { folderId: folderId ?? null });
}

export async function queryLibraryPhotos(query: PhotoQuery): Promise<PhotoQueryResult> {
  return invoke<PhotoQueryResult>("query_library_photos", { query });
}

export async function getPhotoDetail(photoId: number): Promise<PhotoDetail> {
  return invoke<PhotoDetail>("get_photo_detail", { photoId });
}

export async function toggleFavorite(photoId: number, favorite: boolean): Promise<void> {
  await invoke("toggle_favorite", { photoId, favorite });
}

export async function setPhotoRating(photoId: number, rating: number): Promise<void> {
  await invoke("set_photo_rating", { photoId, rating });
}

export async function setPhotoTags(photoId: number, tags: readonly string[]): Promise<void> {
  await invoke("set_photo_tags", { photoId, tags });
}

export async function listAlbums(): Promise<readonly AlbumItem[]> {
  return invoke<AlbumItem[]>("list_albums");
}

export async function createAlbum(name: string): Promise<AlbumItem> {
  return invoke<AlbumItem>("create_album", { name });
}

export async function renameAlbum(albumId: number, name: string): Promise<void> {
  await invoke("rename_album", { albumId, name });
}

export async function deleteAlbum(albumId: number): Promise<void> {
  await invoke("delete_album", { albumId });
}

export async function addToAlbum(albumId: number, photoIds: readonly number[]): Promise<void> {
  await invoke("add_to_album", { albumId, photoIds });
}

export async function removeFromAlbum(albumId: number, photoIds: readonly number[]): Promise<void> {
  await invoke("remove_from_album", { albumId, photoIds });
}

export async function getCacheInfo(): Promise<CacheInfo> {
  return invoke<CacheInfo>("get_cache_info");
}

export async function clearCache(): Promise<void> {
  await invoke("clear_cache");
}

export async function setAlbumCover(albumId: number, photoId: number | null): Promise<void> {
  await invoke("set_album_cover", { albumId, photoId });
}

export async function deletePhotos(photoIds: readonly number[]): Promise<number> {
  return invoke<number>("delete_photos", { photoIds });
}

export async function renamePhoto(photoId: number, newName: string): Promise<string> {
  return invoke<string>("rename_photo", { photoId, newName });
}

export async function batchRenamePhotos(
  photoIds: readonly number[],
  prefix: string,
): Promise<number> {
  return invoke<number>("batch_rename_photos", { photoIds, prefix });
}

export async function copyPhotosToDir(
  photoIds: readonly number[],
  destDir: string,
): Promise<number> {
  return invoke<number>("copy_photos_to_dir", { photoIds, destDir });
}

export async function movePhotosToDir(
  photoIds: readonly number[],
  destDir: string,
): Promise<number> {
  return invoke<number>("move_photos_to_dir", { photoIds, destDir });
}

export async function openInExplorer(path: string): Promise<void> {
  await invoke("open_in_explorer", { path });
}

export async function openExternalPlayer(path: string): Promise<void> {
  await invoke("open_external_player", { path });
}

export async function getVideoSubtitles(photoId: number): Promise<readonly SubtitleTrack[]> {
  return invoke<SubtitleTrack[]>("get_video_subtitles", { photoId });
}

export async function loadSubtitleFile(path: string): Promise<SubtitleTrack> {
  return invoke<SubtitleTrack>("load_subtitle_file", { path });
}

export async function getFileAssociationStatus(): Promise<FileAssociationStatus> {
  return invoke<FileAssociationStatus>("get_file_association_status");
}

export async function registerFileAssociations(): Promise<FileAssociationStatus> {
  return invoke<FileAssociationStatus>("register_file_associations");
}

export async function openWindowsDefaultApps(): Promise<FileAssociationStatus> {
  return invoke<FileAssociationStatus>("open_windows_default_apps");
}

export async function saveViewerTransform(
  photoId: number,
  rotateQuarterTurns: number,
  flipH: boolean,
  flipV: boolean,
): Promise<PhotoItem> {
  return invoke<PhotoItem>("save_viewer_transform", {
    photoId,
    rotateQuarterTurns,
    flipH,
    flipV,
  });
}

export async function exportPhotoCopy(photoId: number, destPath: string): Promise<void> {
  await invoke("export_photo_copy", { photoId, destPath });
}

export async function openExternalPath(path: string): Promise<PhotoItem> {
  return invoke<PhotoItem>("open_external_path", { path });
}

export async function setDesktopWallpaper(photoId: number): Promise<void> {
  await invoke("set_desktop_wallpaper", { photoId });
}

export async function copyImageToClipboard(photoId: number): Promise<void> {
  await invoke("copy_image_to_clipboard", { photoId });
}

export async function copyRgbaToClipboard(
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray | readonly number[],
): Promise<void> {
  await invoke("copy_rgba_to_clipboard", {
    width,
    height,
    rgba: Array.isArray(rgba) ? rgba : Array.from(rgba),
  });
}

export async function scanAllPcPhotos(): Promise<ScanSummary> {
  return invoke<ScanSummary>("scan_all_pc_photos");
}

export async function cancelPcScan(): Promise<void> {
  await invoke("cancel_pc_scan");
}

export async function onPcScanProgress(
  handler: (event: PcScanProgressEvent) => void,
): Promise<UnlistenFn> {
  return listen<PcScanProgressEvent>("mediapeak://pc-scan-progress", (e) => handler(e.payload));
}

export async function onIndexProgress(
  handler: (event: IndexProgressEvent) => void,
): Promise<UnlistenFn> {
  return listen<IndexProgressEvent>("mediapeak://index-progress", (e) => handler(e.payload));
}

export async function onLibraryChanged(
  handler: (event: LibraryChangedEvent) => void,
): Promise<UnlistenFn> {
  return listen<LibraryChangedEvent>("mediapeak://library-changed", (e) => handler(e.payload));
}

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
  readonly durationMs?: number | null;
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

export interface VideoChapter {
  readonly title: string;
  readonly startSec: number;
}

export interface VideoPlaybackState {
  readonly photoId: number;
  readonly positionSec: number;
  readonly durationSec: number;
  readonly playbackRate: number;
  readonly aspectRatio: string;
  readonly cropMode: string;
  readonly subTrackId: string | null;
  readonly updatedAt: number;
}

export interface VideoBookmark {
  readonly id: number;
  readonly photoId: number;
  readonly timeSec: number;
  readonly label: string;
  readonly createdAt: number;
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
 * On Windows WebView2, Tauri 2 maps `vistra://` requests to `http://vistra.localhost/...`.
 */
export function getThumbnailUrl(photoId: number, cacheBust?: number): string {
  const query = cacheBust !== undefined ? `?v=${cacheBust}` : "";
  if (isTauriRuntime()) {
    return `http://vistra.localhost/thumb/${photoId}${query}`;
  }
  return `/__mock__/thumb/${photoId}${query}`;
}

/**
 * Builds a custom-protocol URL for full-resolution images and range-streamed videos.
 */
export function getFullImageUrl(photoId: number, cacheBust?: number): string {
  const query = cacheBust !== undefined ? `?v=${cacheBust}` : "";
  if (isTauriRuntime()) {
    return `http://vistra.localhost/image/${photoId}${query}`;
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

export interface OpenInExplorerTarget {
  readonly photoId?: number;
  readonly folderId?: number;
  readonly path?: string;
}

export async function openInExplorer(target: OpenInExplorerTarget): Promise<void> {
  await invoke("open_in_explorer", {
    photoId: target.photoId ?? null,
    folderId: target.folderId ?? null,
    path: target.path ?? null,
  });
}

export async function openExternalPlayer(photoId: number): Promise<void> {
  await invoke("open_external_player", { photoId });
}

export async function saveVideoFrame(
  path: string,
  bytes: Uint8Array | readonly number[],
): Promise<string> {
  return invoke<string>("save_video_frame", {
    path,
    bytes: Array.isArray(bytes) ? bytes : Array.from(bytes),
  });
}

export async function getVideoSubtitles(photoId: number): Promise<readonly SubtitleTrack[]> {
  return invoke<SubtitleTrack[]>("get_video_subtitles", { photoId });
}

export async function getVideoChapters(photoId: number): Promise<readonly VideoChapter[]> {
  return invoke<VideoChapter[]>("get_video_chapters", { photoId });
}

export async function setVideoDurationMs(photoId: number, durationMs: number): Promise<void> {
  await invoke("set_video_duration_ms", { photoId, durationMs });
}

export async function getVideoPlaybackState(photoId: number): Promise<VideoPlaybackState | null> {
  return invoke<VideoPlaybackState | null>("get_video_playback_state", { photoId });
}

export async function saveVideoPlaybackState(playbackState: VideoPlaybackState): Promise<void> {
  await invoke("save_video_playback_state", { playbackState });
}

export async function listVideoBookmarks(photoId: number): Promise<readonly VideoBookmark[]> {
  return invoke<VideoBookmark[]>("list_video_bookmarks", { photoId });
}

export async function addVideoBookmark(
  photoId: number,
  timeSec: number,
  label: string,
): Promise<VideoBookmark> {
  return invoke<VideoBookmark>("add_video_bookmark", { photoId, timeSec, label });
}

export async function renameVideoBookmark(bookmarkId: number, label: string): Promise<void> {
  await invoke("rename_video_bookmark", { bookmarkId, label });
}

export async function deleteVideoBookmark(bookmarkId: number): Promise<void> {
  await invoke("delete_video_bookmark", { bookmarkId });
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
  return listen<PcScanProgressEvent>("vistra://pc-scan-progress", (e) => handler(e.payload));
}

export async function onIndexProgress(
  handler: (event: IndexProgressEvent) => void,
): Promise<UnlistenFn> {
  return listen<IndexProgressEvent>("vistra://index-progress", (e) => handler(e.payload));
}

export async function onLibraryChanged(
  handler: (event: LibraryChangedEvent) => void,
): Promise<UnlistenFn> {
  return listen<LibraryChangedEvent>("vistra://library-changed", (e) => handler(e.payload));
}

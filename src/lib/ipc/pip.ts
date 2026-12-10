import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./window";

export interface PipWindowOptions {
  readonly photoId: number;
  readonly fileName: string;
  readonly currentTime: number;
  readonly playbackRate: number;
  readonly playing: boolean;
  readonly muted: boolean;
  readonly loopVideo: boolean;
  readonly subTrackId: string | null;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface PipSyncPayload {
  readonly photoId: number;
  readonly currentTime: number;
  readonly playing: boolean;
  readonly muted: boolean;
  readonly playbackRate: number;
  readonly restoreMain: boolean;
}

export function isPipModeUrl(search = typeof window !== "undefined" ? window.location.search : ""): boolean {
  const params = new URLSearchParams(search);
  return params.get("mode") === "pip";
}

export function parsePipQueryParams(
  search = typeof window !== "undefined" ? window.location.search : "",
): PipWindowOptions | null {
  const params = new URLSearchParams(search);
  if (params.get("mode") !== "pip") return null;

  const rawId = Number(params.get("photoId") ?? "0");
  if (!Number.isFinite(rawId) || rawId <= 0) return null;

  const rawTime = Number(params.get("currentTime") ?? "0");
  const rawRate = Number(params.get("rate") ?? "1");
  const subTrackId = params.get("subTrackId");

  return {
    photoId: Math.trunc(rawId),
    fileName: params.get("fileName") || "Video",
    currentTime: Number.isFinite(rawTime) && rawTime >= 0 ? rawTime : 0,
    playbackRate: Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1,
    playing: params.get("playing") === "true",
    muted: params.get("muted") === "true",
    loopVideo: params.get("loop") === "true",
    subTrackId: subTrackId && subTrackId.length > 0 ? subTrackId : null,
  };
}

export async function openPipWindow(options: PipWindowOptions): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_pip_window", { options });
}

export async function closePipWindow(sync: PipSyncPayload | null = null): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("close_pip_window", { sync });
}

export async function onPipClosed(
  handler: (payload: PipSyncPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PipSyncPayload>("mediapeak://pip-closed", (e) => handler(e.payload));
}

export async function onPipUpdate(
  handler: (options: PipWindowOptions) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<PipWindowOptions>("mediapeak://pip-update", (e) => handler(e.payload));
}

export async function onPipDestroyed(handler: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("mediapeak://pip-destroyed", () => handler());
}

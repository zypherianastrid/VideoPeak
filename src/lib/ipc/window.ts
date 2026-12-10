import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ResolvedTheme } from "../../stores/themeStore";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().minimize();
}

export async function toggleMaximizeWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  const win = getCurrentWindow();
  await win.toggleMaximize();
  return win.isMaximized();
}

export async function isWindowMaximized(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return getCurrentWindow().isMaximized();
}

export async function closeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().close();
}

export async function syncWindowTheme(theme: ResolvedTheme): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setTheme(theme);
  } catch {
    // Ignore unsupported platform theme calls
  }
}

export async function setWindowFullscreen(fullscreen: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setFullscreen(fullscreen);
  } catch {
    // Ignore unsupported fullscreen calls
  }
}

export async function subscribeWindowResize(
  onUpdate: (maximized: boolean) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const win = getCurrentWindow();
  const unlisten = await win.onResized(async () => {
    const maximized = await win.isMaximized();
    onUpdate(maximized);
  });
  return unlisten;
}

export async function getWindowsAccentColor(): Promise<string | null> {
  if (!isTauriRuntime()) {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("winAccent");
      if (param && /^#[0-9a-fA-F]{6}$/.test(param.trim())) {
        return param.trim().toLowerCase();
      }
    }
    return null;
  }
  try {
    return await invoke<string | null>("get_windows_accent_color");
  } catch {
    return null;
  }
}

export async function subscribeWindowsAccentChange(
  onChange: (hex: string) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  try {
    return await listen<string>("vistra://system-accent-changed", (event) => {
      if (typeof event.payload === "string") {
        onChange(event.payload);
      }
    });
  } catch {
    return () => {};
  }
}

export async function revealMainWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("reveal_main_window");
  } catch {
    try {
      await getCurrentWindow().show();
      await getCurrentWindow().setFocus();
    } catch {
      // Ignore fallback error
    }
  }
}

export async function setWindowMica(enabled: boolean, dark: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("set_window_mica", { enabled, dark });
  } catch {
    // Graceful no-op on Windows versions lacking DWM Mica
  }
}

import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useThemeSync } from "./hooks/useThemeSync";
import { AppShell } from "./components/layout/AppShell";
import { ErrorBoundary, ToastViewport } from "./components/ui";
import { onIndexProgress, onLibraryChanged, onPcScanProgress } from "./lib/ipc/library";
import { libraryAdapter } from "./lib/ipc/libraryAdapter";
import { isTauriRuntime, revealMainWindow } from "./lib/ipc/window";
import { useLibraryStore } from "./stores/libraryStore";
import { useToastStore } from "./stores/toastStore";
import { useViewerStore } from "./stores/viewerStore";

export function App() {
  useThemeSync();

  const loadInitial = useLibraryStore((s) => s.loadInitial);
  const refreshPhotos = useLibraryStore((s) => s.refreshPhotos);
  const refreshFoldersAndAlbums = useLibraryStore((s) => s.refreshFoldersAndAlbums);
  const setIndexProgress = useLibraryStore((s) => s.setIndexProgress);
  const setPcScanProgress = useLibraryStore((s) => s.setPcScanProgress);
  const openViewer = useViewerStore((s) => s.openViewer);

  useEffect(() => {
    const st = useLibraryStore.getState();
    if (!st.loading && st.photos.length === 0) {
      void loadInitial();
    }

    if (!isTauriRuntime()) return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    // Wait two animation frames so React + CSS are rasterized before showing HWND (zero white/black flash)
    const raf1 = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (active) void revealMainWindow();
      });
    });

    const openFirstExternalPath = async (paths: readonly string[]) => {
      const first = paths.find((p) => !p.startsWith("-"));
      if (!first) return;
      try {
        const photo = await libraryAdapter.openExternalPath(first);
        if (!active) return;
        await refreshFoldersAndAlbums();
        await refreshPhotos();
        await openViewer(photo.id);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Format berkas belum didukung";
        useToastStore.getState().push({
          title: `Gagal membuka berkas: ${message}`,
          tone: "danger",
        });
      }
    };

    void invoke<string[]>("get_launch_args").then((args) => {
      if (active && args.length > 0) {
        void openFirstExternalPath(args);
      }
    });

    void listen<string[]>("vistra://open-args", (e) => {
      if (active) void openFirstExternalPath(e.payload);
    }).then((fn) => {
      if (active) unlisteners.push(fn);
      else fn();
    });

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (active && event.payload.type === "drop") {
          void openFirstExternalPath(event.payload.paths);
        }
      })
      .then((fn) => {
        if (active) unlisteners.push(fn);
        else fn();
      });

    void onIndexProgress((evt) => {
      if (!active) return;
      setIndexProgress(evt.scanned >= evt.total ? null : evt);
    }).then((fn) => {
      if (active) unlisteners.push(fn);
      else fn();
    });

    void onPcScanProgress((evt) => {
      if (!active) return;
      setPcScanProgress(evt.done ? null : evt);
      if (evt.done) {
        void refreshFoldersAndAlbums();
        void refreshPhotos();
      }
    }).then((fn) => {
      if (active) unlisteners.push(fn);
      else fn();
    });

    let refreshTimer: number | null = null;
    void onLibraryChanged(() => {
      if (!active) return;
      // [OPTIMASI-#6] Debounce event watcher NTFS agar burst perubahan tidak memicu query berulang.
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        if (!active) return;
        useLibraryStore.getState().invalidateQueryCache();
        void refreshFoldersAndAlbums();
        void refreshPhotos();
      }, 220);
    }).then((fn) => {
      if (active) unlisteners.push(fn);
      else fn();
    });

    return () => {
      active = false;
      window.cancelAnimationFrame(raf1);
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      unlisteners.forEach((u) => u());
    };
  }, [
    loadInitial,
    openViewer,
    refreshFoldersAndAlbums,
    refreshPhotos,
    setIndexProgress,
    setPcScanProgress,
  ]);

  return (
    <ErrorBoundary section="Vistra">
      <AppShell />
      <ToastViewport />
    </ErrorBoundary>
  );
}

export default App;

import type { ReactNode } from "react";
import { TitleBar } from "./TitleBar";
import { Sidebar } from "./Sidebar";
import { ErrorBoundary } from "../ui";
import { ComponentShowcase } from "../../features/showcase/ComponentShowcase";
import { AlbumsView } from "../../features/gallery/AlbumsView";
import { FoldersView } from "../../features/gallery/FoldersView";
import { GalleryView } from "../../features/gallery/GalleryView";
import { SettingsView } from "../../features/settings/SettingsView";
import { CompareView } from "../../features/viewer/CompareView";
import { ViewerView } from "../../features/viewer/ViewerView";
import { EditorView } from "../../features/editor/EditorView";
import { useTranslation } from "../../i18n/useTranslation";
import { isVideoItem } from "../../lib/ipc/mediaTypes";
import { useEditorStore } from "../../stores/editorStore";
import { useLibraryStore } from "../../stores/libraryStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useThemeStore } from "../../stores/themeStore";
import { useViewerStore } from "../../stores/viewerStore";
import styles from "./AppShell.module.css";

interface AppShellProps {
  children?: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { t } = useTranslation();
  const activeNav = useThemeStore((s) => s.activeNav);
  const activePhotoId = useViewerStore((s) => s.activePhotoId);
  const viewerDetail = useViewerStore((s) => s.detail);
  const openViewer = useViewerStore((s) => s.openViewer);
  const photos = useLibraryStore((s) => s.photos);
  const editingPhotoId = useEditorStore((s) => s.editingPhotoId);
  const openEditor = useEditorStore((s) => s.openEditor);
  const comparePhotoIds = useSettingsStore((s) => s.comparePhotoIds);

  const activeMedia =
    activePhotoId !== null
      ? viewerDetail && viewerDetail.id === activePhotoId
        ? viewerDetail
        : photos.find((p) => p.id === activePhotoId)
      : undefined;
  const isImmersiveVideo =
    !children &&
    editingPhotoId === null &&
    comparePhotoIds === null &&
    activeMedia !== undefined &&
    isVideoItem(activeMedia);

  const isGalleryLayout =
    !children &&
    activePhotoId === null &&
    editingPhotoId === null &&
    comparePhotoIds === null &&
    (activeNav === "collection" ||
      activeNav === "favorites" ||
      activeNav === "folders" ||
      activeNav === "albums");

  return (
    <div className={styles.shell} data-testid="app-shell">
      <TitleBar immersiveVideo={isImmersiveVideo} />
      {editingPhotoId !== null && !children ? (
        <ErrorBoundary section="Editor">
          <EditorView />
        </ErrorBoundary>
      ) : comparePhotoIds !== null && !children ? (
        <ErrorBoundary section="Perbandingan">
          <CompareView />
        </ErrorBoundary>
      ) : activePhotoId !== null && !children ? (
        <ErrorBoundary section="Penampil">
          <ViewerView onEnterEditor={(p) => openEditor(p.id)} />
        </ErrorBoundary>
      ) : (
        <div className={styles.body}>
          <Sidebar />
          <div
            className={`${styles.main} ${isGalleryLayout ? styles.mainGallery : ""}`}
            role="main"
          >
            {children ? (
              children
            ) : activeNav === "collection" ? (
              <ErrorBoundary section="Koleksi">
                <GalleryView
                  key="collection"
                  title={t.nav.collection}
                  onOpenPhoto={(p) => void openViewer(p.id)}
                />
              </ErrorBoundary>
            ) : activeNav === "favorites" ? (
              <ErrorBoundary section="Favorit">
                <GalleryView
                  key="favorites"
                  title={t.nav.favorites}
                  favoritesMode
                  onOpenPhoto={(p) => void openViewer(p.id)}
                />
              </ErrorBoundary>
            ) : activeNav === "folders" ? (
              <ErrorBoundary section="Folder">
                <FoldersView key="folders" onOpenPhoto={(p) => void openViewer(p.id)} />
              </ErrorBoundary>
            ) : activeNav === "albums" ? (
              <ErrorBoundary section="Album">
                <AlbumsView key="albums" onOpenPhoto={(p) => void openViewer(p.id)} />
              </ErrorBoundary>
            ) : activeNav === "showcase" ? (
              <div key="showcase" className={styles.viewFade}>
                <ComponentShowcase />
              </div>
            ) : (
              <ErrorBoundary section="Pengaturan">
                <SettingsView key="settings" />
              </ErrorBoundary>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

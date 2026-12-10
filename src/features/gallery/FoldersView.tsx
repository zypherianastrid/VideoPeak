import { open as openDialog } from "../../lib/ipc/dialog";
import { Badge, Button, Icon, IconButton, TreeItem } from "../../components/ui";
import type { PhotoItem } from "../../lib/ipc/library";
import { libraryAdapter } from "../../lib/ipc/libraryAdapter";
import { isTauriRuntime } from "../../lib/ipc/window";
import { useLibraryStore } from "../../stores/libraryStore";
import { useToastStore } from "../../stores/toastStore";
import { GalleryView } from "./GalleryView";
import styles from "./LibraryViews.module.css";

interface FoldersViewProps {
  onOpenPhoto?: (photo: PhotoItem) => void;
}

function formatDisplayPath(raw: string): string {
  return raw.startsWith("\\\\?\\") ? raw.slice(4) : raw;
}

export function FoldersView({ onOpenPhoto }: FoldersViewProps) {
  const pushToast = useToastStore((s) => s.push);
  const folders = useLibraryStore((s) => s.folders);
  const selectedFolderId = useLibraryStore((s) => s.selectedFolderId);
  const pcScanning = useLibraryStore((s) => s.pcScanning);
  const setSelectedFolderId = useLibraryStore((s) => s.setSelectedFolderId);
  const addFolder = useLibraryStore((s) => s.addFolder);
  const removeFolder = useLibraryStore((s) => s.removeFolder);
  const scanAllPcPhotos = useLibraryStore((s) => s.scanAllPcPhotos);

  const selectedFolder = folders.find((f) => f.id === selectedFolderId);

  if (selectedFolder) {
    return (
      <GalleryView
        title={selectedFolder.name}
        onBackFilter={() => setSelectedFolderId(null)}
        {...(onOpenPhoto ? { onOpenPhoto } : {})}
      />
    );
  }

  const handleAddFolder = async () => {
    if (isTauriRuntime()) {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: "Tambah folder sumber",
      });
      if (typeof picked === "string") {
        const f = await addFolder(picked);
        pushToast({ title: `Folder "${f.name}" dipantau`, tone: "success" });
      }
      return;
    }
    const created = await addFolder("D:\\Foto\\Studio");
    pushToast({ title: `Folder "${created.name}" ditambahkan`, tone: "success" });
  };

  return (
    <div className={styles.root} data-testid="folders-view">
      <div className={styles.header}>
        <div className={styles.title}>Folder</div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button
            variant="secondary"
            icon="search"
            disabled={pcScanning}
            testId="folders-scan-pc-btn"
            onClick={() => {
              void scanAllPcPhotos().then((s) =>
                pushToast({ title: `${s.indexed} foto terdeteksi di PC`, tone: "success" }),
              );
            }}
          >
            Deteksi Semua Foto PC
          </Button>
          <Button variant="primary" icon="plus" onClick={() => void handleAddFolder()}>
            Tambah folder
          </Button>
        </div>
      </div>

      {folders.length === 0 ? (
        <div className={styles.emptyState} data-testid="folders-empty-state">
          <Icon name="folder" size={40} />
          <div className={styles.emptyTitle}>Tidak ada folder</div>
          <div className={styles.emptyHint}>
            Tambahkan folder sumber atau gunakan Deteksi Semua Foto PC untuk mengindeks media.
          </div>
          <div className={styles.emptyActions}>
            <Button
              variant="secondary"
              icon="search"
              disabled={pcScanning}
              onClick={() => {
                void scanAllPcPhotos().then((s) =>
                  pushToast({ title: `${s.indexed} foto terdeteksi di PC`, tone: "success" }),
                );
              }}
            >
              Deteksi Semua Foto PC
            </Button>
            <Button
              variant="primary"
              icon="plus"
              testId="folders-empty-cta"
              onClick={() => void handleAddFolder()}
            >
              Tambah folder
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.folderList} role="list" aria-label="Daftar folder sumber">
          {folders.map((folder) => (
            <div key={folder.id} role="listitem" className={styles.folderRow}>
              <div className={styles.folderInfoCol}>
                <div role="tree" aria-label={folder.name}>
                  <TreeItem
                    label={folder.name}
                    meta={`${folder.photoCount} foto`}
                    testId={`folder-tree-item-${folder.id}`}
                    onSelect={() => setSelectedFolderId(folder.id)}
                  />
                </div>
                <div className={styles.folderPath}>{formatDisplayPath(folder.path)}</div>
              </div>
              <div className={styles.rowActions}>
                <Badge>{folder.photoCount} item</Badge>
                <IconButton
                  icon="folder"
                  ariaLabel="Buka di File Explorer"
                  onClick={() => void libraryAdapter.openInExplorer({ folderId: folder.id })}
                />
                <IconButton
                  icon="trash"
                  ariaLabel="Hapus folder dari pustaka"
                  onClick={() => {
                    void removeFolder(folder.id).then(() =>
                      pushToast({
                        title: `Folder "${folder.name}" dihapus dari daftar`,
                        tone: "info",
                      }),
                    );
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

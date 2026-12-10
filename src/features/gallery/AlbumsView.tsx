import { useState } from "react";
import { Button, Dialog, Icon, IconButton, TextField } from "../../components/ui";
import { onActivateKey } from "../../components/ui/utils/keyboard";
import { DEMO_VIDEO_DATA_URI } from "../../lib/ipc/demoVideo";
import type { AlbumItem, PhotoItem } from "../../lib/ipc/library";
import { resolvePhotoFullSrc, resolvePhotoThumbSrc } from "../../lib/ipc/libraryAdapter";
import { isVideoItem } from "../../lib/ipc/mediaTypes";
import { isTauriRuntime } from "../../lib/ipc/window";
import { useLibraryStore } from "../../stores/libraryStore";
import { useToastStore } from "../../stores/toastStore";
import { GalleryView } from "./GalleryView";
import styles from "./LibraryViews.module.css";

interface AlbumsViewProps {
  onOpenPhoto?: (photo: PhotoItem) => void;
}

export function AlbumsView({ onOpenPhoto }: AlbumsViewProps) {
  const pushToast = useToastStore((s) => s.push);
  const albums = useLibraryStore((s) => s.albums);
  const photos = useLibraryStore((s) => s.photos);
  const selectedAlbumId = useLibraryStore((s) => s.selectedAlbumId);
  const setSelectedAlbumId = useLibraryStore((s) => s.setSelectedAlbumId);
  const createAlbum = useLibraryStore((s) => s.createAlbum);
  const renameAlbum = useLibraryStore((s) => s.renameAlbum);
  const deleteAlbum = useLibraryStore((s) => s.deleteAlbum);

  const [createOpen, setCreateOpen] = useState(false);
  const [albumName, setAlbumName] = useState("");
  const [renamingAlbum, setRenamingAlbum] = useState<AlbumItem | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [videoCoverFallbackIds, setVideoCoverFallbackIds] = useState<Record<number, true>>({});

  const activeAlbum = albums.find((a) => a.id === selectedAlbumId);
  if (activeAlbum) {
    return (
      <GalleryView
        title={activeAlbum.name}
        onBackFilter={() => setSelectedAlbumId(null)}
        {...(onOpenPhoto ? { onOpenPhoto } : {})}
      />
    );
  }

  return (
    <div className={styles.root} data-testid="albums-view">
      <div className={styles.header}>
        <div className={styles.title}>Album</div>
        <Button
          variant="primary"
          icon="plus"
          testId="create-album-btn"
          onClick={() => {
            setAlbumName("");
            setCreateOpen(true);
          }}
        >
          Buat album
        </Button>
      </div>

      {albums.length === 0 ? (
        <div className={styles.emptyState} data-testid="albums-empty-state">
          <Icon name="album" size={40} />
          <div className={styles.emptyTitle}>Tidak ada album</div>
          <div className={styles.emptyHint}>
            Buat album baru untuk mengelompokkan dan menyimpan momen favorit Anda.
          </div>
          <Button
            variant="primary"
            icon="plus"
            testId="albums-empty-cta"
            onClick={() => {
              setAlbumName("");
              setCreateOpen(true);
            }}
          >
            Buat album baru
          </Button>
        </div>
      ) : (
        <div className={styles.albumGrid}>
          {albums.map((album) => {
            const coverPhoto = photos.find((p) => p.id === album.coverPhotoId) ?? photos[0];
            return (
              <div
                key={album.id}
                data-testid={`album-card-${album.id}`}
                className={styles.albumCard}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`Buka album ${album.name}`}
                  className={styles.albumCover}
                  onClick={() => setSelectedAlbumId(album.id)}
                  onKeyDown={onActivateKey(() => setSelectedAlbumId(album.id))}
                >
                  {coverPhoto && album.photoCount > 0 ? (
                    isVideoItem(coverPhoto) &&
                    (!isTauriRuntime() || videoCoverFallbackIds[coverPhoto.id]) ? (
                      <video
                        src={
                          isTauriRuntime()
                            ? `${resolvePhotoFullSrc(coverPhoto)}#t=0.35`
                            : `${DEMO_VIDEO_DATA_URI}#t=0.35`
                        }
                        muted
                        playsInline
                        preload="metadata"
                        className={styles.albumCoverImg}
                      />
                    ) : (
                      <img
                        src={resolvePhotoThumbSrc(coverPhoto)}
                        alt={album.name}
                        decoding="async"
                        className={styles.albumCoverImg}
                        onError={() => {
                          if (isVideoItem(coverPhoto)) {
                            setVideoCoverFallbackIds((prev) =>
                              prev[coverPhoto.id] ? prev : { ...prev, [coverPhoto.id]: true },
                            );
                          }
                        }}
                      />
                    )
                  ) : (
                    <Icon name="album" size={28} />
                  )}
                </div>
                <div className={styles.albumMeta}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`${album.name}, ${album.photoCount} foto`}
                    onClick={() => setSelectedAlbumId(album.id)}
                    onKeyDown={onActivateKey(() => setSelectedAlbumId(album.id))}
                  >
                    <div className={styles.albumName}>{album.name}</div>
                    <div className={styles.albumCount}>{album.photoCount} foto</div>
                  </div>
                  <div className={styles.rowActions}>
                    <IconButton
                      icon="pen"
                      size="sm"
                      ariaLabel={`Ubah nama album ${album.name}`}
                      onClick={() => {
                        setRenamingAlbum(album);
                        setRenameDraft(album.name);
                      }}
                    />
                    <IconButton
                      icon="trash"
                      size="sm"
                      ariaLabel={`Hapus album ${album.name}`}
                      onClick={() => {
                        void deleteAlbum(album.id).then(() =>
                          pushToast({ title: `Album "${album.name}" dihapus`, tone: "info" }),
                        );
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Buat album baru"
        testId="create-album-dialog"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              testId="create-album-confirm"
              disabled={albumName.trim().length === 0}
              onClick={() => {
                void createAlbum(albumName).then(() => {
                  setCreateOpen(false);
                  pushToast({ title: `Album "${albumName.trim()}" dibuat`, tone: "success" });
                });
              }}
            >
              Buat
            </Button>
          </>
        }
      >
        <div className={styles.dialogCol}>
          <div>Nama album</div>
          <TextField
            value={albumName}
            onValueChange={setAlbumName}
            placeholder="Misalnya: Liburan Bromo"
            ariaLabel="Nama album"
            inputTestId="album-name-input"
          />
        </div>
      </Dialog>

      <Dialog
        open={renamingAlbum !== null}
        onOpenChange={(open) => {
          if (!open) setRenamingAlbum(null);
        }}
        title="Ubah nama album"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenamingAlbum(null)}>
              Batal
            </Button>
            <Button
              variant="primary"
              disabled={renameDraft.trim().length === 0}
              onClick={() => {
                if (!renamingAlbum) return;
                void renameAlbum(renamingAlbum.id, renameDraft).then(() => {
                  setRenamingAlbum(null);
                  pushToast({ title: "Nama album diperbarui", tone: "success" });
                });
              }}
            >
              Simpan
            </Button>
          </>
        }
      >
        <TextField value={renameDraft} onValueChange={setRenameDraft} ariaLabel="Nama album baru" />
      </Dialog>
    </div>
  );
}

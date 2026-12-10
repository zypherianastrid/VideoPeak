import { Button, IconButton } from "../../components/ui";
import { useTranslation } from "../../i18n/useTranslation";
import styles from "./SelectionToolbar.module.css";

interface SelectionToolbarProps {
  selectedCount: number;
  hasSelectedVideo?: boolean;
  onFavoriteSelected: () => void;
  onAddToAlbum: () => void;
  onCopySelected: () => void;
  onMoveSelected: () => void;
  onExportSelected: () => void;
  onRenameSelected: () => void;
  onBatchEditSelected: () => void;
  onCompareSelected: () => void;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
}

export function SelectionToolbar({
  selectedCount,
  hasSelectedVideo = false,
  onFavoriteSelected,
  onAddToAlbum,
  onCopySelected,
  onMoveSelected,
  onExportSelected,
  onRenameSelected,
  onBatchEditSelected,
  onCompareSelected,
  onDeleteSelected,
  onClearSelection,
}: SelectionToolbarProps) {
  const { t } = useTranslation();
  if (selectedCount === 0) return null;

  return (
    <div className={styles.bar} data-testid="selection-toolbar">
      <span className={styles.count} data-testid="selection-count">
        {selectedCount} {t.gallery.selectedCount}
      </span>

      <Button
        variant="secondary"
        size="sm"
        icon="heart"
        testId="bulk-favorite-btn"
        onClick={onFavoriteSelected}
      >
        {t.gallery.favorite}
      </Button>

      <Button
        variant="secondary"
        size="sm"
        icon="album"
        testId="bulk-album-btn"
        onClick={onAddToAlbum}
      >
        {t.gallery.toAlbum}
      </Button>

      {selectedCount === 2 && !hasSelectedVideo ? (
        <Button
          variant="secondary"
          size="sm"
          icon="compare"
          testId="bulk-compare-btn"
          onClick={onCompareSelected}
        >
          {t.gallery.compare}
        </Button>
      ) : null}

      {!hasSelectedVideo ? (
        <Button
          variant="secondary"
          size="sm"
          icon="sliders"
          testId="bulk-batch-edit-btn"
          onClick={onBatchEditSelected}
        >
          {t.gallery.batchEdit}
        </Button>
      ) : null}

      <Button variant="secondary" size="sm" icon="copy" onClick={onCopySelected}>
        {t.gallery.copy}
      </Button>

      <Button variant="secondary" size="sm" icon="folder" onClick={onMoveSelected}>
        {t.gallery.move}
      </Button>

      <Button variant="secondary" size="sm" icon="download" onClick={onExportSelected}>
        {t.gallery.exportLabel}
      </Button>

      <Button
        variant="secondary"
        size="sm"
        icon="pen"
        testId="bulk-rename-btn"
        onClick={onRenameSelected}
      >
        {t.gallery.batchRename}
      </Button>

      <div className={styles.spacer} />

      <Button
        variant="danger"
        size="sm"
        icon="trash"
        testId="bulk-delete-btn"
        onClick={onDeleteSelected}
      >
        {t.gallery.deleteLabel}
      </Button>

      <IconButton icon="close" size="sm" ariaLabel="Batalkan pilihan" onClick={onClearSelection} />
    </div>
  );
}

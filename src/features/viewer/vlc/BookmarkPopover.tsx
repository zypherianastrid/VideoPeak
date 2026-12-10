import { memo } from "react";
import { Icon } from "../../../components/ui";
import { onActivateKey } from "../../../components/ui/utils/keyboard";
import type { VideoBookmark, VideoChapter } from "../../../lib/ipc/library";
import { formatTimecode } from "../videoHelpers";
import styles from "./VlcOverlays.module.css";

interface BookmarkPopoverProps {
  mode: "bookmarks" | "chapters";
  currentTime: number;
  bookmarks: readonly VideoBookmark[];
  chapters: readonly VideoChapter[];
  onAddBookmark: () => void;
  onJumpToSec: (sec: number) => void;
  onDeleteBookmark: (id: number) => void;
  onClose: () => void;
}

export const BookmarkPopover = memo(function BookmarkPopover({
  mode,
  currentTime,
  bookmarks,
  chapters,
  onAddBookmark,
  onJumpToSec,
  onDeleteBookmark,
  onClose,
}: BookmarkPopoverProps) {
  if (mode === "chapters") {
    return (
      <div
        className={styles.popoverPanel}
        data-testid="video-chapters-popover"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.popoverHeader}>
          <span className={styles.valueText}>Bab Video ({chapters.length})</span>
          <div
            role="button"
            tabIndex={0}
            className={styles.resetLink}
            onClick={onClose}
            onKeyDown={onActivateKey(onClose)}
          >
            Tutup
          </div>
        </div>
        <div className={styles.itemList}>
          {chapters.map((ch, idx) => (
            <div key={`${ch.title}-${idx}`} className={styles.bookmarkRow}>
              <div
                role="button"
                tabIndex={0}
                data-testid={`chapter-item-${idx}`}
                className={styles.bookmarkMain}
                onClick={() => {
                  onJumpToSec(ch.startSec);
                  onClose();
                }}
                onKeyDown={onActivateKey(() => {
                  onJumpToSec(ch.startSec);
                  onClose();
                })}
              >
                <span className={styles.bookmarkTime}>{formatTimecode(ch.startSec)}</span>
                <span className={styles.bookmarkTitle}>{ch.title}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className={styles.popoverPanel}
      data-testid="video-bookmarks-popover"
      onClick={(e) => e.stopPropagation()}
    >
      <div className={styles.popoverHeader}>
        <span className={styles.valueText}>Penanda Waktu ({bookmarks.length})</span>
        <div
          role="button"
          tabIndex={0}
          data-testid="video-add-bookmark-btn"
          className={styles.chipBtn}
          onClick={onAddBookmark}
          onKeyDown={onActivateKey(onAddBookmark)}
        >
          <Icon name="plus" size={14} />
          <span>Tandai {formatTimecode(currentTime)}</span>
        </div>
      </div>

      {bookmarks.length === 0 ? (
        <div className={styles.labelText}>Belum ada bookmark pada video ini.</div>
      ) : (
        <div className={styles.itemList}>
          {bookmarks.map((bm) => (
            <div key={bm.id} className={styles.bookmarkRow} data-testid={`bookmark-item-${bm.id}`}>
              <div
                role="button"
                tabIndex={0}
                className={styles.bookmarkMain}
                onClick={() => onJumpToSec(bm.timeSec)}
                onKeyDown={onActivateKey(() => onJumpToSec(bm.timeSec))}
              >
                <span className={styles.bookmarkTime}>{formatTimecode(bm.timeSec)}</span>
                <span className={styles.bookmarkTitle}>{bm.label}</span>
              </div>
              <div
                role="button"
                tabIndex={0}
                aria-label={`Hapus ${bm.label}`}
                data-testid={`bookmark-del-${bm.id}`}
                className={styles.resetLink}
                onClick={() => onDeleteBookmark(bm.id)}
                onKeyDown={onActivateKey(() => onDeleteBookmark(bm.id))}
              >
                <Icon name="trash" size={14} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

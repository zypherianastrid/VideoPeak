import { memo, useState, type MouseEvent } from "react";
import { Slider } from "../../../components/ui";
import { cx, onActivateKey } from "../../../components/ui/utils/keyboard";
import type { VideoBookmark, VideoChapter } from "../../../lib/ipc/library";
import { formatTimecode } from "../videoHelpers";
import styles from "./VlcOverlays.module.css";

interface VideoSeekSectionProps {
  displayedTime: number;
  duration: number;
  isScrubbing: boolean;
  chapters: readonly VideoChapter[];
  bookmarks: readonly VideoBookmark[];
  onSeekChange: (next: number) => void;
  onSeekDragStateChange: (dragging: boolean) => void;
  onOpenGoToTime: () => void;
}

export const VideoSeekSection = memo(function VideoSeekSection({
  displayedTime,
  duration,
  isScrubbing,
  chapters,
  bookmarks,
  onSeekChange,
  onSeekDragStateChange,
  onOpenGoToTime,
}: VideoSeekSectionProps) {
  const [hoverInfo, setHoverInfo] = useState<{ pct: number; time: number; chapter?: string } | null>(
    null,
  );

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const time = pct * duration;
    let activeChap: string | undefined;
    for (const ch of chapters) {
      if (ch.startSec <= time) activeChap = ch.title;
    }
    setHoverInfo({
      pct: pct * 100,
      time,
      ...(activeChap ? { chapter: activeChap } : {}),
    });
  };

  return (
    <div className={styles.seekRow}>
      <div
        role="button"
        tabIndex={0}
        aria-label="Lompat ke waktu (Ctrl+G)"
        title="Lompat ke waktu (Ctrl+G)"
        data-testid="video-timecode"
        className={styles.timecodeBtn}
        onClick={onOpenGoToTime}
        onKeyDown={onActivateKey(onOpenGoToTime)}
      >
        {formatTimecode(displayedTime, isScrubbing)}
      </div>

      <div
        className={styles.seekSliderWrap}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverInfo(null)}
      >
        {hoverInfo ? (
          <div
            className={styles.hoverTooltip}
            data-testid="video-seek-hover-tooltip"
            style={{ left: `${hoverInfo.pct.toFixed(1)}%` }}
          >
            {formatTimecode(hoverInfo.time)}
            {hoverInfo.chapter ? ` · ${hoverInfo.chapter}` : ""}
          </div>
        ) : null}

        {duration > 0 && (chapters.length > 0 || bookmarks.length > 0) ? (
          <div className={styles.markerTrack} aria-hidden="true">
            {chapters.map((ch, idx) => {
              const pct = Math.min(100, Math.max(0, (ch.startSec / duration) * 100));
              return (
                <div
                  key={`${ch.title}-${idx}`}
                  className={styles.chapterTick}
                  style={{ left: `${pct.toFixed(2)}%` }}
                />
              );
            })}
            {bookmarks.map((bm) => {
              const pct = Math.min(100, Math.max(0, (bm.timeSec / duration) * 100));
              return (
                <div
                  key={bm.id}
                  className={styles.bookmarkDot}
                  style={{ left: `${pct.toFixed(2)}%` }}
                />
              );
            })}
          </div>
        ) : null}

        <Slider
          ariaLabel="Posisi video"
          value={displayedTime}
          min={0}
          max={Math.max(1, duration)}
          step={0.05}
          testId="video-seek-slider"
          onValueChange={onSeekChange}
          onDragStateChange={onSeekDragStateChange}
        />
      </div>

      <span className={cx(styles.timecodeRight)}>{formatTimecode(duration)}</span>
    </div>
  );
});

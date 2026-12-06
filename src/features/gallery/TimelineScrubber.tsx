import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import type { ScrubberStop } from "./dateGrouping";
import styles from "./TimelineScrubber.module.css";

interface TimelineScrubberProps {
  stops: readonly ScrubberStop[];
  activeGroupKey: string;
  onJumpToOffset: (top: number) => void;
}

export function TimelineScrubber({ stops, activeGroupKey, onJumpToOffset }: TimelineScrubberProps) {
  if (stops.length === 0) {
    return <div className={styles.scrubber} aria-hidden="true" />;
  }

  return (
    <div className={styles.scrubber} data-testid="gallery-scrubber" aria-label="Navigasi tanggal">
      {stops.map((stop) => {
        const active = stop.groupKey === activeGroupKey;
        return (
          <div
            key={stop.id}
            role="button"
            tabIndex={0}
            aria-label={`Lompat ke ${stop.label}`}
            className={cx(styles.stop, active && styles.stopActive)}
            onClick={() => onJumpToOffset(stop.targetTop)}
            onKeyDown={onActivateKey(() => onJumpToOffset(stop.targetTop))}
          >
            {stop.label}
          </div>
        );
      })}
    </div>
  );
}

import { memo } from "react";
import type { OsdPayload } from "./vlcTypes";
import styles from "./VlcOverlays.module.css";

interface VideoOsdLayerProps {
  osd: OsdPayload | null;
}

export const VideoOsdLayer = memo(function VideoOsdLayer({ osd }: VideoOsdLayerProps) {
  if (!osd) return null;
  return (
    <div className={styles.osdPill} data-testid="video-osd" role="status" aria-live="polite">
      <span>{osd.label}</span>
      {osd.value ? <span className={styles.osdValue}>{osd.value}</span> : null}
    </div>
  );
});

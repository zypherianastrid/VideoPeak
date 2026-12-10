import { memo, useMemo } from "react";
import type { SubtitleTrack } from "../../../lib/ipc/library";
import {
  buildSubtitleOverlayStyle,
  findActiveCueText,
  type SubtitleStyleConfig,
} from "../videoHelpers";
import styles from "./VlcOverlays.module.css";

interface VideoSubtitleLayerProps {
  primaryTrack: SubtitleTrack | null;
  secondaryTrack: SubtitleTrack | null;
  displayedTime: number;
  subDelaySec: number;
  styleConfig: SubtitleStyleConfig;
  uiVisible: boolean;
}

export const VideoSubtitleLayer = memo(function VideoSubtitleLayer({
  primaryTrack,
  secondaryTrack,
  displayedTime,
  subDelaySec,
  styleConfig,
  uiVisible,
}: VideoSubtitleLayerProps) {
  const cueTime = displayedTime - subDelaySec;
  const primaryText = useMemo(
    () => (primaryTrack ? findActiveCueText(primaryTrack.cues, cueTime) : null),
    [primaryTrack, cueTime],
  );
  const secondaryText = useMemo(
    () => (secondaryTrack ? findActiveCueText(secondaryTrack.cues, cueTime) : null),
    [secondaryTrack, cueTime],
  );
  const overlayStyle = useMemo(
    () => buildSubtitleOverlayStyle(styleConfig, { uiVisible, compact: false }),
    [styleConfig, uiVisible],
  );
  const secondaryStyle = useMemo(
    () => ({
      ...overlayStyle,
      top: "68px",
      bottom: undefined,
      transform: "translateX(-50%)",
    }),
    [overlayStyle],
  );

  if (!primaryText && !secondaryText) return null;

  return (
    <>
      {secondaryText ? (
        <div
          className={styles.subtitleOverlay}
          style={secondaryStyle}
          data-testid="video-subtitle-secondary"
        >
          {secondaryText}
        </div>
      ) : null}
      {primaryText ? (
        <div
          className={styles.subtitleOverlay}
          style={overlayStyle}
          data-testid="video-subtitle-overlay"
        >
          {primaryText}
        </div>
      ) : null}
    </>
  );
});

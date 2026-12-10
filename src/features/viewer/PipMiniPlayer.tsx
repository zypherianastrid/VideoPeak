import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, Slider } from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import { useThemeSync } from "../../hooks/useThemeSync";
import type { SubtitleTrack } from "../../lib/ipc/library";
import { libraryAdapter, resolvePhotoFullSrc } from "../../lib/ipc/libraryAdapter";
import {
  closePipWindow,
  onPipUpdate,
  parsePipQueryParams,
  type PipSyncPayload,
  type PipWindowOptions,
} from "../../lib/ipc/pip";
import { isTauriRuntime } from "../../lib/ipc/window";
import { useSettingsStore } from "../../stores/settingsStore";
import { buildSubtitleOverlayStyle, findActiveCueText, formatTimecode } from "./videoHelpers";
import styles from "./PipMiniPlayer.module.css";

export interface PipMiniPlayerProps {
  standalone?: boolean;
  photoId: number;
  fileName: string;
  src: string | null;
  initialTime: number;
  initialPlaying: boolean;
  initialMuted: boolean;
  playbackRate: number;
  loopVideo: boolean;
  subtitleTracks: readonly SubtitleTrack[];
  initialSubTrackId: string | null;
  onClose: (sync: PipSyncPayload) => void;
}

export function PipMiniPlayer({
  standalone = false,
  photoId,
  fileName,
  src,
  initialTime,
  initialPlaying,
  initialMuted,
  playbackRate,
  loopVideo,
  subtitleTracks,
  initialSubTrackId,
  onClose,
}: PipMiniPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const draggingStartedRef = useRef(false);
  const appliedInitRef = useRef(false);
  const ratioRef = useRef<number>(16 / 9);
  const selfResizingRef = useRef(false);
  const subtitleStyle = useSettingsStore((s) => s.subtitleStyle);

  const [playing, setPlaying] = useState(initialPlaying);
  const [muted, setMuted] = useState(initialMuted);
  const [currentTime, setCurrentTime] = useState(initialTime);
  const [duration, setDuration] = useState(0);
  const [activeSubTrackId, setActiveSubTrackId] = useState<string | null>(initialSubTrackId);
  const [videoRatio, setVideoRatio] = useState(16 / 9);
  const [controlsHovered, setControlsHovered] = useState(false);

  const fitWindowToRatio = useCallback(
    async (ratio: number) => {
      if (!standalone || !isTauriRuntime() || !Number.isFinite(ratio) || ratio <= 0) return;
      try {
        const win = getCurrentWindow();
        const factor = await win.scaleFactor();
        const phys = await win.innerSize();
        const curW = Math.max(280, Math.round(phys.width / (factor || 1)));
        const nextH = Math.max(158, Math.round(curW / ratio));
        const curH = Math.round(phys.height / (factor || 1));
        if (Math.abs(curH - nextH) <= 2) return;
        selfResizingRef.current = true;
        await win.setSize(new LogicalSize(curW, nextH));
      } catch {
        // Ignore platform resize constraint errors
      } finally {
        window.setTimeout(() => {
          selfResizingRef.current = false;
        }, 180);
      }
    },
    [standalone],
  );

  useEffect(() => {
    if (!standalone || !isTauriRuntime()) return;
    let timer: number | null = null;
    const unlistenPromise = getCurrentWindow().onResized(() => {
      if (selfResizingRef.current) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void fitWindowToRatio(ratioRef.current);
      }, 140);
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      void unlistenPromise.then((fn) => fn());
    };
  }, [fitWindowToRatio, standalone]);

  useEffect(() => {
    appliedInitRef.current = false;
    setPlaying(initialPlaying);
    setMuted(initialMuted);
    setCurrentTime(initialTime);
    setActiveSubTrackId(initialSubTrackId);
  }, [photoId, src, initialPlaying, initialMuted, initialTime, initialSubTrackId]);

  const buildSync = useCallback(
    (restoreMain: boolean): PipSyncPayload => {
      const v = videoRef.current;
      return {
        photoId,
        currentTime: v && Number.isFinite(v.currentTime) ? v.currentTime : currentTime,
        playing: v ? !v.paused && !v.ended : playing,
        muted: v ? v.muted : muted,
        playbackRate,
        restoreMain,
      };
    },
    [currentTime, muted, photoId, playbackRate, playing],
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, []);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }, []);

  const seekBy = useCallback((deltaSec: number) => {
    const v = videoRef.current;
    if (!v) return;
    const maxDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const next = Math.max(0, maxDur > 0 ? Math.min(maxDur, v.currentTime + deltaSec) : v.currentTime + deltaSec);
    v.currentTime = next;
    setCurrentTime(next);
  }, []);

  const toggleSubtitles = useCallback(() => {
    if (subtitleTracks.length === 0) return;
    setActiveSubTrackId((curr) => (curr ? null : (subtitleTracks[0]?.id ?? null)));
  }, [subtitleTracks]);

  const handleCloseAction = useCallback(
    (restoreMain: boolean) => {
      const v = videoRef.current;
      if (v) v.pause();
      onClose(buildSync(restoreMain));
    },
    [buildSync, onClose],
  );

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && Number.isFinite(v.currentTime)) {
        setCurrentTime(v.currentTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekBy(5);
      } else if (e.key === "Escape") {
        e.preventDefault();
        handleCloseAction(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleCloseAction, seekBy, toggleMute, togglePlay]);

  const activeSubTrack = useMemo(
    () => subtitleTracks.find((tr) => tr.id === activeSubTrackId) ?? null,
    [activeSubTrackId, subtitleTracks],
  );

  const activeSubtitleText = useMemo(
    () => (activeSubTrack ? findActiveCueText(activeSubTrack.cues, currentTime) : null),
    [activeSubTrack, currentTime],
  );

  const subtitleOverlayStyle = useMemo(
    () =>
      buildSubtitleOverlayStyle(subtitleStyle, {
        uiVisible: !playing || controlsHovered,
        compact: true,
      }),
    [controlsHovered, playing, subtitleStyle],
  );

  const startWindowDragIfStandalone = useCallback(() => {
    if (!standalone || !isTauriRuntime()) return;
    void getCurrentWindow().startDragging().catch(() => {});
  }, [standalone]);

  return (
    <div
      data-testid="pip-window"
      className={cx(
        styles.pipRoot,
        !standalone && styles.pipFloating,
        !playing && styles.controlsVisible,
      )}
      style={!standalone ? { aspectRatio: String(videoRatio) } : undefined}
      onMouseEnter={() => setControlsHovered(true)}
      onMouseLeave={() => setControlsHovered(false)}
    >
      {src ? (
        <video
          ref={videoRef}
          data-testid="pip-video"
          className={styles.videoEl}
          src={src}
          playsInline
          preload="auto"
          loop={loopVideo}
          muted={muted}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            setDuration(Number.isFinite(v.duration) ? v.duration : 0);
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              const r = Math.min(2.5, Math.max(0.5, v.videoWidth / v.videoHeight));
              ratioRef.current = r;
              setVideoRatio(r);
              void fitWindowToRatio(r);
            }
            v.playbackRate = playbackRate;
            v.muted = muted;
            if (!appliedInitRef.current) {
              appliedInitRef.current = true;
              if (initialTime > 0 && Number.isFinite(initialTime)) {
                v.currentTime = initialTime;
                setCurrentTime(initialTime);
              }
              if (initialPlaying) {
                void v.play().catch(() => {
                  setPlaying(false);
                });
              }
            }
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            pointerOriginRef.current = { x: e.clientX, y: e.clientY };
            draggingStartedRef.current = false;
          }}
          onPointerMove={(e) => {
            if (!standalone || !pointerOriginRef.current || draggingStartedRef.current) return;
            const dx = e.clientX - pointerOriginRef.current.x;
            const dy = e.clientY - pointerOriginRef.current.y;
            if (Math.hypot(dx, dy) >= 5) {
              draggingStartedRef.current = true;
              pointerOriginRef.current = null;
              startWindowDragIfStandalone();
            }
          }}
          onPointerUp={() => {
            pointerOriginRef.current = null;
          }}
          onClick={() => {
            if (draggingStartedRef.current) {
              draggingStartedRef.current = false;
              return;
            }
            togglePlay();
          }}
        />
      ) : (
        <div className={styles.loadingState}>Memuat video...</div>
      )}

      {activeSubtitleText ? (
        <div
          className={styles.subtitleOverlay}
          style={subtitleOverlayStyle}
          data-testid="pip-sub-overlay"
        >
          {activeSubtitleText}
        </div>
      ) : null}

      <div
        className={styles.topBar}
        data-tauri-drag-region={standalone ? "" : undefined}
        onMouseDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('[role="button"]')) return;
          if (e.button === 0) startWindowDragIfStandalone();
        }}
      >
        <div className={styles.titleGroup}>
          <span className={styles.appDot} aria-hidden="true" />
          <span className={styles.titleText} title={fileName}>
            {fileName}
          </span>
        </div>

        <div className={styles.topActions}>
          <div
            role="button"
            tabIndex={0}
            aria-label="Kembali ke pemutar utama"
            title="Kembali ke pemutar utama"
            data-testid="pip-restore-btn"
            className={styles.iconBtn}
            onClick={(e) => {
              e.stopPropagation();
              handleCloseAction(true);
            }}
            onKeyDown={onActivateKey(() => handleCloseAction(true))}
          >
            <Icon name="maximize" size={14} />
          </div>
          <div
            role="button"
            tabIndex={0}
            aria-label="Tutup Picture-in-Picture"
            title="Tutup Picture-in-Picture (Esc)"
            data-testid="pip-close-btn"
            className={styles.iconBtn}
            onClick={(e) => {
              e.stopPropagation();
              handleCloseAction(false);
            }}
            onKeyDown={onActivateKey(() => handleCloseAction(false))}
          >
            <Icon name="close" size={14} />
          </div>
        </div>
      </div>

      <div className={styles.bottomBar}>
        <Slider
          value={currentTime}
          min={0}
          max={Math.max(0.1, duration)}
          step={0.05}
          ariaLabel="Posisi video PiP"
          testId="pip-scrub"
          onValueChange={(next) => {
            const v = videoRef.current;
            if (v) v.currentTime = next;
            setCurrentTime(next);
          }}
        />
        <div className={styles.controlsRow}>
          <div className={styles.controlsLeft}>
            <div
              role="button"
              tabIndex={0}
              aria-label={playing ? "Jeda" : "Putar"}
              title={playing ? "Jeda (Spasi)" : "Putar (Spasi)"}
              data-testid="pip-play-btn"
              className={styles.iconBtn}
              onClick={togglePlay}
              onKeyDown={onActivateKey(togglePlay)}
            >
              <Icon name={playing ? "pause" : "play"} size={14} />
            </div>
            <div
              role="button"
              tabIndex={0}
              aria-label={muted ? "Suarakan" : "Bisukan"}
              title={muted ? "Suarakan (M)" : "Bisukan (M)"}
              data-testid="pip-mute-btn"
              className={styles.iconBtn}
              onClick={toggleMute}
              onKeyDown={onActivateKey(toggleMute)}
            >
              <Icon name={muted ? "volume-off" : "volume"} size={14} />
            </div>
            {subtitleTracks.length > 0 ? (
              <div
                role="button"
                tabIndex={0}
                aria-label="Subtitel"
                title="Aktif/nonaktifkan subtitel"
                data-testid="pip-sub-btn"
                className={cx(styles.iconBtn, activeSubTrackId !== null && styles.iconBtnActive)}
                onClick={toggleSubtitles}
                onKeyDown={onActivateKey(toggleSubtitles)}
              >
                <Icon name="subtitles" size={14} />
              </div>
            ) : null}
          </div>
          <span className={styles.timeText}>
            {formatTimecode(currentTime)} / {formatTimecode(duration)}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Dedicated root component rendered when MediaPeak opens a native `mode=pip` Tauri window. */
export function PipWindowApp() {
  useThemeSync();

  const initialSession = useMemo<PipWindowOptions>(() => {
    return (
      parsePipQueryParams() ?? {
        photoId: 0,
        fileName: "MediaPeak",
        currentTime: 0,
        playbackRate: 1,
        playing: false,
        muted: false,
        loopVideo: false,
        subTrackId: null,
      }
    );
  }, []);

  const [session, setSession] = useState<PipWindowOptions>(initialSession);
  const [src, setSrc] = useState<string | null>(null);
  const [subtitleTracks, setSubtitleTracks] = useState<readonly SubtitleTrack[]>([]);

  useEffect(() => {
    let active = true;
    const unlistenPromise = onPipUpdate((next) => {
      if (active) setSession(next);
    });
    return () => {
      active = false;
      void unlistenPromise.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (!session.photoId) return;
    let active = true;
    void libraryAdapter
      .getPhotoDetail(session.photoId)
      .then((detail) => {
        if (!active) return;
        setSrc(resolvePhotoFullSrc(detail));
      })
      .catch(() => {
        if (active) setSrc(null);
      });

    void libraryAdapter
      .getVideoSubtitles(session.photoId)
      .then((tracks) => {
        if (active) setSubtitleTracks(tracks);
      })
      .catch(() => {
        if (active) setSubtitleTracks([]);
      });

    return () => {
      active = false;
    };
  }, [session.photoId]);

  const handleClose = useCallback((sync: PipSyncPayload) => {
    if (isTauriRuntime()) {
      void closePipWindow(sync);
    } else if (window.opener) {
      window.close();
    }
  }, []);

  return (
    <PipMiniPlayer
      standalone
      photoId={session.photoId}
      fileName={session.fileName}
      src={src}
      initialTime={session.currentTime}
      initialPlaying={session.playing}
      initialMuted={session.muted}
      playbackRate={session.playbackRate}
      loopVideo={session.loopVideo}
      subtitleTracks={subtitleTracks}
      initialSubTrackId={session.subTrackId}
      onClose={handleClose}
    />
  );
}

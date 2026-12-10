import { writeFile } from "@tauri-apps/plugin-fs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Icon, Slider } from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import { open as openDialog, save as saveDialog } from "../../lib/ipc/dialog";
import type { PhotoItem, SubtitleTrack } from "../../lib/ipc/library";
import { libraryAdapter } from "../../lib/ipc/libraryAdapter";
import {
  closePipWindow,
  onPipClosed,
  onPipDestroyed,
  openPipWindow,
  type PipSyncPayload,
  type PipWindowOptions,
} from "../../lib/ipc/pip";
import { isTauriRuntime } from "../../lib/ipc/window";
import { useSettingsStore } from "../../stores/settingsStore";
import { useToastStore } from "../../stores/toastStore";
import { PipMiniPlayer } from "./PipMiniPlayer";
import { SubtitlePopover } from "./SubtitlePopover";
import { buildSubtitleOverlayStyle, findActiveCueText, formatTimecode } from "./videoHelpers";
import { formatBytes, formatShortDate } from "./formatters";
import styles from "./VideoPlayer.module.css";

interface VideoPlayerProps {
  photo: PhotoItem;
  src: string;
  fullscreen: boolean;
  canPrev?: boolean;
  canNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onToggleFavorite?: () => void;
  infoOpen?: boolean;
  onToggleInfo?: () => void;
  onBack: () => void;
  onOpenExternal: () => void;
  onOpenFolder?: () => void;
  onToggleFullscreen: () => void;
  onVideoMeta?: (meta: { width: number; height: number; duration: number }) => void;
}

const SPEED_OPTIONS = [
  { value: "0.25", label: "0.25×" },
  { value: "0.5", label: "0.5×" },
  { value: "1", label: "1×" },
  { value: "1.25", label: "1.25×" },
  { value: "1.5", label: "1.5×" },
  { value: "2", label: "2×" },
  { value: "4", label: "4×" },
] as const;

export function VideoPlayer({
  photo,
  src,
  fullscreen,
  canPrev = false,
  canNext = false,
  onPrev,
  onNext,
  onToggleFavorite,
  infoOpen = false,
  onToggleInfo,
  onBack,
  onOpenExternal,
  onOpenFolder,
  onToggleFullscreen,
  onVideoMeta,
}: VideoPlayerProps) {
  const pushToast = useToastStore((s) => s.push);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [videoSize, setVideoSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekPreviewTime, setSeekPreviewTime] = useState<number | null>(null);
  const [duration, setDuration] = useState(0);
  const draggingSeekRef = useRef(false);
  const seekPreviewRef = useRef<number | null>(null);
  const lastScrubSeekAtRef = useRef(0);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState("1");
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [loopVideo, setLoopVideo] = useState(false);

  const [advancedMode, setAdvancedMode] = useState(false);
  const [abStart, setAbStart] = useState<number | null>(null);
  const [abEnd, setAbEnd] = useState<number | null>(null);
  const [abEnabled, setAbEnabled] = useState(false);
  const [audioBoost, setAudioBoost] = useState(100);

  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [codecError, setCodecError] = useState(false);
  const [hideUiLocked, setHideUiLocked] = useState(false);
  const [autoUiHidden, setAutoUiHidden] = useState(false);
  const idleTimerRef = useRef<number | null>(null);
  const [subtitleTracks, setSubtitleTracks] = useState<readonly SubtitleTrack[]>([]);
  const [activeSubTrackId, setActiveSubTrackId] = useState<string | null>(null);
  const [subMenuOpen, setSubMenuOpen] = useState(false);
  const [subDelaySec, setSubDelaySec] = useState(0);
  const lastSubTrackIdRef = useRef<string | null>(null);
  const [pipActive, setPipActive] = useState(false);
  const [previewPipSession, setPreviewPipSession] = useState<PipWindowOptions | null>(null);

  const subtitleStyle = useSettingsStore((s) => s.subtitleStyle);
  const updateSubtitleStyle = useSettingsStore((s) => s.updateSubtitleStyle);
  const resetSubtitleStyle = useSettingsStore((s) => s.resetSubtitleStyle);

  const uiHidden =
    hideUiLocked || (playing && !advancedMode && !speedMenuOpen && !subMenuOpen && autoUiHidden);

  const scheduleAutoHide = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    setAutoUiHidden(false);
    if (playing && !advancedMode && !speedMenuOpen && !subMenuOpen && !hideUiLocked) {
      idleTimerRef.current = window.setTimeout(() => {
        setAutoUiHidden(true);
      }, 2500);
    }
  }, [advancedMode, hideUiLocked, playing, speedMenuOpen, subMenuOpen]);

  useEffect(() => {
    scheduleAutoHide();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [scheduleAutoHide]);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setSeekPreviewTime(null);
    seekPreviewRef.current = null;
    draggingSeekRef.current = false;
    setDuration(0);
    setVideoSize({ width: 0, height: 0 });
    setAbStart(null);
    setAbEnd(null);
    setAbEnabled(false);
    setCodecError(false);
    setSpeedMenuOpen(false);
    setSubMenuOpen(false);
    setSubDelaySec(0);
    setSubtitleTracks([]);
    setActiveSubTrackId(null);
    lastSubTrackIdRef.current = null;

    let alive = true;
    void libraryAdapter
      .getVideoSubtitles(photo.id)
      .then((tracks) => {
        if (!alive) return;
        setSubtitleTracks(tracks);
        const firstId = tracks[0]?.id ?? null;
        setActiveSubTrackId(firstId);
        lastSubTrackIdRef.current = firstId;
      })
      .catch(() => {
        if (alive) setSubtitleTracks([]);
      });
    return () => {
      alive = false;
    };
  }, [photo.id]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && !v.paused) {
        const t = v.currentTime;
        setCurrentTime(t);
        if (abEnabled && abStart !== null && abEnd !== null && abEnd > abStart && t >= abEnd) {
          v.currentTime = abStart;
          setCurrentTime(abStart);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, abEnabled, abStart, abEnd]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = Number(playbackRate) || 1;
    v.loop = loopVideo;
  }, [playbackRate, loopVideo]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = muted ? 0 : audioBoost / 100;
    } else {
      v.volume = Math.min(1, Math.max(0, audioBoost / 100));
    }
  }, [muted, audioBoost]);

  const ensureAudioBoostGraph = useCallback(() => {
    const v = videoRef.current;
    if (!v || audioCtxRef.current || typeof AudioContext === "undefined") return;
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaElementSource(v);
      const gain = ctx.createGain();
      gain.gain.value = muted ? 0 : audioBoost / 100;
      source.connect(gain);
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
    } catch {
      // Ignore if MediaElementSource cannot attach in headless environment
    }
  }, [audioBoost, muted]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (audioBoost > 100) {
      ensureAudioBoostGraph();
    }
    if (audioCtxRef.current?.state === "suspended") {
      void audioCtxRef.current.resume();
    }
    if (v.paused) {
      void v.play().catch(() => {
        setPlaying(false);
      });
    } else {
      v.pause();
    }
  }, [audioBoost, ensureAudioBoostGraph]);

  const seekTo = useCallback((nextTime: number, fast = false) => {
    const v = videoRef.current;
    if (!v) return;
    const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const clamped = maxD > 0 ? Math.min(maxD, Math.max(0, nextTime)) : Math.max(0, nextTime);
    if (fast && typeof v.fastSeek === "function") {
      v.fastSeek(clamped);
    } else {
      v.currentTime = clamped;
    }
    setCurrentTime(clamped);
  }, []);

  const handleSeekSliderChange = useCallback(
    (nextTime: number) => {
      const v = videoRef.current;
      const maxD = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
      const clamped = maxD > 0 ? Math.min(maxD, Math.max(0, nextTime)) : Math.max(0, nextTime);
      if (draggingSeekRef.current) {
        seekPreviewRef.current = clamped;
        setSeekPreviewTime(clamped);
        const now = performance.now();
        if (now - lastScrubSeekAtRef.current >= 110) {
          lastScrubSeekAtRef.current = now;
          seekTo(clamped, true);
        }
      } else {
        seekTo(clamped, false);
      }
    },
    [duration, seekTo],
  );

  const handleSeekDragStateChange = useCallback(
    (dragging: boolean) => {
      draggingSeekRef.current = dragging;
      if (!dragging) {
        const finalTime = seekPreviewRef.current;
        seekPreviewRef.current = null;
        setSeekPreviewTime(null);
        if (finalTime !== null) {
          seekTo(finalTime, false);
        }
      }
    },
    [seekTo],
  );

  const stepFrame = useCallback(
    (dir: -1 | 1) => {
      const v = videoRef.current;
      if (!v) return;
      if (!v.paused) v.pause();
      seekTo(v.currentTime + dir * (1 / 30));
    },
    [seekTo],
  );

  const setAbPoint = useCallback(
    (point: "a" | "b", time: number) => {
      if (point === "a") {
        if (abEnd !== null && time > abEnd) {
          setAbStart(abEnd);
          setAbEnd(time);
        } else {
          setAbStart(time);
        }
      } else {
        if (abStart !== null && time < abStart) {
          setAbEnd(abStart);
          setAbStart(time);
        } else {
          setAbEnd(time);
        }
        setAbEnabled(true);
      }
    },
    [abEnd, abStart],
  );

  const handleResetVisualAudio = useCallback(() => {
    setAudioBoost(100);
    setBrightness(100);
    setContrast(100);
    setSaturation(100);
    setRotationDeg(0);
    setFlipH(false);
  }, []);

  const handleCaptureFrame = useCallback(() => {
    const v = videoRef.current;
    const vw = v && v.videoWidth > 0 ? v.videoWidth : Math.max(1, photo.width || 1280);
    const vh = v && v.videoHeight > 0 ? v.videoHeight : Math.max(1, photo.height || 720);
    const swapped = rotationDeg % 180 !== 0;
    const cw = swapped ? vh : vw;
    const ch = swapped ? vw : vh;
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    if (rotationDeg !== 0) {
      ctx.rotate((rotationDeg * Math.PI) / 180);
    }
    if (flipH) {
      ctx.scale(-1, 1);
    }
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
    if (v && v.readyState >= 2 && v.videoWidth > 0) {
      ctx.drawImage(v, -vw / 2, -vh / 2, vw, vh);
    } else {
      ctx.fillStyle = "#1A2438";
      ctx.fillRect(-vw / 2, -vh / 2, vw, vh);
    }
    ctx.restore();

    canvas.toBlob((blob) => {
      if (!blob) return;
      const dotIdx = photo.fileName.lastIndexOf(".");
      const stem = dotIdx > 0 ? photo.fileName.slice(0, dotIdx) : photo.fileName;
      const frameName = `${stem}_frame.png`;

      if (isTauriRuntime()) {
        void (async () => {
          try {
            const targetPath = await saveDialog({
              defaultPath: frameName,
              filters: [{ name: "PNG Image", extensions: ["png"] }],
            });
            if (!targetPath) return;
            const bytes = new Uint8Array(await blob.arrayBuffer());
            await writeFile(targetPath, bytes);
            pushToast({ title: `Frame disimpan: ${frameName}`, tone: "success" });
          } catch {
            pushToast({ title: "Gagal menyimpan frame video", tone: "danger" });
          }
        })();
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = frameName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      pushToast({ title: `Frame disimpan: ${frameName}`, tone: "success" });
    }, "image/png");
  }, [
    brightness,
    contrast,
    flipH,
    photo.fileName,
    photo.height,
    photo.width,
    pushToast,
    rotationDeg,
    saturation,
  ]);

  const applyPipSync = useCallback(
    (sync: PipSyncPayload) => {
      setPipActive(false);
      setPreviewPipSession(null);
      if (sync.photoId !== photo.id) return;
      const v = videoRef.current;
      if (!v) return;
      if (Number.isFinite(sync.currentTime) && sync.currentTime >= 0) {
        v.currentTime = sync.currentTime;
        setCurrentTime(sync.currentTime);
      }
      v.muted = sync.muted;
      setMuted(sync.muted);
      if (sync.playing) {
        void v.play().catch(() => {
          setPlaying(false);
        });
      } else {
        v.pause();
      }
    },
    [photo.id],
  );

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let alive = true;
    const unClosed = onPipClosed((sync) => {
      if (alive) applyPipSync(sync);
    });
    const unDestroyed = onPipDestroyed(() => {
      if (alive) setPipActive(false);
    });
    return () => {
      alive = false;
      void unClosed.then((fn) => fn());
      void unDestroyed.then((fn) => fn());
    };
  }, [applyPipSync]);

  const handleTogglePiP = useCallback(async () => {
    const v = videoRef.current;
    if (!v) return;

    if (isTauriRuntime()) {
      if (pipActive) {
        setPipActive(false);
        try {
          await closePipWindow(null);
        } catch {
          // Ignore if already closed
        }
        return;
      }

      const wasPlaying = !v.paused && !v.ended;
      const timeNow = Number.isFinite(v.currentTime) ? v.currentTime : 0;
      v.pause();
      setPipActive(true);
      try {
        await openPipWindow({
          photoId: photo.id,
          fileName: photo.fileName,
          currentTime: timeNow,
          playbackRate: Number(playbackRate) || 1,
          playing: wasPlaying,
          muted,
          loopVideo,
          subTrackId: activeSubTrackId,
          width: videoSize.width > 0 ? videoSize.width : photo.width || undefined,
          height: videoSize.height > 0 ? videoSize.height : photo.height || undefined,
        });
      } catch {
        setPipActive(false);
        pushToast({ title: "Gagal membuka jendela Picture-in-Picture", tone: "info" });
      }
      return;
    }

    if (previewPipSession) {
      setPreviewPipSession(null);
      setPipActive(false);
      return;
    }

    const wasPlaying = !v.paused && !v.ended;
    const timeNow = Number.isFinite(v.currentTime) ? v.currentTime : 0;
    v.pause();
    setPipActive(true);
    setPreviewPipSession({
      photoId: photo.id,
      fileName: photo.fileName,
      currentTime: timeNow,
      playbackRate: Number(playbackRate) || 1,
      playing: wasPlaying,
      muted,
      loopVideo,
      subTrackId: activeSubTrackId,
    });
  }, [
    activeSubTrackId,
    loopVideo,
    muted,
    photo.fileName,
    photo.height,
    photo.id,
    photo.width,
    pipActive,
    playbackRate,
    previewPipSession,
    pushToast,
    videoSize.height,
    videoSize.width,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (e.key === "Escape") {
        e.preventDefault();
        if (hideUiLocked) {
          setHideUiLocked(false);
        } else if (subMenuOpen) {
          setSubMenuOpen(false);
        } else if (speedMenuOpen) {
          setSpeedMenuOpen(false);
        } else if (advancedMode) {
          setAdvancedMode(false);
        } else {
          onBack();
        }
      } else if (e.key.toLowerCase() === "c") {
        if (subtitleTracks.length > 0) {
          e.preventDefault();
          setActiveSubTrackId((cur) => {
            if (cur !== null) {
              lastSubTrackIdRef.current = cur;
              return null;
            }
            return lastSubTrackIdRef.current ?? subtitleTracks[0]?.id ?? null;
          });
        }
      } else if (e.key.toLowerCase() === "u") {
        e.preventDefault();
        setHideUiLocked((h) => !h);
      } else if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) - 10);
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) + 10);
      } else if (e.key === ",") {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key === ".") {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        setMuted((m) => !m);
      } else if (e.key.toLowerCase() === "v") {
        e.preventDefault();
        setAdvancedMode((a) => !a);
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        setRotationDeg((d) => (d + 90) % 360);
      } else if (e.key.toLowerCase() === "h") {
        e.preventDefault();
        setFlipH((f) => !f);
      } else if (e.key === "F11" || e.key.toLowerCase() === "f") {
        e.preventDefault();
        onToggleFullscreen();
      } else if (e.key === "[") {
        e.preventDefault();
        setAbPoint("a", videoRef.current?.currentTime ?? 0);
      } else if (e.key === "]") {
        e.preventDefault();
        setAbPoint("b", videoRef.current?.currentTime ?? 0);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    advancedMode,
    hideUiLocked,
    onBack,
    onToggleFullscreen,
    seekTo,
    setAbPoint,
    speedMenuOpen,
    stepFrame,
    subMenuOpen,
    subtitleTracks,
    togglePlay,
  ]);

  const handleLoadExternalSubtitle = useCallback(async () => {
    try {
      const picked = isTauriRuntime()
        ? await openDialog({
            multiple: false,
            title: "Pilih file subtitle",
            filters: [{ name: "File Subtitle", extensions: ["srt", "vtt", "ass", "ssa"] }],
          })
        : "demo_external.srt";
      if (typeof picked !== "string" || !picked) return;
      const track = await libraryAdapter.loadSubtitleFile(picked);
      setSubtitleTracks((prev) => [...prev, track]);
      setActiveSubTrackId(track.id);
      lastSubTrackIdRef.current = track.id;
      pushToast({ title: `Subtitel dimuat: ${track.label}`, tone: "success" });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal memuat file subtitle",
        tone: "danger",
      });
    }
  }, [pushToast]);

  const displayedTime = seekPreviewTime ?? currentTime;
  const activeSubTrack = useMemo(
    () => subtitleTracks.find((tr) => tr.id === activeSubTrackId) ?? null,
    [activeSubTrackId, subtitleTracks],
  );
  const activeSubtitleText = useMemo(
    () => (activeSubTrack ? findActiveCueText(activeSubTrack.cues, displayedTime - subDelaySec) : null),
    [activeSubTrack, displayedTime, subDelaySec],
  );
  const subtitleOverlayInlineStyle = useMemo(
    () => buildSubtitleOverlayStyle(subtitleStyle, { uiVisible: !uiHidden, compact: false }),
    [subtitleStyle, uiHidden],
  );

  let rotatedScale = 1;
  if (rotationDeg % 180 !== 0 && stageSize.width > 0 && stageSize.height > 0) {
    const vw = videoSize.width || photo.width || 16;
    const vh = videoSize.height || photo.height || 9;
    const baseFit = Math.min(stageSize.width / vw, stageSize.height / vh);
    const elW = vw * baseFit;
    const elH = vh * baseFit;
    if (elW > 0 && elH > 0) {
      rotatedScale = Math.min(stageSize.width / elH, stageSize.height / elW, 1);
    }
  }

  return (
    <div
      className={cx(styles.playerRoot, uiHidden && styles.cursorHidden)}
      data-testid="video-player"
      data-ui-hidden={String(uiHidden)}
      onMouseMove={scheduleAutoHide}
    >
      <div ref={stageRef} className={styles.stage}>
        {codecError ? (
          <div className={styles.errorCard} data-testid="video-codec-fallback">
            <Icon name="alert-circle" size={28} />
            <div style={{ fontWeight: 500 }}>Format/codec video tidak dapat didekode langsung</div>
            <div style={{ color: "rgba(255,255,255,0.72)", fontSize: "var(--font-size-sm)" }}>
              File .{photo.extension} memerlukan codec eksternal. Buka di pemutar sistem Windows.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
              <Button variant="primary" icon="play" onClick={onOpenExternal}>
                Buka di pemutar eksternal
              </Button>
              {onOpenFolder ? (
                <Button variant="secondary" icon="folder" onClick={onOpenFolder}>
                  Buka lokasi file
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <video
            ref={videoRef}
            data-testid="video-element"
            src={src}
            crossOrigin="anonymous"
            controls={false}
            playsInline
            preload="auto"
            className={styles.videoEl}
            style={{
              filter: `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`,
              transform: `rotate(${rotationDeg}deg) scale(${rotatedScale * (flipH ? -1 : 1)}, ${rotatedScale})`,
            }}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const dur = Number.isFinite(v.duration) ? v.duration : 0;
              setDuration(dur);
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoSize({ width: v.videoWidth, height: v.videoHeight });
              }
              onVideoMeta?.({
                width: v.videoWidth || 0,
                height: v.videoHeight || 0,
                duration: dur,
              });
              if (v.currentTime === 0 && Number.isFinite(v.duration) && v.duration > 0.2) {
                v.currentTime = 0.1;
              }
            }}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              setCurrentTime(t);
              if (
                !e.currentTarget.paused &&
                abEnabled &&
                abStart !== null &&
                abEnd !== null &&
                abEnd > abStart &&
                t >= abEnd
              ) {
                e.currentTarget.currentTime = abStart;
              }
            }}
            onError={() => {
              setCodecError(true);
            }}
          />
        )}
        <div className={cx(styles.topScrim, styles.uiLayer, uiHidden && styles.uiHidden)} />
        <div className={cx(styles.bottomScrim, styles.uiLayer, uiHidden && styles.uiHidden)} />
        {!codecError && activeSubtitleText ? (
          <div
            className={styles.subtitleOverlay}
            style={subtitleOverlayInlineStyle}
            data-testid="video-subtitle-overlay"
          >
            {activeSubtitleText}
          </div>
        ) : null}
      </div>

      {/* Top Floating Bar */}
      <div className={cx(styles.topBar, styles.uiLayer, uiHidden && styles.uiHidden)}>
        <div className={styles.leftCapsule}>
          <div
            role="button"
            tabIndex={0}
            aria-label="Kembali ke Koleksi"
            title="Kembali ke Koleksi (Esc)"
            data-testid="viewer-back-btn"
            className={styles.backIconBtn}
            onClick={onBack}
            onKeyDown={onActivateKey(onBack)}
          >
            <Icon name="chevron-left" size={18} />
          </div>
          <div className={styles.metaText}>
            <div className={styles.fileName} data-testid="viewer-filename">
              {photo.fileName}
            </div>
            <div className={styles.fileSub}>
              {formatShortDate(photo.takenAt)} · {photo.extension.toUpperCase()} ·{" "}
              {formatBytes(photo.sizeBytes)}
            </div>
          </div>
        </div>

        <div className={styles.rightCapsule}>
          <div
            role="button"
            tabIndex={canPrev ? 0 : -1}
            aria-label="Media sebelumnya"
            title="Media sebelumnya"
            aria-disabled={!canPrev}
            data-testid="video-prev-btn"
            className={cx(styles.dockBtn, !canPrev && styles.dockBtnDisabled)}
            onClick={() => canPrev && onPrev?.()}
            onKeyDown={onActivateKey(() => canPrev && onPrev?.(), !canPrev)}
          >
            <Icon name="chevron-left" size={16} />
          </div>
          <div
            role="button"
            tabIndex={canNext ? 0 : -1}
            aria-label="Media berikutnya"
            title="Media berikutnya"
            aria-disabled={!canNext}
            data-testid="video-next-btn"
            className={cx(styles.dockBtn, !canNext && styles.dockBtnDisabled)}
            onClick={() => canNext && onNext?.()}
            onKeyDown={onActivateKey(() => canNext && onNext?.(), !canNext)}
          >
            <Icon name="chevron-right" size={16} />
          </div>
          {onToggleFavorite ? (
            <div
              role="button"
              tabIndex={0}
              aria-label="Favoritkan video"
              title="Favoritkan video"
              aria-pressed={photo.isFavorite}
              data-testid="video-fav-btn"
              className={cx(styles.dockBtn, photo.isFavorite && styles.dockBtnActive)}
              onClick={onToggleFavorite}
              onKeyDown={onActivateKey(onToggleFavorite)}
            >
              <Icon name={photo.isFavorite ? "heart-filled" : "heart"} size={16} />
            </div>
          ) : null}
          {onToggleInfo ? (
            <div
              role="button"
              tabIndex={0}
              aria-label="Panel informasi"
              title="Panel informasi (I)"
              aria-pressed={infoOpen}
              data-testid="video-info-btn"
              className={cx(styles.dockBtn, infoOpen && styles.dockBtnActive)}
              onClick={onToggleInfo}
              onKeyDown={onActivateKey(onToggleInfo)}
            >
              <Icon name="info" size={16} />
            </div>
          ) : null}
          <div
            role="button"
            tabIndex={0}
            aria-label={hideUiLocked ? "Tampilkan UI (U)" : "Sembunyikan UI (U)"}
            title={hideUiLocked ? "Tampilkan UI (U)" : "Sembunyikan UI (U)"}
            aria-pressed={hideUiLocked}
            data-testid="video-hide-ui-btn"
            className={cx(styles.dockBtn, hideUiLocked && styles.dockBtnActive)}
            onClick={() => setHideUiLocked((h) => !h)}
            onKeyDown={onActivateKey(() => setHideUiLocked((h) => !h))}
          >
            <Icon name={hideUiLocked ? "eye" : "eye-off"} size={16} />
          </div>
        </div>
      </div>

      {/* Bottom Floating Seekbar + Pill Dock + Visual & Audio Card (hidden on codecError) */}
      {!codecError ? (
        <div className={cx(styles.bottomOverlay, styles.uiLayer, uiHidden && styles.uiHidden)}>
        <div className={styles.seekRow}>
          <span className={styles.timecodeEdge} data-testid="video-timecode">
            {formatTimecode(displayedTime)}
          </span>
          <div style={{ flex: 1 }}>
            <Slider
              ariaLabel="Posisi video"
              value={displayedTime}
              min={0}
              max={Math.max(1, duration)}
              step={0.05}
              testId="video-seek-slider"
              onValueChange={handleSeekSliderChange}
              onDragStateChange={handleSeekDragStateChange}
            />
          </div>
          <span className={cx(styles.timecodeEdge, styles.timecodeEdgeRight)}>
            {formatTimecode(duration)}
          </span>
        </div>

        <div className={styles.dockWrap}>
          {advancedMode ? (
            <div className={styles.visualAudioCard} data-testid="video-advanced-panel">
              <div className={styles.cardHeader}>
                <span className={styles.cardTitle}>Visual &amp; Audio</span>
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Reset Visual & Audio"
                  data-testid="video-visual-reset"
                  className={styles.cardReset}
                  onClick={handleResetVisualAudio}
                  onKeyDown={onActivateKey(handleResetVisualAudio)}
                >
                  Reset
                </div>
              </div>
              <Slider
                label="Audio Boost"
                value={audioBoost}
                defaultValue={100}
                min={0}
                max={200}
                formatValue={(v) => `${v}%`}
                testId="video-boost-slider"
                onValueChange={(val) => {
                  if (val > 100) ensureAudioBoostGraph();
                  setAudioBoost(val);
                }}
              />
              <Slider
                label="Kecerahan"
                value={brightness}
                defaultValue={100}
                min={50}
                max={150}
                formatValue={(v) => `${v}%`}
                testId="video-brightness-slider"
                onValueChange={setBrightness}
              />
              <Slider
                label="Kontras"
                value={contrast}
                defaultValue={100}
                min={50}
                max={150}
                formatValue={(v) => `${v}%`}
                testId="video-contrast-slider"
                onValueChange={setContrast}
              />
              <Slider
                label="Saturasi"
                value={saturation}
                defaultValue={100}
                min={0}
                max={200}
                formatValue={(v) => `${v}%`}
                testId="video-saturation-slider"
                onValueChange={setSaturation}
              />
            </div>
          ) : null}

          <div className={styles.dockPill}>
            <div
              role="button"
              tabIndex={0}
              aria-label={playing ? "Jeda" : "Putar"}
              title={playing ? "Jeda (Spasi / K)" : "Putar (Spasi / K)"}
              data-testid="video-play-btn"
              className={styles.playCircleBtn}
              onClick={togglePlay}
              onKeyDown={onActivateKey(togglePlay)}
            >
              <Icon name={playing ? "pause" : "play"} size={16} />
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Mundur 5 detik"
              title="Mundur 5 detik"
              data-testid="video-skip-back"
              className={styles.dockBtn}
              onClick={() => seekTo(currentTime - 5)}
              onKeyDown={onActivateKey(() => seekTo(currentTime - 5))}
            >
              <Icon name="skip-back" size={16} />
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Maju 5 detik"
              title="Maju 5 detik"
              data-testid="video-skip-forward"
              className={styles.dockBtn}
              onClick={() => seekTo(currentTime + 5)}
              onKeyDown={onActivateKey(() => seekTo(currentTime + 5))}
            >
              <Icon name="skip-forward" size={16} />
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label={muted ? "Bunyikan" : "Bisukan"}
              title={muted ? "Bunyikan audio (M)" : "Bisukan audio (M)"}
              aria-pressed={muted}
              data-testid="video-mute-btn"
              className={cx(styles.dockBtn, muted && styles.dockBtnActive)}
              onClick={() => setMuted((m) => !m)}
              onKeyDown={onActivateKey(() => setMuted((m) => !m))}
            >
              <Icon name={muted ? "volume-off" : "volume"} size={16} />
            </div>

            <div className={styles.dockDivider} />

            <div
              role="button"
              tabIndex={0}
              aria-label="Mundur 1 frame"
              title="Mundur 1 frame (,)"
              data-testid="video-step-back"
              className={styles.dockBtn}
              onClick={() => stepFrame(-1)}
              onKeyDown={onActivateKey(() => stepFrame(-1))}
            >
              <Icon name="chevrons-left" size={16} />
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Maju 1 frame"
              title="Maju 1 frame (.)"
              data-testid="video-step-forward"
              className={styles.dockBtn}
              onClick={() => stepFrame(1)}
              onKeyDown={onActivateKey(() => stepFrame(1))}
            >
              <Icon name="chevrons-right" size={16} />
            </div>

            <div style={{ position: "relative" }}>
              {speedMenuOpen ? (
                <div className={styles.speedPopover} data-testid="video-speed-popover">
                  {SPEED_OPTIONS.map((opt) => (
                    <div
                      key={opt.value}
                      role="button"
                      tabIndex={0}
                      className={cx(
                        styles.speedItem,
                        playbackRate === opt.value && styles.speedItemActive,
                      )}
                      onClick={() => {
                        setPlaybackRate(opt.value);
                        setSpeedMenuOpen(false);
                      }}
                      onKeyDown={onActivateKey(() => {
                        setPlaybackRate(opt.value);
                        setSpeedMenuOpen(false);
                      })}
                    >
                      {opt.label}
                    </div>
                  ))}
                </div>
              ) : null}
              <div
                role="button"
                tabIndex={0}
                aria-label="Kecepatan putar"
                title="Kecepatan putar"
                data-testid="video-speed-select"
                className={cx(styles.dockBtn, styles.speedBtn)}
                onClick={() => setSpeedMenuOpen((o) => !o)}
                onKeyDown={onActivateKey(() => setSpeedMenuOpen((o) => !o))}
              >
                {playbackRate}×
              </div>
            </div>

            <div className={styles.dockDivider} />

            <div
              role="button"
              tabIndex={0}
              aria-label="Tetapkan titik A"
              title="Tetapkan titik awal A-B Loop ([)"
              aria-pressed={abStart !== null}
              data-testid="video-ab-set-a"
              className={cx(styles.dockBtn, abStart !== null && styles.dockBtnActive)}
              onClick={() => setAbPoint("a", videoRef.current?.currentTime ?? currentTime)}
              onKeyDown={onActivateKey(() =>
                setAbPoint("a", videoRef.current?.currentTime ?? currentTime),
              )}
            >
              A
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Tetapkan titik B"
              title="Tetapkan titik akhir A-B Loop (])"
              aria-pressed={abEnd !== null}
              data-testid="video-ab-set-b"
              className={cx(styles.dockBtn, abEnd !== null && styles.dockBtnActive)}
              onClick={() => setAbPoint("b", videoRef.current?.currentTime ?? currentTime)}
              onKeyDown={onActivateKey(() =>
                setAbPoint("b", videoRef.current?.currentTime ?? currentTime),
              )}
            >
              B
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Ulangi video / A-B Loop"
              title="Ulangi video / Hapus A-B Loop"
              aria-pressed={loopVideo || abEnabled}
              data-testid="video-loop-toggle"
              className={cx(styles.dockBtn, (loopVideo || abEnabled) && styles.dockBtnActive)}
              onClick={() => {
                if (abEnabled) {
                  setAbStart(null);
                  setAbEnd(null);
                  setAbEnabled(false);
                } else {
                  setLoopVideo((l) => !l);
                }
              }}
              onKeyDown={onActivateKey(() => {
                if (abEnabled) {
                  setAbStart(null);
                  setAbEnd(null);
                  setAbEnabled(false);
                } else {
                  setLoopVideo((l) => !l);
                }
              })}
            >
              <Icon name="repeat" size={16} />
            </div>

            <div className={styles.dockDivider} />

            <div
              role="button"
              tabIndex={0}
              aria-label="Visual & Audio"
              title="Pengaturan Visual & Audio (V)"
              aria-pressed={advancedMode}
              data-testid="video-advanced-toggle"
              className={cx(styles.dockBtn, advancedMode && styles.dockBtnActive)}
              onClick={() => setAdvancedMode((a) => !a)}
              onKeyDown={onActivateKey(() => setAdvancedMode((a) => !a))}
            >
              <Icon name="sliders" size={16} />
            </div>

            <div style={{ position: "relative" }}>
              {subMenuOpen ? (
                <SubtitlePopover
                  tracks={subtitleTracks}
                  activeTrackId={activeSubTrackId}
                  delaySec={subDelaySec}
                  styleConfig={subtitleStyle}
                  onSelectTrack={(trackId) => {
                    if (trackId) lastSubTrackIdRef.current = trackId;
                    setActiveSubTrackId(trackId);
                  }}
                  onLoadExternalSubtitle={() => void handleLoadExternalSubtitle()}
                  onChangeDelaySec={setSubDelaySec}
                  onUpdateStyle={updateSubtitleStyle}
                  onResetAll={() => {
                    setSubDelaySec(0);
                    resetSubtitleStyle();
                  }}
                />
              ) : null}
              <div
                role="button"
                tabIndex={0}
                aria-label="Subtitel & Kustomisasi"
                title="Subtitel & Kustomisasi (C)"
                aria-pressed={activeSubTrackId !== null}
                data-testid="video-subtitle-btn"
                className={cx(styles.dockBtn, activeSubTrackId !== null && styles.dockBtnActive)}
                onClick={() => setSubMenuOpen((o) => !o)}
                onKeyDown={onActivateKey(() => setSubMenuOpen((o) => !o))}
              >
                <Icon name="subtitles" size={16} />
              </div>
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Tangkap Frame (PNG)"
              title="Tangkap frame saat ini sebagai PNG"
              data-testid="video-capture-btn"
              className={styles.dockBtn}
              onClick={handleCaptureFrame}
              onKeyDown={onActivateKey(handleCaptureFrame)}
            >
              <Icon name="camera" size={16} />
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Picture in Picture"
              title="Picture-in-Picture (Jendela mengambang MediaPeak)"
              aria-pressed={pipActive}
              data-testid="video-pip-btn"
              className={cx(styles.dockBtn, pipActive && styles.dockBtnActive)}
              onClick={() => void handleTogglePiP()}
              onKeyDown={onActivateKey(() => void handleTogglePiP())}
            >
              <Icon name="pip" size={16} />
            </div>

            <div
              role="button"
              tabIndex={0}
              aria-label="Layar penuh"
              title="Layar penuh (F / F11)"
              aria-pressed={fullscreen}
              data-testid="video-fullscreen-btn"
              className={cx(styles.dockBtn, fullscreen && styles.dockBtnActive)}
              onClick={onToggleFullscreen}
              onKeyDown={onActivateKey(onToggleFullscreen)}
            >
              <Icon name={fullscreen ? "minimize" : "maximize"} size={16} />
            </div>
          </div>
        </div>
      </div>
      ) : null}

      {previewPipSession ? (
        <PipMiniPlayer
          standalone={false}
          photoId={previewPipSession.photoId}
          fileName={previewPipSession.fileName}
          src={src}
          initialTime={previewPipSession.currentTime}
          initialPlaying={previewPipSession.playing}
          initialMuted={previewPipSession.muted}
          playbackRate={previewPipSession.playbackRate}
          loopVideo={previewPipSession.loopVideo}
          subtitleTracks={subtitleTracks}
          initialSubTrackId={previewPipSession.subTrackId}
          onClose={applyPipSync}
        />
      ) : null}
    </div>
  );
}

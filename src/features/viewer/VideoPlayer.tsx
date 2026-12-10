import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";
import { Button, ContextMenu, Icon, type MenuItemDef } from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import { open as openDialog, save as saveDialog } from "../../lib/ipc/dialog";
import type {
  PhotoItem,
  SubtitleTrack,
  VideoBookmark,
  VideoChapter,
} from "../../lib/ipc/library";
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
import { formatKeyboardEventCombo, useSettingsStore } from "../../stores/settingsStore";
import { useToastStore } from "../../stores/toastStore";
import { formatBytes, formatShortDate } from "./formatters";
import { PipMiniPlayer } from "./PipMiniPlayer";
import { SubtitlePopover } from "./SubtitlePopover";
import { formatTimecode } from "./videoHelpers";
import { VlcAudioEngine } from "./vlc/audioEngine";
import { BookmarkPopover } from "./vlc/BookmarkPopover";
import { EffectsPopover } from "./vlc/EffectsPopover";
import { matchesGestureButton, VlcMouseGestureTracker, type RecognizedGestureAction } from "./vlc/gestures";
import { GoToTimeDialog } from "./vlc/GoToTimeDialog";
import {
  computeAspectScale,
  computeCropClipPath,
  computeVideoFilterCss,
  computeVideoTransformCss,
  DEFAULT_VIDEO_EFFECTS,
  drawSnapshotWithEffects,
  resolveSvgSharpenMatrix,
} from "./vlc/videoEffects";
import { VideoOsdLayer } from "./vlc/VideoOsdLayer";
import { VideoSeekSection } from "./vlc/VideoSeekSection";
import { VideoSubtitleLayer } from "./vlc/VideoSubtitleLayer";
import {
  ASPECT_RATIO_SEQUENCE,
  CROP_MODE_SEQUENCE,
  type OsdPayload,
  type VideoEffectsConfig,
  type VlcRepeatMode,
} from "./vlc/vlcTypes";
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

const PLAYBACK_RATES: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.25, label: "0.25×" },
  { value: 0.5, label: "0.5×" },
  { value: 0.75, label: "0.75×" },
  { value: 1, label: "1×" },
  { value: 1.25, label: "1.25×" },
  { value: 1.5, label: "1.5×" },
  { value: 2, label: "2×" },
  { value: 4, label: "4×" },
];

const REPEAT_SEQUENCE: readonly VlcRepeatMode[] = ["off", "one", "all"];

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
  const filterUid = useId().replace(/:/g, "");
  const sharpenId = `mp-sharpen-${filterUid}`;
  const posterizeId = `mp-poster-${filterUid}`;

  const pushToast = useToastStore((s) => s.push);
  const shortcuts = useSettingsStore((s) => s.shortcuts);
  const subtitleStyle = useSettingsStore((s) => s.subtitleStyle);
  const updateSubtitleStyle = useSettingsStore((s) => s.updateSubtitleStyle);
  const resetSubtitleStyle = useSettingsStore((s) => s.resetSubtitleStyle);
  const audioDsp = useSettingsStore((s) => s.audioDsp);
  const updateAudioDsp = useSettingsStore((s) => s.updateAudioDsp);
  const resetAudioDsp = useSettingsStore((s) => s.resetAudioDsp);
  const vlcGestureTrigger = useSettingsStore((s) => s.vlcGestureTrigger);
  const vlcResumeBehavior = useSettingsStore((s) => s.vlcResumeBehavior);
  const vlcDefaultRepeat = useSettingsStore((s) => s.vlcDefaultRepeat);
  const vlcVideoVolume = useSettingsStore((s) => s.vlcVideoVolume);
  const setVlcVideoVolume = useSettingsStore((s) => s.setVlcVideoVolume);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const audioEngineRef = useRef<VlcAudioEngine>(new VlcAudioEngine());
  const gestureTrackerRef = useRef<VlcMouseGestureTracker>(new VlcMouseGestureTracker());
  const lastGestureConsumedRef = useRef(false);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekPreviewTime, setSeekPreviewTime] = useState<number | null>(null);
  const [frameStepping, setFrameStepping] = useState(false);
  const [duration, setDuration] = useState(0);
  const [videoSize, setVideoSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const draggingSeekRef = useRef(false);
  const seekPreviewRef = useRef<number | null>(null);
  const lastScrubSeekAtRef = useRef(0);

  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [repeatMode, setRepeatMode] = useState<VlcRepeatMode>(vlcDefaultRepeat);
  const [shuffleActive, setShuffleActive] = useState(false);

  const [abStart, setAbStart] = useState<number | null>(null);
  const [abEnd, setAbEnd] = useState<number | null>(null);
  const [abEnabled, setAbEnabled] = useState(false);

  const [videoEffects, setVideoEffects] = useState<VideoEffectsConfig>(DEFAULT_VIDEO_EFFECTS);
  const [codecError, setCodecError] = useState(false);
  const [hideUiLocked, setHideUiLocked] = useState(false);
  const [autoUiHidden, setAutoUiHidden] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [advancedMode, setAdvancedMode] = useState(false);
  const [subMenuOpen, setSubMenuOpen] = useState(false);
  const [bookmarkPopoverMode, setBookmarkPopoverMode] = useState<"bookmarks" | "chapters" | null>(
    null,
  );
  const [goToDialogOpen, setGoToDialogOpen] = useState(false);

  const [subtitleTracks, setSubtitleTracks] = useState<readonly SubtitleTrack[]>([]);
  const [activeSubTrackId, setActiveSubTrackId] = useState<string | null>(null);
  const [secondarySubTrackId, setSecondarySubTrackId] = useState<string | null>(null);
  const [subDelaySec, setSubDelaySec] = useState(0);
  const lastSubTrackIdRef = useRef<string | null>(null);

  const [chapters, setChapters] = useState<readonly VideoChapter[]>([]);
  const [bookmarks, setBookmarks] = useState<readonly VideoBookmark[]>([]);
  const [resumeCandidateSec, setResumeCandidateSec] = useState<number | null>(null);
  const [osd, setOsd] = useState<OsdPayload | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const osdSeqRef = useRef(0);

  const [pipActive, setPipActive] = useState(false);
  const [previewPipSession, setPreviewPipSession] = useState<PipWindowOptions | null>(null);

  const uiHidden =
    hideUiLocked ||
    (playing &&
      !advancedMode &&
      !speedMenuOpen &&
      !subMenuOpen &&
      bookmarkPopoverMode === null &&
      !goToDialogOpen &&
      autoUiHidden);

  const showOsd = useCallback((label: string, value?: string) => {
    const id = ++osdSeqRef.current;
    setOsd({ id, label, ...(value !== undefined ? { value } : {}) });
    if (osdTimerRef.current !== null) {
      window.clearTimeout(osdTimerRef.current);
    }
    osdTimerRef.current = window.setTimeout(() => {
      setOsd((cur) => (cur?.id === id ? null : cur));
      osdTimerRef.current = null;
    }, 1400);
  }, []);

  const scheduleAutoHide = useCallback(() => {
    setAutoUiHidden(false);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (
      playing &&
      !advancedMode &&
      !speedMenuOpen &&
      !subMenuOpen &&
      bookmarkPopoverMode === null &&
      !goToDialogOpen &&
      !hideUiLocked
    ) {
      idleTimerRef.current = window.setTimeout(() => setAutoUiHidden(true), 2400);
    }
  }, [
    playing,
    advancedMode,
    speedMenuOpen,
    subMenuOpen,
    bookmarkPopoverMode,
    goToDialogOpen,
    hideUiLocked,
  ]);

  useEffect(() => {
    scheduleAutoHide();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };
  }, [scheduleAutoHide]);

  // Dispose WebAudio context cleanly on video change & unmount (PERF-02)
  useEffect(() => {
    const engine = audioEngineRef.current;
    return () => {
      engine.dispose();
    };
  }, [photo.id]);

  // Reset per-video state & fetch subtitles, chapters, bookmarks, and playback resume state
  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setSeekPreviewTime(null);
    seekPreviewRef.current = null;
    draggingSeekRef.current = false;
    setFrameStepping(false);
    setDuration(0);
    setVideoSize({ width: 0, height: 0 });
    setAbStart(null);
    setAbEnd(null);
    setAbEnabled(false);
    setCodecError(false);
    setSpeedMenuOpen(false);
    setSubMenuOpen(false);
    setBookmarkPopoverMode(null);
    setSubDelaySec(0);
    setSubtitleTracks([]);
    setActiveSubTrackId(null);
    setSecondarySubTrackId(null);
    lastSubTrackIdRef.current = null;
    setChapters([]);
    setBookmarks([]);
    setResumeCandidateSec(null);

    let alive = true;
    void Promise.allSettled([
      libraryAdapter.getVideoSubtitles(photo.id),
      libraryAdapter.getVideoChapters(photo.id),
      libraryAdapter.listVideoBookmarks(photo.id),
      libraryAdapter.getVideoPlaybackState(photo.id),
    ]).then(([subsRes, chapRes, bmRes, stateRes]) => {
      if (!alive) return;
      if (subsRes.status === "fulfilled") {
        setSubtitleTracks(subsRes.value);
        const preferred =
          stateRes.status === "fulfilled" && stateRes.value?.subTrackId
            ? subsRes.value.find((t) => t.id === stateRes.value?.subTrackId)?.id ??
              subsRes.value[0]?.id ??
              null
            : subsRes.value[0]?.id ?? null;
        setActiveSubTrackId(preferred);
        lastSubTrackIdRef.current = preferred;
      }
      if (chapRes.status === "fulfilled") {
        setChapters(chapRes.value);
      }
      if (bmRes.status === "fulfilled") {
        setBookmarks(bmRes.value);
      }
      if (stateRes.status === "fulfilled" && stateRes.value) {
        const saved = stateRes.value;
        if (saved.playbackRate > 0) {
          setPlaybackRate(saved.playbackRate);
        }
        if (saved.aspectRatio || saved.cropMode) {
          setVideoEffects((prev) => ({
            ...prev,
            aspectRatio: (saved.aspectRatio as VideoEffectsConfig["aspectRatio"]) || "default",
            cropMode: (saved.cropMode as VideoEffectsConfig["cropMode"]) || "none",
          }));
        }
        if (
          saved.positionSec >= 5 &&
          saved.durationSec > 10 &&
          saved.positionSec < saved.durationSec - 4
        ) {
          if (vlcResumeBehavior === "always") {
            const v = videoRef.current;
            if (v) v.currentTime = saved.positionSec;
            setCurrentTime(saved.positionSec);
            showOsd("Melanjutkan", formatTimecode(saved.positionSec));
          } else if (vlcResumeBehavior === "ask") {
            setResumeCandidateSec(saved.positionSec);
          }
        }
      }
    });

    return () => {
      alive = false;
    };
  }, [photo.id, vlcResumeBehavior, showOsd]);

  // Persist playback state periodically and cleanly on unmount / video change
  const latestPosRef = useRef({ time: 0, dur: 0, rate: 1, aspect: "default", crop: "none", subId: null as string | null });
  latestPosRef.current = {
    time: currentTime,
    dur: duration,
    rate: playbackRate,
    aspect: videoEffects.aspectRatio,
    crop: videoEffects.cropMode,
    subId: activeSubTrackId,
  };

  useEffect(() => {
    const persistNow = () => {
      const snap = latestPosRef.current;
      if (snap.dur <= 0) return;
      void libraryAdapter.saveVideoPlaybackState({
        photoId: photo.id,
        positionSec: snap.time,
        durationSec: snap.dur,
        playbackRate: snap.rate,
        aspectRatio: snap.aspect,
        cropMode: snap.crop,
        subTrackId: snap.subId,
        updatedAt: Date.now(),
      });
    };
    const iv = window.setInterval(persistNow, 5000);
    return () => {
      window.clearInterval(iv);
      persistNow();
    };
  }, [photo.id]);

  // Sync HTMLMediaElement playback rate & loop mode
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
    v.loop = repeatMode === "one" && !abEnabled;
  }, [playbackRate, repeatMode, abEnabled]);

  // Sync Web Audio DSP lazily & native volume/mute
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const clampedVol = Math.min(1, Math.max(0, (audioDsp.audioBoostPct / 100) * vlcVideoVolume));
    v.muted = muted || audioDsp.audioBoostPct === 0;
    v.volume = Math.min(1, clampedVol);
    audioEngineRef.current.attachAndApply(v, audioDsp);
  }, [muted, audioDsp, vlcVideoVolume, photo.id]);

  const seekTo = useCallback((nextTime: number, fast = false) => {
    const v = videoRef.current;
    if (!v) return;
    const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const clamped = maxD > 0 ? Math.min(maxD, Math.max(0, nextTime)) : Math.max(0, nextTime);
    setFrameStepping(false);
    if (fast && typeof v.fastSeek === "function") {
      v.fastSeek(clamped);
    } else {
      v.currentTime = clamped;
    }
    setCurrentTime(clamped);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    audioEngineRef.current.attachAndApply(v, audioDsp);
    audioEngineRef.current.resume();
    if (v.paused) {
      void v.play().catch(() => setPlaying(false));
    } else {
      v.pause();
    }
  }, [audioDsp]);

  const stopPlayback = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = 0;
    setCurrentTime(0);
    setPlaying(false);
    showOsd("Dihentikan");
  }, [showOsd]);

  const stepFrame = useCallback((dir: -1 | 1) => {
    const v = videoRef.current;
    if (!v) return;
    if (!v.paused) v.pause();
    const frameSec = 1 / 30;
    const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const next = Math.max(0, Math.min(maxD || 999999, (v.currentTime || 0) + dir * frameSec));
    v.currentTime = next;
    setFrameStepping(true);
    setCurrentTime(next);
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

  const setAbPoint = useCallback(
    (which: "a" | "b", atTime: number) => {
      if (which === "a") {
        setAbStart(atTime);
        if (abEnd !== null && atTime < abEnd) setAbEnabled(true);
        showOsd("Titik A", formatTimecode(atTime));
      } else {
        if (abStart !== null && atTime < abStart) {
          setAbStart(atTime);
          setAbEnd(abStart);
          setAbEnabled(true);
        } else {
          setAbEnd(atTime);
          if (abStart !== null) setAbEnabled(true);
        }
        showOsd("Titik B", formatTimecode(atTime));
      }
    },
    [abEnd, abStart, showOsd],
  );

  const cycleRateCoarse = useCallback(
    (dir: -1 | 1) => {
      const steps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
      const next =
        dir > 0
          ? (steps.find((s) => s > playbackRate + 0.01) ?? 4)
          : ([...steps].reverse().find((s) => s < playbackRate - 0.01) ?? 0.25);
      setPlaybackRate(next);
      showOsd("Kecepatan", `${next}×`);
    },
    [playbackRate, showOsd],
  );

  const adjustRateFine = useCallback(
    (delta: number) => {
      const next = +Math.min(4, Math.max(0.25, playbackRate + delta)).toFixed(2);
      setPlaybackRate(next);
      showOsd("Kecepatan", `${next}×`);
    },
    [playbackRate, showOsd],
  );

  const cycleAspectRatio = useCallback(() => {
    setVideoEffects((prev) => {
      const idx = ASPECT_RATIO_SEQUENCE.indexOf(prev.aspectRatio);
      const next = ASPECT_RATIO_SEQUENCE[(idx + 1) % ASPECT_RATIO_SEQUENCE.length] ?? "default";
      showOsd("Rasio Aspek", next);
      return { ...prev, aspectRatio: next };
    });
  }, [showOsd]);

  const cycleCropMode = useCallback(() => {
    setVideoEffects((prev) => {
      const idx = CROP_MODE_SEQUENCE.indexOf(prev.cropMode);
      const next = CROP_MODE_SEQUENCE[(idx + 1) % CROP_MODE_SEQUENCE.length] ?? "none";
      showOsd("Crop", next);
      return { ...prev, cropMode: next };
    });
  }, [showOsd]);

  const toggleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      const idx = REPEAT_SEQUENCE.indexOf(prev);
      const next = REPEAT_SEQUENCE[(idx + 1) % REPEAT_SEQUENCE.length] ?? "off";
      showOsd(
        "Ulangi",
        next === "one" ? "1 Video" : next === "all" ? "Semua Playlist" : "Nonaktif",
      );
      return next;
    });
  }, [showOsd]);

  const handleAddBookmark = useCallback(() => {
    const t = videoRef.current?.currentTime ?? currentTime;
    const label = `Penanda ${bookmarks.length + 1} (${formatTimecode(t)})`;
    void libraryAdapter
      .addVideoBookmark(photo.id, t, label)
      .then((bm) => {
        setBookmarks((prev) => [...prev, bm].sort((a, b) => a.timeSec - b.timeSec));
        showOsd("Bookmark", formatTimecode(t));
      })
      .catch(() => pushToast({ title: "Gagal menyimpan bookmark", tone: "danger" }));
  }, [bookmarks.length, currentTime, photo.id, pushToast, showOsd]);

  const handleDeleteBookmark = useCallback(
    (bookmarkId: number) => {
      void libraryAdapter.deleteVideoBookmark(bookmarkId).then(() => {
        setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
      });
    },
    [],
  );

  const handleCaptureFrame = useCallback(() => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0 || v.videoHeight === 0) return;
    const canvas = document.createElement("canvas");
    if (!drawSnapshotWithEffects(v, canvas, videoEffects)) return;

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
            await libraryAdapter.saveVideoFrame(targetPath, bytes);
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
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      pushToast({ title: `Snapshot diunduh: ${frameName}`, tone: "success" });
      showOsd("Snapshot", frameName);
    }, "image/png");
  }, [photo.fileName, pushToast, showOsd, videoEffects]);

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
        void v.play().catch(() => setPlaying(false));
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
        await closePipWindow({
          photoId: photo.id,
          currentTime: Number.isFinite(v.currentTime) ? v.currentTime : currentTime,
          playbackRate,
          playing: !v.paused && !v.ended,
          muted,
          restoreMain: true,
        });
        return;
      }

      const wasPlaying = !v.paused && !v.ended;
      const timeNow = Number.isFinite(v.currentTime) ? v.currentTime : currentTime;
      v.pause();
      try {
        await openPipWindow({
          photoId: photo.id,
          fileName: photo.fileName,
          currentTime: timeNow,
          playbackRate,
          playing: wasPlaying,
          muted,
          loopVideo: repeatMode === "one",
          subTrackId: activeSubTrackId,
          width: videoSize.width || photo.width,
          height: videoSize.height || photo.height,
        });
        setPipActive(true);
      } catch {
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
      playbackRate,
      playing: wasPlaying,
      muted,
      loopVideo: repeatMode === "one",
      subTrackId: activeSubTrackId,
      width: videoSize.width || photo.width,
      height: videoSize.height || photo.height,
    });
  }, [
    activeSubTrackId,
    currentTime,
    muted,
    photo.fileName,
    photo.height,
    photo.id,
    photo.width,
    pipActive,
    playbackRate,
    previewPipSession,
    pushToast,
    repeatMode,
    videoSize.height,
    videoSize.width,
  ]);

  // Comprehensive configurable Vistra + VLC keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable) return;
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return;

      if (e.key === "F11") {
        e.preventDefault();
        onToggleFullscreen();
        return;
      }

      const combo = formatKeyboardEventCombo(e);
      if (hideUiLocked && (e.key === "Escape" || combo === shortcuts.escape)) {
        e.preventDefault();
        setHideUiLocked(false);
        setAutoUiHidden(false);
        return;
      }
      if (!combo) return;

      if (combo === shortcuts.escape) {
        e.preventDefault();
        if (subMenuOpen) setSubMenuOpen(false);
        else if (speedMenuOpen) setSpeedMenuOpen(false);
        else if (bookmarkPopoverMode) setBookmarkPopoverMode(null);
        else if (advancedMode) setAdvancedMode(false);
        else if (goToDialogOpen) setGoToDialogOpen(false);
        else if (fullscreen) onToggleFullscreen();
        else onBack();
      } else if (combo === shortcuts.videoPlayPause) {
        e.preventDefault();
        togglePlay();
      } else if (combo === shortcuts.videoStop) {
        e.preventDefault();
        stopPlayback();
      } else if (combo === shortcuts.videoMute) {
        e.preventDefault();
        setMuted((m) => {
          showOsd(!m ? "Dibisukan" : "Suara aktif");
          return !m;
        });
      } else if (combo === shortcuts.videoNextFrame) {
        e.preventDefault();
        stepFrame(1);
      } else if (combo === shortcuts.videoPrevFrame) {
        e.preventDefault();
        stepFrame(-1);
      } else if (combo === shortcuts.videoRateUp) {
        e.preventDefault();
        cycleRateCoarse(1);
      } else if (combo === shortcuts.videoRateDown) {
        e.preventDefault();
        cycleRateCoarse(-1);
      } else if (combo === shortcuts.videoRateFineUp) {
        e.preventDefault();
        adjustRateFine(0.1);
      } else if (combo === shortcuts.videoRateFineDown) {
        e.preventDefault();
        adjustRateFine(-0.1);
      } else if (combo === shortcuts.videoRateReset) {
        e.preventDefault();
        setPlaybackRate(1);
        showOsd("Kecepatan", "1×");
      } else if (combo === shortcuts.videoJumpBackShort) {
        e.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) - 5);
        showOsd("Mundur", "−5 dtk");
      } else if (combo === shortcuts.videoJumpFwdShort) {
        e.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) + 5);
        showOsd("Maju", "+5 dtk");
      } else if (combo === shortcuts.videoJumpBackMed) {
        e.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) - 10);
        showOsd("Mundur", "−10 dtk");
      } else if (combo === shortcuts.videoJumpFwdMed) {
        e.preventDefault();
        seekTo((videoRef.current?.currentTime ?? 0) + 10);
        showOsd("Maju", "+10 dtk");
      } else if (combo === shortcuts.videoVolUp) {
        e.preventDefault();
        const nextV = Math.min(1, +(vlcVideoVolume + 0.05).toFixed(2));
        setVlcVideoVolume(nextV);
        showOsd("Volume", `${Math.round(nextV * 100)}%`);
      } else if (combo === shortcuts.videoVolDown) {
        e.preventDefault();
        const nextV = Math.max(0, +(vlcVideoVolume - 0.05).toFixed(2));
        setVlcVideoVolume(nextV);
        showOsd("Volume", `${Math.round(nextV * 100)}%`);
      } else if (combo === shortcuts.videoCycleAspect) {
        e.preventDefault();
        cycleAspectRatio();
      } else if (combo === shortcuts.videoCycleCrop) {
        e.preventDefault();
        cycleCropMode();
      } else if (combo === shortcuts.videoToggleSub) {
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
      } else if (combo === shortcuts.videoCycleSubTrack) {
        e.preventDefault();
        if (subtitleTracks.length > 0) {
          const idx = activeSubTrackId
            ? subtitleTracks.findIndex((t) => t.id === activeSubTrackId)
            : -1;
          const next = subtitleTracks[idx + 1] ?? null;
          if (next) {
            lastSubTrackIdRef.current = next.id;
            setActiveSubTrackId(next.id);
            showOsd("Subtitel", next.label);
          } else {
            setActiveSubTrackId(null);
            showOsd("Subtitel", "Nonaktif");
          }
        }
      } else if (combo === shortcuts.videoSubDelayDown) {
        e.preventDefault();
        setSubDelaySec((d) => {
          const next = Math.max(-5, +(d - 0.05).toFixed(2));
          showOsd("Sinkron Subtitel", `${Math.round(next * 1000)} ms`);
          return next;
        });
      } else if (combo === shortcuts.videoSubDelayUp) {
        e.preventDefault();
        setSubDelaySec((d) => {
          const next = Math.min(5, +(d + 0.05).toFixed(2));
          showOsd("Sinkron Subtitel", `+${Math.round(next * 1000)} ms`);
          return next;
        });
      } else if (combo === shortcuts.videoAudioDelayDown) {
        e.preventDefault();
        const next = Math.max(-2, +(audioDsp.audioDelaySec - 0.05).toFixed(2));
        updateAudioDsp({ audioDelaySec: next });
        showOsd("Sinkron Audio", `${Math.round(next * 1000)} ms`);
      } else if (combo === shortcuts.videoAudioDelayUp) {
        e.preventDefault();
        const next = Math.min(2, +(audioDsp.audioDelaySec + 0.05).toFixed(2));
        updateAudioDsp({ audioDelaySec: next });
        showOsd("Sinkron Audio", `+${Math.round(next * 1000)} ms`);
      } else if (combo === shortcuts.videoAddBookmark) {
        e.preventDefault();
        handleAddBookmark();
      } else if (combo === shortcuts.videoGoToTime) {
        e.preventDefault();
        setGoToDialogOpen(true);
      } else if (combo === shortcuts.videoSnapshot) {
        e.preventDefault();
        handleCaptureFrame();
      } else if (combo === shortcuts.videoAbLoop) {
        e.preventDefault();
        const t = videoRef.current?.currentTime ?? currentTime;
        if (abStart === null) setAbPoint("a", t);
        else if (abEnd === null) setAbPoint("b", t);
        else {
          setAbStart(null);
          setAbEnd(null);
          setAbEnabled(false);
          showOsd("A-B Loop", "Nonaktif");
        }
      } else if (combo === shortcuts.videoNextChapter && chapters.length > 0) {
        e.preventDefault();
        const t = videoRef.current?.currentTime ?? currentTime;
        const nextChap = chapters.find((ch) => ch.startSec > t + 0.5);
        if (nextChap) {
          seekTo(nextChap.startSec);
          showOsd("Bab", nextChap.title);
        }
      } else if (combo === shortcuts.videoPrevChapter && chapters.length > 0) {
        e.preventDefault();
        const t = videoRef.current?.currentTime ?? currentTime;
        const prevChap = [...chapters].reverse().find((ch) => ch.startSec < t - 1.5);
        if (prevChap) {
          seekTo(prevChap.startSec);
          showOsd("Bab", prevChap.title);
        }
      } else if (combo === shortcuts.videoHideUi) {
        e.preventDefault();
        setHideUiLocked((h) => !h);
        setAutoUiHidden(false);
      } else if (combo === shortcuts.videoAudioBoost) {
        e.preventDefault();
        const nextBoost = audioDsp.audioBoostPct > 100 ? 100 : 150;
        updateAudioDsp({ audioBoostPct: nextBoost });
        showOsd("Audio Boost", `${nextBoost}%`);
      } else if (combo === shortcuts.fullscreen) {
        e.preventDefault();
        onToggleFullscreen();
      } else if (combo === shortcuts.toggleInfo) {
        e.preventDefault();
        onToggleInfo?.();
      } else if (combo === shortcuts.videoRotate) {
        e.preventDefault();
        setVideoEffects((prev) => ({
          ...prev,
          rotateDeg: ((prev.rotateDeg + 90) % 360) as 0 | 90 | 180 | 270,
        }));
      } else if (combo === shortcuts.prevPhoto && onPrev && canPrev) {
        e.preventDefault();
        onPrev();
      } else if (combo === shortcuts.nextPhoto && onNext && canNext) {
        e.preventDefault();
        onNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    abEnd,
    abStart,
    adjustRateFine,
    activeSubTrackId,
    advancedMode,
    audioDsp.audioBoostPct,
    audioDsp.audioDelaySec,
    bookmarkPopoverMode,
    canNext,
    canPrev,
    chapters,
    currentTime,
    cycleAspectRatio,
    cycleCropMode,
    cycleRateCoarse,
    fullscreen,
    goToDialogOpen,
    handleAddBookmark,
    handleCaptureFrame,
    hideUiLocked,
    onBack,
    onNext,
    onPrev,
    onToggleFullscreen,
    onToggleInfo,
    seekTo,
    setAbPoint,
    setVlcVideoVolume,
    shortcuts,
    showOsd,
    speedMenuOpen,
    stepFrame,
    stopPlayback,
    subMenuOpen,
    subtitleTracks,
    togglePlay,
    updateAudioDsp,
    vlcVideoVolume,
  ]);

  const handleRecognizedGesture = useCallback(
    (action: RecognizedGestureAction | null) => {
      if (!action) return;
      switch (action) {
        case "jumpBack":
          seekTo((videoRef.current?.currentTime ?? 0) - 10);
          showOsd("Gestur ←", "−10 dtk");
          break;
        case "jumpForward":
          seekTo((videoRef.current?.currentTime ?? 0) + 10);
          showOsd("Gestur →", "+10 dtk");
          break;
        case "volumeUp": {
          const next = Math.min(1, +(vlcVideoVolume + 0.1).toFixed(2));
          setVlcVideoVolume(next);
          showOsd("Gestur ↑", `Volume ${Math.round(next * 100)}%`);
          break;
        }
        case "volumeDown": {
          const next = Math.max(0, +(vlcVideoVolume - 0.1).toFixed(2));
          setVlcVideoVolume(next);
          showOsd("Gestur ↓", `Volume ${Math.round(next * 100)}%`);
          break;
        }
        case "togglePlay":
          togglePlay();
          showOsd("Gestur", playing ? "Jeda" : "Putar");
          break;
        case "toggleMute":
          setMuted((m) => {
            showOsd("Gestur", !m ? "Dibisukan" : "Suara aktif");
            return !m;
          });
          break;
        case "exitOrNext":
          if (fullscreen) onToggleFullscreen();
          else if (canNext && onNext) onNext();
          break;
      }
    },
    [
      canNext,
      fullscreen,
      onNext,
      onToggleFullscreen,
      playing,
      seekTo,
      setVlcVideoVolume,
      showOsd,
      togglePlay,
      vlcVideoVolume,
    ],
  );

  const handleStageWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      const next = Math.min(1, Math.max(0, +(vlcVideoVolume + delta).toFixed(2)));
      setVlcVideoVolume(next);
      showOsd("Volume", `${Math.round(next * 100)}%`);
    },
    [setVlcVideoVolume, showOsd, vlcVideoVolume],
  );

  const videoCtxMenuItems: readonly MenuItemDef[] = useMemo(
    () => [
      {
        id: "playpause",
        label: playing ? "Jeda video (Space)" : "Putar video (Space)",
        icon: playing ? "pause" : "play",
        onSelect: togglePlay,
      },
      {
        id: "stop",
        label: "Hentikan & ke awal (S)",
        icon: "skip-back",
        onSelect: stopPlayback,
      },
      { id: "sep-nav", separator: true },
      {
        id: "goto",
        label: "Lompat ke waktu… (Ctrl+G)",
        icon: "clock",
        onSelect: () => setGoToDialogOpen(true),
      },
      {
        id: "bookmark",
        label: "Tambah bookmark (Ctrl+B)",
        icon: "bookmark",
        onSelect: handleAddBookmark,
      },
      {
        id: "snapshot",
        label: "Tangkap snapshot frame (Shift+S)",
        icon: "camera",
        onSelect: handleCaptureFrame,
      },
      { id: "sep-av", separator: true },
      {
        id: "aspect",
        label: `Rasio aspek: ${videoEffects.aspectRatio} (A)`,
        icon: "aspect",
        onSelect: cycleAspectRatio,
      },
      {
        id: "crop",
        label: `Crop frame: ${videoEffects.cropMode}`,
        icon: "crop",
        onSelect: cycleCropMode,
      },
      {
        id: "effects",
        label: "Efek Video & Equalizer…",
        icon: "equalizer",
        onSelect: () => setAdvancedMode((v) => !v),
      },
      { id: "sep-sys", separator: true },
      {
        id: "external",
        label: "Buka di pemutar eksternal",
        icon: "upload",
        onSelect: onOpenExternal,
      },
      ...(onOpenFolder
        ? [
            {
              id: "folder",
              label: "Buka lokasi file",
              icon: "folder" as const,
              onSelect: onOpenFolder,
            },
          ]
        : []),
    ],
    [
      cycleAspectRatio,
      cycleCropMode,
      handleAddBookmark,
      handleCaptureFrame,
      onOpenExternal,
      onOpenFolder,
      playing,
      stopPlayback,
      togglePlay,
      videoEffects.aspectRatio,
      videoEffects.cropMode,
    ],
  );

  const displayedTime = seekPreviewTime ?? currentTime;
  const activeSubTrack = useMemo(
    () => subtitleTracks.find((tr) => tr.id === activeSubTrackId) ?? null,
    [activeSubTrackId, subtitleTracks],
  );
  const secondarySubTrack = useMemo(
    () => subtitleTracks.find((tr) => tr.id === secondarySubTrackId) ?? null,
    [secondarySubTrackId, subtitleTracks],
  );

  const aspectInfo = useMemo(
    () => computeAspectScale(videoEffects.aspectRatio, videoSize.width, videoSize.height),
    [videoEffects.aspectRatio, videoSize.height, videoSize.width],
  );
  const videoTransformCss = useMemo(
    () => computeVideoTransformCss(videoEffects, videoSize.width, videoSize.height),
    [videoEffects, videoSize.height, videoSize.width],
  );
  const videoFilterCss = useMemo(
    () =>
      computeVideoFilterCss(
        videoEffects,
        videoEffects.sharpen > 0 ? sharpenId : undefined,
        videoEffects.posterize ? posterizeId : undefined,
      ),
    [posterizeId, sharpenId, videoEffects],
  );
  const cropClipPath = useMemo(
    () =>
      computeCropClipPath(
        videoEffects.cropMode,
        videoEffects.edgeCrop,
        videoSize.width,
        videoSize.height,
      ),
    [videoEffects.cropMode, videoEffects.edgeCrop, videoSize.height, videoSize.width],
  );
  const sharpenMatrix = useMemo(
    () => resolveSvgSharpenMatrix(videoEffects.sharpen),
    [videoEffects.sharpen],
  );

  const subtitleActive = activeSubTrackId !== null || secondarySubTrackId !== null;

  return (
    <div
      className={cx(styles.playerRoot, uiHidden && styles.cursorHidden)}
      data-testid="video-player"
      data-ui-hidden={String(uiHidden)}
      onMouseMove={scheduleAutoHide}
    >
      {/* Hidden SVG filter definitions for real-time Sharpen and Posterize */}
      <svg className={styles.svgDefsHidden} aria-hidden="true">
        <defs>
          <filter id={sharpenId}>
            <feConvolveMatrix order="3" kernelMatrix={sharpenMatrix} preserveAlpha="true" />
          </filter>
          <filter id={posterizeId}>
            <feComponentTransfer>
              <feFuncR type="discrete" tableValues="0 0.25 0.5 0.75 1" />
              <feFuncG type="discrete" tableValues="0 0.25 0.5 0.75 1" />
              <feFuncB type="discrete" tableValues="0 0.25 0.5 0.75 1" />
            </feComponentTransfer>
          </filter>
        </defs>
      </svg>

      <ContextMenu items={videoCtxMenuItems} className={styles.contextStageWrap}>
        <div
          ref={stageRef}
          className={styles.stage}
          data-testid="video-stage"
          onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
            if (matchesGestureButton(e.button, vlcGestureTrigger)) {
              lastGestureConsumedRef.current = false;
              gestureTrackerRef.current.start(e.clientX, e.clientY);
            }
          }}
          onPointerMove={(e: PointerEvent<HTMLDivElement>) => {
            gestureTrackerRef.current.move(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            const res = gestureTrackerRef.current.finish();
            if (res.consumed) {
              lastGestureConsumedRef.current = true;
              handleRecognizedGesture(res.action);
            }
          }}
          onContextMenu={(e: MouseEvent<HTMLDivElement>) => {
            if (lastGestureConsumedRef.current) {
              lastGestureConsumedRef.current = false;
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onWheel={handleStageWheel}
          onDoubleClick={onToggleFullscreen}
        >
          {codecError ? (
            <div className={styles.errorCard} data-testid="video-codec-fallback">
              <Icon name="alert-circle" size={28} />
              <div className={styles.errorTitle}>Format/codec video tidak dapat didekode langsung</div>
              <div className={styles.errorSubtitle}>
                File .{photo.extension} memerlukan codec eksternal. Buka di pemutar sistem Windows.
              </div>
              <div className={styles.errorActions}>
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
              key={photo.id}
              ref={videoRef}
              src={src}
              data-testid="video-element"
              crossOrigin="anonymous"
              controls={false}
              playsInline
              preload="auto"
              className={styles.videoEl}
              style={{
                filter: videoFilterCss === "none" ? undefined : videoFilterCss,
                transform: videoTransformCss,
                objectFit: aspectInfo.objectFit,
                clipPath: cropClipPath,
              }}
              onClick={togglePlay}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                const dur = Number.isFinite(v.duration) ? v.duration : 0;
                setDuration(dur);
                if (dur > 0) {
                  const durMs = Math.round(dur * 1000);
                  if (!photo.durationMs || Math.abs(photo.durationMs - durMs) > 1500) {
                    void libraryAdapter.setVideoDurationMs(photo.id, durMs);
                  }
                }
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  setVideoSize({ width: v.videoWidth, height: v.videoHeight });
                }
                onVideoMeta?.({
                  width: v.videoWidth || 0,
                  height: v.videoHeight || 0,
                  duration: dur,
                });
                if (
                  resumeCandidateSec === null &&
                  v.currentTime === 0 &&
                  Number.isFinite(v.duration) &&
                  v.duration > 0.2
                ) {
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
                  abEnd > abStart + 0.05 &&
                  t >= abEnd
                ) {
                  e.currentTarget.currentTime = abStart;
                  setCurrentTime(abStart);
                }
              }}
              onEnded={() => {
                setPlaying(false);
                if (repeatMode === "all" && onNext && (canNext || shuffleActive)) {
                  onNext();
                }
              }}
              onError={() => {
                setPlaying(false);
                setCodecError(true);
              }}
            />
          )}

          <div className={cx(styles.topScrim, styles.uiLayer, uiHidden && styles.uiHidden)} />
          <div className={cx(styles.bottomScrim, styles.uiLayer, uiHidden && styles.uiHidden)} />

          {!codecError ? (
            <VideoSubtitleLayer
              primaryTrack={activeSubTrack}
              secondaryTrack={secondarySubTrack}
              displayedTime={displayedTime}
              subDelaySec={subDelaySec}
              styleConfig={subtitleStyle}
              uiVisible={!uiHidden}
            />
          ) : null}

          <VideoOsdLayer osd={osd} />

          {resumeCandidateSec !== null ? (
            <div className={styles.resumeOverlay} data-testid="video-resume-banner">
              <span>Lanjutkan dari {formatTimecode(resumeCandidateSec)}?</span>
              <Button
                variant="primary"
                size="sm"
                testId="video-resume-btn"
                onClick={() => {
                  seekTo(resumeCandidateSec);
                  setResumeCandidateSec(null);
                  togglePlay();
                }}
              >
                Lanjutkan
              </Button>
              <Button
                variant="ghost"
                size="sm"
                testId="video-restart-btn"
                onClick={() => setResumeCandidateSec(null)}
              >
                Dari awal
              </Button>
            </div>
          ) : null}
        </div>
      </ContextMenu>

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
            <div className={styles.fileName} data-testid="viewer-filename" title={photo.fileName}>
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
            title="Media sebelumnya (Alt+Kiri)"
            aria-disabled={!canPrev}
            data-testid="video-prev-btn"
            className={cx(styles.dockBtn, !canPrev && styles.dockBtnDisabled)}
            onClick={() => canPrev && onPrev?.()}
            onKeyDown={onActivateKey(() => canPrev && onPrev?.())}
          >
            <Icon name="chevron-left" size={16} />
          </div>
          <div
            role="button"
            tabIndex={canNext ? 0 : -1}
            aria-label="Media berikutnya"
            title="Media berikutnya (Alt+Kanan)"
            aria-disabled={!canNext}
            data-testid="video-next-btn"
            className={cx(styles.dockBtn, !canNext && styles.dockBtnDisabled)}
            onClick={() => canNext && onNext?.()}
            onKeyDown={onActivateKey(() => canNext && onNext?.())}
          >
            <Icon name="chevron-right" size={16} />
          </div>

          {onToggleFavorite ? (
            <div
              role="button"
              tabIndex={0}
              aria-label="Favoritkan video"
              title={photo.isFavorite ? "Hapus dari Favorit" : "Tambahkan ke Favorit"}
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
              title="Panel informasi & metadata (I)"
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
            aria-label={hideUiLocked ? "Tampilkan UI (U / Esc)" : "Sembunyikan UI (U)"}
            title={hideUiLocked ? "Tampilkan UI (U / Esc)" : "Sembunyikan UI (U)"}
            aria-pressed={hideUiLocked}
            data-testid="video-hide-ui-btn"
            className={cx(styles.dockBtn, hideUiLocked && styles.dockBtnActive)}
            onClick={() => {
              setHideUiLocked((h) => !h);
              setAutoUiHidden(false);
            }}
            onKeyDown={onActivateKey(() => {
              setHideUiLocked((h) => !h);
              setAutoUiHidden(false);
            })}
          >
            <Icon name={hideUiLocked ? "eye" : "eye-off"} size={16} />
          </div>
        </div>
      </div>

      {/* Bottom Floating Seekbar + Pill Dock + Popovers */}
      {!codecError ? (
        <div className={cx(styles.bottomOverlay, styles.uiLayer, uiHidden && styles.uiHidden)}>
          <VideoSeekSection
            displayedTime={displayedTime}
            duration={duration}
            isScrubbing={seekPreviewTime !== null || frameStepping}
            chapters={chapters}
            bookmarks={bookmarks}
            onSeekChange={handleSeekSliderChange}
            onSeekDragStateChange={handleSeekDragStateChange}
            onOpenGoToTime={() => setGoToDialogOpen(true)}
          />

          <div className={styles.dockWrap}>
            {advancedMode ? (
              <EffectsPopover
                audioDsp={audioDsp}
                videoEffects={videoEffects}
                onUpdateAudioDsp={updateAudioDsp}
                onUpdateVideoEffects={(patch) => setVideoEffects((prev) => ({ ...prev, ...patch }))}
                onResetAll={() => {
                  resetAudioDsp();
                  setVideoEffects(DEFAULT_VIDEO_EFFECTS);
                }}
              />
            ) : null}

            {bookmarkPopoverMode ? (
              <BookmarkPopover
                mode={bookmarkPopoverMode}
                currentTime={displayedTime}
                bookmarks={bookmarks}
                chapters={chapters}
                onAddBookmark={handleAddBookmark}
                onJumpToSec={(sec) => seekTo(sec)}
                onDeleteBookmark={handleDeleteBookmark}
                onClose={() => setBookmarkPopoverMode(null)}
              />
            ) : null}

            <div className={styles.dockPill}>
              <div
                role="button"
                tabIndex={0}
                aria-label={playing ? "Jeda" : "Putar"}
                title={playing ? "Jeda (Space)" : "Putar (Space)"}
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
                title="Mundur 5 detik (Kiri)"
                data-testid="video-skip-back"
                className={styles.dockBtn}
                onClick={() => seekTo((videoRef.current?.currentTime ?? 0) - 5)}
                onKeyDown={onActivateKey(() => seekTo((videoRef.current?.currentTime ?? 0) - 5))}
              >
                <Icon name="skip-back" size={16} />
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label="Maju 5 detik"
                title="Maju 5 detik (Kanan)"
                data-testid="video-skip-forward"
                className={styles.dockBtn}
                onClick={() => seekTo((videoRef.current?.currentTime ?? 0) + 5)}
                onKeyDown={onActivateKey(() => seekTo((videoRef.current?.currentTime ?? 0) + 5))}
              >
                <Icon name="skip-forward" size={16} />
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label={muted ? "Aktifkan suara" : "Bisukan"}
                title={muted ? "Aktifkan suara (M)" : "Bisukan (M)"}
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

              <div className={styles.relativeWrap}>
                {speedMenuOpen ? (
                  <div className={styles.speedPopover} data-testid="video-speed-popover">
                    {PLAYBACK_RATES.map((opt) => (
                      <div
                        key={opt.value}
                        role="button"
                        tabIndex={0}
                        className={cx(
                          styles.speedItem,
                          Math.abs(playbackRate - opt.value) < 0.01 && styles.speedItemActive,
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
                  title="Kecepatan putar ([ / ])"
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
                title="Tetapkan titik awal A-B Loop"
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
                title="Tetapkan titik akhir A-B Loop"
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
                aria-pressed={repeatMode !== "off" || abEnabled}
                data-testid="video-loop-toggle"
                className={cx(
                  styles.dockBtn,
                  (repeatMode === "one" || abEnabled) && styles.dockBtnActive,
                )}
                onClick={() => {
                  if (abEnabled) {
                    setAbStart(null);
                    setAbEnd(null);
                    setAbEnabled(false);
                  } else {
                    setRepeatMode((m) => (m === "one" ? "off" : "one"));
                  }
                }}
                onKeyDown={onActivateKey(() => {
                  if (abEnabled) {
                    setAbStart(null);
                    setAbEnd(null);
                    setAbEnabled(false);
                  } else {
                    setRepeatMode((m) => (m === "one" ? "off" : "one"));
                  }
                })}
              >
                <Icon name="repeat" size={16} />
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label="Mode ulangi playlist"
                title={`Ulangi: ${repeatMode}`}
                aria-pressed={repeatMode !== "off"}
                data-testid="video-repeat-mode-btn"
                className={cx(styles.dockBtn, repeatMode !== "off" && styles.dockBtnActive)}
                onClick={toggleRepeatMode}
                onKeyDown={onActivateKey(toggleRepeatMode)}
              >
                <Icon name="repeat" size={14} />
                {repeatMode === "one" ? <span className={styles.repeatTag}>1</span> : null}
                {repeatMode === "all" ? <span className={styles.repeatTag}>∞</span> : null}
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label="Acak antrean"
                title="Putar acak playlist"
                aria-pressed={shuffleActive}
                data-testid="video-shuffle-btn"
                className={cx(styles.dockBtn, shuffleActive && styles.dockBtnActive)}
                onClick={() => setShuffleActive((s) => !s)}
                onKeyDown={onActivateKey(() => setShuffleActive((s) => !s))}
              >
                <Icon name="shuffle" size={16} />
              </div>

              <div className={styles.dockDivider} />

              <div
                role="button"
                tabIndex={0}
                aria-label="Penanda Waktu"
                title="Penanda Waktu (Ctrl+B)"
                aria-pressed={bookmarkPopoverMode === "bookmarks"}
                data-testid="video-bookmark-btn"
                className={cx(
                  styles.dockBtn,
                  bookmarkPopoverMode === "bookmarks" && styles.dockBtnActive,
                )}
                onClick={() =>
                  setBookmarkPopoverMode((m) => (m === "bookmarks" ? null : "bookmarks"))
                }
                onKeyDown={onActivateKey(() =>
                  setBookmarkPopoverMode((m) => (m === "bookmarks" ? null : "bookmarks")),
                )}
              >
                <Icon name={bookmarks.length > 0 ? "bookmark-filled" : "bookmark"} size={16} />
              </div>

              {chapters.length > 0 ? (
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Bab video"
                  title="Daftar Bab (MKV Chapters)"
                  aria-pressed={bookmarkPopoverMode === "chapters"}
                  data-testid="video-chapters-btn"
                  className={cx(
                    styles.dockBtn,
                    bookmarkPopoverMode === "chapters" && styles.dockBtnActive,
                  )}
                  onClick={() =>
                    setBookmarkPopoverMode((m) => (m === "chapters" ? null : "chapters"))
                  }
                  onKeyDown={onActivateKey(() =>
                    setBookmarkPopoverMode((m) => (m === "chapters" ? null : "chapters")),
                  )}
                >
                  <Icon name="chapters" size={16} />
                </div>
              ) : null}

              <div
                role="button"
                tabIndex={0}
                aria-label="Rasio aspek"
                title={`Rasio aspek: ${videoEffects.aspectRatio} (A)`}
                aria-pressed={videoEffects.aspectRatio !== "default"}
                data-testid="video-aspect-btn"
                className={cx(
                  styles.dockBtn,
                  videoEffects.aspectRatio !== "default" && styles.dockBtnActive,
                )}
                onClick={cycleAspectRatio}
                onKeyDown={onActivateKey(cycleAspectRatio)}
              >
                <Icon name="aspect" size={16} />
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label="Crop layar"
                title={`Crop layar: ${videoEffects.cropMode}`}
                aria-pressed={videoEffects.cropMode !== "none"}
                data-testid="video-crop-btn"
                className={cx(styles.dockBtn, videoEffects.cropMode !== "none" && styles.dockBtnActive)}
                onClick={cycleCropMode}
                onKeyDown={onActivateKey(cycleCropMode)}
              >
                <Icon name="crop" size={16} />
              </div>

              <div
                role="button"
                tabIndex={0}
                aria-label="Visual & Audio"
                title="Efek Video, Equalizer 10-Band & Audio Boost"
                aria-pressed={advancedMode}
                data-testid="video-advanced-toggle"
                className={cx(styles.dockBtn, advancedMode && styles.dockBtnActive)}
                onClick={() => {
                  setBookmarkPopoverMode(null);
                  setAdvancedMode((m) => !m);
                }}
                onKeyDown={onActivateKey(() => {
                  setBookmarkPopoverMode(null);
                  setAdvancedMode((m) => !m);
                })}
              >
                <Icon name="equalizer" size={16} />
              </div>

              <div className={styles.relativeWrap}>
                {subMenuOpen ? (
                  <SubtitlePopover
                    tracks={subtitleTracks}
                    activeTrackId={activeSubTrackId}
                    secondaryTrackId={secondarySubTrackId}
                    delaySec={subDelaySec}
                    styleConfig={subtitleStyle}
                    onSelectTrack={(trackId) => {
                      if (trackId) lastSubTrackIdRef.current = trackId;
                      setActiveSubTrackId(trackId);
                    }}
                    onSelectSecondaryTrack={setSecondarySubTrackId}
                    onLoadExternalSubtitle={() => void handleLoadExternalSubtitle()}
                    onChangeDelaySec={setSubDelaySec}
                    onUpdateStyle={updateSubtitleStyle}
                    onResetAll={() => {
                      setSubDelaySec(0);
                      setSecondarySubTrackId(null);
                      resetSubtitleStyle();
                    }}
                  />
                ) : null}
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Subtitel & Kustomisasi"
                  title="Subtitel, Sinkron & Gaya (C / V)"
                  aria-pressed={subtitleActive}
                  data-testid="video-subtitle-btn"
                  className={cx(styles.dockBtn, subtitleActive && styles.dockBtnActive)}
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
                title="Tangkap frame saat ini sebagai PNG (Shift+S)"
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
                title="Putar di mini-window melayang (Picture-in-Picture)"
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

      <GoToTimeDialog
        open={goToDialogOpen}
        duration={duration}
        currentTime={displayedTime}
        onOpenChange={setGoToDialogOpen}
        onJumpToSec={(sec) => {
          seekTo(sec);
          showOsd("Lompat", formatTimecode(sec));
        }}
      />

      {!isTauriRuntime() && previewPipSession ? (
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

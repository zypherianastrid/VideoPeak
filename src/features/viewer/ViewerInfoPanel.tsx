import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon, TextField } from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import type { PhotoDetail, PhotoItem } from "../../lib/ipc/library";
import { isVideoItem } from "../../lib/ipc/mediaTypes";
import { isTauriRuntime } from "../../lib/ipc/window";
import { formatBytes, formatShortDate } from "./formatters";
import styles from "./ViewerInfoPanel.module.css";

interface ViewerInfoPanelProps {
  photo: PhotoItem;
  detail: PhotoDetail | null;
  imageSrc: string;
  videoMeta?: { width: number; height: number; duration: number } | null;
  onUpdateRating: (rating: number) => void;
  onUpdateTags: (tags: readonly string[]) => void;
}

function formatVideoDuration(sec: number | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "—";
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function buildCurvePath(bins: readonly number[], maxVal: number): string {
  const w = 260;
  const h = 64;
  if (bins.length === 0 || maxVal <= 0) return `M0 ${h}L${w} ${h}Z`;
  const step = w / (bins.length - 1);
  let d = `M0 ${h}`;
  for (let i = 0; i < bins.length; i++) {
    const x = (i * step).toFixed(1);
    const norm = Math.min(1, (bins[i] ?? 0) / maxVal);
    const y = (h - norm * (h - 6)).toFixed(1);
    d += ` L${x} ${y}`;
  }
  d += ` L${w} ${h} Z`;
  return d;
}

export function ViewerInfoPanel({
  photo,
  detail,
  imageSrc,
  videoMeta = null,
  onUpdateRating,
  onUpdateTags,
}: ViewerInfoPanelProps) {
  const isVideo = isVideoItem(photo);
  const displayWidth = isVideo && videoMeta && videoMeta.width > 0 ? videoMeta.width : photo.width;
  const displayHeight =
    isVideo && videoMeta && videoMeta.height > 0 ? videoMeta.height : photo.height;
  const [tagDraft, setTagDraft] = useState("");
  const [histPaths, setHistPaths] = useState<{ blue: string; warm: string } | null>(null);

  useEffect(() => {
    if (isVideoItem(photo)) {
      setHistPaths(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!active) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 96;
        canvas.height = 64;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 96, 64);
        const data = ctx.getImageData(0, 0, 96, 64).data;
        const lumBins = new Array<number>(32).fill(0);
        const warmBins = new Array<number>(32).fill(0);
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;
          const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
          const lIdx = Math.min(31, Math.floor(lum / 8));
          const wIdx = Math.min(31, Math.floor(r / 8));
          lumBins[lIdx] = (lumBins[lIdx] ?? 0) + 1;
          warmBins[wIdx] = (warmBins[wIdx] ?? 0) + 1;
        }
        const maxL = Math.max(1, ...lumBins);
        const maxW = Math.max(1, ...warmBins);
        setHistPaths({
          blue: buildCurvePath(lumBins, maxL),
          warm: buildCurvePath(warmBins, maxW),
        });
      } catch {
        setHistPaths(null);
      }
    };
    img.src = imageSrc;
    return () => {
      active = false;
    };
  }, [imageSrc, photo]);

  const rating = detail?.rating ?? photo.rating;
  const tags = detail?.tags ?? [];
  const exposureParts = [
    detail?.iso ? `ISO ${detail.iso}` : null,
    detail?.aperture ?? null,
    detail?.shutterSpeed ?? null,
  ].filter(Boolean);

  const handleAddTag = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    if (!tags.includes(clean)) {
      onUpdateTags([...tags, clean]);
    }
    setTagDraft("");
    const active = document.activeElement as HTMLElement | null;
    active?.blur();
  };

  const handleOpenMap = () => {
    if (detail?.gpsLat == null || detail.gpsLng == null) return;
    const url = `https://www.openstreetmap.org/?mlat=${detail.gpsLat}&mlon=${detail.gpsLng}#map=14/${detail.gpsLat}/${detail.gpsLng}`;
    if (isTauriRuntime()) {
      void openUrl(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div
      className={cx(styles.panel, isVideo && styles.panelVideo)}
      data-testid="viewer-info-panel"
      data-video-panel={isVideo ? "true" : "false"}
    >
      <div className={styles.title}>Info</div>

      <div className={styles.row}>
        <span className={styles.key}>Nama</span>
        <span className={styles.valWrap} title={photo.fileName}>
          {photo.fileName}
        </span>
      </div>
      {isVideo ? (
        <>
          <div className={styles.row}>
            <span className={styles.key}>Format</span>
            <span className={styles.val}>{photo.extension.toUpperCase()}</span>
          </div>
          <div className={styles.row}>
            <span className={styles.key}>Durasi</span>
            <span className={styles.val}>{formatVideoDuration(videoMeta?.duration)}</span>
          </div>
        </>
      ) : null}
      <div className={styles.row}>
        <span className={styles.key}>Dimensi</span>
        <span className={styles.val}>
          {displayWidth > 0 && displayHeight > 0 ? `${displayWidth} × ${displayHeight}` : "—"}
        </span>
      </div>
      <div className={styles.row}>
        <span className={styles.key}>Ukuran</span>
        <span className={styles.val}>{formatBytes(photo.sizeBytes)}</span>
      </div>
      <div className={styles.row}>
        <span className={styles.key}>Tanggal</span>
        <span className={styles.val}>{formatShortDate(photo.takenAt)}</span>
      </div>
      {!isVideo ? (
        <>
          <div className={styles.row}>
            <span className={styles.key}>Kamera</span>
            <span className={styles.val}>{photo.cameraModel ?? "—"}</span>
          </div>
          <div className={styles.row}>
            <span className={styles.key}>Lensa</span>
            <span className={styles.val}>{detail?.lensModel ?? "—"}</span>
          </div>
          <div className={styles.row}>
            <span className={styles.key}>Eksposur</span>
            <span className={styles.val}>
              {exposureParts.length > 0 ? exposureParts.join(" · ") : "—"}
            </span>
          </div>
          {detail?.gpsLat != null && detail.gpsLng != null ? (
            <div className={styles.row}>
              <span className={styles.key}>GPS</span>
              <span
                role="button"
                tabIndex={0}
                className={styles.gpsBtn}
                onClick={handleOpenMap}
                onKeyDown={onActivateKey(handleOpenMap)}
              >
                {detail.gpsLat.toFixed(4)}, {detail.gpsLng.toFixed(4)}
              </span>
            </div>
          ) : null}

          <div className={styles.sectionLabel}>Histogram</div>
          <div className={styles.histBox}>
            <svg viewBox="0 0 260 64" className={styles.histSvg} aria-hidden="true">
              <path
                d={
                  histPaths?.blue ??
                  "M0 64C20 20 40 10 70 40S110 60 140 28 190 5 220 38 245 52 260 64z"
                }
                fill="var(--color-accent)"
                opacity="0.55"
              />
              <path
                d={histPaths?.warm ?? "M0 64C30 36 60 22 90 46S140 50 170 18 230 28 260 64z"}
                fill="#F2994A"
                opacity="0.45"
              />
            </svg>
          </div>
        </>
      ) : null}

      <div className={styles.sectionLabel}>Penilaian</div>
      <div className={styles.stars} role="radiogroup" aria-label="Penilaian bintang">
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= rating;
          return (
            <div
              key={star}
              role="radio"
              tabIndex={0}
              aria-checked={rating === star}
              aria-label={`${star} bintang`}
              data-testid={`info-star-${star}`}
              className={cx(styles.starBtn, filled && styles.starFilled)}
              onClick={() => onUpdateRating(rating === star ? 0 : star)}
              onKeyDown={onActivateKey(() => onUpdateRating(rating === star ? 0 : star))}
            >
              <Icon name={filled ? "star-filled" : "star"} size={16} />
            </div>
          );
        })}
      </div>

      <div className={styles.sectionLabel}>Tag</div>
      <div className={styles.tagRow}>
        {tags.map((tag) => (
          <span key={tag} className={styles.tagPill}>
            <span>{tag}</span>
            <span
              role="button"
              tabIndex={0}
              aria-label={`Hapus tag ${tag}`}
              className={styles.tagRemove}
              onClick={() => onUpdateTags(tags.filter((t) => t !== tag))}
              onKeyDown={onActivateKey(() => onUpdateTags(tags.filter((t) => t !== tag)))}
            >
              <Icon name="close" size={12} />
            </span>
          </span>
        ))}
      </div>
      <TextField
        value={tagDraft}
        onValueChange={setTagDraft}
        placeholder="Tambah tag lalu tekan Enter"
        ariaLabel="Tambah tag"
        clearable={false}
        inputTestId="info-tag-input"
        onSubmit={handleAddTag}
      />
    </div>
  );
}

import type {
  AspectRatioMode,
  EdgeCropInsets,
  VideoCropMode,
  VideoEffectsConfig,
} from "./vlcTypes";

export const DEFAULT_EDGE_CROP: EdgeCropInsets = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

export const DEFAULT_VIDEO_EFFECTS: VideoEffectsConfig = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  gamma: 1.0,
  sharpen: 0,
  invert: false,
  posterize: false,
  sepia: 0,
  rotateDeg: 0,
  transform: "none",
  interactiveZoom: 1.0,
  panX: 0,
  panY: 0,
  aspectRatio: "default",
  cropMode: "none",
  edgeCrop: DEFAULT_EDGE_CROP,
};

export function hasActiveVideoEffects(cfg: VideoEffectsConfig): boolean {
  return (
    cfg.brightness !== 0 ||
    cfg.contrast !== 0 ||
    cfg.saturation !== 0 ||
    cfg.hue !== 0 ||
    Math.abs(cfg.gamma - 1) > 0.01 ||
    cfg.sharpen > 0 ||
    cfg.invert ||
    cfg.posterize ||
    cfg.sepia > 0 ||
    cfg.rotateDeg !== 0 ||
    cfg.transform !== "none" ||
    Math.abs(cfg.interactiveZoom - 1) > 0.01 ||
    cfg.panX !== 0 ||
    cfg.panY !== 0 ||
    cfg.aspectRatio !== "default" ||
    cfg.cropMode !== "none" ||
    cfg.edgeCrop.top > 0 ||
    cfg.edgeCrop.right > 0 ||
    cfg.edgeCrop.bottom > 0 ||
    cfg.edgeCrop.left > 0
  );
}

export function resolveSvgSharpenMatrix(sharpen: number): string {
  const s = Math.max(0, Math.min(100, sharpen)) / 100;
  const a = +(s * 0.45).toFixed(3);
  const center = +(1 + 4 * a).toFixed(3);
  return `0 ${-a} 0 ${-a} ${center} ${-a} 0 ${-a} 0`;
}

export function computeVideoFilterCss(
  cfg: VideoEffectsConfig,
  svgSharpenFilterId?: string,
  svgPosterizeFilterId?: string,
): string {
  const filters: string[] = [];
  if (cfg.brightness !== 0 || Math.abs(cfg.gamma - 1) > 0.01) {
    const brightFactor = Math.max(
      0.1,
      (100 + cfg.brightness) / 100 + (cfg.gamma - 1) * 0.35,
    );
    filters.push(`brightness(${brightFactor.toFixed(3)})`);
  }
  if (cfg.contrast !== 0) {
    const contrastFactor = Math.max(0.1, (100 + cfg.contrast) / 100);
    filters.push(`contrast(${contrastFactor.toFixed(3)})`);
  }
  if (cfg.saturation !== 0) {
    const satFactor = Math.max(0, (100 + cfg.saturation) / 100);
    filters.push(`saturate(${satFactor.toFixed(3)})`);
  }
  if (cfg.hue !== 0) {
    filters.push(`hue-rotate(${cfg.hue}deg)`);
  }
  if (cfg.sepia > 0) {
    filters.push(`sepia(${(cfg.sepia / 100).toFixed(2)})`);
  }
  if (cfg.invert) {
    filters.push("invert(1)");
  }
  if (cfg.posterize && svgPosterizeFilterId) {
    filters.push(`url(#${svgPosterizeFilterId})`);
  }
  if (cfg.sharpen > 0 && svgSharpenFilterId) {
    filters.push(`url(#${svgSharpenFilterId})`);
  }
  return filters.length > 0 ? filters.join(" ") : "none";
}

function parseRatio(mode: AspectRatioMode | VideoCropMode): number | null {
  switch (mode) {
    case "16:9":
      return 16 / 9;
    case "4:3":
      return 4 / 3;
    case "21:9":
      return 21 / 9;
    case "2.39:1":
      return 2.39;
    case "16:10":
      return 16 / 10;
    case "1:1":
      return 1;
    default:
      return null;
  }
}

export function computeAspectScale(
  mode: AspectRatioMode,
  intrinsicWidth: number,
  intrinsicHeight: number,
): { scaleX: number; scaleY: number; objectFit: "contain" | "cover" | "fill" } {
  if (mode === "fill") return { scaleX: 1, scaleY: 1, objectFit: "cover" };
  if (mode === "stretch") return { scaleX: 1, scaleY: 1, objectFit: "fill" };
  const targetRatio = parseRatio(mode);
  if (!targetRatio || intrinsicWidth <= 0 || intrinsicHeight <= 0) {
    return { scaleX: 1, scaleY: 1, objectFit: "contain" };
  }
  const sourceRatio = intrinsicWidth / intrinsicHeight;
  const ratioDiff = targetRatio / sourceRatio;
  if (ratioDiff >= 1) {
    return { scaleX: ratioDiff, scaleY: 1, objectFit: "contain" };
  }
  return { scaleX: 1, scaleY: 1 / ratioDiff, objectFit: "contain" };
}

export function computeCropClipPath(
  cropMode: VideoCropMode,
  edgeCrop: EdgeCropInsets,
  intrinsicWidth: number,
  intrinsicHeight: number,
): string | undefined {
  let top = Math.max(0, Math.min(40, edgeCrop.top));
  let right = Math.max(0, Math.min(40, edgeCrop.right));
  let bottom = Math.max(0, Math.min(40, edgeCrop.bottom));
  let left = Math.max(0, Math.min(40, edgeCrop.left));

  const targetRatio = parseRatio(cropMode);
  if (targetRatio && intrinsicWidth > 0 && intrinsicHeight > 0) {
    const curRatio = intrinsicWidth / intrinsicHeight;
    if (curRatio > targetRatio) {
      // Too wide -> crop left/right
      const trimEach = ((1 - targetRatio / curRatio) / 2) * 100;
      left = Math.max(left, trimEach);
      right = Math.max(right, trimEach);
    } else if (curRatio < targetRatio) {
      // Too tall -> crop top/bottom
      const trimEach = ((1 - curRatio / targetRatio) / 2) * 100;
      top = Math.max(top, trimEach);
      bottom = Math.max(bottom, trimEach);
    }
  }

  if (top <= 0.1 && right <= 0.1 && bottom <= 0.1 && left <= 0.1) {
    return undefined;
  }
  return `inset(${top.toFixed(1)}% ${right.toFixed(1)}% ${bottom.toFixed(1)}% ${left.toFixed(1)}%)`;
}

export function computeVideoTransformCss(
  cfg: VideoEffectsConfig,
  intrinsicWidth: number,
  intrinsicHeight: number,
): string | undefined {
  const transforms: string[] = [];
  const { scaleX, scaleY } = computeAspectScale(
    cfg.aspectRatio,
    intrinsicWidth,
    intrinsicHeight,
  );
  if (cfg.panX !== 0 || cfg.panY !== 0) {
    transforms.push(`translate(${cfg.panX}px, ${cfg.panY}px)`);
  }
  const zoom = Math.max(1, Math.min(5, cfg.interactiveZoom));
  const totalRot =
    cfg.rotateDeg +
    (cfg.transform === "rot180"
      ? 180
      : cfg.transform === "transpose"
        ? 90
        : cfg.transform === "antitranspose"
          ? 270
          : 0);
  transforms.push(`rotate(${totalRot % 360}deg)`);
  let fx = cfg.transform === "flipH" || cfg.transform === "transpose" || cfg.transform === "antitranspose" ? -1 : 1;
  let fy = cfg.transform === "flipV" ? -1 : 1;
  if (cfg.transform === "transpose") {
    fx = -1;
    fy = 1;
  } else if (cfg.transform === "antitranspose") {
    fx = 1;
    fy = -1;
  }
  const sx = scaleX * zoom * fx;
  const sy = scaleY * zoom * fy;
  if (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001) {
    transforms.push(`scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`);
  }
  return transforms.length > 0 ? transforms.join(" ") : undefined;
}

export function drawSnapshotWithEffects(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  cfg: VideoEffectsConfig,
): boolean {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) return false;

  const swapped =
    cfg.rotateDeg === 90 ||
    cfg.rotateDeg === 270 ||
    cfg.transform === "transpose" ||
    cfg.transform === "antitranspose";
  canvas.width = swapped ? vh : vw;
  canvas.height = swapped ? vw : vh;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  ctx.save();
  ctx.filter = computeVideoFilterCss(cfg);
  ctx.translate(canvas.width / 2, canvas.height / 2);

  const totalRot =
    ((cfg.rotateDeg +
      (cfg.transform === "rot180"
        ? 180
        : cfg.transform === "transpose"
          ? 90
          : cfg.transform === "antitranspose"
            ? 270
            : 0)) %
      360) *
    (Math.PI / 180);
  if (totalRot !== 0) {
    ctx.rotate(totalRot);
  }
  const sx = cfg.transform === "flipH" || cfg.transform === "transpose" ? -1 : 1;
  const sy = cfg.transform === "flipV" || cfg.transform === "antitranspose" ? -1 : 1;
  ctx.scale(sx, sy);
  ctx.drawImage(video, -vw / 2, -vh / 2, vw, vh);
  ctx.restore();
  return true;
}

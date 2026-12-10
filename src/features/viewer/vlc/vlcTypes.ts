export type AspectRatioMode =
  | "default"
  | "16:9"
  | "4:3"
  | "21:9"
  | "2.39:1"
  | "16:10"
  | "1:1"
  | "fill"
  | "stretch";

export type VideoCropMode = "none" | "16:9" | "4:3" | "21:9" | "2.39:1" | "1:1";

export type VideoGeometryTransform =
  | "none"
  | "flipH"
  | "flipV"
  | "rot180"
  | "transpose"
  | "antitranspose";

export interface EdgeCropInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface VideoEffectsConfig {
  readonly brightness: number;
  readonly contrast: number;
  readonly saturation: number;
  readonly hue: number;
  readonly gamma: number;
  readonly sharpen: number;
  readonly invert: boolean;
  readonly posterize: boolean;
  readonly sepia: number;
  readonly rotateDeg: 0 | 90 | 180 | 270;
  readonly transform: VideoGeometryTransform;
  readonly interactiveZoom: number;
  readonly panX: number;
  readonly panY: number;
  readonly aspectRatio: AspectRatioMode;
  readonly cropMode: VideoCropMode;
  readonly edgeCrop: EdgeCropInsets;
}

export type StereoChannelMode = "stereo" | "left" | "right" | "reverse" | "mono";

export type AudioEqPresetId =
  | "flat"
  | "classical"
  | "club"
  | "dance"
  | "full_bass"
  | "full_bass_treble"
  | "full_treble"
  | "headphones"
  | "large_hall"
  | "live"
  | "party"
  | "pop"
  | "reggae"
  | "rock"
  | "ska"
  | "soft"
  | "soft_rock"
  | "techno";

export type TenBandTuple = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface AudioDspConfig {
  readonly eqEnabled: boolean;
  readonly preset: AudioEqPresetId | "custom";
  readonly preampDb: number;
  readonly bandsDb: TenBandTuple;
  readonly compressorEnabled: boolean;
  readonly compressorThresholdDb: number;
  readonly compressorRatio: number;
  readonly compressorAttackSec: number;
  readonly compressorReleaseSec: number;
  readonly spatializerEnabled: boolean;
  readonly spatializerWet: number;
  readonly stereoMode: StereoChannelMode;
  readonly audioDelaySec: number;
  readonly audioBoostPct: number;
}

export type VlcRepeatMode = "off" | "one" | "all";
export type VlcGestureTrigger = "right-drag" | "middle-drag" | "off";
export type VlcResumeBehavior = "ask" | "always" | "never";

export interface OsdPayload {
  readonly id: number;
  readonly label: string;
  readonly value?: string;
}

export interface PlaylistQueueItem {
  readonly photoId: number;
  readonly fileName: string;
  readonly durationMs?: number | null;
}

export const ASPECT_RATIO_SEQUENCE: readonly AspectRatioMode[] = [
  "default",
  "16:9",
  "4:3",
  "21:9",
  "2.39:1",
  "16:10",
  "1:1",
  "fill",
  "stretch",
];

export const CROP_MODE_SEQUENCE: readonly VideoCropMode[] = [
  "none",
  "16:9",
  "4:3",
  "21:9",
  "2.39:1",
  "1:1",
];

export const STEREO_MODE_SEQUENCE: readonly StereoChannelMode[] = [
  "stereo",
  "left",
  "right",
  "reverse",
  "mono",
];

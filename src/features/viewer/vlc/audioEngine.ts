import type { AudioDspConfig, AudioEqPresetId, TenBandTuple } from "./vlcTypes";

export const VLC_EQ_FREQUENCIES = [
  60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000,
] as const;

export const VLC_EQ_BAND_LABELS = [
  "60",
  "170",
  "310",
  "600",
  "1k",
  "3k",
  "6k",
  "12k",
  "14k",
  "16k",
] as const;

export interface EqPresetDefinition {
  readonly id: AudioEqPresetId;
  readonly label: string;
  readonly preampDb: number;
  readonly bandsDb: TenBandTuple;
}

// Authentic VLC 10-band equalizer curves (dB)
export const VLC_EQ_PRESETS: readonly EqPresetDefinition[] = [
  { id: "flat", label: "Flat", preampDb: 0, bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: "classical", label: "Classical", preampDb: 0, bandsDb: [0, 0, 0, 0, 0, 0, -7.2, -7.2, -7.2, -9.6] },
  { id: "club", label: "Club", preampDb: 0, bandsDb: [0, 0, 8, 5.6, 5.6, 5.6, 3.2, 0, 0, 0] },
  { id: "dance", label: "Dance", preampDb: -2, bandsDb: [9.6, 7.2, 2.4, 0, 0, -5.6, -7.2, -7.2, 0, 0] },
  { id: "full_bass", label: "Full Bass", preampDb: -3, bandsDb: [-8, 9.6, 9.6, 5.6, 1.6, -4, -8, -10.4, -11.2, -11.2] },
  { id: "full_bass_treble", label: "Full Bass & Treble", preampDb: -2, bandsDb: [7.2, 5.6, 0, -7.2, -4.8, 1.6, 8, 11.2, 12, 12] },
  { id: "full_treble", label: "Full Treble", preampDb: -2, bandsDb: [-9.6, -9.6, -9.6, -4, 2.4, 11.2, 16, 16, 16, 16.8] },
  { id: "headphones", label: "Headphones", preampDb: 0, bandsDb: [4.8, 11.2, 5.6, -3.2, -2.4, 1.6, 4.8, 9.6, 12.8, 14.4] },
  { id: "large_hall", label: "Large Hall", preampDb: -2, bandsDb: [10.4, 10.4, 5.6, 5.6, 0, -4.8, -4.8, -4.8, 0, 0] },
  { id: "live", label: "Live", preampDb: 0, bandsDb: [-4.8, 0, 4, 5.6, 5.6, 5.6, 4, 2.4, 2.4, 2.4] },
  { id: "party", label: "Party", preampDb: 0, bandsDb: [7.2, 7.2, 0, 0, 0, 0, 0, 0, 7.2, 7.2] },
  { id: "pop", label: "Pop", preampDb: 0, bandsDb: [-1.6, 4.8, 7.2, 8, 5.6, 0, -2.4, -2.4, -1.6, -1.6] },
  { id: "reggae", label: "Reggae", preampDb: 0, bandsDb: [0, 0, 0, -5.6, 0, 6.4, 6.4, 0, 0, 0] },
  { id: "rock", label: "Rock", preampDb: -2, bandsDb: [8, 4.8, -5.6, -8, -3.2, 4, 8.8, 11.2, 11.2, 11.2] },
  { id: "ska", label: "Ska", preampDb: 0, bandsDb: [-2.4, -4.8, -4, 0, 4, 5.6, 8.8, 9.6, 11.2, 9.6] },
  { id: "soft", label: "Soft", preampDb: 0, bandsDb: [4.8, 1.6, 0, -2.4, 0, 4, 8, 9.6, 11.2, 12] },
  { id: "soft_rock", label: "Soft Rock", preampDb: 0, bandsDb: [4, 4, 2.4, 0, -4, -5.6, -3.2, 0, 2.4, 8.8] },
  { id: "techno", label: "Techno", preampDb: -2, bandsDb: [8, 5.6, 0, -5.6, -4.8, 0, 8, 9.6, 9.6, 8.8] },
];

export const DEFAULT_AUDIO_DSP_CONFIG: AudioDspConfig = {
  eqEnabled: false,
  preset: "flat",
  preampDb: 0,
  bandsDb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  compressorEnabled: false,
  compressorThresholdDb: -18,
  compressorRatio: 4,
  compressorAttackSec: 0.01,
  compressorReleaseSec: 0.25,
  spatializerEnabled: false,
  spatializerWet: 0.35,
  stereoMode: "stereo",
  audioDelaySec: 0,
  audioBoostPct: 100,
};

export function sanitizeAudioDspConfig(raw: Partial<AudioDspConfig> | null | undefined): AudioDspConfig {
  const clamp = (n: unknown, min: number, max: number, fb: number) =>
    typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;

  const rawBands = Array.isArray(raw?.bandsDb) ? raw.bandsDb : [];
  const bands: number[] = [];
  for (let i = 0; i < 10; i++) {
    bands.push(clamp(rawBands[i], -20, 20, 0));
  }

  return {
    eqEnabled: Boolean(raw?.eqEnabled),
    preset:
      raw?.preset === "custom" || VLC_EQ_PRESETS.some((p) => p.id === raw?.preset)
        ? (raw?.preset as AudioDspConfig["preset"])
        : "flat",
    preampDb: clamp(raw?.preampDb, -20, 20, 0),
    bandsDb: bands as unknown as TenBandTuple,
    compressorEnabled: Boolean(raw?.compressorEnabled),
    compressorThresholdDb: clamp(raw?.compressorThresholdDb, -40, 0, -18),
    compressorRatio: clamp(raw?.compressorRatio, 1, 20, 4),
    compressorAttackSec: clamp(raw?.compressorAttackSec, 0.001, 0.2, 0.01),
    compressorReleaseSec: clamp(raw?.compressorReleaseSec, 0.05, 1.0, 0.25),
    spatializerEnabled: Boolean(raw?.spatializerEnabled),
    spatializerWet: clamp(raw?.spatializerWet, 0, 1, 0.35),
    stereoMode:
      raw?.stereoMode === "left" ||
      raw?.stereoMode === "right" ||
      raw?.stereoMode === "reverse" ||
      raw?.stereoMode === "mono"
        ? raw.stereoMode
        : "stereo",
    audioDelaySec: clamp(raw?.audioDelaySec, -2, 2, 0),
    audioBoostPct: clamp(raw?.audioBoostPct, 0, 200, 100),
  };
}

export function isDspProcessingActive(cfg: AudioDspConfig): boolean {
  return (
    cfg.audioBoostPct > 100 ||
    cfg.eqEnabled ||
    cfg.compressorEnabled ||
    cfg.spatializerEnabled ||
    cfg.stereoMode !== "stereo" ||
    cfg.audioDelaySec > 0.001
  );
}

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

function buildSpatialImpulse(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 48000;
  const length = Math.floor(sampleRate * 0.45);
  const impulse = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const decay = Math.pow(1 - i / length, 2.8);
      data[i] = (Math.random() * 2 - 1) * decay * (ch === 0 ? 0.65 : 0.7);
    }
  }
  return impulse;
}

/**
 * Lazy Web Audio DSP chain matching PERF-02:
 * Does not create AudioContext until non-trivial DSP is enabled, and disposes cleanly on video change.
 */
export class VlcAudioEngine {
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private attachedEl: HTMLMediaElement | null = null;
  private delayNode: DelayNode | null = null;
  private preampNode: GainNode | null = null;
  private eqBands: BiquadFilterNode[] = [];
  private compressorNode: DynamicsCompressorNode | null = null;
  private postCompBypassNode: GainNode | null = null;
  private compActiveGain: GainNode | null = null;
  private compBypassGain: GainNode | null = null;
  private compSumNode: GainNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private merger: ChannelMergerNode | null = null;
  private gLL: GainNode | null = null;
  private gLR: GainNode | null = null;
  private gRL: GainNode | null = null;
  private gRR: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private failedForEl = false;
  private lastConfig: AudioDspConfig = DEFAULT_AUDIO_DSP_CONFIG;

  attachAndApply(video: HTMLMediaElement, config: AudioDspConfig): boolean {
    this.lastConfig = config;
    if (!isDspProcessingActive(config) && !this.ctx) {
      return false;
    }
    if (this.attachedEl !== video) {
      this.dispose();
    }
    if (this.failedForEl) return false;

    if (!this.ctx) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          this.failedForEl = true;
          return false;
        }
        const ctx = new AudioCtx();
        const source = ctx.createMediaElementSource(video);
        const delayNode = ctx.createDelay(2.5);
        const preampNode = ctx.createGain();
        const eqBands = VLC_EQ_FREQUENCIES.map((freq, idx) => {
          const b = ctx.createBiquadFilter();
          b.type = idx === 0 ? "lowshelf" : idx === 9 ? "highshelf" : "peaking";
          b.frequency.value = freq;
          b.Q.value = 1.4;
          b.gain.value = 0;
          return b;
        });

        const compressorNode = ctx.createDynamicsCompressor();
        const postCompBypassNode = ctx.createGain();
        const compActiveGain = ctx.createGain();
        const compBypassGain = ctx.createGain();
        const compSumNode = ctx.createGain();

        const splitter = ctx.createChannelSplitter(2);
        const merger = ctx.createChannelMerger(2);
        const gLL = ctx.createGain();
        const gLR = ctx.createGain();
        const gRL = ctx.createGain();
        const gRR = ctx.createGain();

        const convolver = ctx.createConvolver();
        convolver.buffer = buildSpatialImpulse(ctx);
        const dryGain = ctx.createGain();
        const wetGain = ctx.createGain();
        const masterGain = ctx.createGain();

        source.connect(delayNode);
        delayNode.connect(preampNode);

        let chainHead: AudioNode = preampNode;
        for (const band of eqBands) {
          chainHead.connect(band);
          chainHead = band;
        }

        // Parallel compressor vs clean bypass for zero-click enable/disable
        chainHead.connect(compressorNode);
        compressorNode.connect(compActiveGain);
        compActiveGain.connect(compSumNode);

        chainHead.connect(postCompBypassNode);
        postCompBypassNode.connect(compBypassGain);
        compBypassGain.connect(compSumNode);

        // Stereo channel matrix
        compSumNode.connect(splitter);
        splitter.connect(gLL, 0);
        splitter.connect(gLR, 0);
        splitter.connect(gRL, 1);
        splitter.connect(gRR, 1);
        gLL.connect(merger, 0, 0);
        gRL.connect(merger, 0, 0);
        gLR.connect(merger, 0, 1);
        gRR.connect(merger, 0, 1);

        // Spatializer wet/dry mix
        merger.connect(dryGain);
        dryGain.connect(masterGain);
        merger.connect(convolver);
        convolver.connect(wetGain);
        wetGain.connect(masterGain);

        masterGain.connect(ctx.destination);

        this.ctx = ctx;
        this.source = source;
        this.attachedEl = video;
        this.delayNode = delayNode;
        this.preampNode = preampNode;
        this.eqBands = eqBands;
        this.compressorNode = compressorNode;
        this.postCompBypassNode = postCompBypassNode;
        this.compActiveGain = compActiveGain;
        this.compBypassGain = compBypassGain;
        this.compSumNode = compSumNode;
        this.splitter = splitter;
        this.merger = merger;
        this.gLL = gLL;
        this.gLR = gLR;
        this.gRL = gRL;
        this.gRR = gRR;
        this.convolver = convolver;
        this.dryGain = dryGain;
        this.wetGain = wetGain;
        this.masterGain = masterGain;
      } catch {
        this.failedForEl = true;
        return false;
      }
    }

    this.applyConfig(config);
    return true;
  }

  applyConfig(cfg: AudioDspConfig): void {
    this.lastConfig = cfg;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    this.delayNode?.delayTime.setValueAtTime(Math.max(0, Math.min(2.0, cfg.audioDelaySec)), now);

    const preampGain = cfg.eqEnabled ? dbToGain(cfg.preampDb) : 1;
    this.preampNode?.gain.setValueAtTime(preampGain, now);

    for (let i = 0; i < this.eqBands.length; i++) {
      const band = this.eqBands[i];
      if (!band) continue;
      const gainDb = cfg.eqEnabled ? (cfg.bandsDb[i] ?? 0) : 0;
      band.gain.setValueAtTime(gainDb, now);
    }

    if (this.compressorNode && this.compActiveGain && this.compBypassGain) {
      this.compressorNode.threshold.setValueAtTime(cfg.compressorThresholdDb, now);
      this.compressorNode.ratio.setValueAtTime(cfg.compressorRatio, now);
      this.compressorNode.attack.setValueAtTime(cfg.compressorAttackSec, now);
      this.compressorNode.release.setValueAtTime(cfg.compressorReleaseSec, now);
      this.compActiveGain.gain.setValueAtTime(cfg.compressorEnabled ? 1 : 0, now);
      this.compBypassGain.gain.setValueAtTime(cfg.compressorEnabled ? 0 : 1, now);
    }

    if (this.gLL && this.gLR && this.gRL && this.gRR) {
      let ll = 1;
      let lr = 0;
      let rl = 0;
      let rr = 1;
      switch (cfg.stereoMode) {
        case "left":
          ll = 1;
          lr = 1;
          rl = 0;
          rr = 0;
          break;
        case "right":
          ll = 0;
          lr = 0;
          rl = 1;
          rr = 1;
          break;
        case "reverse":
          ll = 0;
          lr = 1;
          rl = 1;
          rr = 0;
          break;
        case "mono":
          ll = 0.5;
          lr = 0.5;
          rl = 0.5;
          rr = 0.5;
          break;
        default:
          break;
      }
      this.gLL.gain.setValueAtTime(ll, now);
      this.gLR.gain.setValueAtTime(lr, now);
      this.gRL.gain.setValueAtTime(rl, now);
      this.gRR.gain.setValueAtTime(rr, now);
    }

    if (this.dryGain && this.wetGain) {
      const wet = cfg.spatializerEnabled ? cfg.spatializerWet : 0;
      this.dryGain.gain.setValueAtTime(1 - wet * 0.35, now);
      this.wetGain.gain.setValueAtTime(wet, now);
    }

    if (this.masterGain) {
      const boost = Math.max(0, Math.min(2, cfg.audioBoostPct / 100));
      this.masterGain.gain.setValueAtTime(boost, now);
    }
  }

  resume(): void {
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  isAttached(): boolean {
    return this.ctx !== null;
  }

  getLastConfig(): AudioDspConfig {
    return this.lastConfig;
  }

  dispose(): void {
    try {
      this.source?.disconnect();
      this.delayNode?.disconnect();
      this.preampNode?.disconnect();
      for (const b of this.eqBands) b.disconnect();
      this.compressorNode?.disconnect();
      this.postCompBypassNode?.disconnect();
      this.compActiveGain?.disconnect();
      this.compBypassGain?.disconnect();
      this.compSumNode?.disconnect();
      this.splitter?.disconnect();
      this.merger?.disconnect();
      this.gLL?.disconnect();
      this.gLR?.disconnect();
      this.gRL?.disconnect();
      this.gRR?.disconnect();
      this.convolver?.disconnect();
      this.dryGain?.disconnect();
      this.wetGain?.disconnect();
      this.masterGain?.disconnect();
      if (this.ctx && this.ctx.state !== "closed") {
        void this.ctx.close().catch(() => {});
      }
    } catch {
      // Ignore WebAudio disposal error
    }
    this.ctx = null;
    this.source = null;
    this.attachedEl = null;
    this.delayNode = null;
    this.preampNode = null;
    this.eqBands = [];
    this.compressorNode = null;
    this.postCompBypassNode = null;
    this.compActiveGain = null;
    this.compBypassGain = null;
    this.compSumNode = null;
    this.splitter = null;
    this.merger = null;
    this.gLL = null;
    this.gLR = null;
    this.gRL = null;
    this.gRR = null;
    this.convolver = null;
    this.dryGain = null;
    this.wetGain = null;
    this.masterGain = null;
    this.failedForEl = false;
  }
}

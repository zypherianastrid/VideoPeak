import { memo, useState } from "react";
import { Icon, Select, Slider, Switch } from "../../../components/ui";
import { cx, onActivateKey } from "../../../components/ui/utils/keyboard";
import { VLC_EQ_BAND_LABELS, VLC_EQ_PRESETS } from "./audioEngine";
import type {
  AudioDspConfig,
  AudioEqPresetId,
  StereoChannelMode,
  TenBandTuple,
  VideoEffectsConfig,
  VideoGeometryTransform,
} from "./vlcTypes";
import styles from "./VlcOverlays.module.css";

interface EffectsPopoverProps {
  audioDsp: AudioDspConfig;
  videoEffects: VideoEffectsConfig;
  onUpdateAudioDsp: (patch: Partial<AudioDspConfig>) => void;
  onUpdateVideoEffects: (patch: Partial<VideoEffectsConfig>) => void;
  onResetAll: () => void;
}

const PRESET_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  ...VLC_EQ_PRESETS.map((p) => ({ value: p.id, label: p.label })),
  { value: "custom", label: "Kustom" },
];

const STEREO_OPTIONS: ReadonlyArray<{ value: StereoChannelMode; label: string }> = [
  { value: "stereo", label: "Stereo (Default)" },
  { value: "left", label: "Saluran Kiri (L)" },
  { value: "right", label: "Saluran Kanan (R)" },
  { value: "reverse", label: "Stereo Terbalik" },
  { value: "mono", label: "Mono" },
];

const TRANSFORM_OPTIONS: ReadonlyArray<{ value: VideoGeometryTransform; label: string }> = [
  { value: "none", label: "Normal" },
  { value: "flipH", label: "Balik H" },
  { value: "flipV", label: "Balik V" },
  { value: "rot180", label: "180°" },
];

export const EffectsPopover = memo(function EffectsPopover({
  audioDsp,
  videoEffects,
  onUpdateAudioDsp,
  onUpdateVideoEffects,
  onResetAll,
}: EffectsPopoverProps) {
  const [tab, setTab] = useState<"quick" | "eq" | "video">("quick");

  const handleSelectPreset = (nextPreset: string) => {
    const found = VLC_EQ_PRESETS.find((p) => p.id === nextPreset);
    if (found) {
      onUpdateAudioDsp({
        eqEnabled: true,
        preset: found.id as AudioEqPresetId,
        preampDb: found.preampDb,
        bandsDb: found.bandsDb,
      });
    } else {
      onUpdateAudioDsp({ preset: "custom" });
    }
  };

  const handleBandChange = (index: number, nextDb: number) => {
    const updated = [...audioDsp.bandsDb] as number[];
    updated[index] = nextDb;
    onUpdateAudioDsp({
      eqEnabled: true,
      preset: "custom",
      bandsDb: updated as unknown as TenBandTuple,
    });
  };

  return (
    <div
      className={styles.popoverPanel}
      data-testid="video-advanced-panel"
      onClick={(e) => e.stopPropagation()}
    >
      <div className={styles.popoverHeader}>
        <div className={styles.popoverTabs} role="tablist" aria-label="Panel Efek VLC">
          <div
            role="tab"
            tabIndex={0}
            aria-selected={tab === "quick"}
            data-testid="video-effects-tab-quick"
            className={cx(styles.tabBtn, tab === "quick" && styles.tabBtnActive)}
            onClick={() => setTab("quick")}
            onKeyDown={onActivateKey(() => setTab("quick"))}
          >
            Dasar
          </div>
          <div
            role="tab"
            tabIndex={0}
            aria-selected={tab === "eq"}
            data-testid="video-effects-tab-audio"
            className={cx(styles.tabBtn, tab === "eq" && styles.tabBtnActive)}
            onClick={() => setTab("eq")}
            onKeyDown={onActivateKey(() => setTab("eq"))}
          >
            EQ & DSP
          </div>
          <div
            role="tab"
            tabIndex={0}
            aria-selected={tab === "video"}
            data-testid="video-effects-tab-video"
            className={cx(styles.tabBtn, tab === "video" && styles.tabBtnActive)}
            onClick={() => setTab("video")}
            onKeyDown={onActivateKey(() => setTab("video"))}
          >
            Geometri
          </div>
        </div>
        <div
          role="button"
          tabIndex={0}
          data-testid="video-visual-reset"
          className={styles.resetLink}
          onClick={onResetAll}
          onKeyDown={onActivateKey(onResetAll)}
        >
          Reset
        </div>
      </div>

      {tab === "quick" ? (
        <>
          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Audio Boost</span>
            <span className={styles.valueText}>{audioDsp.audioBoostPct}%</span>
          </div>
          <Slider
            ariaLabel="Audio Boost"
            value={audioDsp.audioBoostPct}
            min={0}
            max={200}
            step={5}
            testId="video-boost-slider"
            onValueChange={(v) => onUpdateAudioDsp({ audioBoostPct: v })}
          />

          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Kecerahan</span>
            <span className={styles.valueText}>{videoEffects.brightness}</span>
          </div>
          <Slider
            ariaLabel="Kecerahan"
            value={videoEffects.brightness}
            min={-50}
            max={50}
            step={1}
            testId="video-brightness-slider"
            onValueChange={(v) => onUpdateVideoEffects({ brightness: v })}
          />

          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Kontras</span>
            <span className={styles.valueText}>{videoEffects.contrast}</span>
          </div>
          <Slider
            ariaLabel="Kontras"
            value={videoEffects.contrast}
            min={-50}
            max={50}
            step={1}
            testId="video-contrast-slider"
            onValueChange={(v) => onUpdateVideoEffects({ contrast: v })}
          />

          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Saturasi</span>
            <span className={styles.valueText}>{videoEffects.saturation}</span>
          </div>
          <Slider
            ariaLabel="Saturasi"
            value={videoEffects.saturation}
            min={-100}
            max={100}
            step={2}
            testId="video-saturation-slider"
            onValueChange={(v) => onUpdateVideoEffects({ saturation: v })}
          />

          <div className={styles.section}>
            <div className={styles.rowBetween}>
              <span className={styles.labelText}>Preset EQ</span>
              <Select
                value={audioDsp.preset}
                onValueChange={handleSelectPreset}
                options={PRESET_OPTIONS}
                ariaLabel="Preset Equalizer"
                triggerTestId="video-eq-preset-select"
              />
            </div>

            <div className={styles.rowBetween}>
              <span className={styles.labelText}>Dynamic Compressor</span>
              <Switch
                checked={audioDsp.compressorEnabled}
                onCheckedChange={(checked) => onUpdateAudioDsp({ compressorEnabled: checked })}
                ariaLabel="Aktifkan Dynamic Compressor"
                testId="video-compressor-toggle"
              />
            </div>

            <div className={styles.rowBetween}>
              <span className={styles.labelText}>Mode Stereo</span>
              <Select<StereoChannelMode>
                value={audioDsp.stereoMode}
                onValueChange={(v) => onUpdateAudioDsp({ stereoMode: v })}
                options={STEREO_OPTIONS}
                ariaLabel="Mode Saluran Stereo"
                triggerTestId="video-stereo-mode"
              />
            </div>
          </div>
        </>
      ) : tab === "eq" ? (
        <>
          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Equalizer 10-Band</span>
            <Switch
              checked={audioDsp.eqEnabled}
              onCheckedChange={(checked) => onUpdateAudioDsp({ eqEnabled: checked })}
              ariaLabel="Aktifkan Equalizer 10-Band"
              testId="video-eq-toggle"
            />
          </div>

          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Preamp</span>
            <span className={styles.valueText}>{audioDsp.preampDb.toFixed(1)} dB</span>
          </div>
          <Slider
            ariaLabel="Preamp"
            value={audioDsp.preampDb}
            min={-20}
            max={20}
            step={0.5}
            testId="video-eq-preamp-slider"
            onValueChange={(v) => onUpdateAudioDsp({ eqEnabled: true, preampDb: v })}
          />

          <div className={styles.eqGrid}>
            {VLC_EQ_BAND_LABELS.map((label, idx) => {
              const dbVal = audioDsp.bandsDb[idx] ?? 0;
              return (
                <div key={label} className={styles.eqBandRow}>
                  <div className={styles.rowBetween}>
                    <span className={styles.labelText}>{label} Hz</span>
                    <span className={styles.valueText}>{dbVal.toFixed(1)}</span>
                  </div>
                  <Slider
                    ariaLabel={`EQ ${label} Hz`}
                    value={dbVal}
                    min={-20}
                    max={20}
                    step={0.5}
                    testId={`video-eq-band-${idx}`}
                    onValueChange={(v) => handleBandChange(idx, v)}
                  />
                </div>
              );
            })}
          </div>

          <div className={styles.section}>
            <div className={styles.rowBetween}>
              <span className={styles.labelText}>Spatializer</span>
              <Switch
                checked={audioDsp.spatializerEnabled}
                onCheckedChange={(checked) => onUpdateAudioDsp({ spatializerEnabled: checked })}
                ariaLabel="Aktifkan Spatializer"
                testId="video-spatializer-toggle"
              />
            </div>

            <div className={styles.rowBetween}>
              <span className={styles.labelText}>Sinkron Audio (J / K)</span>
              <div className={styles.delayGroup}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Audio lebih awal 50ms"
                  data-testid="video-audio-delay-minus"
                  className={styles.chipBtn}
                  onClick={() =>
                    onUpdateAudioDsp({
                      audioDelaySec: Math.max(-2, +(audioDsp.audioDelaySec - 0.05).toFixed(2)),
                    })
                  }
                  onKeyDown={onActivateKey(() =>
                    onUpdateAudioDsp({
                      audioDelaySec: Math.max(-2, +(audioDsp.audioDelaySec - 0.05).toFixed(2)),
                    }),
                  )}
                >
                  −50ms
                </div>
                <span className={styles.valueText} data-testid="video-audio-delay-val">
                  {Math.round(audioDsp.audioDelaySec * 1000)} ms
                </span>
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Audio lebih lambat 50ms"
                  data-testid="video-audio-delay-plus"
                  className={styles.chipBtn}
                  onClick={() =>
                    onUpdateAudioDsp({
                      audioDelaySec: Math.min(2, +(audioDsp.audioDelaySec + 0.05).toFixed(2)),
                    })
                  }
                  onKeyDown={onActivateKey(() =>
                    onUpdateAudioDsp({
                      audioDelaySec: Math.min(2, +(audioDsp.audioDelaySec + 0.05).toFixed(2)),
                    }),
                  )}
                >
                  +50ms
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Hue</span>
            <span className={styles.valueText}>{videoEffects.hue}°</span>
          </div>
          <Slider
            ariaLabel="Hue"
            value={videoEffects.hue}
            min={-180}
            max={180}
            step={2}
            testId="video-hue-slider"
            onValueChange={(v) => onUpdateVideoEffects({ hue: v })}
          />

          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Gamma</span>
            <span className={styles.valueText}>{videoEffects.gamma.toFixed(2)}</span>
          </div>
          <Slider
            ariaLabel="Gamma"
            value={videoEffects.gamma}
            min={0.5}
            max={2.0}
            step={0.05}
            testId="video-gamma-slider"
            onValueChange={(v) => onUpdateVideoEffects({ gamma: v })}
          />

          <div className={styles.rowBetween}>
            <span className={styles.labelText}>Ketajaman (Sharpen)</span>
            <span className={styles.valueText}>{videoEffects.sharpen}%</span>
          </div>
          <Slider
            ariaLabel="Ketajaman"
            value={videoEffects.sharpen}
            min={0}
            max={100}
            step={5}
            testId="video-sharpen-slider"
            onValueChange={(v) => onUpdateVideoEffects({ sharpen: v })}
          />

          <div className={styles.section}>
            <div className={styles.rowBetween}>
              <span className={styles.labelText}>Putar & Transformasi</span>
              <div
                role="button"
                tabIndex={0}
                data-testid="video-rotate-btn"
                className={styles.chipBtn}
                onClick={() =>
                  onUpdateVideoEffects({
                    rotateDeg: ((videoEffects.rotateDeg + 90) % 360) as 0 | 90 | 180 | 270,
                  })
                }
                onKeyDown={onActivateKey(() =>
                  onUpdateVideoEffects({
                    rotateDeg: ((videoEffects.rotateDeg + 90) % 360) as 0 | 90 | 180 | 270,
                  }),
                )}
              >
                <Icon name="rotate-cw" size={14} />
                <span>{videoEffects.rotateDeg}°</span>
              </div>
            </div>

            <div className={styles.actionGrid}>
              {TRANSFORM_OPTIONS.map((opt) => (
                <div
                  key={opt.value}
                  role="button"
                  tabIndex={0}
                  className={cx(
                    styles.chipBtn,
                    videoEffects.transform === opt.value && styles.chipBtnActive,
                  )}
                  onClick={() => onUpdateVideoEffects({ transform: opt.value })}
                  onKeyDown={onActivateKey(() => onUpdateVideoEffects({ transform: opt.value }))}
                >
                  {opt.label}
                </div>
              ))}
              <div
                role="button"
                tabIndex={0}
                data-testid="video-invert-toggle"
                className={cx(styles.chipBtn, videoEffects.invert && styles.chipBtnActive)}
                onClick={() => onUpdateVideoEffects({ invert: !videoEffects.invert })}
                onKeyDown={onActivateKey(() =>
                  onUpdateVideoEffects({ invert: !videoEffects.invert }),
                )}
              >
                Negatif
              </div>
              <div
                role="button"
                tabIndex={0}
                data-testid="video-posterize-toggle"
                className={cx(styles.chipBtn, videoEffects.posterize && styles.chipBtnActive)}
                onClick={() => onUpdateVideoEffects({ posterize: !videoEffects.posterize })}
                onKeyDown={onActivateKey(() =>
                  onUpdateVideoEffects({ posterize: !videoEffects.posterize }),
                )}
              >
                Posterize
              </div>
            </div>

            <div className={styles.rowBetween}>
              <span className={styles.labelText}>Zoom Interaktif</span>
              <span className={styles.valueText}>{videoEffects.interactiveZoom.toFixed(1)}×</span>
            </div>
            <Slider
              ariaLabel="Zoom Interaktif"
              value={videoEffects.interactiveZoom}
              min={1}
              max={4}
              step={0.1}
              testId="video-zoom-slider"
              onValueChange={(v) =>
                onUpdateVideoEffects({
                  interactiveZoom: v,
                  ...(v <= 1.01 ? { panX: 0, panY: 0 } : {}),
                })
              }
            />
          </div>
        </>
      )}
    </div>
  );
});

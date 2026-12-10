import { useState } from "react";
import { Select, Slider } from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import type { SubtitleTrack } from "../../lib/ipc/library";
import {
  buildSubtitleOverlayStyle,
  SUBTITLE_BG_COLORS,
  SUBTITLE_STYLE_PRESETS,
  SUBTITLE_TEXT_COLORS,
  type SubtitleEdgeStyle,
  type SubtitleFontFamily,
  type SubtitleFontWeight,
  type SubtitleStyleConfig,
  type SubtitleTextAlign,
  type SubtitleVerticalPosition,
} from "./videoHelpers";
import styles from "./SubtitlePopover.module.css";

interface SubtitlePopoverProps {
  tracks: readonly SubtitleTrack[];
  activeTrackId: string | null;
  secondaryTrackId?: string | null;
  delaySec: number;
  styleConfig: SubtitleStyleConfig;
  onSelectTrack: (trackId: string | null) => void;
  onSelectSecondaryTrack?: (trackId: string | null) => void;
  onLoadExternalSubtitle: () => void;
  onChangeDelaySec: (next: number) => void;
  onUpdateStyle: (patch: Partial<SubtitleStyleConfig>) => void;
  onResetAll: () => void;
}

const FONT_OPTIONS: ReadonlyArray<{ readonly id: SubtitleFontFamily; readonly label: string }> = [
  { id: "sans", label: "Sans" },
  { id: "serif", label: "Serif" },
  { id: "mono", label: "Mono" },
  { id: "display", label: "Bulat" },
];

const WEIGHT_OPTIONS: ReadonlyArray<{ readonly value: SubtitleFontWeight; readonly label: string }> = [
  { value: 400, label: "Normal" },
  { value: 500, label: "Sedang" },
  { value: 700, label: "Tebal" },
];

const EDGE_OPTIONS: ReadonlyArray<{ readonly id: SubtitleEdgeStyle; readonly label: string }> = [
  { id: "none", label: "Tanpa" },
  { id: "shadow", label: "Bayangan" },
  { id: "outline", label: "Outline" },
  { id: "raised", label: "Timbul" },
];

const POSITION_OPTIONS: ReadonlyArray<{
  readonly id: SubtitleVerticalPosition;
  readonly label: string;
}> = [
  { id: "top", label: "Atas" },
  { id: "middle", label: "Tengah" },
  { id: "bottom", label: "Bawah" },
];

const ALIGN_OPTIONS: ReadonlyArray<{ readonly id: SubtitleTextAlign; readonly label: string }> = [
  { id: "left", label: "Kiri" },
  { id: "center", label: "Tengah" },
  { id: "right", label: "Kanan" },
];

export function SubtitlePopover({
  tracks,
  activeTrackId,
  secondaryTrackId = null,
  delaySec,
  styleConfig,
  onSelectTrack,
  onSelectSecondaryTrack,
  onLoadExternalSubtitle,
  onChangeDelaySec,
  onUpdateStyle,
  onResetAll,
}: SubtitlePopoverProps) {
  const [tab, setTab] = useState<"tracks" | "style">("tracks");

  const previewBase = buildSubtitleOverlayStyle(styleConfig, { uiVisible: false, compact: true });
  const activePreset = SUBTITLE_STYLE_PRESETS.find((preset) =>
    Object.entries(preset.patch).every(([k, v]) => {
      const key = k as keyof SubtitleStyleConfig;
      return styleConfig[key] === v;
    }),
  );

  return (
    <div
      className={cx(styles.popover, tab === "style" && styles.popoverWide)}
      data-testid="video-subtitle-popover"
      onClick={(e) => e.stopPropagation()}
    >
      <div className={styles.tabHeader}>
        <div className={styles.tabGroup}>
          <div
            role="button"
            tabIndex={0}
            data-testid="sub-tab-tracks"
            className={cx(styles.tabBtn, tab === "tracks" && styles.tabBtnActive)}
            onClick={() => setTab("tracks")}
            onKeyDown={onActivateKey(() => setTab("tracks"))}
          >
            Track ({tracks.length})
          </div>
          <div
            role="button"
            tabIndex={0}
            data-testid="sub-tab-style"
            className={cx(styles.tabBtn, tab === "style" && styles.tabBtnActive)}
            onClick={() => setTab("style")}
            onKeyDown={onActivateKey(() => setTab("style"))}
          >
            Kustomisasi
          </div>
        </div>
        <div
          role="button"
          tabIndex={0}
          data-testid="sub-style-reset-btn"
          className={styles.resetBtn}
          onClick={onResetAll}
          onKeyDown={onActivateKey(onResetAll)}
        >
          Reset
        </div>
      </div>

      {tab === "tracks" ? (
        <div className={styles.tracksBody}>
          <div className={styles.trackList}>
            <div
              role="button"
              tabIndex={0}
              data-testid="video-subtitle-off"
              className={cx(styles.trackItem, activeTrackId === null && styles.trackItemActive)}
              onClick={() => onSelectTrack(null)}
              onKeyDown={onActivateKey(() => onSelectTrack(null))}
            >
              <span className={styles.trackLabel}>Nonaktif</span>
            </div>

            {tracks.map((tr) => (
              <div
                key={tr.id}
                role="button"
                tabIndex={0}
                data-testid={`video-subtitle-track-${tr.id}`}
                className={cx(styles.trackItem, activeTrackId === tr.id && styles.trackItemActive)}
                onClick={() => onSelectTrack(tr.id)}
                onKeyDown={onActivateKey(() => onSelectTrack(tr.id))}
              >
                <span className={styles.trackLabel}>{tr.label}</span>
                <span className={styles.trackBadge}>{tr.format}</span>
              </div>
            ))}
          </div>

          <div
            role="button"
            tabIndex={0}
            data-testid="video-subtitle-load-btn"
            className={styles.loadFileBtn}
            onClick={onLoadExternalSubtitle}
            onKeyDown={onActivateKey(onLoadExternalSubtitle)}
          >
            Muat file subtitle (.srt / .ass / .vtt)
          </div>

          {onSelectSecondaryTrack ? (
            <div className={styles.dividerBlock}>
              <div className={styles.rowBetween}>
                <span className={styles.fieldLabel}>Subtitel sekunder (atas)</span>
                <Select
                  value={secondaryTrackId ?? "__none__"}
                  onValueChange={(v) => onSelectSecondaryTrack(v === "__none__" ? null : v)}
                  ariaLabel="Subtitel sekunder"
                  triggerTestId="sub-secondary-select"
                  options={[
                    { value: "__none__", label: "Nonaktif" },
                    ...tracks.map((tr) => ({ value: tr.id, label: tr.label })),
                  ]}
                />
              </div>
            </div>
          ) : null}

          <div className={styles.dividerBlock}>
            <div className={styles.rowBetween}>
              <span className={styles.fieldLabel}>Sinkronisasi waktu</span>
              <span className={styles.fieldValue} data-testid="video-sub-delay-value">
                {delaySec > 0 ? `+${delaySec.toFixed(1)} dtk` : `${delaySec.toFixed(1)} dtk`}
              </span>
            </div>
            <Slider
              ariaLabel="Delay subtitle"
              value={delaySec}
              defaultValue={0}
              min={-10}
              max={10}
              step={0.1}
              testId="video-sub-delay-slider"
              onValueChange={(v) => onChangeDelaySec(Number(v.toFixed(1)))}
            />
            <div className={styles.segmentTrack}>
              <div
                role="button"
                tabIndex={0}
                data-testid="video-sub-delay-minus"
                className={styles.segmentBtn}
                onClick={() => onChangeDelaySec(Number(Math.max(-10, delaySec - 0.5).toFixed(1)))}
                onKeyDown={onActivateKey(() =>
                  onChangeDelaySec(Number(Math.max(-10, delaySec - 0.5).toFixed(1))),
                )}
              >
                -0.5 dtk
              </div>
              <div
                role="button"
                tabIndex={0}
                data-testid="video-sub-delay-reset"
                className={cx(
                  styles.segmentBtn,
                  Math.abs(delaySec) < 0.05 && styles.segmentBtnActive,
                )}
                onClick={() => onChangeDelaySec(0)}
                onKeyDown={onActivateKey(() => onChangeDelaySec(0))}
              >
                0 dtk
              </div>
              <div
                role="button"
                tabIndex={0}
                data-testid="video-sub-delay-plus"
                className={styles.segmentBtn}
                onClick={() => onChangeDelaySec(Number(Math.min(10, delaySec + 0.5).toFixed(1)))}
                onKeyDown={onActivateKey(() =>
                  onChangeDelaySec(Number(Math.min(10, delaySec + 0.5).toFixed(1))),
                )}
              >
                +0.5 dtk
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.previewPinned}>
            <div className={styles.previewBox}>
              <div
                data-testid="sub-style-preview"
                className={styles.previewText}
                style={{
                  fontFamily: previewBase.fontFamily,
                  fontSize: previewBase.fontSize,
                  fontWeight: previewBase.fontWeight,
                  lineHeight: previewBase.lineHeight,
                  color: previewBase.color,
                  backgroundColor: previewBase.backgroundColor,
                  borderRadius: previewBase.borderRadius,
                  textShadow: previewBase.textShadow,
                  textAlign: previewBase.textAlign,
                }}
              >
                Pratinjau teks subtitle
              </div>
            </div>
            <div className={styles.controlGroup}>
              <div className={styles.rowBetween}>
                <span className={styles.fieldLabel}>Preset</span>
                <span className={styles.fieldValue}>
                  {activePreset ? activePreset.label : "Kustom"}
                </span>
              </div>
              <div className={styles.segmentTrack}>
                {SUBTITLE_STYLE_PRESETS.map((preset) => {
                  const presetActive = activePreset?.id === preset.id;
                  return (
                    <div
                      key={preset.id}
                      role="button"
                      tabIndex={0}
                      data-testid={`sub-preset-${preset.id}`}
                      className={cx(styles.segmentBtn, presetActive && styles.segmentBtnActive)}
                      onClick={() => onUpdateStyle(preset.patch)}
                      onKeyDown={onActivateKey(() => onUpdateStyle(preset.patch))}
                    >
                      {preset.label}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className={styles.studioGrid}>
            {/* Row 1: paired 1-slider controls */}
            <Slider
              label="Ukuran teks"
              value={styleConfig.fontSize}
              defaultValue={18}
              min={12}
              max={44}
              step={1}
              formatValue={(v) => `${v}px`}
              testId="sub-fontsize-slider"
              onValueChange={(v) => onUpdateStyle({ fontSize: v })}
            />
            <Slider
              label="Tinggi baris"
              value={Math.round(styleConfig.lineHeight * 100)}
              defaultValue={145}
              min={115}
              max={190}
              step={5}
              formatValue={(v) => `${(v / 100).toFixed(2)}×`}
              testId="sub-lineheight-slider"
              onValueChange={(v) => onUpdateStyle({ lineHeight: Number((v / 100).toFixed(2)) })}
            />

            {/* Row 2: paired 1-slider controls */}
            <Slider
              label="Radius sudut"
              value={styleConfig.borderRadius}
              defaultValue={8}
              min={0}
              max={16}
              step={2}
              formatValue={(v) => `${v}px`}
              testId="sub-radius-slider"
              onValueChange={(v) => onUpdateStyle({ borderRadius: v })}
            />
            <Slider
              label="Jarak tepi"
              value={styleConfig.verticalOffsetPct}
              defaultValue={12}
              min={2}
              max={40}
              step={2}
              formatValue={(v) => `${v}%`}
              testId="sub-offset-slider"
              onValueChange={(v) => onUpdateStyle({ verticalOffsetPct: v })}
            />

            {/* Row 3: paired 4-segment controls */}
            <div className={styles.controlGroup}>
              <span className={styles.fieldLabel}>Jenis huruf</span>
              <div className={styles.segmentTrack}>
                {FONT_OPTIONS.map((f) => (
                  <div
                    key={f.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`sub-font-${f.id}`}
                    className={cx(
                      styles.segmentBtn,
                      styleConfig.fontFamily === f.id && styles.segmentBtnActive,
                    )}
                    onClick={() => onUpdateStyle({ fontFamily: f.id })}
                    onKeyDown={onActivateKey(() => onUpdateStyle({ fontFamily: f.id }))}
                  >
                    {f.label}
                  </div>
                ))}
              </div>
            </div>
            <div className={styles.controlGroup}>
              <span className={styles.fieldLabel}>Efek tepi</span>
              <div className={styles.segmentTrack}>
                {EDGE_OPTIONS.map((edge) => (
                  <div
                    key={edge.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`sub-edge-${edge.id}`}
                    className={cx(
                      styles.segmentBtn,
                      styleConfig.edgeStyle === edge.id && styles.segmentBtnActive,
                    )}
                    onClick={() => onUpdateStyle({ edgeStyle: edge.id })}
                    onKeyDown={onActivateKey(() => onUpdateStyle({ edgeStyle: edge.id }))}
                  >
                    {edge.label}
                  </div>
                ))}
              </div>
            </div>

            {/* Row 4: paired 3-segment controls */}
            <div className={styles.controlGroup}>
              <span className={styles.fieldLabel}>Ketebalan</span>
              <div className={styles.segmentTrack}>
                {WEIGHT_OPTIONS.map((w) => (
                  <div
                    key={w.value}
                    role="button"
                    tabIndex={0}
                    data-testid={`sub-weight-${w.value}`}
                    className={cx(
                      styles.segmentBtn,
                      styleConfig.fontWeight === w.value && styles.segmentBtnActive,
                    )}
                    onClick={() => onUpdateStyle({ fontWeight: w.value })}
                    onKeyDown={onActivateKey(() => onUpdateStyle({ fontWeight: w.value }))}
                  >
                    {w.label}
                  </div>
                ))}
              </div>
            </div>
            <div className={styles.controlGroup}>
              <span className={styles.fieldLabel}>Posisi vertikal</span>
              <div className={styles.segmentTrack}>
                {POSITION_OPTIONS.map((p) => (
                  <div
                    key={p.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`sub-pos-${p.id}`}
                    className={cx(
                      styles.segmentBtn,
                      styleConfig.position === p.id && styles.segmentBtnActive,
                    )}
                    onClick={() => onUpdateStyle({ position: p.id })}
                    onKeyDown={onActivateKey(() => onUpdateStyle({ position: p.id }))}
                  >
                    {p.label}
                  </div>
                ))}
              </div>
            </div>

            {/* Row 5: paired color swatches + opacity sliders */}
            <div className={styles.controlGroup}>
              <div className={styles.rowBetween}>
                <span className={styles.fieldLabel}>Warna teks</span>
                <span className={styles.fieldValue}>{styleConfig.textOpacity}%</span>
              </div>
              <div className={styles.swatchRow}>
                {SUBTITLE_TEXT_COLORS.map((c) => (
                  <div
                    key={c.hex}
                    role="button"
                    tabIndex={0}
                    aria-label={`Warna teks ${c.label}`}
                    title={c.label}
                    data-testid={`sub-text-color-${c.hex}`}
                    className={cx(
                      styles.swatch,
                      styleConfig.textColor.toLowerCase() === c.hex && styles.swatchActive,
                    )}
                    style={{ backgroundColor: c.hex }}
                    onClick={() => onUpdateStyle({ textColor: c.hex })}
                    onKeyDown={onActivateKey(() => onUpdateStyle({ textColor: c.hex }))}
                  />
                ))}
              </div>
              <Slider
                ariaLabel="Opasitas teks"
                value={styleConfig.textOpacity}
                defaultValue={100}
                min={40}
                max={100}
                step={5}
                testId="sub-text-opacity-slider"
                onValueChange={(v) => onUpdateStyle({ textOpacity: v })}
              />
            </div>
            <div className={styles.controlGroup}>
              <div className={styles.rowBetween}>
                <span className={styles.fieldLabel}>Latar kotak</span>
                <span className={styles.fieldValue}>{styleConfig.bgOpacity}%</span>
              </div>
              <div className={styles.swatchRow}>
                {SUBTITLE_BG_COLORS.map((c) => (
                  <div
                    key={c.hex}
                    role="button"
                    tabIndex={0}
                    aria-label={`Warna latar ${c.label}`}
                    title={c.label}
                    data-testid={`sub-bg-color-${c.hex}`}
                    className={cx(
                      styles.swatch,
                      styleConfig.bgColor.toLowerCase() === c.hex && styles.swatchActive,
                    )}
                    style={{ backgroundColor: c.hex }}
                    onClick={() => onUpdateStyle({ bgColor: c.hex })}
                    onKeyDown={onActivateKey(() => onUpdateStyle({ bgColor: c.hex }))}
                  />
                ))}
              </div>
              <Slider
                ariaLabel="Opasitas latar"
                value={styleConfig.bgOpacity}
                defaultValue={82}
                min={0}
                max={100}
                step={2}
                testId="sub-bg-opacity-slider"
                onValueChange={(v) => onUpdateStyle({ bgOpacity: v })}
              />
            </div>

            {/* Row 6: full-span alignment control aligned flush with left & right edges */}
            <div className={cx(styles.controlGroup, styles.fullSpanRow)}>
              <span className={styles.fieldLabel}>Perataan teks</span>
              <div className={styles.segmentTrack}>
                {ALIGN_OPTIONS.map((a) => (
                  <div
                    key={a.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`sub-align-${a.id}`}
                    className={cx(
                      styles.segmentBtn,
                      styleConfig.textAlign === a.id && styles.segmentBtnActive,
                    )}
                    onClick={() => onUpdateStyle({ textAlign: a.id })}
                    onKeyDown={onActivateKey(() => onUpdateStyle({ textAlign: a.id }))}
                  >
                    {a.label}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

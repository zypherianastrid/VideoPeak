import { useEffect, useState } from "react";
import { open as openDialog } from "../../lib/ipc/dialog";
import { MediaPeakWordmark } from "../../components/icons/MediaPeakLogo";
import {
  Badge,
  Button,
  Icon,
  IconButton,
  NumberField,
  SegmentedControl,
  Select,
  Switch,
  type IconName,
} from "../../components/ui";
import { cx, onActivateKey } from "../../components/ui/utils/keyboard";
import type { Language } from "../../i18n/translations";
import { useTranslation } from "../../i18n/useTranslation";
import { clearCache, getCacheInfo, type FileAssociationStatus } from "../../lib/ipc/library";
import { libraryAdapter } from "../../lib/ipc/libraryAdapter";
import { isTauriRuntime } from "../../lib/ipc/window";
import { useLibraryStore } from "../../stores/libraryStore";
import {
  formatKeyboardEventCombo,
  SHORTCUT_DEFINITIONS,
  useSettingsStore,
  type ShortcutActionId,
} from "../../stores/settingsStore";
import { ACCENT_OPTIONS, useThemeStore, type ThemeMode } from "../../stores/themeStore";
import { useToastStore } from "../../stores/toastStore";
import styles from "./SettingsView.module.css";

type SettingsTab = "general" | "appearance" | "library" | "shortcuts" | "about";

export function SettingsView() {
  const { lang, t } = useTranslation();
  const pushToast = useToastStore((s) => s.push);

  const [tab, setTab] = useState<SettingsTab>("appearance");
  const [cacheLabel, setCacheLabel] = useState(() => (isTauriRuntime() ? "Menghitung..." : "0.0 MB (0)"));
  const [assocStatus, setAssocStatus] = useState<FileAssociationStatus | null>(null);
  const [assocBusy, setAssocBusy] = useState(false);
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);

  const themeMode = useThemeStore((s) => s.themeMode);
  const accent = useThemeStore((s) => s.accent);
  const systemAccentHex = useThemeStore((s) => s.systemAccentHex);
  const micaEnabled = useThemeStore((s) => s.micaEnabled);
  const reducedMotion = useThemeStore((s) => s.reducedMotion);
  const setThemeMode = useThemeStore((s) => s.setThemeMode);
  const setAccent = useThemeStore((s) => s.setAccent);
  const setMicaEnabled = useThemeStore((s) => s.setMicaEnabled);
  const setReducedMotion = useThemeStore((s) => s.setReducedMotion);

  const folders = useLibraryStore((s) => s.folders);
  const addFolder = useLibraryStore((s) => s.addFolder);
  const removeFolder = useLibraryStore((s) => s.removeFolder);

  const language = useSettingsStore((s) => s.language);
  const defaultViewerZoom = useSettingsStore((s) => s.defaultViewerZoom);
  const defaultSlideshowSec = useSettingsStore((s) => s.defaultSlideshowSec);
  const shortcuts = useSettingsStore((s) => s.shortcuts);
  const setLanguage = useSettingsStore((s) => s.setLanguage);
  const setDefaultViewerZoom = useSettingsStore((s) => s.setDefaultViewerZoom);
  const setDefaultSlideshowSec = useSettingsStore((s) => s.setDefaultSlideshowSec);
  const updateShortcut = useSettingsStore((s) => s.updateShortcut);
  const resetShortcuts = useSettingsStore((s) => s.resetShortcuts);

  useEffect(() => {
    const refreshAssocStatus = () => {
      void libraryAdapter
        .getFileAssociationStatus()
        .then(setAssocStatus)
        .catch(() => {});
    };
    refreshAssocStatus();
    window.addEventListener("focus", refreshAssocStatus);
    if (isTauriRuntime()) {
      void getCacheInfo().then((info) => {
        const mb = (info.totalBytes / (1024 * 1024)).toFixed(1);
        setCacheLabel(`${mb} MB (${info.fileCount})`);
      });
    }
    return () => {
      window.removeEventListener("focus", refreshAssocStatus);
    };
  }, []);

  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const combo = formatKeyboardEventCombo(e);
      if (combo) {
        updateShortcut(recordingId, combo);
        setRecordingId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingId, updateShortcut]);

  const handleClearCache = async () => {
    if (isTauriRuntime()) {
      await clearCache();
    }
    setCacheLabel("0.0 MB (0)");
    pushToast({ title: "Cache thumbnail dibersihkan", tone: "success" });
  };

  const handleAddFolder = async () => {
    if (isTauriRuntime()) {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: "Tambah folder sumber",
      });
      if (typeof picked === "string") {
        await addFolder(picked);
      }
      return;
    }
    await addFolder("D:\\Foto\\Baru");
  };

  const handleRegisterAssociations = async () => {
    setAssocBusy(true);
    try {
      const status = await libraryAdapter.registerFileAssociations();
      setAssocStatus(status);
      pushToast({
        title: `${status.registeredCount} format terdaftar ke asosiasi Windows`,
        tone: "success",
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal mendaftarkan asosiasi file",
        tone: "danger",
      });
    } finally {
      setAssocBusy(false);
    }
  };

  const handleOpenDefaultApps = async () => {
    setAssocBusy(true);
    try {
      const status = await libraryAdapter.openWindowsDefaultApps();
      setAssocStatus(status);
      pushToast({
        title: "Pengaturan Default Apps Windows dibuka",
        tone: "info",
      });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : "Gagal membuka Default Apps Windows",
        tone: "danger",
      });
    } finally {
      setAssocBusy(false);
    }
  };

  const navItems: ReadonlyArray<{ id: SettingsTab; label: string; icon: IconName }> = [
    { id: "general", label: t.settings.general, icon: "settings" },
    { id: "appearance", label: t.settings.appearance, icon: "palette" },
    { id: "library", label: t.settings.library, icon: "folder" },
    { id: "shortcuts", label: t.settings.shortcuts, icon: "sliders" },
    { id: "about", label: t.settings.about, icon: "info" },
  ];

  return (
    <div className={styles.root} data-testid="settings-view">
      <div className={styles.subnav} role="tablist" aria-label="Bagian pengaturan">
        {navItems.map((item) => {
          const active = tab === item.id;
          return (
            <div
              key={item.id}
              role="tab"
              tabIndex={0}
              aria-selected={active}
              data-testid={`settings-tab-${item.id}`}
              className={cx(styles.subnavItem, active && styles.subnavItemActive)}
              onClick={() => setTab(item.id)}
              onKeyDown={onActivateKey(() => setTab(item.id))}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </div>
          );
        })}
      </div>

      <div className={styles.content}>
        <div className={styles.inner}>
          {tab === "appearance" ? (
            <>
              <div className={styles.heading}>{t.settings.appearance}</div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t.settings.theme}</div>
                  <div className={styles.hint}>{t.settings.themeHint}</div>
                </div>
                <SegmentedControl<ThemeMode>
                  value={themeMode}
                  onValueChange={setThemeMode}
                  ariaLabel={t.settings.theme}
                  options={[
                    { value: "light", label: t.settings.themeLight, testId: "theme-option-light" },
                    { value: "dark", label: t.settings.themeDark, testId: "theme-option-dark" },
                    {
                      value: "system",
                      label: t.settings.themeSystem,
                      testId: "theme-option-system",
                    },
                  ]}
                />
              </div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t.settings.accent}</div>
                  <div className={styles.hint}>
                    {accent === "system" && systemAccentHex
                      ? `${t.settings.accentHint} · Aktif: ${systemAccentHex.toUpperCase()}`
                      : t.settings.accentHint}
                  </div>
                </div>
                <div className={styles.swatchList} role="radiogroup" aria-label={t.settings.accent}>
                  {ACCENT_OPTIONS.map((sw) => {
                    const selected = accent === sw.id;
                    const bg = sw.id === "system" ? (systemAccentHex ?? sw.hex) : sw.hex;
                    return (
                      <div
                        key={sw.id}
                        role="radio"
                        tabIndex={0}
                        aria-checked={selected}
                        aria-label={sw.label}
                        title={sw.label}
                        data-testid={`accent-option-${sw.id}`}
                        className={cx(
                          styles.swatch,
                          sw.id === "system" && styles.swatchAuto,
                          selected && styles.swatchActive,
                        )}
                        style={{ backgroundColor: bg }}
                        onClick={() => setAccent(sw.id)}
                        onKeyDown={onActivateKey(() => setAccent(sw.id))}
                      >
                        {sw.id === "system" ? <Icon name="sun" size={12} /> : null}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t.settings.mica}</div>
                  <div className={styles.hint}>{t.settings.micaHint}</div>
                </div>
                <Switch
                  checked={micaEnabled}
                  onCheckedChange={setMicaEnabled}
                  ariaLabel={t.settings.mica}
                  testId="toggle-mica"
                />
              </div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t.settings.smoothAnim}</div>
                  <div className={styles.hint}>{t.settings.smoothAnimHint}</div>
                </div>
                <Switch
                  checked={!reducedMotion}
                  onCheckedChange={(on) => setReducedMotion(!on)}
                  ariaLabel={t.settings.smoothAnim}
                  testId="toggle-reduced-motion"
                />
              </div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t.settings.language}</div>
                  <div className={styles.hint}>{t.settings.languageHint}</div>
                </div>
                <Select<Language>
                  value={language}
                  onValueChange={setLanguage}
                  ariaLabel={t.settings.language}
                  triggerTestId="settings-lang-trigger"
                  options={[
                    { value: "id", label: "Bahasa Indonesia", testId: "settings-lang-id" },
                    { value: "en", label: "English", testId: "settings-lang-en" },
                  ]}
                />
              </div>
            </>
          ) : tab === "library" ? (
            <>
              <div className={styles.heading}>{t.settings.library}</div>
              <div className={styles.card}>
                {folders.map((folder, idx) => (
                  <div key={folder.id}>
                    {idx > 0 ? <div className={styles.cardDivider} /> : null}
                    <div className={styles.cardRow}>
                      <span>{folder.path}</span>
                      <IconButton
                        icon="close"
                        size="sm"
                        ariaLabel={`Hapus ${folder.name}`}
                        onClick={() => void removeFolder(folder.id)}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <div className={styles.libraryBar}>
                <Button variant="secondary" icon="plus" onClick={() => void handleAddFolder()}>
                  {t.gallery.addFolder}
                </Button>
                <div style={{ flex: 1 }} />
                <span
                  data-testid="settings-cache-size"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  Cache {cacheLabel}
                </span>
                <Button
                  variant="secondary"
                  testId="settings-clear-cache-btn"
                  onClick={() => void handleClearCache()}
                >
                  {t.settings.clearCache}
                </Button>
              </div>
            </>
          ) : tab === "general" ? (
            <>
              <div className={styles.heading}>{t.settings.general}</div>
              <div className={styles.row} data-testid="settings-default-zoom">
                <div>
                  <div className={styles.label}>{t.settings.defaultZoom}</div>
                  <div className={styles.hint}>Perilaku zoom saat membuka foto baru</div>
                </div>
                <SegmentedControl<"fit" | "100">
                  value={defaultViewerZoom}
                  onValueChange={setDefaultViewerZoom}
                  ariaLabel={t.settings.defaultZoom}
                  options={[
                    { value: "fit", label: "Fit" },
                    { value: "100", label: "100%" },
                  ]}
                />
              </div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t.settings.defaultSlideshow}</div>
                  <div className={styles.hint}>Jeda antar foto saat mode slideshow aktif</div>
                </div>
                <NumberField
                  value={defaultSlideshowSec}
                  min={1}
                  max={30}
                  step={1}
                  suffix="dtk"
                  ariaLabel={t.settings.defaultSlideshow}
                  onValueChange={setDefaultSlideshowSec}
                />
              </div>

              <div className={styles.assocCard} data-testid="settings-file-associations">
                <div className={styles.assocHeader}>
                  <div>
                    <div className={styles.label}>Asosiasi file Windows</div>
                    <div className={styles.hint}>
                      Mendukung 33 format: 18 gambar (JPG, PNG, WebP, AVIF, SVG, GIF, ICO, BMP, TIFF,
                      TGA, QOI) dan 15 video (MP4, MKV, WEBM, MOV, AVI, M4V, WMV, FLV, OGV, 3GP, TS,
                      MPG).
                    </div>
                    <div className={styles.hint} style={{ marginTop: 4 }}>
                      Windows 11 mengunci asosiasi aktif (UserChoice/UCPD), sehingga aplikasi tidak
                      diizinkan mengganti default format lain secara diam-diam. Format baru otomatis
                      memakai MediaPeak; format yang sudah terkunci dipilih lewat Pengaturan
                      Windows.
                    </div>
                  </div>
                  <Badge variant="accent">
                    {assocStatus
                      ? `${assocStatus.registeredCount}/${assocStatus.totalCount} terdaftar · ${assocStatus.defaultCount} default`
                      : "33 format didukung"}
                  </Badge>
                </div>
                <div className={styles.assocActions}>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={assocBusy}
                    testId="settings-register-assoc-btn"
                    onClick={() => void handleRegisterAssociations()}
                  >
                    Daftarkan Asosiasi (33 Format)
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={assocBusy}
                    testId="settings-set-default-apps-btn"
                    onClick={() => void handleOpenDefaultApps()}
                  >
                    Atur sebagai Default di Windows
                  </Button>
                </div>
              </div>
            </>
          ) : tab === "shortcuts" ? (
            <>
              <div className={styles.row} style={{ borderBottom: "none", paddingBottom: 4 }}>
                <div className={styles.heading} style={{ margin: 0 }}>
                  {t.settings.shortcuts}
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  testId="shortcuts-reset-btn"
                  onClick={resetShortcuts}
                >
                  {t.settings.resetDefaults}
                </Button>
              </div>

              {SHORTCUT_DEFINITIONS.map((def) => {
                const isRec = recordingId === def.id;
                const combo = shortcuts[def.id];
                return (
                  <div key={def.id} className={styles.row}>
                    <span>{lang === "id" ? def.labelId : def.labelEn}</span>
                    <div
                      role="button"
                      tabIndex={0}
                      data-testid={`shortcut-key-${def.id}`}
                      className={cx(styles.shortcutPill, isRec && styles.shortcutPillRecording)}
                      onClick={() => setRecordingId(def.id)}
                      onKeyDown={onActivateKey(() => setRecordingId(def.id))}
                    >
                      {isRec ? "Tekan tombol..." : combo}
                    </div>
                  </div>
                );
              })}
            </>
          ) : (
            <>
              <div className={styles.heading}>{t.settings.about}</div>
              <div className={styles.aboutCard}>
                <MediaPeakWordmark height={40} />
                <div data-testid="settings-about-version">
                  <strong>MediaPeak v0.2.2</strong> · Windows x64 Desktop (Tauri 2 + Rust + React)
                </div>
                <div className={styles.hint}>
                  Penampil foto, pemutar video mode lanjutan &amp; editor non-destruktif yang cepat,
                  ringan, dengan cache thumbnail SQLite + Rayon dan dukungan sidecar
                  `.mediapeak.json`.
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

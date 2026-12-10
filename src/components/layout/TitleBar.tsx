import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import {
  closeWindow,
  isWindowMaximized,
  minimizeWindow,
  subscribeWindowResize,
  toggleMaximizeWindow,
} from "../../lib/ipc/window";
import { VistraAppIcon } from "../icons/VistraLogo";
import { cx } from "../ui/utils/keyboard";
import styles from "./TitleBar.module.css";

interface TitleBarProps {
  title?: string;
  immersiveVideo?: boolean;
}

function handleActivateKey(e: KeyboardEvent<HTMLDivElement>, action: () => void): void {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    action();
  }
}

export function TitleBar({ title = "Vistra", immersiveVideo = false }: TitleBarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    void isWindowMaximized().then((state) => {
      if (active) setMaximized(state);
    });

    void subscribeWindowResize((state) => {
      if (active) setMaximized(state);
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const handleMinimize = useCallback(() => {
    void minimizeWindow();
  }, []);

  const handleToggleMaximize = useCallback(() => {
    // Toggle local state for responsive feedback + browser verification, then sync with Tauri if present
    setMaximized((prev) => !prev);
    void toggleMaximizeWindow().then((actual) => {
      // Only overwrite in Tauri runtime; in plain browser actual is false when toggling
      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        setMaximized(actual);
      }
    });
  }, []);

  const handleClose = useCallback(() => {
    void closeWindow();
  }, []);

  return (
    <div
      className={cx(styles.titlebar, immersiveVideo && styles.titlebarVideo)}
      data-testid="titlebar"
      data-video-mode={immersiveVideo ? "true" : "false"}
    >
      <div
        className={styles.dragRegion}
        data-tauri-drag-region=""
        data-testid="titlebar-drag"
        onDoubleClick={handleToggleMaximize}
      >
        <VistraAppIcon size={18} />
        <span className={styles.titleText}>{title}</span>
      </div>

      <div className={styles.windowControls} role="group" aria-label="Kontrol jendela">
        <div
          role="button"
          tabIndex={0}
          aria-label="Perkecil jendela"
          data-testid="win-minimize"
          className={styles.winControl}
          onClick={handleMinimize}
          onKeyDown={(e) => handleActivateKey(e, handleMinimize)}
        >
          <svg className="pp-icon" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M4 9h10" />
          </svg>
        </div>

        <div
          role="button"
          tabIndex={0}
          aria-label={maximized ? "Pulihkan ukuran jendela" : "Perbesar jendela"}
          data-testid="win-maximize"
          data-maximized={String(maximized)}
          className={styles.winControl}
          onClick={handleToggleMaximize}
          onKeyDown={(e) => handleActivateKey(e, handleToggleMaximize)}
        >
          {maximized ? (
            <svg className="pp-icon" viewBox="0 0 18 18" aria-hidden="true">
              <rect x="4" y="6" width="8" height="8" rx="1.2" />
              <path d="M6.5 6V4.5A1.2 1.2 0 017.7 3.3h5.8A1.2 1.2 0 0114.7 4.5v5.8a1.2 1.2 0 01-1.2 1.2H12" />
            </svg>
          ) : (
            <svg className="pp-icon" viewBox="0 0 18 18" aria-hidden="true">
              <rect x="4" y="4" width="10" height="10" rx="1.5" />
            </svg>
          )}
        </div>

        <div
          role="button"
          tabIndex={0}
          aria-label="Tutup jendela"
          data-testid="win-close"
          className={`${styles.winControl} ${styles.winControlClose}`}
          onClick={handleClose}
          onKeyDown={(e) => handleActivateKey(e, handleClose)}
        >
          <svg className="pp-icon" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M4 4l10 10M14 4L4 14" />
          </svg>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Button, Dialog, TextField } from "../../../components/ui";
import { formatTimecode } from "../videoHelpers";
import styles from "./VlcOverlays.module.css";

interface GoToTimeDialogProps {
  open: boolean;
  duration: number;
  currentTime: number;
  onOpenChange: (open: boolean) => void;
  onJumpToSec: (sec: number) => void;
}

function parseTimeInputToSeconds(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^\d+(\.\d+)?$/.test(clean)) {
    const val = Number(clean);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  const parts = clean.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
  }
  if (parts.length === 3) {
    return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  }
  return null;
}

export function GoToTimeDialog({
  open,
  duration,
  currentTime,
  onOpenChange,
  onJumpToSec,
}: GoToTimeDialogProps) {
  const [draft, setDraft] = useState("");
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(formatTimecode(currentTime));
    setErrMsg(null);
    const raf = window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="video-goto-input"]');
      if (el) {
        el.focus();
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(el);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, currentTime]);

  const submit = () => {
    const parsed = parseTimeInputToSeconds(draft);
    if (parsed === null) {
      setErrMsg("Gunakan format MM:SS, JJ:MM:SS, atau detik.");
      return;
    }
    const clamped = duration > 0 ? Math.min(duration, Math.max(0, parsed)) : Math.max(0, parsed);
    onJumpToSec(clamped);
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Lompat ke Waktu"
      testId="video-goto-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button variant="primary" testId="video-goto-submit" onClick={submit}>
            Lompat
          </Button>
        </>
      }
    >
      <div className={styles.rowBetween}>
        <span className={styles.labelText}>Target waktu</span>
        <span className={styles.valueText}>Durasi: {formatTimecode(duration)}</span>
      </div>
      <TextField
        ariaLabel="Target waktu video"
        value={draft}
        onValueChange={(v) => {
          setDraft(v);
          setErrMsg(null);
        }}
        placeholder="00:30 atau 1:15:00"
        inputTestId="video-goto-input"
        {...(errMsg ? { error: errMsg } : {})}
        onSubmit={() => submit()}
      />
    </Dialog>
  );
}

import type { VlcGestureTrigger } from "./vlcTypes";

export type GestureDirection = "U" | "D" | "L" | "R";

export type RecognizedGestureAction =
  | "jumpBack"
  | "jumpForward"
  | "volumeUp"
  | "volumeDown"
  | "togglePlay"
  | "toggleMute"
  | "exitOrNext";

export const VLC_GESTURE_THRESHOLD_PX = 30;

export function matchesGestureButton(button: number, trigger: VlcGestureTrigger): boolean {
  if (trigger === "off") return false;
  if (trigger === "right-drag") return button === 2;
  return button === 1;
}

export class VlcMouseGestureTracker {
  private lastX = 0;
  private lastY = 0;
  private startX = 0;
  private startY = 0;
  private totalDist = 0;
  private sequence: GestureDirection[] = [];
  private tracking = false;

  start(x: number, y: number): void {
    this.startX = x;
    this.startY = y;
    this.lastX = x;
    this.lastY = y;
    this.totalDist = 0;
    this.sequence = [];
    this.tracking = true;
  }

  move(x: number, y: number): void {
    if (!this.tracking) return;
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    const stepDist = Math.hypot(dx, dy);
    if (stepDist < 16) return;

    this.totalDist = Math.max(this.totalDist, Math.hypot(x - this.startX, y - this.startY));
    let dir: GestureDirection;
    if (Math.abs(dx) >= Math.abs(dy)) {
      dir = dx >= 0 ? "R" : "L";
    } else {
      dir = dy >= 0 ? "D" : "U";
    }
    if (this.sequence[this.sequence.length - 1] !== dir && this.sequence.length < 4) {
      this.sequence.push(dir);
    }
    this.lastX = x;
    this.lastY = y;
  }

  finish(): { consumed: boolean; action: RecognizedGestureAction | null; pattern: string } {
    const active = this.tracking;
    this.tracking = false;
    const pattern = this.sequence.join("");
    if (!active || this.totalDist < VLC_GESTURE_THRESHOLD_PX || this.sequence.length === 0) {
      this.sequence = [];
      return { consumed: false, action: null, pattern: "" };
    }
    this.sequence = [];

    let action: RecognizedGestureAction | null = null;
    if (pattern === "L") action = "jumpBack";
    else if (pattern === "R") action = "jumpForward";
    else if (pattern === "U") action = "volumeUp";
    else if (pattern === "D") action = "volumeDown";
    else if (pattern === "LR" || pattern === "RL") action = "togglePlay";
    else if (pattern === "UD" || pattern === "DU") action = "toggleMute";
    else if (pattern === "DR") action = "exitOrNext";

    return { consumed: true, action, pattern };
  }

  cancel(): void {
    this.tracking = false;
    this.sequence = [];
  }
}

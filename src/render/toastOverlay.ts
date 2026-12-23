import { LINE_HEIGHT } from '../assets/bitmapFont';
import { VIEW_W } from './canvasHost';
import { C, type PaletteColor } from './palette';
import type { Ui } from './ui';

export type ToastTone = 'unlock' | 'audit' | 'good' | 'bad';

export interface ToastItem {
  title: string;
  text?: string;
  tone: ToastTone;
  icon?: string;
}

const TONE_COLOR: Record<ToastTone, PaletteColor> = {
  unlock: C.goldHi,
  audit: C.redHi,
  good: C.mintHi,
  bad: C.redHi,
};

const TOP_Y = 4;
const RIGHT_MARGIN = 4;
const MAX_WIDTH = 200;
const PAD = 6;
const ICON_GAP = 4;
const MAX_LINES = 2;

const SLIDE_IN_MS = 200;
const HOLD_MS = 2200;
const SLIDE_OUT_MS = 200;
const TOTAL_MS = SLIDE_IN_MS + HOLD_MS + SLIDE_OUT_MS;

const easeOutCubic = (p: number): number => 1 - (1 - p) ** 3;
const easeInCubic = (p: number): number => p ** 3;

/** Queued top-right toast notifications. Declares no UI regions so it never blocks clicks. */
export class ToastOverlay {
  private readonly queue: ToastItem[] = [];
  private current: ToastItem | null = null;
  private elapsed = 0;
  /** Set while a hand is being scored, so an unlock never gives the result away. */
  held = false;

  push(toast: ToastItem): void {
    if (!this.current) {
      this.current = toast;
      this.elapsed = 0;
    } else {
      this.queue.push(toast);
    }
  }

  update(dt: number): void {
    if (!this.current || this.waiting || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsed += dt;
    if (this.elapsed >= TOTAL_MS) {
      this.current = this.queue.shift() ?? null;
      this.elapsed = 0;
    }
  }

  draw(ui: Ui): void {
    const toast = this.current;
    if (!toast || this.waiting) return;

    const iconImg = toast.icon && ui.assets.images.has(toast.icon) ? ui.assets.sprite(toast.icon) : null;
    const iconW = iconImg ? iconImg.width : 0;
    const iconH = iconImg ? iconImg.height : 0;
    const textOffset = PAD + (iconW > 0 ? iconW + ICON_GAP : 0);
    const maxTextW = Math.max(12, MAX_WIDTH - textOffset - PAD);

    const title = this.fitLine(ui, toast.title, maxTextW);
    const lines = toast.text
      ? ui.font
          .wrap(toast.text, maxTextW)
          .slice(0, MAX_LINES)
          .map((line) => this.fitLine(ui, line, maxTextW))
      : [];

    const contentW = Math.max(ui.font.measure(title), ...lines.map((l) => ui.font.measure(l)));
    const panelW = Math.min(MAX_WIDTH, textOffset + contentW + PAD + 1);
    const textH = 7 + (lines.length > 0 ? 3 + lines.length * LINE_HEIGHT - 2 : 0);
    const panelH = PAD * 2 + Math.max(textH, iconH);

    const restX = VIEW_W - RIGHT_MARGIN - panelW;
    const offX = VIEW_W + 2;
    let x: number;
    if (this.elapsed < SLIDE_IN_MS) {
      x = Math.round(offX + (restX - offX) * easeOutCubic(this.elapsed / SLIDE_IN_MS));
    } else if (this.elapsed < SLIDE_IN_MS + HOLD_MS) {
      x = Math.round(restX);
    } else {
      const p = Math.min(1, (this.elapsed - SLIDE_IN_MS - HOLD_MS) / SLIDE_OUT_MS);
      x = Math.round(restX + (offX - restX) * easeInCubic(p));
    }

    ui.panel('panel_highlight_9s', x, TOP_Y, panelW, panelH);

    if (iconImg) {
      const iconY = TOP_Y + Math.floor((panelH - iconH) / 2);
      ui.g.drawImage(iconImg, x + PAD, iconY);
    }

    const textY = TOP_Y + Math.floor((panelH - textH) / 2);
    ui.text(title, x + textOffset, textY, { color: TONE_COLOR[toast.tone] });
    for (let i = 0; i < lines.length; i++) {
      ui.text(lines[i]!, x + textOffset, textY + 10 + i * LINE_HEIGHT, { color: C.bone500 });
    }
  }

  /** Only a toast that has not started to slide in waits. One already on its way is let through. */
  private get waiting(): boolean {
    return this.held && this.elapsed === 0;
  }

  get active(): boolean {
    return this.current !== null || this.queue.length > 0;
  }

  clear(): void {
    this.current = null;
    this.queue.length = 0;
    this.elapsed = 0;
  }

  /** Trims a line that still exceeds maxWidth so text never escapes the panel. */
  private fitLine(ui: Ui, text: string, maxWidth: number): string {
    if (ui.font.measure(text) <= maxWidth) return text;
    let end = text.length;
    while (end > 1 && ui.font.measure(text.slice(0, end)) > maxWidth) {
      end--;
    }
    return text.slice(0, end);
  }
}

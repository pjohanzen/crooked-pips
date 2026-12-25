import { VIEW_H, VIEW_W } from './canvasHost';
import type { Rect } from './tooltipRenderer';

export interface PasteBoxViewport {
  /** Canvas backing store size in device pixels. */
  canvasWidth: number;
  canvasHeight: number;
  /** Canvas position in the page / frame viewport, in CSS pixels. */
  left: number;
  top: number;
  /** Canvas displayed size in CSS pixels. */
  cssWidth: number;
  cssHeight: number;
  integerScale: boolean;
}

/**
 * Maps a 320x180 rect drawn on the canvas to CSS pixels over the same spot, mirroring CanvasHost's
 * whole-pixel fit and centring.
 */
export function pasteBoxCssRect(logical: Rect, view: PasteBoxViewport): Rect {
  const { canvasWidth, canvasHeight, left, top, cssWidth, cssHeight, integerScale } = view;
  if (canvasWidth <= 0 || canvasHeight <= 0 || cssWidth <= 0 || cssHeight <= 0) {
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  const fit = Math.min(canvasWidth / VIEW_W, canvasHeight / VIEW_H);
  const scale = integerScale && fit >= 1 ? Math.floor(fit) : fit;
  const w = Math.round(VIEW_W * scale);
  const h = Math.round(VIEW_H * scale);
  const originX = (canvasWidth - w) >> 1;
  const originY = (canvasHeight - h) >> 1;
  const sx = cssWidth / canvasWidth;
  const sy = cssHeight / canvasHeight;
  return {
    x: left + (originX + (logical.x / VIEW_W) * w) * sx,
    y: top + (originY + (logical.y / VIEW_H) * h) * sy,
    w: (logical.w / VIEW_W) * w * sx,
    h: (logical.h / VIEW_H) * h * sy,
  };
}

export interface PasteBoxCallbacks {
  /** Non-empty text pasted or entered into the box. */
  onText: (text: string) => void;
  /** Escape or B while the box has focus. */
  onCancel?: () => void;
}

/**
 * Invisible textarea laid exactly over the canvas-drawn paste box, so a phone can long-press it
 * for the system paste menu. All visible pixels stay on the canvas.
 */
export class PasteBox {
  private area: HTMLTextAreaElement | null = null;
  private abort: AbortController | null = null;
  private frame = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly logical: Rect,
    private readonly integerScale: () => boolean,
    private readonly needed: () => boolean,
    private readonly callbacks: PasteBoxCallbacks,
  ) {}

  show(): void {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    if (!this.needed()) {
      this.hide();
      return;
    }
    if (this.area) return;
    const abort = new AbortController();
    this.abort = abort;
    const { signal } = abort;
    const area = document.createElement('textarea');
    area.id = 'paste-box';
    area.setAttribute('aria-label', 'Paste save code');
    area.setAttribute('autocapitalize', 'off');
    area.setAttribute('autocomplete', 'off');
    area.setAttribute('autocorrect', 'off');
    area.setAttribute('spellcheck', 'false');
    area.rows = 1;

    const swallow = (event: Event): void => {
      event.stopPropagation();
    };
    for (const type of [
      'pointerdown',
      'pointerup',
      'pointermove',
      'pointercancel',
      'touchstart',
      'touchend',
      'click',
    ] as const) {
      area.addEventListener(type, swallow, { signal });
    }
    area.addEventListener(
      'paste',
      (event) => {
        event.stopPropagation();
        const text = event.clipboardData?.getData('text') ?? '';
        if (text.trim().length === 0) return;
        event.preventDefault();
        this.take(area, text);
      },
      { signal },
    );
    area.addEventListener(
      'input',
      () => {
        this.take(area, area.value);
      },
      { signal },
    );
    area.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' || event.key === 'b' || event.key === 'B') {
          event.preventDefault();
          event.stopPropagation();
          this.callbacks.onCancel?.();
          return;
        }
        event.stopPropagation();
      },
      { signal },
    );

    document.body.append(area);
    this.area = area;
    window.addEventListener('resize', this.reposition, { signal });
    window.addEventListener('orientationchange', this.reposition, { signal });
    window.visualViewport?.addEventListener('resize', this.reposition, { signal });
    this.reposition();
    this.frame = requestAnimationFrame(this.watch);
  }

  hide(): void {
    if (!this.area && !this.abort && this.frame === 0) return;
    if (this.frame !== 0) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    this.abort?.abort();
    this.abort = null;
    this.area?.remove();
    this.area = null;
  }

  private take(area: HTMLTextAreaElement, raw: string): void {
    if (raw.trim().length === 0) {
      area.value = '';
      return;
    }
    area.value = '';
    this.callbacks.onText(raw);
  }

  private readonly reposition = (): void => {
    const area = this.area;
    if (!area) return;
    const bounds = this.canvas.getBoundingClientRect();
    const rect = pasteBoxCssRect(this.logical, {
      canvasWidth: this.canvas.width,
      canvasHeight: this.canvas.height,
      left: bounds.left,
      top: bounds.top,
      cssWidth: bounds.width,
      cssHeight: bounds.height,
      integerScale: this.integerScale(),
    });
    area.style.left = `${rect.x}px`;
    area.style.top = `${rect.y}px`;
    area.style.width = `${rect.w}px`;
    area.style.height = `${rect.h}px`;
  };

  /** A scene change can drop the overlay without calling its `back`; watch the page while shown. */
  private readonly watch = (): void => {
    this.frame = 0;
    if (!this.area) return;
    if (!this.needed()) {
      this.hide();
      return;
    }
    this.frame = requestAnimationFrame(this.watch);
  };
}

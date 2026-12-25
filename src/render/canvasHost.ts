import { CrtOverlay } from './crtOverlay';
import { C } from './palette';
import { isPortrait, placeBar } from './rotateBar';

export const VIEW_W = 320;
export const VIEW_H = 180;

/** A narrow window on a computer has nothing to turn. */
const canRotate = (): boolean => window.matchMedia('(any-pointer: coarse)').matches;

/** Owns the 320x180 buffer and presents it, scaled by whole device pixels, to the window. */
export class CanvasHost {
  readonly buffer: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  integerScale = true;
  crt = false;
  /** The player has not dismissed the hint to turn the phone. */
  rotateHint = false;

  private readonly screen: CanvasRenderingContext2D;
  private readonly overlay = new CrtOverlay();
  /** Placement of the buffer on the window canvas, in device pixels. */
  private rect = { x: 0, y: 0, w: VIEW_W, h: VIEW_H };

  private bar: HTMLCanvasElement | null = null;
  /** Where the hint goes on this window, in device pixels. Null on a wide window, or without room. */
  private barAt: ReturnType<typeof placeBar> = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.buffer = document.createElement('canvas');
    this.buffer.width = VIEW_W;
    this.buffer.height = VIEW_H;
    this.g = this.buffer.getContext('2d', { alpha: false })!;
    this.g.imageSmoothingEnabled = false;
    this.screen = canvas.getContext('2d', { alpha: false })!;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(window.innerWidth * ratio));
    const height = Math.max(1, Math.round(window.innerHeight * ratio));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.canvas.style.width = `${window.innerWidth}px`;
      this.canvas.style.height = `${window.innerHeight}px`;
    }
    const fit = Math.min(width / VIEW_W, height / VIEW_H);
    // Below 1x there is no whole scale left, so shrink to fit instead of cropping.
    const scale = this.integerScale && fit >= 1 ? Math.floor(fit) : fit;
    const w = Math.round(VIEW_W * scale);
    const h = Math.round(VIEW_H * scale);
    this.rect = { x: (width - w) >> 1, y: (height - h) >> 1, w, h };
    this.barAt =
      this.bar && canRotate() && isPortrait(window.innerWidth, window.innerHeight)
        ? placeBar(width, height, this.rect, this.bar.width, this.bar.height)
        : null;
  }

  /** The picture of the hint to turn the phone, once the font has loaded. */
  setBar(bar: HTMLCanvasElement): void {
    this.bar = bar;
    this.resize();
  }

  /** Whether the hint is showing at these window coordinates. */
  onBar(clientX: number, clientY: number): boolean {
    if (!this.rotateHint || !this.barAt) return false;
    const { px, py } = this.toDevice(clientX, clientY);
    const { x, y, w, h } = this.barAt;
    return px >= x && px < x + w && py >= y && py < y + h;
  }

  private toDevice(clientX: number, clientY: number): { px: number; py: number } {
    const bounds = this.canvas.getBoundingClientRect();
    return {
      px: ((clientX - bounds.left) / bounds.width) * this.canvas.width,
      py: ((clientY - bounds.top) / bounds.height) * this.canvas.height,
    };
  }

  /** Window CSS coordinates to logical 320x180 coordinates. May fall outside the view. */
  toLogical(clientX: number, clientY: number): { x: number; y: number } {
    const { px, py } = this.toDevice(clientX, clientY);
    return {
      x: ((px - this.rect.x) / this.rect.w) * VIEW_W,
      y: ((py - this.rect.y) / this.rect.h) * VIEW_H,
    };
  }

  present(): void {
    const { x, y, w, h } = this.rect;
    const s = this.screen;
    s.imageSmoothingEnabled = false;
    s.fillStyle = C.ink;
    s.fillRect(0, 0, this.canvas.width, this.canvas.height);
    s.drawImage(this.buffer, 0, 0, VIEW_W, VIEW_H, x, y, w, h);
    if (this.crt) this.overlay.draw(s, x, y, w, h);
    if (this.rotateHint && this.bar && this.barAt) {
      s.drawImage(this.bar, this.barAt.x, this.barAt.y, this.barAt.w, this.barAt.h);
    }
  }
}

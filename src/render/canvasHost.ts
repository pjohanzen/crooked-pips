import { CrtOverlay } from './crtOverlay';
import { C } from './palette';

export const VIEW_W = 320;
export const VIEW_H = 180;

/** Owns the 320x180 buffer and presents it, scaled by whole device pixels, to the window. */
export class CanvasHost {
  readonly buffer: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  integerScale = true;
  crt = false;

  private readonly screen: CanvasRenderingContext2D;
  private readonly overlay = new CrtOverlay();
  /** Placement of the buffer on the window canvas, in device pixels. */
  private rect = { x: 0, y: 0, w: VIEW_W, h: VIEW_H };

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
  }

  /** Window CSS coordinates to logical 320x180 coordinates. May fall outside the view. */
  toLogical(clientX: number, clientY: number): { x: number; y: number } {
    const bounds = this.canvas.getBoundingClientRect();
    const px = ((clientX - bounds.left) / bounds.width) * this.canvas.width;
    const py = ((clientY - bounds.top) / bounds.height) * this.canvas.height;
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
  }
}

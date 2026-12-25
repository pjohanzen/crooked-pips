import { C } from './palette';

const ROWS = 180;
const COLUMNS = 320;

/** Scanlines at output resolution plus a stepped, pixel-aligned vignette. Rebuilt on resize. */
export class CrtOverlay {
  private canvas: HTMLCanvasElement | null = null;

  draw(target: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    if (!this.canvas || this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas = this.build(w, h);
    }
    target.drawImage(this.canvas, x, y);
  }

  private build(w: number, h: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    const row = h / ROWS;
    g.fillStyle = C.ink;

    const line = Math.max(1, Math.round(row / 4));
    if (row >= 2) {
      g.globalAlpha = 0.3;
      for (let i = 1; i <= ROWS; i++) g.fillRect(0, Math.round(i * row) - line, w, line);
    }

    const cell = 4;
    for (let cy = 0; cy < ROWS; cy += cell) {
      for (let cx = 0; cx < COLUMNS; cx += cell) {
        const dx = (cx + cell / 2) / (COLUMNS / 2) - 1;
        const dy = (cy + cell / 2) / (ROWS / 2) - 1;
        const edge = Math.max(0, dx * dx * 0.6 + dy * dy * 0.6 - 0.62);
        const level = Math.min(3, Math.ceil(edge * 6));
        if (level === 0) continue;
        g.globalAlpha = level * 0.09;
        const left = Math.round((cx / COLUMNS) * w);
        const top = Math.round((cy / ROWS) * h);
        const right = Math.round(((cx + cell) / COLUMNS) * w);
        const bottom = Math.round(((cy + cell) / ROWS) * h);
        g.fillRect(left, top, right - left, bottom - top);
      }
    }
    return canvas;
  }
}

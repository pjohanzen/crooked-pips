import type { Rect } from '../render/tooltipRenderer';
import type { Ui } from '../render/ui';
import { C } from '../render/palette';

const patterns = new Map<string, HTMLCanvasElement>();

/** Checkerboard of ink over one widget, the same way `ui.dim` darkens the whole screen. */
export function shade(ui: Ui, { x, y, w, h }: Rect): void {
  const key = `${w}x${h}`;
  let pattern = patterns.get(key);
  if (!pattern) {
    pattern = document.createElement('canvas');
    pattern.width = w;
    pattern.height = h;
    const g = pattern.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.fillStyle = C.ink;
    for (let py = 0; py < h; py++) {
      for (let px = py % 2; px < w; px += 2) g.fillRect(px, py, 1, 1);
    }
    patterns.set(key, pattern);
  }
  ui.g.drawImage(pattern, x, y);
}

import { type Ctx } from './spriteAnim';

export const SLICE_MARGIN = 6;

/** Stretches a panel's edges and centre while its corners stay pixel-exact. */
export function drawNineSlice(
  g: Ctx,
  image: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  margin = SLICE_MARGIN,
): void {
  const sw = image.width;
  const sh = image.height;
  const mx = Math.min(margin, w >> 1);
  const my = Math.min(margin, h >> 1);
  const columns: [number, number, number, number][] = [
    [0, mx, x, mx],
    [mx, sw - mx * 2, x + mx, w - mx * 2],
    [sw - mx, mx, x + w - mx, mx],
  ];
  const rows: [number, number, number, number][] = [
    [0, my, y, my],
    [my, sh - my * 2, y + my, h - my * 2],
    [sh - my, my, y + h - my, my],
  ];
  for (const [sy, sHeight, dy, dHeight] of rows) {
    if (sHeight <= 0 || dHeight <= 0) continue;
    for (const [sx, sWidth, dx, dWidth] of columns) {
      if (sWidth <= 0 || dWidth <= 0) continue;
      g.drawImage(image, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight);
    }
  }
}

/** 64x10 framed bar. The fill is cropped, never scaled, so its pixels stay square. */
export function drawBar(
  g: Ctx,
  frame: HTMLImageElement,
  fill: HTMLImageElement,
  x: number,
  y: number,
  ratio: number,
): void {
  g.drawImage(frame, x, y);
  const width = Math.round(fill.width * Math.max(0, Math.min(1, ratio)));
  if (width > 0) g.drawImage(fill, 0, 0, width, fill.height, x + 3, y + 3, width, fill.height);
}

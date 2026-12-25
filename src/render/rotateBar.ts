import type { Assets } from '../assets/assetLoader';
import type { BitmapFont } from '../assets/bitmapFont';
import { C } from './palette';
import type { Rect } from './tooltipRenderer';

export const ROTATE_TEXT = 'ROTATE FOR FULL SCREEN';
/** Narrower than this, a turned phone would show a much larger game. */
const PORTRAIT = 0.8;
const H = 15;
/** Free pixels around the bar, at its own scale. */
const GAP = 4;

export const isPortrait = (width: number, height: number): boolean => width / height < PORTRAIT;

/**
 * Where a bar of w × h pixels goes on a window canvas, in device pixels: in the black below the game, or above
 * it. A little larger than the game's own pixels, because a finger has to hit it. Null when it fits nowhere.
 */
export function placeBar(width: number, height: number, game: Rect, w: number, h: number): (Rect & { scale: number }) | null {
  const below = height - (game.y + game.h);
  const room = Math.max(below, game.y);
  const wanted = Math.floor(game.w / 320) + 1;
  const scale = Math.min(wanted, Math.floor(width / (w + GAP * 2)), Math.floor(room / (h + GAP * 2)));
  if (scale < 1) return null;
  const y = below >= game.y ? game.y + game.h + GAP * scale : game.y - (GAP + h) * scale;
  return { x: (width - w * scale) >> 1, y, w: w * scale, h: h * scale, scale };
}

/** The bar itself, drawn once. The host scales it by whole pixels. */
export function drawBar(assets: Assets, font: BitmapFont): HTMLCanvasElement {
  const text = font.measure(ROTATE_TEXT);
  const image = document.createElement('canvas');
  image.width = text + 26;
  image.height = H;
  const g = image.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.fillStyle = C.gold;
  g.fillRect(0, 0, image.width, H);
  g.fillStyle = C.night;
  g.fillRect(1, 1, image.width - 2, H - 2);
  font.draw(g, ROTATE_TEXT, 6, 4, { color: C.goldHi });
  g.drawImage(assets.sprite('icon_cross'), text + 11, 2);
  return image;
}

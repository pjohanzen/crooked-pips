import type { Assets } from '../assets/assetLoader';
import { type BitmapFont, LINE_HEIGHT } from '../assets/bitmapFont';
import { drawNineSlice } from '../assets/nineSlice';
import type { Ctx } from '../assets/spriteAnim';
import { VIEW_H, VIEW_W } from './canvasHost';
import { C } from './palette';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Tooltip {
  anchor: Rect;
  title: string;
  body: string;
  titleColor?: string;
  /** Short right-aligned tag on the title row, such as a price. */
  tag?: string;
}

const MAX_TEXT_WIDTH = 138;
const PAD = 6;
const EDGE = 2;

/** Places a box above its anchor, or below when there is no room, always fully on screen. */
export function placeTooltip(anchor: Rect, w: number, h: number): { x: number; y: number } {
  const x = anchor.x + anchor.w / 2 - w / 2;
  const above = anchor.y - h - 2;
  const below = anchor.y + anchor.h + 2;
  const y = above >= EDGE ? above : below;
  return {
    x: Math.round(Math.max(EDGE, Math.min(VIEW_W - EDGE - w, x))),
    y: Math.round(Math.max(EDGE, Math.min(VIEW_H - EDGE - h, y))),
  };
}

export function drawTooltip(g: Ctx, assets: Assets, font: BitmapFont, tip: Tooltip): void {
  const lines = tip.body ? font.wrap(tip.body, MAX_TEXT_WIDTH) : [];
  const titleWidth = font.measure(tip.title) + (tip.tag ? font.measure(tip.tag) + 8 : 0);
  const width = Math.max(titleWidth, ...lines.map((l) => font.measure(l))) + PAD * 2 + 1;
  const height = PAD * 2 + 7 + (lines.length ? 3 + lines.length * LINE_HEIGHT - 2 : 0);
  const { x, y } = placeTooltip(tip.anchor, width, height);

  drawNineSlice(g, assets.sprite('panel_tooltip_9s'), x, y, width, height);
  font.draw(g, tip.title, x + PAD, y + PAD, { color: tip.titleColor ?? C.goldHi });
  if (tip.tag) font.draw(g, tip.tag, x + width - PAD, y + PAD, { color: C.goldHi, align: 'right' });
  lines.forEach((line, i) => {
    font.draw(g, line, x + PAD, y + PAD + 10 + i * LINE_HEIGHT, { color: C.bone500 });
  });
}

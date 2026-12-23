import { MATERIALS } from '../engine/catalog';
import { slotMaterial } from '../engine/dice';
import { faceOdds } from '../engine/diceForge';
import { hasRelic } from '../engine/relics';
import { C, type PaletteColor } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Die, FaceSlot, RelicInstance } from '../types';
import type { Game } from './game';
import { drawDieSide } from './pieces';

/** Unfolded cube layout: 0-3 across the middle, 4 above slot 1, 5 below slot 1. */
export const NET_CELLS: readonly { slot: FaceSlot; col: number; row: number }[] = [
  { slot: 4, col: 1, row: 0 },
  { slot: 0, col: 0, row: 1 },
  { slot: 1, col: 1, row: 1 },
  { slot: 2, col: 2, row: 1 },
  { slot: 3, col: 3, row: 1 },
  { slot: 5, col: 1, row: 2 },
];

export const NET_CELL_W = 28;
export const NET_CELL_H = 34;

const EVEN_SIXTH = 1 / 6;
const EPS = 1e-6;

export function oddsColor(odd: number): PaletteColor {
  if (odd > EVEN_SIXTH + EPS) return C.goldHi;
  if (odd < EVEN_SIXTH - EPS) return C.slate500;
  return C.slate100;
}

export function formatOdds(odd: number): string {
  return `${Math.round(odd * 100)}%`;
}

export interface OddsSummaryRow {
  label: string;
  pct: number;
  odd: number;
}

/** Groups live face odds by resulting face label, sorted highest chance first. */
export function summarizeOdds(die: Die, relics: readonly RelicInstance[]): OddsSummaryRow[] {
  const odds = faceOdds(die, relics);
  const totals = new Map<string, number>();
  for (let i = 0; i < 6; i++) {
    const slot = i as FaceSlot;
    const face = die.faces[slot];
    const mat = slotMaterial(die, slot);
    const label = face.value === 'special' ? MATERIALS[mat].specialName.toUpperCase() : `${face.value}`;
    totals.set(label, (totals.get(label) ?? 0) + odds[i]!);
  }
  return [...totals.entries()]
    .map(([label, odd]) => ({ label, pct: Math.round(odd * 100), odd }))
    .sort((a, b) => b.odd - a.odd || a.label.localeCompare(b.label));
}

export interface DieNetOptions {
  selected?: FaceSlot | null;
  secondary?: FaceSlot | null;
  preview?: { die: Die; slot: FaceSlot; odds: number[] } | null;
  flash?: { slot: FaceSlot; until: number } | null;
  idPrefix?: string;
}

/**
 * Draws a die's six sides as an unfolded cube with live probabilities below each face.
 * Returns the slot clicked this frame, or null.
 */
export function drawDieNet(
  game: Game,
  ui: Ui,
  die: Die,
  relics: readonly RelicInstance[],
  x: number,
  y: number,
  options: DieNetOptions = {},
): FaceSlot | null {
  const { selected = null, secondary = null, preview = null, flash = null, idPrefix = 'net' } = options;
  const odds = preview ? preview.odds : faceOdds(die, relics);
  const showPreviewFace = preview !== null && Math.floor(ui.time / 500) % 2 === 1;
  const friendlySkull = hasRelic(relics, 'skull_token') && !die.hexedFrom;
  let clicked: FaceSlot | null = null;

  for (const cell of NET_CELLS) {
    const cx = x + cell.col * NET_CELL_W;
    const cy = y + cell.row * NET_CELL_H;
    const rect = { x: cx, y: cy, w: 24, h: 32 };
    const r = ui.region(`${idPrefix}-${cell.slot}`, rect);

    const isTarget = preview !== null && preview.slot === cell.slot;
    const drawnDie = isTarget && showPreviewFace ? preview.die : die;
    const isFlashing = flash !== null && flash.slot === cell.slot && ui.time < flash.until;
    const isSelected = selected === cell.slot;
    const isSecondary = secondary === cell.slot;

    if (isFlashing) {
      ui.g.fillStyle = C.mintHi;
      ui.g.fillRect(cx - 1, cy - 1, 26, 26);
    } else if (isSecondary) {
      ui.g.fillStyle = C.mint;
      ui.g.fillRect(cx - 1, cy - 1, 26, 26);
    }

    drawDieSide(game, drawnDie, cell.slot, cx, cy);

    if (isSelected || r.hot) {
      ui.focusMark(cx + 1, cy + 1, 22, 22);
    }

    const odd = odds[cell.slot] ?? 0;
    ui.text(formatOdds(odd), cx + 12, cy + 25, {
      color: oddsColor(odd),
      align: 'center',
    });

    const face = die.faces[cell.slot];
    const mat = slotMaterial(die, cell.slot);
    const def = MATERIALS[mat];
    const lines: string[] = [];
    if (face.value === 'special') {
      lines.push(
        mat === 'cursed' && friendlySkull
          ? '^ySkull:^0 ^b+50 Pips^0 and ^r×2 Mult^0.'
          : `^y${def.specialName}:^0 ${def.specialText}`,
      );
    } else {
      lines.push(def.text);
    }
    if (face.weight > 1) {
      lines.push('^yWeighted:^0 twice the chance');
    }
    ui.tip(r, {
      anchor: rect,
      title: def.name,
      body: lines.join('\n'),
      tag: face.value === 'special' ? '6 pips' : `${face.value} pip${face.value === 1 ? '' : 's'}`,
    });

    if (r.clicked) clicked = cell.slot;
  }

  return clicked;
}

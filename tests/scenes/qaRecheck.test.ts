import { describe, expect, it } from 'vitest';
import { BitmapFont } from '../../src/assets/bitmapFont';
import { HAND_ORDER, HANDS, MATERIAL_ORDER, MAX_HAND_LEVEL, handBase } from '../../src/engine/catalog';
import { FACE_SLOTS, createDie, hexDie } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import { createRelic } from '../../src/engine/relics';
import { formatMult } from '../../src/engine/scoring';
import { formatCompact } from '../../src/render/numberFormat';
import type { Ui } from '../../src/render/ui';
import { summarizeOdds } from '../../src/scenes/dieNet';
import { BagOverlay } from '../../src/scenes/forgeModal';
import type { Game } from '../../src/scenes/game';
import { LABEL_GAP, handLabel } from '../../src/scenes/handLevelsModal';
import type { Die, HandRank, RelicInstance } from '../../src/types';
import { rolledRun } from '../helpers';

const font: BitmapFont = Object.assign(Object.create(BitmapFont.prototype) as BitmapFont, { meta: { cellWidth: 6 } });
const measure = (s: string): number => font.measure(s);

/** The same arithmetic as GameplayScene.drawHandLine, on its 164 px wide frame at x 89. */
function line(rank: HandRank, level: number, pips: number, mult: number) {
  const left = 94;
  const pipsRight = 248 - measure(formatMult(mult)) - 3 - measure('×') - 3;
  const pipsLeft = pipsRight - measure(formatCompact(pips));
  const label = handLabel(rank, level, pipsLeft - 4 - left, measure);
  const labelRight = left + measure(label.name) + (label.tag ? LABEL_GAP + measure(label.tag) : 0);
  return { ...label, labelRight, pipsLeft };
}

describe('the line above the dice', () => {
  it('never lets the label touch the numbers, at any level and size', () => {
    const clashes: string[] = [];
    for (const rank of HAND_ORDER) {
      for (const level of [1, 2, 5, 9, 10, 15, 20, MAX_HAND_LEVEL]) {
        const base = handBase(rank, level);
        for (let p = 0; p <= 40; p++) {
          for (let m = 0; m <= 40; m++) {
            const { name, labelRight, pipsLeft } = line(rank, level, base.pips * 10 ** p, base.mult * 10 ** m * 1.01);
            if (pipsLeft <= 94 || (name && labelRight > pipsLeft - 4)) clashes.push(`${rank} ${level} e${p} e${m}`);
          }
        }
      }
    }
    expect(clashes).toEqual([]);
  });

  it('shows a name before KEEP for every hand and level', () => {
    for (const rank of HAND_ORDER) {
      for (let level = 1; level <= MAX_HAND_LEVEL; level++) {
        const { pips, mult } = handBase(rank, level);
        expect(line(rank, level, pips, mult).name, `${rank} ${level}`).not.toBe('');
      }
    }
  });

  it.fails('DEFECT: every hand shows its level before KEEP at every level', () => {
    const missing = HAND_ORDER.flatMap((rank) =>
      Array.from({ length: MAX_HAND_LEVEL }, (_, i) => i + 1)
        .filter((level) => {
          const { pips, mult } = handBase(rank, level);
          return line(rank, level, pips, mult).tag !== `LV.${level}`;
        })
        .map((level) => `${rank} ${level}`),
    );
    expect(missing).toEqual([]);
  });

  it.fails('DEFECT: the name of the hand stays during a cascade of ordinary numbers', () => {
    const blank = HAND_ORDER.filter((rank) => line(rank, 1, 1_297, 213.22).name === '');
    expect(blank.map((rank) => HANDS[rank].name)).toEqual([]);
  });
});

/** Draws the bag with one die and returns every text it wrote. */
function bagTexts(die: Die, relics: RelicInstance[]): { text: string; x: number; right: number; y: number }[] {
  const texts: { text: string; x: number; right: number; y: number }[] = [];
  const nothing = (): void => {};
  const still = { hot: false, held: false, clicked: false, inspected: false };
  const ui = {
    input: { takeKey: () => false },
    g: { fillRect: nothing },
    time: 0,
    popup: () => false,
    region: () => still,
    button: () => still,
    sprite: nothing,
    rule: nothing,
    tip: nothing,
    focusMark: nothing,
    text: (text: string, x: number, y: number, o: { align?: string } = {}) => {
      if (!o.align) texts.push({ text, x, right: x + measure(text), y });
    },
  };
  const game = { ui, font, dice: { static: nothing }, editions: { dieEdition: nothing, weightPip: nothing } };
  new BagOverlay(game as unknown as Game, rolledRun([die], { relics })).draw(ui as unknown as Ui);
  return texts;
}

describe('the bag', () => {
  it('shows every odds row inside the frame, clear of the other column and the button', () => {
    const relics = [createRelic(1, 'clover', null), createRelic(2, 'skull_token', null)];
    let seen = 0;
    for (const material of MATERIAL_ORDER) {
      for (const edition of [null, 'brass', 'gilded', 'paradox'] as const) {
        for (let marks = 0; marks < 16; marks++) {
          for (let stamps = 0; stamps <= 6; stamps++) {
            for (const weights of [0, 2]) {
              const die = createDie(1, material, edition);
              MATERIAL_ORDER.slice(0, stamps).forEach((m, i) =>
                applyForge(die, { kind: 'stamp', dieId: 1, slot: FACE_SLOTS[i]!, material: m }),
              );
              for (let w = 0; w < weights; w++) applyForge(die, { kind: 'weight', dieId: 1, slot: FACE_SLOTS[w]! });
              if (marks & 1) die.sealed = true;
              if (marks & 2) die.steelGrowth = 12.45;
              if (marks & 4) die.temp = true;
              if (marks & 8) hexDie(die);
              const owned = marks % 2 ? relics : [];
              const rows = summarizeOdds(die, owned).map((row) => `${row.label}: ${row.pct}%`);
              const details = bagTexts(die, owned).filter((t) => t.x >= 148);
              const shown = details.filter((t) => rows.includes(t.text));
              expect(shown.map((t) => t.text)).toEqual(rows);
              for (const t of details) expect(t.right).toBeLessThanOrEqual(300);
              for (const t of shown) {
                expect(t.y + 7).toBeLessThan(146);
                if (t.x === 148) expect(t.right).toBeLessThan(222);
              }
              const lines = [...new Set(details.map((t) => t.y))].sort((a, b) => a - b);
              for (let i = 1; i < lines.length; i++) expect(lines[i]! - lines[i - 1]!).toBeGreaterThanOrEqual(9);
              seen++;
            }
          }
        }
      }
    }
    expect(seen).toBe(6 * 4 * 16 * 7 * 2);
  });
});

import { HANDS, HAND_ORDER, handBase } from '../engine/catalog';
import { formatMult } from '../engine/scoring';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { HandRank, RunState } from '../types';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

const DESCENDING: readonly HandRank[] = [...HAND_ORDER].reverse();
/** Space between a hand's name and its level on the table. */
export const LABEL_GAP = 5;

/** Formats the bottom hint and next-level delta for a hand row, fitting within maxChars. */
export function handNextLine(rank: HandRank, maxWidth: number, measure: (s: string) => number): string {
  const def = HANDS[rank];
  const delta = `+${def.levelPips} PIPS +${formatMult(def.levelMult)} MULT`;
  const full = `${def.hint.toUpperCase()}. NEXT LEVEL: ${delta}`;
  if (measure(full) <= maxWidth) return full;
  return `${def.hint.toUpperCase()}. NEXT: ${delta}`;
}

/** What the table says left of a hand's numbers. Growing numbers shorten the name, then drop the level, then the name: never the other way. */
export function handLabel(
  rank: HandRank,
  level: number,
  room: number,
  measure: (s: string) => number,
): { name: string; tag: string } {
  const { name, shortNames = [] } = HANDS[rank];
  const names = [name, ...shortNames];
  const tag = `LV.${level}`;
  const tagged = names.find((n) => measure(n) + LABEL_GAP + measure(tag) <= room);
  if (tagged) return { name: tagged, tag };
  // By now the shortest name was in use: a longer one again would look like a flicker.
  const last = names.at(-1)!;
  return { name: measure(last) <= room ? last : '', tag: '' };
}

/** The hand table, strongest first: level, upgraded base and times played. */
export class HandLevelsOverlay implements Overlay {
  readonly focus = 'hands-done';
  private selected: HandRank;

  constructor(
    private readonly game: Game,
    private readonly run: RunState,
    private readonly current: HandRank | null = null,
  ) {
    this.selected = current ?? DESCENDING[0]!;
  }

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    if (ui.input.takeKey('h')) {
      this.back();
      return;
    }
    if (ui.popup('hands', { x: 14, y: 8, w: 292, h: 164 })) {
      this.back();
      return;
    }
    ui.text('HAND RANKS', 160, 12, { color: C.goldHi, align: 'center' });

    ui.text('HAND', 22, 21, { color: C.slate300 });
    ui.text('LVL', 148, 21, { color: C.slate300, align: 'right' });
    ui.text('BASE', 206, 21, { color: C.slate300, align: 'center' });
    ui.text('PLAYED', 298, 21, { color: C.slate300, align: 'right' });
    ui.rule(21, 29, 278, C.slate500);

    let inspected: HandRank | null = null;
    DESCENDING.forEach((rank, i) => {
      const def = HANDS[rank];
      const level = this.run.handLevels[rank];
      const base = handBase(rank, level);
      const played = this.run.stats.handCounts[rank];
      const y = 32 + i * 11;
      const active = rank === this.current;
      const r = ui.region(`hand-${rank}`, { x: 20, y: y - 2, w: 280, h: 11 });
      if (r.hot) inspected = rank;
      if (r.clicked) this.selected = rank;

      if (active) {
        ui.g.fillStyle = C.slate700;
        ui.g.fillRect(20, y - 2, 280, 10);
      } else if (r.hot || rank === this.selected) {
        ui.g.fillStyle = C.slate900;
        ui.g.fillRect(20, y - 2, 280, 10);
      }

      ui.text(def.name, 22, y, { color: active ? C.goldHi : r.hot ? C.bone100 : C.bone500 });
      ui.text(`LV.${level}`, 148, y, {
        color: level > 1 ? C.mintHi : C.slate300,
        align: 'right',
      });
      const pipsText = base.pips > 99999 ? formatCompact(base.pips) : `${base.pips}`;
      ui.text(pipsText, 200, y, { color: C.ice, align: 'right' });
      ui.text('×', 203, y, { color: C.slate300 });
      ui.text(formatMult(base.mult), 211, y, { color: C.redHi });
      ui.text(`×${played}`, 298, y, {
        color: played > 0 ? C.slate100 : C.slate500,
        align: 'right',
      });
    });

    const shown = inspected ?? this.selected;
    const footer = handNextLine(shown, 278, (s) => this.game.font.measure(s));
    ui.text(footer, 160, 142, { color: C.goldHi, align: 'center' });

    if (ui.button('hands-done', 'BACK', 128, 151, 64, 'mint').clicked) this.back();
  }
}

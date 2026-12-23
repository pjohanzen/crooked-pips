import { HANDS, HAND_ORDER, handBase } from '../engine/catalog';
import { formatMult } from '../engine/scoring';
import { VIEW_H, VIEW_W } from '../render/canvasHost';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { HandRank, RunState } from '../types';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

const DESCENDING: readonly HandRank[] = [...HAND_ORDER].reverse();

/** Formats the bottom hint and next-level delta for a hand row, fitting within maxChars. */
export function handNextLine(rank: HandRank, maxWidth: number, measure: (s: string) => number): string {
  const def = HANDS[rank];
  const delta = `+${def.levelPips} PIPS +${formatMult(def.levelMult)} MULT`;
  const full = `${def.hint.toUpperCase()}. NEXT LEVEL: ${delta}`;
  if (measure(full) <= maxWidth) return full;
  return `${def.hint.toUpperCase()}. NEXT: ${delta}`;
}

/** The hand table, strongest first: level, upgraded base and times played. */
export class HandLevelsOverlay implements Overlay {
  private selected: HandRank;

  constructor(
    private readonly game: Game,
    private readonly run: RunState,
    private readonly current: HandRank | null = null,
  ) {
    this.selected = current ?? DESCENDING[0]!;
    game.ui.focusId = 'hands-done';
  }

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    if (ui.input.takeKey('h')) {
      this.back();
      return;
    }
    if (ui.region('hands-dismiss', { x: 0, y: 0, w: VIEW_W, h: VIEW_H }, { nav: false }).clicked) {
      this.back();
      return;
    }
    ui.region('hands-panel', { x: 14, y: 8, w: 292, h: 164 }, { disabled: true, nav: false });
    ui.panel('panel_highlight_9s', 14, 8, 292, 164);
    ui.text('HAND RANKS', 160, 13, { color: C.goldHi, align: 'center' });

    ui.text('HAND', 22, 22, { color: C.slate300 });
    ui.text('LVL', 148, 22, { color: C.slate300, align: 'right' });
    ui.text('BASE', 206, 22, { color: C.slate300, align: 'center' });
    ui.text('PLAYED', 298, 22, { color: C.slate300, align: 'right' });
    ui.rule(21, 30, 278, C.slate500);

    let inspected: HandRank | null = null;
    DESCENDING.forEach((rank, i) => {
      const def = HANDS[rank];
      const level = this.run.handLevels[rank];
      const base = handBase(rank, level);
      const played = this.run.stats.handCounts[rank];
      const y = 33 + i * 11;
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

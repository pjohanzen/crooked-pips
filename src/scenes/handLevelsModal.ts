import { HANDS, HAND_ORDER, handBase } from '../engine/catalog';
import { formatMult } from '../engine/scoring';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { HandRank, RunState } from '../types';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

/** The hand table, strongest first: level, upgraded base and times played. */
export class HandLevelsOverlay implements Overlay {
  constructor(
    private readonly game: Game,
    private readonly run: RunState,
    private readonly current: HandRank | null = null,
  ) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    if (ui.input.takeKey('h')) {
      this.back();
      return;
    }
    ui.panel('panel_highlight_9s', 14, 8, 292, 164);
    ui.text('HAND RANKS', 160, 15, { color: C.goldHi, align: 'center' });
    ui.rule(24, 25, 272, C.slate500);
    [...HAND_ORDER].reverse().forEach((rank, i) => {
      const def = HANDS[rank];
      const base = handBase(rank, this.run.handLevels[rank]);
      const y = 29 + i * 12;
      const active = rank === this.current;
      if (active) {
        ui.g.fillStyle = C.slate700;
        ui.g.fillRect(21, y - 2, 278, 11);
      }
      ui.text(def.name, 24, y, { color: active ? C.goldHi : C.bone100 });
      ui.text(def.hint, 120, y, { color: C.slate300 });
      ui.text(`${base.pips}`, 270, y, { color: C.ice, align: 'right' });
      ui.text('×', 273, y, { color: C.slate300 });
      ui.text(formatMult(base.mult), 281, y, { color: C.redHi });
    });
    if (ui.button('hands-done', 'BACK', 128, 150, 64, 'mint').clicked) this.back();
  }
}

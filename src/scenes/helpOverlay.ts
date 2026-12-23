import { HANDS, HAND_ORDER } from '../engine/catalog';
import { formatMult } from '../engine/scoring';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { HandRank } from '../types';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

const RULES = [
  '^gBeat the goal^0 before your hands run out. Win eight rounds.',
  '^yRoll^0, click dice to ^ylock^0 them, reroll the rest, then ^yKeep^0.',
  'Score is ^bPips^0 × ^rMult^0. Only dice in your hand score, 5 pips a dot.',
  'Special faces are 6s. Three make a House Break. Ivory ^yStars^0 are wild.',
  'Relics fire left to right after your dice. Drag one to reorder it.',
];

const KEYS: [string, string][] = [
  ['1-7', 'Lock a die'],
  ['R', 'Roll'],
  ['Space', 'Keep'],
  ['Z X C V', 'Use a cheat'],
  ['H', 'Hand ranks'],
  ['Esc', 'Pause, back'],
];

/** How to play and controls, two short pages. */
export class HelpOverlay implements Overlay {
  private page = 0;

  constructor(private readonly game: Game) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    ui.panel('panel_highlight_9s', 40, 10, 240, 160);
    ui.text(this.page === 0 ? 'HOW TO PLAY' : 'CONTROLS', 160, 18, {
      color: C.goldHi,
      align: 'center',
    });
    ui.rule(50, 29, 220, C.slate500);
    if (this.page === 0) {
      let y = 35;
      for (const rule of RULES) {
        const lines = this.game.font.wrap(rule, 212);
        ui.sprite('icon_die_mini', 47, y - 2);
        lines.forEach((line, i) => ui.text(line, 62, y + i * 9, { color: C.bone500 }));
        y += Math.max(lines.length * 9, 12) + 4;
      }
    } else {
      KEYS.forEach(([key, action], i) => {
        ui.text(key, 118, 40 + i * 14, { color: C.goldHi, align: 'right' });
        ui.text(action, 134, 40 + i * 14, { color: C.bone500 });
      });
      ui.text('Everything also works with the mouse.', 160, 130, {
        color: C.slate300,
        align: 'center',
      });
    }
    const other = this.page === 0 ? 'CONTROLS' : 'RULES';
    if (ui.button('help-page', other, 70, 147, 72, 'slate').clicked) this.page = 1 - this.page;
    if (ui.button('help-done', 'GOT IT', 178, 147, 72, 'mint').clicked) this.back();
  }
}

/** The hand table, strongest first, with the current hand marked. */
export class HandsOverlay implements Overlay {
  constructor(
    private readonly game: Game,
    private readonly current: HandRank | null,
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
      const y = 29 + i * 12;
      const active = rank === this.current;
      if (active) {
        ui.g.fillStyle = C.slate700;
        ui.g.fillRect(21, y - 2, 278, 11);
      }
      ui.text(def.name, 24, y, { color: active ? C.goldHi : C.bone100 });
      ui.text(def.hint, 120, y, { color: C.slate300 });
      ui.text(`${def.pips}`, 270, y, { color: C.ice, align: 'right' });
      ui.text('×', 273, y, { color: C.slate300 });
      ui.text(formatMult(def.mult), 281, y, { color: C.redHi });
    });
    if (ui.button('hands-done', 'BACK', 128, 150, 64, 'mint').clicked) this.back();
  }
}

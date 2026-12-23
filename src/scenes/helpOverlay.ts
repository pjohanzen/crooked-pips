import { C } from '../render/palette';
import type { Ui } from '../render/ui';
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

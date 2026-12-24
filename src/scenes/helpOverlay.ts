import {
  BRIBE_COST,
  BRIBE_VENT,
  HEAT_AUDIT,
  HEAT_BIG_HAND_GAIN,
  HEAT_BLAZING,
  HEAT_CHEAT_GAIN,
  HEAT_HONEST_VENT,
  HEAT_HOT,
  HEAT_MODIFIED_FACE_GAIN,
  HEAT_MULT_BLAZING,
  HEAT_MULT_HOT,
  STASH_GOLD,
} from '../engine/heat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

const PAGE_TITLES = ['HOW TO PLAY', 'HEAT', 'CONTROLS'] as const;

const RULES = [
  '^gBeat the goal^0 before your hands run out. Win eight rounds.',
  'Each die has ^ysix faces^0. Sculpt them at the Forge. Right-click or hold to inspect.',
  'Score is ^bPips^0 × ^rMult^0. ^yDie^0 and ^yrelic^0 order fires left to right.',
  'Special faces count as 6s. Three make a House Break. Ivory ^yStars^0 are wild.',
  '^gSkip^0 non-boss rounds for a Tag reward instead of gold and the shop.',
];

const HEAT_LINES = [
  `Raises Heat: Cheats ^r+${HEAT_CHEAT_GAIN}%^0, sculpted faces ^r+${HEAT_MODIFIED_FACE_GAIN}%^0 each, big hands ^r+${HEAT_BIG_HAND_GAIN}%^0.`,
  `Honest hands (no cheats or sculpted faces) vent ^g-${HEAT_HONEST_VENT}%^0 Heat.`,
  `^y${HEAT_HOT}% HOT^0 pays ^r×${HEAT_MULT_HOT}^0 score. ^r${HEAT_BLAZING}% BLAZING^0 pays ^r×${HEAT_MULT_BLAZING}^0 score.`,
  `At ^r${HEAT_AUDIT}%^0 the House runs an ^rAudit^0: higher goal, locked relic, or no cheats.`,
  `^yBribe^0 ($${BRIBE_COST}) vents ^g-${BRIBE_VENT}%^0 Heat. Clearing an Audit pays a ^gStash^0 ($${STASH_GOLD} or relic).`,
];

/** Key, what it does, and the gamepad button that does it. */
const KEYS: readonly [string, string, string?][] = [
  ['1-7', 'Lock a die', 'PAD A'],
  ['ARROWS / DRAG', 'Reorder dice', 'PAD LB RB'],
  ['R', 'Roll', 'PAD X'],
  ['HOLD R', 'New run'],
  ['SPACE', 'Keep hand', 'PAD Y'],
  ['Z X C V', 'Use a cheat', 'PAD A'],
  ['B', 'Open bag'],
  ['R-CLICK / HOLD', 'Inspect a die'],
  ['H', 'Hand ranks'],
  ['ESC', 'Pause, back', 'PAD START B'],
];

/** How to play, Heat and Controls across three pages. */
export class HelpOverlay implements Overlay {
  readonly focus = 'help-done';
  private page = 0;

  constructor(private readonly game: Game) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    if (ui.popup('help', { x: 24, y: 8, w: 272, h: 164 })) {
      this.back();
      return;
    }
    ui.text(PAGE_TITLES[this.page]!, 160, 15, { color: C.goldHi, align: 'center' });
    ui.text(`${this.page + 1}/${PAGE_TITLES.length}`, 286, 15, {
      color: C.slate300,
      align: 'right',
    });
    ui.rule(34, 25, 252, C.slate500);

    if (this.page === 0) {
      this.drawBullets(ui, RULES, 'icon_die_mini');
    } else if (this.page === 1) {
      this.drawBullets(ui, HEAT_LINES, 'icon_bolt');
    } else {
      KEYS.forEach(([key, action, pad], i) => {
        const y = 31 + i * 11;
        ui.text(key, 128, y, { color: C.goldHi, align: 'right' });
        ui.text(action, 140, y, { color: C.bone500 });
        if (pad) ui.text(pad, 286, y, { color: C.mintHi, align: 'right' });
      });
    }

    if (ui.button('help-next', 'NEXT', 68, 148, 76, 'slate').clicked) {
      this.page = (this.page + 1) % PAGE_TITLES.length;
    }
    if (ui.button('help-done', 'GOT IT', 176, 148, 76, 'mint').clicked) this.back();
  }

  private drawBullets(ui: Ui, items: readonly string[], icon: string): void {
    let y = 30;
    for (const item of items) {
      const lines = this.game.font.wrap(item, 240);
      ui.sprite(icon, 32, y - 2);
      lines.forEach((line, i) => ui.text(line, 47, y + i * 9, { color: C.bone500 }));
      y += Math.max(lines.length * 9, 12) + 3;
    }
  }
}

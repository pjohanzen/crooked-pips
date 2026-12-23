import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { RunState } from '../types';
import type { RunHost } from './flow';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

/** Sculpts one die at a time: carve, clone, stamp or weight a side of its net. */
export class ForgeOverlay implements Overlay {
  constructor(
    private readonly game: Game,
    readonly host: RunHost,
    readonly dieId: number | null = null,
  ) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    ui.panel('panel_highlight_9s', 14, 8, 292, 164);
    ui.text('FORGE', 160, 15, { color: C.goldHi, align: 'center' });
    if (ui.button('forge-done', 'BACK', 128, 150, 64, 'mint').clicked) this.back();
  }
}

/** Read-only look at every die in the bag: its net and the live odds of each side. */
export class BagOverlay implements Overlay {
  constructor(
    private readonly game: Game,
    readonly run: RunState,
    readonly dieId: number | null = null,
  ) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    ui.panel('panel_highlight_9s', 14, 8, 292, 164);
    ui.text('BAG', 160, 15, { color: C.goldHi, align: 'center' });
    if (ui.button('bag-done', 'BACK', 128, 150, 64, 'mint').clicked) this.back();
  }
}

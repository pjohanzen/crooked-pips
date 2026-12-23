import { VIEW_W } from '../render/canvasHost';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { RunState } from '../types';
import { quickRestart } from './flow';
import type { Game } from './game';

const HOLD_MS = 600;
/** Shorter presses are taps and must not flash the bar. */
const SHOW_MS = 150;
const BAR_W = 64;

/** Hold R to drop the run and deal a new one. Update and draw it from any scene inside a run. */
export class HoldRestart {
  private held = 0;
  private done = false;

  constructor(private readonly game: Game) {}

  update(dt: number, run: RunState): void {
    const holding = this.game.input.isHeld('r') && !this.game.scenes.hasOverlay;
    this.held = holding ? this.held + dt : 0;
    if (this.done || this.held < HOLD_MS) return;
    this.done = true;
    this.game.audio.play('skip');
    quickRestart(this.game, run);
  }

  /** Draw last, on top of everything. */
  draw(ui: Ui): void {
    if (this.held < SHOW_MS) return;
    const progress = Math.min(1, (this.held - SHOW_MS) / (HOLD_MS - SHOW_MS));
    const x = (VIEW_W - 108) / 2;
    ui.panel('panel_highlight_9s', x, 76, 108, 30);
    ui.text('HOLD: NEW RUN', VIEW_W / 2, 82, { color: C.goldHi, align: 'center' });
    ui.g.fillStyle = C.ink;
    ui.g.fillRect((VIEW_W - BAR_W) / 2 - 1, 93, BAR_W + 2, 6);
    ui.g.fillStyle = C.red;
    ui.g.fillRect((VIEW_W - BAR_W) / 2, 94, Math.round(BAR_W * progress), 4);
  }
}

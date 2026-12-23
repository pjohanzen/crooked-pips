import type { Mood } from '../audio/soundEngine';
import { roundDef } from '../engine/catalog';
import { applyAction } from '../engine/runMachine';
import type { Ui } from '../render/ui';
import type { RunState } from '../types';
import { openRun } from './flow';
import type { Game } from './game';
import { PauseOverlay } from './pauseOverlay';
import { ACT_TILES, drawBackground } from './pieces';
import type { Scene } from './sceneManager';

/** Play or skip the round ahead. */
export class PreRoundScene implements Scene {
  readonly mood: Mood = 'table';

  constructor(
    private readonly game: Game,
    private run: RunState,
    private readonly fresh = false,
  ) {}

  update(): void {}

  back(): void {
    this.game.scenes.open(new PauseOverlay(this.game, this.run));
  }

  draw(ui: Ui): void {
    drawBackground(ui, ACT_TILES[roundDef(this.run.round).act]);
    if (ui.button('play', 'PLAY ROUND', 104, 81, 112, 'mint').clicked) {
      const { state, events } = applyAction(this.run, { type: 'PLAY_ROUND' });
      this.run = state;
      this.game.commit(state, events);
      this.game.scenes.go(() => openRun(this.game, state, this.fresh));
    }
  }
}

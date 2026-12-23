import { unlockedRelics } from '../engine/metaProfile';
import { makeSeed } from '../engine/rng';
import { createRun } from '../engine/runMachine';
import type { DeckId, RunAction, RunState, StakeId } from '../types';
import type { Game } from './game';
import { GameplayScene } from './gameplayScene';
import { PreRoundScene } from './preRoundScene';
import type { Scene } from './sceneManager';
import { ShopScene } from './shopScene';
import { SummaryScene } from './summaryScene';

/** Lets an overlay read and change the run that the scene underneath it owns. */
export interface RunHost {
  run(): RunState;
  /** Applies the action, commits it and plays its feedback. False when it was denied. */
  act(action: RunAction): boolean;
}

/** The screen that matches a run's phase, for new, resumed and continuing runs alike. */
export function openRun(game: Game, run: RunState, fresh = false): Scene {
  switch (run.phase) {
    case 'stage':
      return new PreRoundScene(game, run, fresh);
    case 'shop':
      return new ShopScene(game, run);
    case 'victory':
    case 'bust':
      return new SummaryScene(game, run);
    case 'playing':
    case 'round_clear':
      return new GameplayScene(game, run, fresh);
  }
}

/** Starts a run with the relics this player has unlocked and goes to it. */
export function startRun(game: Game, deck: DeckId, stake: StakeId, seed = ''): void {
  const run = createRun({
    seed: seed || makeSeed(Math.random),
    deck,
    stake,
    relicPool: unlockedRelics(game.profile.meta),
  });
  game.commit(run);
  game.scenes.go(() => openRun(game, run, true));
}

/** Drops the current run and deals a new one with the same deck and stake. */
export function quickRestart(game: Game, run: RunState): void {
  startRun(game, run.deck, run.stake);
}

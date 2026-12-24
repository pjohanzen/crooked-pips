import { RELIC_ORDER } from '../engine/catalog';
import { dailyKey, dailySetup } from '../engine/dailyRun';
import { unlockedRelics } from '../engine/metaProfile';
import { makeSeed } from '../engine/rng';
import { type NewRunOptions, createRun } from '../engine/runMachine';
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
  deal(game, {
    seed: seed || makeSeed(Math.random),
    deck,
    stake,
    relicPool: unlockedRelics(game.profile.meta),
  });
}

/** Starts the Daily of a day, today's by default: the same run for everybody, whatever they have unlocked. */
export function startDaily(game: Game, day = dailyKey(new Date())): void {
  deal(game, { ...dailySetup(day), daily: day, relicPool: RELIC_ORDER });
}

/** Drops the current run and deals a new one with the same deck and stake. A Daily is dealt again as it was. */
export function quickRestart(game: Game, run: RunState): void {
  const { seed, deck, stake, daily } = run;
  if (daily === null) startRun(game, deck, stake);
  else deal(game, { seed, deck, stake, daily, relicPool: RELIC_ORDER });
}

function deal(game: Game, options: NewRunOptions): void {
  const run = createRun(options);
  game.commit(run);
  game.scenes.go(() => openRun(game, run, true));
}

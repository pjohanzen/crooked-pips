import type { RunState } from '../types';
import type { Game } from './game';
import { GameplayScene } from './gameplayScene';
import type { Scene } from './sceneManager';
import { ShopScene } from './shopScene';

/** Opens the screen that matches a run's phase, for new and resumed runs alike. */
export function openRun(game: Game, run: RunState, fresh = false): Scene {
  return run.phase === 'shop' ? new ShopScene(game, run) : new GameplayScene(game, run, fresh);
}

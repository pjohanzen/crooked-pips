import type { GameEvent, HeatState, HeatTier, RelicId, RunState } from '../types';
import type { Rng } from './rng';

export const HEAT_HOT = 50;
export const HEAT_BLAZING = 80;
export const HEAT_AUDIT = 100;

export const createHeat = (): HeatState => ({
  value: 0,
  audit: null,
  bribed: false,
  sinkUsed: false,
  cheatsThisHand: 0,
});

export function heatTier(_value: number): HeatTier {
  return 'cool';
}

/** What the final score is multiplied by at this Heat. */
export function heatMult(_value: number): number {
  return 1;
}

/** Call after a cheat has been played. Raises Heat and may start an audit. */
export function heatFromCheat(_state: RunState, _rng: Rng): GameEvent[] {
  return [];
}

export interface HandHeat {
  modifiedFaces: number;
  triggers: number;
  /** The hand alone scored at least twice the goal. */
  overkill: boolean;
  /** The hand cleared the round. */
  cleared: boolean;
}

/** Call after a hand has scored. Raises or vents Heat and may start an audit. */
export function heatFromHand(_state: RunState, _hand: HandHeat, _rng: Rng): GameEvent[] {
  return [];
}

export function bribeCost(_state: RunState): number {
  return 3;
}

export function bribeBlocker(_state: RunState): string | null {
  return 'Not now';
}

export function bribe(_state: RunState): GameEvent[] {
  return [{ type: 'denied', reason: 'Not now' }];
}

/** Clears everything that lasts one round. Heat itself carries over. */
export function startRoundHeat(_state: RunState): void {}

/** Lifts an audit at the end of a cleared round and opens the stash for surviving it. */
export function endRoundHeat(_state: RunState, _pool: readonly RelicId[], _rng: Rng): GameEvent[] {
  return [];
}

export function claimStash(_state: RunState, _choice: 'gold' | 'relic'): GameEvent[] {
  return [{ type: 'denied', reason: 'No stash' }];
}

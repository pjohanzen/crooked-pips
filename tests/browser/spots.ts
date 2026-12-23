import type { Payout } from '../../src/types';
import type { Spot } from './player';

/** Where things are on the 320x180 screen. */

export const STAGE = { play: [83, 146], skip: [237, 146] } satisfies Record<string, Spot>;
export const TABLE = { keep: [232, 163], bribe: [110, 141], pause: [310, 10], cheat: [154, 131], cheatUp: [140, 43], felt: [5, 90] } satisfies Record<string, Spot>;
export const SHOP = { playbook: [260, 65], forge: [199, 163], next: [272, 163] } satisfies Record<string, Spot>;
export const FORGE = { clone: [261, 61], stamp: [183, 81], weight: [261, 81], value6: [283, 106], mint: [258, 106], pay: [189, 155], done: [268, 155] } satisfies Record<string, Spot>;
export const PAUSE = { resume: [160, 97], hands: [111, 117], options: [111, 137], restart: [209, 137] } satisfies Record<string, Spot>;
export const MENU = { play: [160, 89], collection: [160, 127], options: [160, 146], quit: [160, 165] } satisfies Record<string, Spot>;
export const OPTIONS = { game: [208, 44], unlockAll: [214, 101], done: [160, 147] } satisfies Record<string, Spot>;
export const STASH_GOLD: Spot = [148, 125];
export const ENTER_ENDLESS: Spot = [160, 145];
export const START_RUN: Spot = [244, 165];
export const die = (i: number): Spot => [116 + 42 * i, 82];
export const relic = (i: number): Spot => [109 + 28 * i, 21];
export const face = (i: number): Spot => [34 + 28 * i, 100];

/** The payout card grows with its rows, and its button sits at the bottom. */
export function collectButton(payout: Payout | null): Spot {
  if (!payout) throw new Error('No payout to collect.');
  const { total: _, ...rows } = payout;
  const height = 68 + Object.values(rows).filter((gold) => gold > 0).length * 13;
  return [200, Math.round((180 - height) / 2) + height - 15];
}

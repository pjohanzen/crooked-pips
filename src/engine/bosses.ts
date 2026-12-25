import type { BossRuleId, Die, RunState } from '../types';
import { BOSS_ORDER, ROUNDS, roundDef } from './catalog';
import { ENDLESS_BOSS_START, ENDLESS_BOSS_STEP } from './endless';
import { Rng, hashSeed } from './rng';

const RUN_BOSSES = ROUNDS.filter((r) => r.boss).length;

/** The order a seed meets the bosses in. A stream of its own, so nothing else in the run shifts. */
export const drawBossOrder = (seed: string): BossRuleId[] =>
  new Rng(hashSeed(`${seed}:bosses`)).sample<BossRuleId>(BOSS_ORDER, BOSS_ORDER.length);

/** 0 for the first boss of a run. Only for boss rounds. */
export function bossIndex(round: number): number {
  if (round <= ROUNDS.length) return ROUNDS.slice(0, round - 1).filter((r) => r.boss).length;
  return RUN_BOSSES + (round - ENDLESS_BOSS_START) / ENDLESS_BOSS_STEP;
}

/** The rule a round is played by, or null without a boss. Any round of the run may be asked about. */
export function bossFor(run: Pick<RunState, 'round' | 'bossOrder'>, round = run.round): BossRuleId | null {
  if (!roundDef(round).boss) return null;
  return run.bossOrder[bossIndex(round) % run.bossOrder.length] ?? null;
}

/** The first boss from `from` on. There always is one: Endless keeps bringing them. */
export function nextBoss(
  run: Pick<RunState, 'round' | 'bossOrder'>,
  from = run.round,
): { round: number; rule: BossRuleId } {
  for (let round = from; ; round++) {
    const rule = bossFor(run, round);
    if (rule) return { round, rule };
  }
}

/** The highest numbered die in the tray (leftmost on a tie), or null if all faces are special. */
export function silencedDie(dice: readonly Die[]): Die | null {
  let best: Die | null = null;
  let bestFace = 0;
  for (const die of dice) {
    if (die.face === 'special') continue;
    if (die.face > bestFace) {
      best = die;
      bestFace = die.face;
    }
  }
  return best;
}

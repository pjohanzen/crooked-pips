import { applyAction, createRun } from '../../src/engine/runMachine';
import { createDie } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import type { BossRuleId, DailyRecord, DeckId, FeatId, RunState, StakeId } from '../../src/types';
import * as qa from './qaMenusStates';
import * as states from './states';

/** Saved runs and profiles for the V2.5 menu scenarios. */

export const profileWith = (feats: FeatId[], unlockAll = false, records: DailyRecord[] = [], streak = 0) => ({
  runs: 3,
  meta: { feats, unlockAll },
  daily: { records, dailyStreak: streak, lastPlayed: records[0]?.date ?? null },
});

export const record = (date: string, patch: Partial<DailyRecord> = {}): DailyRecord => ({
  date,
  bestScore: 12_430,
  cleared: false,
  roundReached: 5,
  attempts: 2,
  ...patch,
});

/** Puts `rule` where the next boss will take it from, whatever the round. */
export const withBoss = (run: RunState, rule: BossRuleId): RunState => ({ ...run, bossOrder: [rule, ...run.bossOrder.filter((r) => r !== rule)] });

export const stage = (round: number, stake: StakeId = 'ivory', deck: DeckId = 'street_hustler'): RunState => qa.stageOf(round, {}, deck, stake);

/** A shop after `round`, so the next round is `round + 1`. */
export function shopAfter(round: number, deck: DeckId = 'street_hustler', patch: Partial<RunState> = {}): RunState {
  const start = createRun({ seed: 'QASHOP01', deck, stake: 'ivory' });
  const payout = { base: 0, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 0 };
  const cleared: RunState = { ...start, gold: 30, ...patch, phase: 'round_clear', round, stage: null, payout };
  return applyAction(cleared, { type: 'COLLECT' }).state;
}

/** A shop with a die one carve away from four identical faces. */
export function almostFourFaces(): RunState {
  const die = createDie(1, 'ivory');
  for (const slot of [0, 1] as const) applyForge(die, { kind: 'carve', dieId: 1, slot, value: 6 });
  const shop = shopAfter(1);
  return { ...shop, dice: [die, ...shop.dice.slice(1)] };
}

/** A win with the longest names and largest numbers the summary has to fit. */
export function fullVictory(daily: string | null = null): RunState {
  const { relics, nextRelicUid } = qa.shopSevenRelicsAndSculptedDie();
  const table = states.winningTable();
  const { stats } = table;
  return {
    ...table,
    stake: 'cursed',
    daily,
    relics,
    nextRelicUid,
    stats: {
      ...stats,
      totalScore: 999_900_000,
      bestScore: 999_900_000,
      bestRank: 'large_straight',
      forges: 128,
      auditsSurvived: 12,
      handCounts: { ...stats.handCounts, small_straight: 1234 },
    },
  };
}

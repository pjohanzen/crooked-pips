import { applyAction, createRun } from '../../src/engine/runMachine';
import type { BossRuleId, CheatId, HandRank, Payout, RunState } from '../../src/types';
import { dice, relics, rolledRun, withBoss } from '../helpers';

/** Saved runs for the V2.5 table scenarios. Round 4 is the first boss of every run. */

export const BOSS_ROUND = 4;
const ROW = relics('lucky_penny', 'crown', 'echo_chamber');

/** The stage of round 4 with `rule` as its boss, reached the way the game reaches it. */
export function bossStage(rule: BossRuleId, patch: Partial<RunState> = {}): RunState {
  const start = withBoss(createRun({ seed: 'V25TABLE', deck: 'street_hustler', stake: 'ivory' }), rule, BOSS_ROUND);
  const payout: Payout = { base: 0, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 0 };
  const cleared: RunState = {
    ...start,
    gold: 20,
    relics: ROW,
    nextRelicUid: 4,
    ...patch,
    phase: 'round_clear',
    round: BOSS_ROUND - 1,
    stage: null,
    payout,
  };
  const shop = applyAction(cleared, { type: 'COLLECT' }).state;
  return applyAction(shop, { type: 'NEXT_ROUND' }).state;
}

/** The boss table of round 4, rolled, with exactly these dice. */
export function bossTable(rule: BossRuleId, tray: string[], patch: Partial<RunState> = {}): RunState {
  const { goal, bossOrder } = bossStage(rule);
  return rolledRun(dice(...tray), { round: BOSS_ROUND, goal, bossOrder, gold: 20, relics: ROW, nextRelicUid: 4, ...patch });
}

/** No Repeats with a pair on the table that was kept before in this round. */
export const repeatTable = (patch: Partial<RunState> = {}): RunState =>
  bossTable('boss_no_repeats', ['ivory:6', 'ivory:6', 'ivory:1', 'ivory:3', 'ivory:4'], {
    ranksThisRound: ['pair' satisfies HandRank],
    handsLeft: 3,
    ...patch,
  });

/** A plain table with a cheat that needs a die. */
export const cheatTable = (cheat: CheatId): RunState =>
  rolledRun(dice('ivory:2', 'ivory:3', 'ivory:4', 'ivory:5', 'ivory:1'), { round: 2, goal: 100_000, cheats: [cheat], gold: 20 });

/** One Keep clears round 2. */
export const clearingTable = (): RunState =>
  rolledRun(dice('ivory:6', 'ivory:6', 'ivory:6', 'ivory:6', 'ivory:6'), { round: 2, gold: 30, relics: ROW, nextRelicUid: 4 });

/** The last hand of round 3, sure to bust. */
export const bustTable = (): RunState =>
  rolledRun(dice('ivory:1', 'ivory:2', 'ivory:4', 'ivory:6', 'ivory:3'), { round: 3, goal: 100_000, handsLeft: 1 });

/** Heat on the table: 62 is Hot Hand, 90 is Blazing. */
export const heatTable = (value: number): RunState =>
  rolledRun(dice('ivory:2', 'ivory:3', 'ivory:4', 'ivory:5', 'ivory:1'), {
    round: 2,
    goal: 100_000,
    heat: { value, audit: null, bribed: false, sinkUsed: false, cheatsThisHand: 0 },
  });

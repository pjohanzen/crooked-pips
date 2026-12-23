import { applyAction, createRun } from '../../src/engine/runMachine';
import type { DeckId, HeatState, Payout, RunState, StakeId } from '../../src/types';
import { dice, relics, rolledRun } from '../helpers';

/** Saved runs the browser scenarios start from. The engine builds them, so they never go stale. */

const ROW = relics(
  'lucky_penny',
  'loaded_sleeve:gilded',
  'crown:paradox',
  'boxcars_bell:brass',
  'echo_chamber',
);
const FULL: Partial<RunState> = {
  gold: 27,
  relics: ROW,
  nextRelicUid: 6,
  cheats: ['mercury_vial', 'the_splitter', 'paradox_chip', 'wax_seal'],
};
const SIXES = ['glass:6', 'gold:6', 'mint:6', 'ivory:6', 'steel:6'];

/** The stage screen of a round, reached the way the game reaches it. */
function stageOf(round: number, patch: Partial<RunState> = {}, deck: DeckId = 'street_hustler', stake: StakeId = 'ivory'): RunState {
  const start = createRun({ seed: 'TESTSEED', deck, stake });
  if (round === 1) return { ...start, ...patch };
  const payout: Payout = { base: 0, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 0 };
  const cleared: RunState = { ...start, ...patch, phase: 'round_clear', round: round - 1, stage: null, payout };
  const shop = applyAction(cleared, { type: 'COLLECT' }).state;
  return applyAction(shop, { type: 'NEXT_ROUND' }).state;
}

/** The table of a round, rolled, with exactly these dice. */
function tableOf(round: number, tray: string[], patch: Partial<RunState> = {}): RunState {
  const { goal } = stageOf(round);
  return rolledRun(dice(...tray), { round, goal, ...FULL, ...patch });
}

const heat = (value: number, patch: Partial<HeatState> = {}): HeatState => ({
  value,
  audit: null,
  bribed: false,
  sinkUsed: false,
  cheatsThisHand: 0,
  ...patch,
});

/** The shop after a swept round 2, with money to spend. */
function richShop(): RunState {
  const cleared = applyAction(tableOf(2, SIXES), { type: 'KEEP' }).state;
  const shop = applyAction(cleared, { type: 'COLLECT' }).state;
  return { ...shop, gold: 60, cheats: ['rigged_coupon', 'wax_seal'] };
}

export const stageOne = (): RunState => stageOf(1);
export const bossStage = (): RunState => stageOf(4, FULL);
export const table = (): RunState => tableOf(2, ['ivory:2', 'ivory:2', 'ivory:2', 'ivory:3', 'ivory:2']);
export const hotTable = (): RunState => tableOf(5, ['glass:6', 'gold:6', 'mint:6', 'cursed:6', 'steel:3!'], { heat: heat(62) });
export const nearAudit = (): RunState => tableOf(5, ['glass:2', 'gold:3', 'mint:5', 'ivory:6', 'steel:1'], { heat: heat(95) });
export const auditedTable = (): RunState => tableOf(3, SIXES, { heat: heat(100, { audit: 'watched_hands' }) });
export const sweepTable = (): RunState => tableOf(2, SIXES);
export const winningTable = (): RunState => tableOf(8, ['ivory:6', 'ivory:6', 'ivory:6', 'ivory:6', 'ivory:6'], { score: 17_500 });
export const losingTable = (): RunState => tableOf(3, ['ivory:1', 'ivory:2', 'ivory:4', 'ivory:6', 'ivory:3'], { handsLeft: 1, relics: [], cheats: [] });
export const cursedRun = (): RunState => stageOf(4, FULL, 'heavy_metal', 'cursed');
export const shop = richShop;
/** One strong hand away from beating the first boss of Endless. */
export const endlessBossTable = (): RunState => tableOf(11, SIXES, { score: 349_000, won: true });
/** The largest numbers the table ever has to fit. */
export const lateTable = (): RunState => tableOf(26, SIXES, { score: 770e12, gold: 123_456, won: true });

import { describe, expect, it } from 'vitest';
import { bossFor, nextBoss } from '../../src/engine/bosses';
import { DECK_ORDER, STAKE_ORDER, goalFor, roundDef } from '../../src/engine/catalog';
import { dailyKey, dailySetup } from '../../src/engine/dailyRun';
import { FACE_SLOTS } from '../../src/engine/dice';
import { Rng, hashSeed } from '../../src/engine/rng';
import { applyAction, createRun, deserializeRun, previewHand, serializeRun } from '../../src/engine/runMachine';
import { summarizeRun } from '../../src/engine/summary';
import type { DeckId, PipFace, RunAction, RunState, StakeId } from '../../src/types';

/** Whole runs of random play into Endless, saved and loaded after every single action. */

const LAST_ROUND = 12;
/** `QA_SEEDS=40 npx vitest run qaToRoundTwelve` digs deeper. */
const SEEDS = Number(process.env.QA_SEEDS ?? 3);

/** `expect` costs more than the step it checks, and this runs a hundred thousand times. */
const must = (ok: boolean, message: string): void => {
  if (!ok) throw new Error(message);
};

const exact = (state: RunState): string =>
  JSON.stringify(state, (key, value: unknown) => {
    must(typeof value !== 'number' || Number.isFinite(value), `${key} is ${String(value)}`);
    return value;
  });

function pickAction(run: RunState, rng: Rng): RunAction {
  const die = rng.pick(run.dice).id;
  const slot = (): (typeof FACE_SLOTS)[number] => rng.pick(FACE_SLOTS);
  const forge = (): RunAction => ({
    type: 'FORGE',
    op: rng.pick([
      { kind: 'carve', dieId: die, slot: slot(), value: (rng.int(6) + 1) as PipFace },
      { kind: 'weight', dieId: die, slot: slot() },
      { kind: 'stamp', dieId: die, slot: slot(), material: rng.pick(['ivory', 'steel', 'gold', 'glass', 'mint', 'cursed'] as const) },
      { kind: 'clone', dieId: die, from: slot(), to: slot() },
    ] as const),
  });
  const cheat: RunAction = { type: 'USE_CHEAT', slot: rng.int(4), dieId: die, delta: rng.chance(0.5) ? 1 : -1 };
  switch (run.phase) {
    case 'stage':
      if (run.forge) return rng.chance(0.9) ? forge() : { type: 'FORGE_DONE' };
      return rng.chance(0.2) ? { type: 'SKIP_ROUND' } : { type: 'PLAY_ROUND' };
    case 'playing':
      if (!run.rolled) return rng.chance(0.1) ? cheat : { type: 'ROLL' };
      return rng.pick<RunAction>([
        { type: 'ROLL' },
        { type: 'ROLL' },
        { type: 'TOGGLE_LOCK', dieId: die },
        { type: 'TOGGLE_LOCK', dieId: die },
        { type: 'BRIBE' },
        { type: 'MOVE_DIE', dieId: die, to: rng.int(7) },
        { type: 'MOVE_RELIC', slot: rng.int(6), to: rng.int(6) },
        cheat,
        { type: 'KEEP' },
        { type: 'KEEP' },
      ]);
    case 'round_clear':
      return run.stash ? { type: 'CLAIM_STASH', choice: rng.chance(0.6) ? 'relic' : 'gold' } : { type: 'COLLECT' };
    case 'shop':
      return rng.pick<RunAction>([
        { type: 'BUY_RELIC', index: rng.int(2) },
        { type: 'BUY_RELIC', index: rng.int(2) },
        { type: 'BUY_CHEAT', index: rng.int(2) },
        { type: 'BUY_PLAYBOOK', index: rng.int(2) },
        { type: 'BUY_DIE', dieId: rng.chance(0.4) ? null : die },
        { type: 'SELL_RELIC', slot: rng.int(6) },
        { type: 'MOVE_RELIC', slot: rng.int(6), to: rng.int(6) },
        { type: 'REROLL_SHOP' },
        { type: 'TOGGLE_COUPON' },
        forge(),
        { type: 'NEXT_ROUND' },
        { type: 'NEXT_ROUND' },
      ]);
    case 'victory':
    case 'bust':
      return { type: 'ENTER_ENDLESS' };
  }
}

/** The one action that always leads on from here. */
const wayOn = (run: RunState): RunAction =>
  run.phase === 'stage'
    ? { type: 'PLAY_ROUND' }
    : run.phase === 'playing'
      ? { type: run.rolled ? 'KEEP' : 'ROLL' }
      : run.phase === 'round_clear'
        ? run.stash
          ? { type: 'CLAIM_STASH', choice: 'gold' }
          : { type: 'COLLECT' }
        : { type: run.phase === 'shop' ? 'NEXT_ROUND' : 'ENTER_ENDLESS' };

const isDenied = (run: RunState, action: RunAction): boolean => applyAction(run, action).events[0]?.type === 'denied';

function playThrough(deck: DeckId, stake: StakeId, seed: string): string[] {
  const rng = new Rng(hashSeed(`${seed}:player`));
  let run = createRun({ seed, deck, stake });
  let announced: { round: number; rule: string } | null = null;
  const bosses: string[] = [];
  let actions = 0;

  while (run.round < LAST_ROUND || run.phase !== 'shop') {
    must(++actions < 6000, 'never got to round 12');
    // Random play loses. The last hand of a round always makes it.
    if (run.phase === 'playing' && run.handsLeft === 1) run = { ...run, goal: 0 };
    const text = exact(run);
    if (run.phase !== 'victory') {
      const loaded = deserializeRun(text);
      must(loaded !== null, `the save of ${run.phase} in round ${run.round} does not load`);
      must(serializeRun(loaded!) === text, 'the save changed');
      run = loaded!;
    }
    must(!isDenied(run, wayOn(run)), `stuck in ${run.phase}, round ${run.round}`);
    must(run.dice.length > 0 && new Set(run.dice.map((d) => d.id)).size === run.dice.length, 'dice');
    must(run.gold >= 0 && run.handsLeft >= 0 && run.rerollsLeft >= 0, 'below zero');
    must((run.phase === 'playing' && run.rolled) === (previewHand(run) !== null), 'preview');

    const before = run;
    const action = pickAction(run, rng);
    const { state, events } = applyAction(run, action);
    must(exact(run) === text, `${action.type} changed the state it was given`);
    must(events[0]?.type !== 'denied' || state === run, 'a refused action did something');
    run = state;

    if (run.phase === 'shop') announced = nextBoss(run, run.round + 1);
    else if (run.phase === 'stage') announced = nextBoss(run);
    if (before.phase === 'stage' && run.phase === 'playing') {
      must(run.goal === goalFor(run.round, stake, deck), 'goal');
      const rule = bossFor(run);
      must((rule !== null) === roundDef(run.round).boss, 'boss round');
      if (rule) {
        must(announced?.round === run.round && announced.rule === rule, `round ${run.round} was announced differently`);
        bosses.push(rule);
      }
    }
    must(run.phase !== 'bust', 'bust');
    if (run.phase === 'victory') summarizeRun(run);
  }
  return bosses;
}

describe('random play to round 12', () => {
  it.each(DECK_ORDER.flatMap((deck) => STAKE_ORDER.map((stake) => [deck, stake] as const)))('%s on %s stake', (deck, stake) => {
    for (let i = 0; i < SEEDS; i++) {
      const seed = `${deck}${stake}${i}`;
      try {
        const bosses = playThrough(deck, stake, seed);
        // Rounds 4, 6, 8 and 11, and 14 after two skips. Bosses cannot be skipped.
        must(bosses.length >= 4 && new Set(bosses).size === bosses.length, `bosses: ${bosses.join(', ')}`);
      } catch (error) {
        throw new Error(`${seed}: ${String(error)}`, { cause: error });
      }
    }
  });
});

describe('the Daily of the next 400 days', () => {
  const days = Array.from({ length: 400 }, (_, i) => dailyKey(new Date(2026, 11, 25 + i)));
  const setups = days.map(dailySetup);

  it('always deals a run that starts, and never the same one twice', () => {
    expect(new Set(days).size).toBe(400);
    expect(new Set(setups.map((s) => s.seed)).size).toBe(400);
    for (const [i, setup] of setups.entries()) {
      const run = createRun({ ...setup, daily: days[i]! });
      expect(deserializeRun(serializeRun(run))).toEqual(run);
      expect(isDenied(run, { type: 'PLAY_ROUND' })).toBe(false);
    }
  });

  it('brings every deck and stake often, and no pair for days on end', () => {
    for (const deck of DECK_ORDER) expect(setups.filter((s) => s.deck === deck).length).toBeGreaterThan(400 / 7 / 2);
    for (const stake of STAKE_ORDER) expect(setups.filter((s) => s.stake === stake).length).toBeGreaterThan(400 / 4 / 2);
    const same = (i: number): boolean => setups[i]!.deck === setups[i - 1]!.deck && setups[i]!.stake === setups[i - 1]!.stake;
    expect(setups.some((_, i) => i > 1 && same(i) && same(i - 1))).toBe(false);
  });
});

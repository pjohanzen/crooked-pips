import { describe, expect, it } from 'vitest';
import { bossFor } from '../src/engine/bosses';
import { BOSS_ORDER, DECK_ORDER, goalFor, roundDef } from '../src/engine/catalog';
import { hexDie, showSlot } from '../src/engine/dice';
import { evaluateHand } from '../src/engine/hands';
import {
  applyAction,
  computePayout,
  createRun,
  deserializeRun,
  previewHand,
  rerollsPerHand,
  rollCost,
  serializeRun,
} from '../src/engine/runMachine';
import type { DeckId, RelicId, RunAction, RunState, StakeId } from '../src/types';
import { dice, ivory, relicIds, relics, rolledRun, run, withBoss } from './helpers';

const act = (state: RunState, action: RunAction) => applyAction(state, action);
const start = (deck: DeckId = 'street_hustler', stake: StakeId = 'ivory', seed = 'SEED') =>
  act(createRun({ seed, deck, stake }), { type: 'PLAY_ROUND' }).state;
const materials = (s: RunState) => s.dice.map((d) => d.material);
/** Same state moved to another round with a goal that cannot be met. */
const atRound = (state: RunState, round: number): RunState => {
  const shop = { ...state, phase: 'shop' as const, round: round - 1, shop: {} as never };
  const stage = act(shop, { type: 'NEXT_ROUND' }).state;
  return { ...act(stage, { type: 'PLAY_ROUND' }).state, goal: 1e9 };
};

describe('new runs', () => {
  it('set up the four decks', () => {
    expect(start('street_hustler')).toMatchObject({ gold: 10, cheats: ['mercury_vial'], relics: [] });
    expect(relicIds(start('heavy_metal'))).toEqual(['padlock']);
    expect(start('heavy_metal')).toMatchObject({ gold: 4, cheats: [] });
    expect(materials(start('heavy_metal'))).toEqual(['ivory', 'ivory', 'ivory', 'steel', 'steel']);
    expect(start('glass_cannon')).toMatchObject({ gold: 5, cheats: [] });
    expect(relicIds(start('glass_cannon'))).toEqual(['clover']);
    expect(materials(start('glass_cannon'))).toEqual(['ivory', 'ivory', 'ivory', 'glass', 'glass']);
    expect(start('house_cursed')).toMatchObject({
      gold: 4,
      cheats: ['paradox_chip', 'mercury_vial'],
    });
    expect(relicIds(start('house_cursed'))).toEqual([]);
    expect(materials(start('house_cursed'))).toEqual(['ivory', 'ivory', 'ivory', 'gold', 'cursed']);
  });

  it('start with 4 hands and 3 rerolls', () => {
    expect(start()).toMatchObject({ round: 1, goal: 300, handsLeft: 4, rerollsLeft: 3, rolled: false });
  });

  it('scale goals by stake', () => {
    const base = [300, 650, 1200, 2200, 3800, 6500, 11000, 18000];
    expect(base.map((_, i) => goalFor(i + 1, 'ivory'))).toEqual(base);
    expect(goalFor(1, 'mint')).toBe(375);
    expect(goalFor(8, 'gold')).toBe(27000);
    expect(goalFor(8, 'cursed')).toBe(35100);
  });

  it('apply stake rules', () => {
    expect(start('street_hustler', 'gold').rerollsLeft).toBe(2);
    expect(start('street_hustler', 'cursed').rerollsLeft).toBe(2);
    expect(materials(start('street_hustler', 'cursed')).filter((m) => m === 'cursed')).toHaveLength(1);
    const clear = { base: 4, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 4 };
    const shopCost = (stake: StakeId) =>
      act({ ...start('street_hustler', stake), phase: 'round_clear', payout: clear }, { type: 'COLLECT' })
        .state.shop!.rerollCost;
    expect(shopCost('ivory')).toBe(3);
    expect(shopCost('mint')).toBe(4);
    expect(shopCost('gold')).toBe(4);
    expect(shopCost('cursed')).toBe(4);
  });
});

describe('determinism', () => {
  const play = (seed: string): string => {
    let s = createRun({ seed, deck: 'glass_cannon', stake: 'ivory' });
    for (let i = 0; i < 60 && s.phase !== 'bust' && s.phase !== 'victory'; i++) {
      if (s.phase === 'stage') s = act(s, { type: 'PLAY_ROUND' }).state;
      else if (s.phase === 'round_clear') s = act(s, { type: 'COLLECT' }).state;
      else if (s.phase === 'shop') s = act(s, { type: 'NEXT_ROUND' }).state;
      else {
        s = act(s, { type: 'ROLL' }).state;
        s = act(s, { type: 'KEEP' }).state;
      }
    }
    return serializeRun(s);
  };
  it('replays a whole run from its seed', () => {
    expect(play('REPLAY')).toBe(play('REPLAY'));
    expect(play('REPLAY')).not.toBe(play('OTHER'));
  });
});

describe('rolling and locking', () => {
  it('spends no reroll on the opening roll', () => {
    const opened = act(start(), { type: 'ROLL' }).state;
    expect(opened).toMatchObject({ rolled: true, rerollsLeft: 3 });
    expect(act(opened, { type: 'ROLL' }).state.rerollsLeft).toBe(2);
  });

  it('lands every unlocked die on the face the eye amulet showed', () => {
    const before = act(start(), { type: 'ROLL' }).state;
    const promised = before.dice.map((d) => d.faces[d.next].value);
    const held = act(before, { type: 'TOGGLE_LOCK', dieId: before.dice[0]!.id }).state;
    const after = act(held, { type: 'ROLL' }).state;
    expect(after.dice[0]!.face).toBe(before.dice[0]!.face);
    expect(after.dice.slice(1).map((d) => d.face)).toEqual(promised.slice(1));
  });

  it('refuses to roll without rerolls or with everything locked', () => {
    expect(act(rolledRun(ivory(1, 2), { rerollsLeft: 0 }), { type: 'ROLL' }).events[0]).toMatchObject({
      reason: 'No rerolls left',
    });
    expect(act(rolledRun(dice('ivory:1!', 'ivory:2!')), { type: 'ROLL' }).events[0]).toMatchObject({
      reason: 'All dice are locked',
    });
  });

  it('will not lock or keep before the opening roll', () => {
    expect(act(start(), { type: 'TOGGLE_LOCK', dieId: 1 }).events[0]).toMatchObject({ type: 'denied' });
    expect(act(start(), { type: 'KEEP' }).events[0]).toMatchObject({ type: 'denied' });
  });

  it('magnet shifts only the first die locked each hand', () => {
    let s = rolledRun(ivory(3, 3, 6), { relics: relics('magnet'), goal: 1e9 });
    s = act(s, { type: 'TOGGLE_LOCK', dieId: 1 }).state;
    s = act(s, { type: 'TOGGLE_LOCK', dieId: 2 }).state;
    expect(s.dice.map((d) => d.face)).toEqual([4, 3, 6]);
    expect(act(s, { type: 'KEEP' }).state.magnetUsed).toBe(false);
    const six = act(rolledRun(ivory(6), { relics: relics('magnet') }), { type: 'TOGGLE_LOCK', dieId: 1 });
    expect(six.state.dice[0]!.face).toBe(6);
  });

  it('hourglass adds a reroll per hand', () => {
    expect(rerollsPerHand(run({ relics: relics('hourglass') }))).toBe(4);
  });
});

describe('reordering relics', () => {
  const owned: RelicId[] = ['magnet', 'hourglass', 'gold_coin', 'eye_amulet'];
  const move = (slot: number, to: number, patch: Partial<RunState> = {}) =>
    act(rolledRun(ivory(1, 2), { relics: relics(...owned), ...patch }), { type: 'MOVE_RELIC', slot, to });

  it('drops a relic into any slot and closes the gap behind it', () => {
    expect(relicIds(move(0, 2).state)).toEqual(['hourglass', 'gold_coin', 'magnet', 'eye_amulet']);
    expect(relicIds(move(3, 0).state)).toEqual(['eye_amulet', 'magnet', 'hourglass', 'gold_coin']);
    expect(relicIds(move(1, 2).state)).toEqual(['magnet', 'gold_coin', 'hourglass', 'eye_amulet']);
    expect(move(1, 2).events).toEqual([{ type: 'relic_moved' }]);
  });

  it('works in the shop too', () => {
    expect(move(0, 1, { phase: 'shop' }).state.relics[1]!.id).toBe('magnet');
  });

  it.each([[0, 4], [0, -1], [4, 0], [-1, 0], [1, 1], [0, 0.5], [Number.NaN, 0]])(
    'refuses to move slot %d to %d',
    (slot, to) => {
      const result = move(slot, to);
      expect(result.events[0]).toMatchObject({ type: 'denied' });
      expect(relicIds(result.state)).toEqual(owned);
    },
  );

  it('refuses once the round is over', () => {
    expect(move(0, 1, { phase: 'round_clear' }).events[0]).toMatchObject({ reason: 'Not now' });
  });
});

describe('keeping a hand', () => {
  it('scores, spends a hand and clears the locks', () => {
    const s = act(rolledRun(dice('ivory:1!', 'ivory:1!', 'ivory:2')), { type: 'KEEP' }).state;
    expect(s.score).toBe(Math.floor((25 + 10) * 1.5));
    expect(s).toMatchObject({ handsLeft: 3, rolled: false, rerollsLeft: 3 });
    expect(s.dice.every((d) => !d.locked)).toBe(true);
  });

  it('previews the hand itself but never what the relics will make of it', () => {
    const tray = ivory(5, 5, 5, 5, 2);
    const plain = previewHand(rolledRun(tray));
    const stacked = previewHand(rolledRun(tray, { relics: relics('crown', 'scales') }));
    expect(plain).toMatchObject({ rank: 'four_kind', name: 'Four of a Kind' });
    expect(stacked).toEqual(plain);
    expect(Object.keys(plain!).sort()).toEqual([
      'level',
      'mult',
      'name',
      'pips',
      'rank',
      'repeat',
      'scoringIds',
    ]);
  });

  it('carries mint clover rerolls into the next hand', () => {
    const s = rolledRun(dice('mint:S', 'ivory:6'), { goal: 1e9 });
    expect(act(s, { type: 'KEEP' }).state.rerollsLeft).toBe(4);
  });

  it('removes shattered glass from the bag', () => {
    const s = rolledRun(dice('glass:S', 'glass:S', 'ivory:1'), { goal: 1e9 });
    let shattered = 0;
    for (let i = 0; i < 50; i++) {
      s.rng.luck = i * 104729;
      const after = act(s, { type: 'KEEP' }).state;
      expect(after.dice).toHaveLength(3 - after.stats.diceShattered);
      shattered += after.stats.diceShattered;
    }
    expect(shattered).toBeGreaterThan(30);
    expect(shattered).toBeLessThan(70);
  });

  it('lends an ivory die when the bag is empty', () => {
    const tray = dice('glass:S');
    let seen = false;
    for (let i = 0; i < 30 && !seen; i++) {
      const s = rolledRun(tray, { goal: 1e9 });
      s.rng.luck = i * 7919;
      const after = act(s, { type: 'KEEP' }).state;
      if (after.stats.diceShattered === 1) {
        seen = true;
        expect(materials(after)).toEqual(['ivory']);
      }
    }
    expect(seen).toBe(true);
  });
});

describe('round flow', () => {
  it('pays base, hands and capped interest', () => {
    expect(computePayout(run({ gold: 12, handsLeft: 2 }))).toEqual({
      base: 4,
      hands: 2,
      interest: 2,
      sweep: 0,
      overkill: 0,
      blazing: 0,
      total: 8,
    });
    expect(computePayout(run({ gold: 99, handsLeft: 0 })).interest).toBe(5);
  });

  it('goes clear, shop, stage, next round', () => {
    const cleared = act(rolledRun(ivory(6, 6), { goal: 10, gold: 5 }), { type: 'KEEP' }).state;
    // base 4 + hands 3 + interest 1 + sweep 3 + overkill 4 = 15
    expect(cleared).toMatchObject({
      phase: 'round_clear',
      payout: { base: 4, hands: 3, interest: 1, sweep: 3, overkill: 4, blazing: 0, total: 15 },
    });
    const shop = act(cleared, { type: 'COLLECT' }).state;
    expect(shop).toMatchObject({ phase: 'shop', gold: 20 });
    const stage = act(shop, { type: 'NEXT_ROUND' }).state;
    expect(stage).toMatchObject({ phase: 'stage', round: 2, goal: 650 });
    const next = act(stage, { type: 'PLAY_ROUND' }).state;
    expect(next).toMatchObject({ phase: 'playing', round: 2, goal: 650, score: 0, handsLeft: 4 });
  });

  it('busts on the last hand below the goal', () => {
    const { state, events } = act(rolledRun(ivory(1, 2), { handsLeft: 1 }), { type: 'KEEP' });
    expect(state.phase).toBe('bust');
    expect(events.at(-1)).toEqual({ type: 'bust' });
  });

  it('loaded heart saves exactly one bust', () => {
    const doomed = rolledRun(ivory(1, 2), { handsLeft: 1, relics: relics('loaded_heart', 'scales'), goal: 1e9 });
    const saved = act(doomed, { type: 'KEEP' }).state;
    expect(saved).toMatchObject({ phase: 'playing', handsLeft: 1, rerollsLeft: 3 });
    expect(relicIds(saved)).toEqual(['scales']);
    const again = act({ ...saved, rolled: true, relics: relics('loaded_heart') }, { type: 'KEEP' }).state;
    expect(again.phase).toBe('bust');
  });

  it('wins by clearing round 8', () => {
    const s = rolledRun(ivory(6, 6), { round: 8, goal: 10 });
    expect(act(s, { type: 'KEEP' }).state.phase).toBe('victory');
  });
});

describe('boss rules', () => {
  it('Loaded House jams one low die on the opening roll only', () => {
    let s = atRound(withBoss(start(), 'boss_loaded_house', 4), 4);
    s = act(s, { type: 'ROLL' }).state;
    const jammed = s.dice.filter((d) => d.jammed);
    expect(jammed).toHaveLength(1);
    expect([1, 2]).toContain(jammed[0]!.face);
    expect(act(s, { type: 'TOGGLE_LOCK', dieId: jammed[0]!.id }).events[0]).toMatchObject({
      type: 'denied',
    });
    s = act(s, { type: 'ROLL' }).state;
    expect(s.dice.filter((d) => d.jammed)).toHaveLength(1);
  });

  it('rounds 4, 6 and 8 have a boss, and the Tax Collector charges in whichever one it plays', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].filter((round) => roundDef(round).boss)).toEqual([4, 6, 8]);
    const six = rolledRun(ivory(1, 2), { round: 6, rerollsUsed: 1 });
    expect(rollCost(withBoss(six, 'boss_tax_collector'))).toBe(1);
    expect(rollCost(withBoss(six, 'boss_even_ban'))).toBe(0);
  });

  it('Skull Curse curses one die per hand and it wears off', () => {
    const s = atRound(withBoss(start(), 'boss_croupier_curse', 8), 8);
    const hexed = s.dice.filter((d) => d.hexedFrom);
    expect(hexed).toHaveLength(1);
    expect(hexed[0]).toMatchObject({ material: 'cursed', hexedFrom: { material: 'ivory' }, next: 5 });
    expect(hexed[0]!.faces[5].value).toBe('special');
    const after = act(act(s, { type: 'ROLL' }).state, { type: 'KEEP' }).state;
    expect(after.dice.filter((d) => d.material === 'cursed')).toHaveLength(1);
  });

  it('a curse is never a gift: its Skull joins no hand and its high faces pay no bonus', () => {
    const tray = dice('ivory:6', 'ivory:6', 'steel:S', 'gold:S', 'ivory:1');
    const plain = evaluateHand(tray)!;
    expect(plain.rank).toBe('four_kind');
    hexDie(tray[4]!);
    showSlot(tray[4]!, 5);
    // A Skull of your own would be a fifth 6 and a third special. This one is dead weight.
    expect(evaluateHand(tray)).toEqual(plain);
    showSlot(tray[4]!, 4);

    const hexed = dice('ivory:5', 'ivory:5');
    hexDie(hexed[1]!);
    showSlot(hexed[1]!, 4);
    const scored = act(rolledRun(hexed), { type: 'KEEP' }).events[0];
    expect(scored).toMatchObject({ type: 'scored', result: { rank: 'pair', mult: 1.5 } });
  });

  it('a tray of nothing but dead Skulls still scores as a High Die', () => {
    const tray = dice('ivory:1');
    hexDie(tray[0]!);
    showSlot(tray[0]!, 5);
    expect(evaluateHand(tray)).toEqual({ rank: 'high_die', scoringIds: [1] });
  });

  it('the cursed stake makes sure of one Cursed die, never a second', () => {
    const count = (deck: DeckId, stake: StakeId): number =>
      materials(start(deck, stake)).filter((m) => m === 'cursed').length;
    for (const deck of DECK_ORDER) expect(count(deck, 'cursed')).toBe(1);
    expect(count('street_hustler', 'gold')).toBe(0);
  });

  it('Skull Curse cannot curse sealed dice', () => {
    const base = withBoss(start(), 'boss_croupier_curse', 8);
    for (const die of base.dice) die.sealed = true;
    expect(atRound(base, 8).dice.some((d) => d.hexedFrom)).toBe(false);
  });

  it('the cursed stake curses two dice a hand in rounds 4, 6 and 8', () => {
    const hexes = (stake: StakeId, round: number) =>
      atRound(withBoss(start('street_hustler', stake), 'boss_croupier_curse', 8), round).dice.filter((d) => d.hexedFrom).length;
    expect([4, 5, 6, 8].map((r) => hexes('cursed', r))).toEqual([2, 0, 2, 2]);
    expect([4, 5, 6, 8].map((r) => hexes('ivory', r))).toEqual([0, 0, 0, 1]);
  });
});

describe('saves', () => {
  it('round-trip in every resumable phase including stage and endless', () => {
    const stage = createRun({ seed: 'SAVE', deck: 'street_hustler', stake: 'ivory' });
    expect(deserializeRun(serializeRun(stage))).toEqual(stage);
    const playing = act(start(), { type: 'ROLL' }).state;
    expect(deserializeRun(serializeRun(playing))).toEqual(playing);
    const cleared = act(rolledRun(ivory(6, 6), { goal: 10 }), { type: 'KEEP' }).state;
    expect(deserializeRun(serializeRun(cleared))).toEqual(cleared);
    const shop = act(cleared, { type: 'COLLECT' }).state;
    expect(deserializeRun(serializeRun(shop))).toEqual(shop);
    const endless = { ...playing, round: 11, won: true };
    expect(deserializeRun(serializeRun(endless))).toEqual(endless);
  });

  it('carry on from version 2 with the same boss at the table', () => {
    const v2 = (state: RunState): string => {
      const { bossOrder: _order, ranksThisRound: _ranks, daily: _daily, ...old } = state;
      const { forges: _forges, ...stats } = state.stats;
      return JSON.stringify({ ...old, schemaVersion: 2, stats });
    };
    const table = rolledRun(ivory(1, 2), { round: 8, seed: 'OLDSAVE' });
    const loaded = deserializeRun(v2(table))!;
    expect(loaded).toMatchObject({ schemaVersion: 3, daily: null, ranksThisRound: [], round: 8, stats: { forges: 0 } });
    expect(bossFor(loaded)).toBe('boss_croupier_curse');
    expect([...loaded.bossOrder].sort()).toEqual([...BOSS_ORDER].sort());
    expect(bossFor(deserializeRun(v2({ ...table, round: 14 }))!)).toBe('boss_tax_collector');

    // Round 6 could be skipped then and has a boss now.
    const stage: RunState = { ...start(), round: 6, stage: { tag: 'tag_vault' } };
    expect(deserializeRun(v2(stage))!.stage).toEqual({ tag: null });
    expect(deserializeRun(v2({ ...stage, round: 5 }))!.stage).toEqual({ tag: 'tag_vault' });
  });

  it('reject junk, old versions and finished runs', () => {
    expect(deserializeRun(null)).toBeNull();
    expect(deserializeRun('{oops')).toBeNull();
    expect(deserializeRun('[]')).toBeNull();
    expect(deserializeRun(JSON.stringify({ version: 1, phase: 'playing' }))).toBeNull();
    expect(deserializeRun(JSON.stringify({ ...start(), schemaVersion: 1 }))).toBeNull();
    expect(deserializeRun(JSON.stringify({ ...start(), phase: 'stage', stage: null }))).toBeNull();
    expect(deserializeRun(JSON.stringify({ ...start(), phase: 'bust' }))).toBeNull();
    expect(deserializeRun(JSON.stringify({ ...start(), relics: [{ id: 'nope' }] }))).toBeNull();
    expect(deserializeRun(JSON.stringify({ ...start(), bossOrder: start().bossOrder.slice(1) }))).toBeNull();
    expect(deserializeRun(JSON.stringify({ ...start(), dice: [] }))).toBeNull();
  });
});

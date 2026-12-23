import { describe, expect, it } from 'vitest';
import { RELIC_ORDER, goalFor, roundDef } from '../../src/engine/catalog';
import { createDie, hexDie } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import { endlessBoss, endlessGoal, formatCompact } from '../../src/engine/endless';
import {
  FEATS,
  FEAT_ORDER,
  defaultMeta,
  newFeats,
  parseMeta,
  starterRelics,
  unlockedRelics,
} from '../../src/engine/metaProfile';
import { applyAction, createRun, serializeRun } from '../../src/engine/runMachine';
import { type KeyValueStore, SaveStore, defaultProfile, recordResult } from '../../src/save/storage';
import type { GameEvent, Payout, RunAction, RunState, ScoreResult } from '../../src/types';
import { ivory, relics, rolledRun, run } from '../helpers';

const dummyScore = (total: number): ScoreResult => ({
  rank: 'pair',
  scoringIds: [1, 2],
  steps: [],
  pips: total,
  mult: 1,
  total,
  gold: 0,
  shatteredIds: [],
  bonusRerolls: 0,
  triggers: 2,
  modifiedFaces: 0,
});

const dummyPayout = (sweep: number): Payout => ({
  base: 4,
  hands: 3,
  interest: 0,
  sweep,
  overkill: 0,
  blazing: 0,
  total: 7 + sweep,
});

describe('endless rules', () => {
  describe('endlessGoal', () => {
    it('matches fixed goals R9-R14 and multiplies by 4.5 from R15 to R20', () => {
      expect(endlessGoal(9)).toBe(45_000);
      expect(endlessGoal(10)).toBe(120_000);
      expect(endlessGoal(11)).toBe(350_000);
      expect(endlessGoal(12)).toBe(1_200_000);
      expect(endlessGoal(13)).toBe(5_000_000);
      expect(endlessGoal(14)).toBe(25_000_000);

      let prev = 25_000_000;
      for (let round = 15; round <= 20; round++) {
        const expected = Math.round(prev * 4.5);
        expect(endlessGoal(round)).toBe(expected);
        prev = expected;
      }
    });

    it('stays finite and strictly rising up to round 200', () => {
      let prev = endlessGoal(9);
      for (let round = 10; round <= 200; round++) {
        const next = endlessGoal(round);
        expect(Number.isFinite(next)).toBe(true);
        expect(next).toBeGreaterThan(prev);
        prev = next;
      }
    });

    it('rejects rounds below 9', () => {
      expect(() => endlessGoal(8)).toThrow(RangeError);
    });
  });

  describe('endlessBoss', () => {
    it('is null below 11 and rotates every 3 rounds starting at R11', () => {
      expect(endlessBoss(9)).toBeNull();
      expect(endlessBoss(10)).toBeNull();
      expect(endlessBoss(11)).toBe('loaded_house');
      expect(endlessBoss(12)).toBeNull();
      expect(endlessBoss(13)).toBeNull();
      expect(endlessBoss(14)).toBe('tax_collector');
      expect(endlessBoss(15)).toBeNull();
      expect(endlessBoss(16)).toBeNull();
      expect(endlessBoss(17)).toBe('the_house');
      expect(endlessBoss(20)).toBe('loaded_house');
      expect(endlessBoss(23)).toBe('tax_collector');
      expect(endlessBoss(26)).toBe('the_house');
    });
  });

  describe('formatCompact', () => {
    it('returns "0" for negative and non-finite inputs', () => {
      expect(formatCompact(-1)).toBe('0');
      expect(formatCompact(-999_999)).toBe('0');
      expect(formatCompact(Number.NaN)).toBe('0');
      expect(formatCompact(Number.POSITIVE_INFINITY)).toBe('0');
      expect(formatCompact(Number.NEGATIVE_INFINITY)).toBe('0');
      expect(formatCompact(-0)).toBe('0');
    });

    it('formats values below 10,000 with commas after rounding to a whole number', () => {
      expect(formatCompact(0)).toBe('0');
      expect(formatCompact(950)).toBe('950');
      expect(formatCompact(3_800)).toBe('3,800');
      expect(formatCompact(9_999.4)).toBe('9,999');
      expect(formatCompact(9_999.6)).toBe('9,999');
    });

    it('formats K, M, B with 3 significant digits and scientific notation from 1e12', () => {
      expect(formatCompact(12_400)).toBe('12.4K');
      expect(formatCompact(45_000)).toBe('45.0K');
      expect(formatCompact(120_000)).toBe('120K');
      expect(formatCompact(1_850_000)).toBe('1.85M');
      expect(formatCompact(4_200_000_000)).toBe('4.20B');
      expect(formatCompact(1.2e12)).toBe('1.2E12');
      expect(formatCompact(4.5e15)).toBe('4.5E15');
    });

    it('rounds down, so a number never reads as more than it is', () => {
      expect(formatCompact(99_960)).toBe('99.9K');
      expect(formatCompact(999_999)).toBe('999K');
      expect(formatCompact(9_996_000)).toBe('9.99M');
      expect(formatCompact(999_999_999)).toBe('999M');
      expect(formatCompact(999_999_999_999)).toBe('999B');
      expect(formatCompact(9.96e12)).toBe('9.9E12');
      // 1.15 * 100 is 114.99 in floating point.
      expect(formatCompact(1_150_000)).toBe('1.15M');
    });

    it('is never longer than 7 characters for values up to 1e99', () => {
      for (let exp = 0; exp <= 99; exp++) {
        for (const mult of [1, 1.85, 4.2, 9.94, 9.99]) {
          const val = mult * 10 ** exp;
          if (val > 1e99) continue;
          const out = formatCompact(val);
          expect(out.length, `${val} -> ${out}`).toBeLessThanOrEqual(7);
        }
      }
      expect(formatCompact(1e99)).toBe('1.0E99');
      expect(formatCompact(1e99).length).toBeLessThanOrEqual(7);
    });
  });
});

describe('metaProfile', () => {
  describe('starterRelics and unlockedRelics', () => {
    it('returns exactly 16 starter relics excluding the 14 feat relics, in catalog order', () => {
      const starters = starterRelics();
      expect(starters).toHaveLength(16);
      const featRelics = new Set(FEAT_ORDER.map((id) => FEATS[id].relic));
      for (const id of starters) expect(featRelics.has(id)).toBe(false);
      expect(starters).toEqual(RELIC_ORDER.filter((id) => starters.includes(id)));
    });

    it('adds earned feat relics in RELIC_ORDER order, or unlocks all when unlockAll is true', () => {
      const meta = { feats: ['high_roller', 'big_hand'] as const, unlockAll: false };
      const list = unlockedRelics({ feats: [...meta.feats], unlockAll: false });
      expect(list).toHaveLength(18);
      expect(list).toContain(FEATS.high_roller.relic);
      expect(list).toContain(FEATS.big_hand.relic);
      expect(list).toEqual(RELIC_ORDER.filter((id) => list.includes(id)));

      expect(unlockedRelics({ feats: [], unlockAll: true })).toEqual([...RELIC_ORDER]);
    });
  });

  describe('parseMeta', () => {
    it('tolerates invalid input, keeps unique known feats, and requires exact true for unlockAll', () => {
      expect(parseMeta(null)).toEqual(defaultMeta());
      expect(parseMeta(undefined)).toEqual(defaultMeta());
      expect(parseMeta('garbage')).toEqual(defaultMeta());
      expect(parseMeta(42)).toEqual(defaultMeta());
      expect(
        parseMeta({
          feats: ['big_hand', 'unknown_feat', 123, 'big_hand', 'high_roller'],
          unlockAll: 'true',
        }),
      ).toEqual({
        feats: ['big_hand', 'high_roller'],
        unlockAll: false,
      });
      expect(parseMeta({ feats: [], unlockAll: true })).toEqual({ feats: [], unlockAll: true });
    });
  });

  describe('newFeats', () => {
    it('is pure, skips already-earned feats, and returns results in FEAT_ORDER order', () => {
      const meta = { feats: ['high_roller'] as const, unlockAll: false };
      const state = run({ gold: 50, stats: { ...run().stats, cheatsUsed: 8 } });
      const events: GameEvent[] = [{ type: 'scored', result: dummyScore(10_000), score: 10_000 }];

      const earned = newFeats({ feats: [...meta.feats], unlockAll: false }, state, events);
      expect(earned).toEqual(['big_hand', 'card_sharp']);
    });

    it('evaluates all 14 feat conditions accurately', () => {
      const empty = defaultMeta();
      const base = run();

      // 1. big_hand
      expect(
        newFeats(empty, base, [{ type: 'scored', result: dummyScore(9_999), score: 9_999 }]),
      ).not.toContain('big_hand');
      expect(
        newFeats(empty, base, [{ type: 'scored', result: dummyScore(10_000), score: 10_000 }]),
      ).toContain('big_hand');

      // 2. glass_breaker
      expect(
        newFeats(empty, run({ stats: { ...base.stats, glassShattered: 2 } }), []),
      ).not.toContain('glass_breaker');
      expect(
        newFeats(empty, run({ stats: { ...base.stats, glassShattered: 3 } }), []),
      ).toContain('glass_breaker');

      // 3. audit_survivor
      expect(
        newFeats(empty, run({ stats: { ...base.stats, auditsSurvived: 1 } }), []),
      ).toContain('audit_survivor');

      // 4. hand_master
      expect(
        newFeats(empty, run({ handLevels: { ...base.handLevels, pair: 4 } }), []),
      ).not.toContain('hand_master');
      expect(
        newFeats(empty, run({ handLevels: { ...base.handLevels, pair: 5 } }), []),
      ).toContain('hand_master');

      // 5. four_faces (ignores temp and hexed dice)
      const sculpted = createDie(1, 'ivory');
      applyForge(sculpted, { kind: 'carve', dieId: 1, slot: 0, value: 6 });
      applyForge(sculpted, { kind: 'carve', dieId: 1, slot: 1, value: 6 });
      applyForge(sculpted, { kind: 'carve', dieId: 1, slot: 2, value: 6 });
      expect(newFeats(empty, run({ dice: [sculpted] }), [])).toContain('four_faces');

      const tempSculpted = { ...sculpted, temp: true };
      expect(newFeats(empty, run({ dice: [tempSculpted] }), [])).not.toContain('four_faces');

      const hexedSculpted = createDie(2, 'ivory');
      hexDie(hexedSculpted);
      hexedSculpted.faces.forEach((f) => {
        f.value = 6;
      });
      expect(newFeats(empty, run({ dice: [hexedSculpted] }), [])).not.toContain('four_faces');

      // 6. first_hand (round_cleared sweep > 0 OR victory with handsLeft === 3)
      expect(
        newFeats(empty, base, [{ type: 'round_cleared', payout: dummyPayout(0) }]),
      ).not.toContain('first_hand');
      expect(
        newFeats(empty, base, [{ type: 'round_cleared', payout: dummyPayout(2) }]),
      ).toContain('first_hand');
      expect(newFeats(empty, run({ handsLeft: 2 }), [{ type: 'victory' }])).not.toContain(
        'first_hand',
      );
      expect(newFeats(empty, run({ handsLeft: 3 }), [{ type: 'victory' }])).toContain('first_hand');

      // 7-9. win_mint / win_gold / win_cursed
      expect(newFeats(empty, run({ won: true, stake: 'ivory' }), [])).toEqual([]);
      expect(newFeats(empty, run({ won: false, stake: 'mint' }), [])).not.toContain('win_mint');
      expect(newFeats(empty, run({ won: true, stake: 'mint' }), [])).toEqual(['win_mint']);
      expect(newFeats(empty, run({ won: true, stake: 'gold' }), [])).toEqual(['win_gold']);
      expect(newFeats(empty, run({ won: true, stake: 'cursed' }), [])).toEqual(['win_cursed']);

      // 10. endless_ten
      expect(newFeats(empty, run({ round: 10, phase: 'stage' }), [])).not.toContain('endless_ten');
      expect(newFeats(empty, run({ round: 9, phase: 'playing' }), [])).not.toContain('endless_ten');
      expect(newFeats(empty, run({ round: 10, phase: 'playing' }), [])).toContain('endless_ten');

      // 11. card_sharp
      expect(
        newFeats(empty, run({ stats: { ...base.stats, cheatsUsed: 7 } }), []),
      ).not.toContain('card_sharp');
      expect(
        newFeats(empty, run({ stats: { ...base.stats, cheatsUsed: 8 } }), []),
      ).toContain('card_sharp');

      // 12. full_house_relics (accounts for smuggled slots)
      expect(
        newFeats(empty, run({ relics: relics('crown', 'scales', 'magnet', 'padlock', 'clover') }), []),
      ).toContain('full_house_relics');
      expect(
        newFeats(
          empty,
          run({ relics: relics('crown:smuggled', 'scales', 'magnet', 'padlock', 'clover') }),
          [],
        ),
      ).not.toContain('full_house_relics');

      // 13. straight_run
      expect(
        newFeats(empty, run({ stats: { ...base.stats, straights: 2 } }), []),
      ).not.toContain('straight_run');
      expect(
        newFeats(empty, run({ stats: { ...base.stats, straights: 3 } }), []),
      ).toContain('straight_run');

      // 14. high_roller
      expect(newFeats(empty, run({ gold: 39 }), [])).not.toContain('high_roller');
      expect(newFeats(empty, run({ gold: 40 }), [])).toContain('high_roller');
    });
  });
});

const act = (state: RunState, action: RunAction) => applyAction(state, action);

/** Clears the current round with one easy hand and walks through the shop to the next stage. */
function clearAndShop(state: RunState): RunState {
  let next = act(state, { type: 'PLAY_ROUND' }).state;
  next = act({ ...next, dice: ivory(6, 6), rolled: true, goal: 10 }, { type: 'KEEP' }).state;
  if (next.stash) next = act(next, { type: 'CLAIM_STASH', choice: 'gold' }).state;
  next = act(next, { type: next.phase === 'victory' ? 'ENTER_ENDLESS' : 'COLLECT' }).state;
  return act(next, { type: 'NEXT_ROUND' }).state;
}

describe('big hands', () => {
  const clear = (goal: number, handsLeft = 4) =>
    act(rolledRun(ivory(6, 6), { goal, handsLeft }), { type: 'KEEP' }).state.payout;
  const [scored] = act(rolledRun(ivory(6, 6), { goal: 1e9 }), { type: 'KEEP' }).events;
  const total = scored?.type === 'scored' ? scored.result.total : 0;

  it('First-Hand Sweep pays $3 for clearing with the first hand only', () => {
    expect(clear(total)?.sweep).toBe(3);
    expect(clear(total, 3)?.sweep).toBe(0);
  });

  it('Overkill pays $4 from exactly twice the goal, on any hand', () => {
    expect(clear(total / 2)?.overkill).toBe(4);
    expect(clear(total / 2, 2)).toMatchObject({ overkill: 4, sweep: 0 });
    expect(clear(total / 2 + 1)?.overkill).toBe(0);
  });

  it('both together are part of what COLLECT pays', () => {
    const cleared = act(rolledRun(ivory(6, 6), { goal: total / 2, gold: 0 }), { type: 'KEEP' }).state;
    expect(cleared.payout).toMatchObject({ sweep: 3, overkill: 4 });
    expect(act(cleared, { type: 'COLLECT' }).state.gold).toBe(cleared.payout!.total);
  });
});

describe('endless run', () => {
  it('goes on from the victory at round 8 through round 20 with rising goals and a boss every third round', () => {
    let state: RunState = { ...createRun({ seed: 'ENDLESS', deck: 'street_hustler', stake: 'ivory' }), round: 8 };
    const seen: [round: number, goal: number, boss: string | null, skippable: boolean][] = [];
    while (state.round < 20) {
      state = clearAndShop(state);
      expect(state.phase).toBe('stage');
      seen.push([state.round, state.goal, roundDef(state.round).boss, state.stage?.tag !== null]);
    }
    expect(state.won).toBe(true);
    expect(seen.map(([round]) => round)).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(seen.slice(0, 6).map(([, goal]) => goal)).toEqual([45e3, 120e3, 350e3, 1.2e6, 5e6, 25e6]);
    for (const [round, goal, boss, skippable] of seen) {
      expect(goal).toBe(goalFor(round, 'ivory'));
      expect(boss !== null).toBe([11, 14, 17, 20].includes(round));
      expect(skippable).toBe(boss === null);
    }
  });

  it('keeps the win on the books when the endless run finally busts', () => {
    const profile = defaultProfile();
    const won = act(rolledRun(ivory(6, 6), { goal: 10, round: 8 }), { type: 'KEEP' }).state;
    expect(won.phase).toBe('victory');
    recordResult(profile, won);
    const lost = act(rolledRun(ivory(1, 2), { round: 12, won: true, handsLeft: 1, goal: 1e9 }), { type: 'KEEP' }).state;
    expect(lost.phase).toBe('bust');
    recordResult(profile, lost);
    expect(profile).toMatchObject({ runs: 1, wins: 1, bestRound: 12 });
    expect(profile.cleared.street_hustler).toEqual(['ivory']);
  });
});

describe('relics and saves', () => {
  const memory = (data: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } => ({
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => void (data[key] = value),
    removeItem: (key) => void delete data[key],
  });

  it('a run only ever offers relics that are unlocked', () => {
    const pool = starterRelics();
    let state = createRun({ seed: 'POOL', deck: 'street_hustler', stake: 'ivory', relicPool: pool });
    for (let i = 0; i < 6; i++) {
      let shop = act(state, { type: 'PLAY_ROUND' }).state;
      shop = act({ ...shop, dice: ivory(6, 6), rolled: true, goal: 10 }, { type: 'KEEP' }).state;
      shop = act(shop, { type: 'COLLECT' }).state;
      for (const offer of shop.shop!.relics) expect(pool).toContain(offer.id);
      state = act(shop, { type: 'NEXT_ROUND' }).state;
    }
  });

  it('discards a version 1 run without crashing and keeps the old codex and settings', () => {
    const v1Run = {
      version: 1,
      seed: 'OLD',
      phase: 'playing',
      round: 3,
      dice: [{ id: 1, material: 'ivory', face: 6, locked: false }],
      relics: ['crown'],
    };
    const store = new SaveStore(
      memory({
        'crooked-pips.run': JSON.stringify(v1Run),
        'crooked-pips.settings': JSON.stringify({ sfx: 0.2, speed: 4 }),
        'crooked-pips.profile': JSON.stringify({ relics: ['crown'], runs: 7, wins: 2, bestScore: 900 }),
      }),
    );
    expect(store.loadRun()).toBeNull();
    expect(store.loadSettings(false)).toMatchObject({ sfx: 0.2, speed: 4 });
    expect(store.loadProfile()).toMatchObject({
      relics: ['crown'],
      runs: 7,
      wins: 2,
      bestScore: 900,
      meta: defaultMeta(),
    });
  });

  it('saves a version 2 run and its unlocks, and never offers a finished one', () => {
    const backing = memory();
    const store = new SaveStore(backing);
    const playing = act(createRun({ seed: 'V2', deck: 'glass_cannon', stake: 'gold' }), { type: 'PLAY_ROUND' }).state;
    store.saveRun(playing);
    expect(backing.data['crooked-pips.run']).toBe(serializeRun(playing));
    expect(store.loadRun()).toEqual(playing);

    const profile = { ...defaultProfile(), meta: { feats: ['big_hand' as const], unlockAll: true } };
    store.saveProfile(profile);
    expect(store.loadProfile()).toEqual(profile);

    store.saveRun({ ...playing, phase: 'bust' });
    expect(store.loadRun()).toBeNull();
  });
});

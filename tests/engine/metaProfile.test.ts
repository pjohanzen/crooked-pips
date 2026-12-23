import { describe, expect, it } from 'vitest';
import { RELIC_ORDER } from '../../src/engine/catalog';
import { createDie, hexDie } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import {
  FEATS,
  FEAT_ORDER,
  defaultMeta,
  newFeats,
  parseMeta,
  starterRelics,
  unlockedRelics,
} from '../../src/engine/metaProfile';
import type { GameEvent, Payout, ScoreResult } from '../../src/types';
import { relics, run } from '../helpers';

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

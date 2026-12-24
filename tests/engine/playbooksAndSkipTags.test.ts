import { describe, expect, it } from 'vitest';
import { HANDS, HAND_ORDER, handBase, roundDef } from '../../src/engine/catalog';
import { applyAction, createRun, previewHand } from '../../src/engine/runMachine';
import type { HandRank, RunState, ShopState, SkipTagId } from '../../src/types';
import { ivory, rolledRun as helperRolledRun, run } from '../helpers';

const shopState = (patch: Partial<ShopState> = {}): ShopState => ({
  relics: [
    { id: 'magnet', price: 5, sold: false, edition: null },
    { id: 'scales', price: 6, sold: false, edition: null },
  ],
  cheats: [
    { id: 'wax_seal', price: 5, sold: false },
    { id: 'mercury_vial', price: 3, sold: false },
  ],
  die: { id: 'glass', price: 6, sold: false, edition: null },
  playbooks: [
    { id: 'pair', price: HANDS.pair.playbookPrice, sold: false },
    { id: 'large_straight', price: HANDS.large_straight.playbookPrice, sold: false },
  ],
  rerollCost: 3,
  couponArmed: false,
  ...patch,
});

const stageWithTag = (tag: SkipTagId | null, patch: Partial<RunState> = {}): RunState => ({
  ...createRun({ seed: 'TAGTEST', deck: 'street_hustler', stake: 'ivory' }),
  stage: { tag },
  ...patch,
});

describe('hand level table', () => {
  it('computes pips and mult for all 10 hands at levels 1, 2 and 5', () => {
    const expected: Record<HandRank, [[number, number], [number, number], [number, number]]> = {
      high_die: [[10, 1], [25, 2], [70, 5]],
      pair: [[25, 1.5], [40, 2.5], [85, 5.5]],
      two_pair: [[45, 2], [65, 3.5], [125, 8]],
      three_kind: [[60, 2.5], [80, 4], [140, 8.5]],
      small_straight: [[80, 3], [110, 5], [200, 11]],
      full_house: [[100, 3.5], [130, 5.5], [220, 11.5]],
      large_straight: [[130, 4], [160, 6], [250, 12]],
      four_kind: [[160, 4.5], [205, 7.5], [340, 16.5]],
      five_kind: [[240, 6], [285, 9], [420, 18]],
      house_break: [[400, 8], [445, 11], [580, 20]],
    };

    for (const rank of HAND_ORDER) {
      const [l1, l2, l5] = expected[rank];
      expect(handBase(rank, 1)).toEqual({ pips: l1[0], mult: l1[1] });
      expect(handBase(rank, 2)).toEqual({ pips: l2[0], mult: l2[1] });
      expect(handBase(rank, 5)).toEqual({ pips: l5[0], mult: l5[1] });
    }
  });
});

describe('playbooks', () => {
  it('buys a playbook, levels up the hand, and updates previewHand', () => {
    const s = run({ phase: 'shop', gold: 10, shop: shopState() });
    const bought = applyAction(s, { type: 'BUY_PLAYBOOK', index: 0 });
    expect(bought.events[0]).toEqual({
      type: 'bought',
      kind: 'playbook',
      id: 'pair',
      price: 3,
      free: false,
    });
    expect(bought.state.gold).toBe(7);
    expect(bought.state.handLevels.pair).toBe(2);
    expect(bought.state.shop!.playbooks[0]!.sold).toBe(true);

    const preview = previewHand(
      helperRolledRun(ivory(5, 5, 1, 2, 3), {
        phase: 'playing',
        handLevels: bought.state.handLevels,
      }),
    );
    expect(preview).toMatchObject({ rank: 'pair', level: 2, pips: 40, mult: 2.5 });
  });

  it('works with an armed coupon', () => {
    const s = run({
      phase: 'shop',
      gold: 0,
      cheats: ['rigged_coupon'],
      shop: shopState({ couponArmed: true }),
    });
    const bought = applyAction(s, { type: 'BUY_PLAYBOOK', index: 1 });
    expect(bought.events[0]).toEqual({
      type: 'bought',
      kind: 'playbook',
      id: 'large_straight',
      price: 0,
      free: true,
    });
    expect(bought.state.handLevels.large_straight).toBe(2);
    expect(bought.state.cheats).toEqual([]);
  });
});

describe('stage flow and skip rules', () => {
  it('starts in stage, plays round, clears, shops, and enters next stage', () => {
    const initial = createRun({ seed: 'FLOW', deck: 'street_hustler', stake: 'ivory' });
    expect(initial.phase).toBe('stage');
    expect(initial.round).toBe(1);
    expect(initial.goal).toBe(300);
    expect(initial.stage?.tag).not.toBeNull();

    const playing = applyAction(initial, { type: 'PLAY_ROUND' });
    expect(playing.state.phase).toBe('playing');
    expect(playing.state.stage).toBeNull();
    expect(playing.events[0]).toEqual({ type: 'round_started', round: 1 });

    const cleared = applyAction(
      helperRolledRun(ivory(6, 6), { phase: 'playing', goal: 10 }),
      { type: 'KEEP' },
    ).state;
    const shop = applyAction(cleared, { type: 'COLLECT' }).state;
    const nextStage = applyAction(shop, { type: 'NEXT_ROUND' });
    expect(nextStage.state.phase).toBe('stage');
    expect(nextStage.state.round).toBe(2);
    expect(nextStage.events).toEqual([{ type: 'stage_opened', round: 2 }]);
  });

  it('denies skipping boss rounds (4, 6 and 8) and allows skipping round 7', () => {
    const openRoundStage = (round: number): RunState => {
      const s = run({ phase: 'shop', round: round - 1, shop: shopState() });
      return applyAction(s, { type: 'NEXT_ROUND' }).state;
    };

    for (const bossRound of [4, 6, 8]) {
      const stage = openRoundStage(bossRound);
      expect(roundDef(bossRound).boss).toBe(true);
      expect(stage.stage).toEqual({ tag: null });
      const res = applyAction(stage, { type: 'SKIP_ROUND' });
      expect(res.events[0]).toEqual({ type: 'denied', reason: 'Bosses cannot be skipped' });
    }

    const r7 = openRoundStage(7);
    expect(roundDef(7).boss).toBe(false);
    expect(r7.stage?.tag).not.toBeNull();
    const skipped = applyAction(r7, { type: 'SKIP_ROUND' });
    expect(skipped.state.round).toBe(8);
    expect(skipped.state.phase).toBe('stage');
    expect(skipped.events.map((e) => e.type)).toEqual(['tag_claimed', 'stage_opened']);
  });

  it('blocks COLLECT while stash is unclaimed and supports ENTER_ENDLESS from victory', () => {
    const withStash = run({
      phase: 'round_clear',
      payout: { base: 4, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 4 },
      stash: { relic: null },
    });
    expect(applyAction(withStash, { type: 'COLLECT' }).events[0]).toEqual({
      type: 'denied',
      reason: 'Claim the stash first',
    });

    // Clear round 8 -> victory (no stash), then ENTER_ENDLESS -> shop -> NEXT_ROUND -> stage 9
    const r8 = helperRolledRun(ivory(6, 6), { phase: 'playing', round: 8, goal: 10, gold: 5 });
    const win = applyAction(r8, { type: 'KEEP' }).state;
    expect(win.phase).toBe('victory');
    expect(win.won).toBe(true);
    expect(win.stash).toBeNull();

    const endlessShop = applyAction(win, { type: 'ENTER_ENDLESS' });
    expect(endlessShop.state.phase).toBe('shop');
    expect(endlessShop.state.gold).toBeGreaterThan(5);
    expect(endlessShop.state.shop).not.toBeNull();

    const r9Stage = applyAction(endlessShop.state, { type: 'NEXT_ROUND' }).state;
    expect(r9Stage.phase).toBe('stage');
    expect(r9Stage.round).toBe(9);

    // Clearing round 9 goes to round_clear, never victory
    const r9Clear = applyAction(
      helperRolledRun(ivory(6, 6), { phase: 'playing', round: 9, won: true, goal: 10 }),
      { type: 'KEEP' },
    ).state;
    expect(r9Clear.phase).toBe('round_clear');
  });
});

describe('all 6 skip tags', () => {
  it('tag_vault doubles gold up to +$25', () => {
    const low = applyAction(stageWithTag('tag_vault', { gold: 12 }), { type: 'SKIP_ROUND' });
    expect(low.state.gold).toBe(24);
    expect(low.state.stats.roundsSkipped).toBe(1);
    expect(low.events[0]).toMatchObject({ type: 'tag_claimed', tag: 'tag_vault', gold: 12 });

    const capped = applyAction(stageWithTag('tag_vault', { gold: 40 }), { type: 'SKIP_ROUND' });
    expect(capped.state.gold).toBe(65);
    expect(capped.events[0]).toMatchObject({ type: 'tag_claimed', tag: 'tag_vault', gold: 25 });
  });

  it('tag_forge opens 2 free forge actions on the next stage, closed by FORGE_DONE or PLAY_ROUND', () => {
    const skipped = applyAction(stageWithTag('tag_forge'), { type: 'SKIP_ROUND' });
    expect(skipped.state.phase).toBe('stage');
    expect(skipped.state.forge).toEqual({ free: 2 });

    const done = applyAction(skipped.state, { type: 'FORGE_DONE' });
    expect(done.state.forge).toBeNull();

    const played = applyAction(skipped.state, { type: 'PLAY_ROUND' });
    expect(played.state.phase).toBe('playing');
    expect(played.state.forge).toBeNull();
  });

  it('tag_playbook upgrades Pair & Two Pair on a fresh run, or top 2 played hands (weaker first on ties)', () => {
    const fresh = applyAction(stageWithTag('tag_playbook'), { type: 'SKIP_ROUND' });
    expect(fresh.events[0]).toMatchObject({
      type: 'tag_claimed',
      tag: 'tag_playbook',
      ranks: ['pair', 'two_pair'],
    });
    expect(fresh.state.handLevels.pair).toBe(3);
    expect(fresh.state.handLevels.two_pair).toBe(3);

    const played = stageWithTag('tag_playbook');
    played.stats.handCounts.full_house = 3;
    played.stats.handCounts.high_die = 2;
    played.stats.handCounts.three_kind = 2;
    const res = applyAction(played, { type: 'SKIP_ROUND' });
    expect(res.events[0]).toMatchObject({
      type: 'tag_claimed',
      tag: 'tag_playbook',
      ranks: ['full_house', 'high_die'],
    });
    expect(res.state.handLevels.full_house).toBe(3);
    expect(res.state.handLevels.high_die).toBe(3);
  });

  it('tag_cooloff resets Heat to 0 and adds up to 2 cheats into free slots', () => {
    const s = stageWithTag('tag_cooloff', { cheats: ['wax_seal', 'wax_seal', 'wax_seal'] });
    s.heat.value = 75;
    const res = applyAction(s, { type: 'SKIP_ROUND' });
    expect(res.state.heat.value).toBe(0);
    expect(res.state.cheats).toHaveLength(4);
    expect(res.events[0]).toMatchObject({ type: 'tag_claimed', tag: 'tag_cooloff' });
    if (res.events[0]?.type === 'tag_claimed') {
      expect(res.events[0].cheats).toHaveLength(1);
    }
  });

  it('tag_paradox makes the first shop relic Paradox at $0 and survives a reroll while unsold', () => {
    const skipped = applyAction(stageWithTag('tag_paradox'), { type: 'SKIP_ROUND' }).state;
    expect(skipped.tags).toEqual(['tag_paradox']);

    const cleared: RunState = {
      ...skipped,
      phase: 'round_clear',
      gold: 20,
      payout: { base: 4, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 4 },
    };
    const shop = applyAction(cleared, { type: 'COLLECT' }).state;
    expect(shop.tags).toEqual([]);
    const freeOffer = shop.shop!.relics[0]!;
    expect(freeOffer.edition).toBe('paradox');
    expect(freeOffer.price).toBe(0);

    const rerolled = applyAction(shop, { type: 'REROLL_SHOP' }).state;
    expect(rerolled.shop!.relics[0]).toEqual(freeOffer);
    expect(rerolled.shop!.relics[1]!.id).not.toBe(freeOffer.id);
  });

  it('tag_clearance discounts all shop offers > $1 to $1 through rerolls, without changing reroll cost or free paradox', () => {
    const s = stageWithTag('tag_clearance', { tags: ['tag_paradox'] });
    const skipped = applyAction(s, { type: 'SKIP_ROUND' }).state;
    const cleared: RunState = {
      ...skipped,
      phase: 'round_clear',
      gold: 20,
      payout: { base: 4, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 4 },
    };
    const shop = applyAction(cleared, { type: 'COLLECT' }).state;
    expect(shop.shop!.relics[0]!.price).toBe(0); // free paradox stays 0
    expect(shop.shop!.relics[1]!.price).toBe(1);
    expect(shop.shop!.cheats.every((c) => c.price === 1)).toBe(true);
    expect(shop.shop!.die.price).toBe(1);
    expect(shop.shop!.playbooks.every((p) => p.price === 1)).toBe(true);
    expect(shop.shop!.rerollCost).toBe(3); // reroll cost unaffected

    const rerolled = applyAction(shop, { type: 'REROLL_SHOP' }).state;
    expect(rerolled.shop!.relics[0]!.price).toBe(0);
    expect(rerolled.shop!.relics[1]!.price).toBe(1);
    expect(rerolled.shop!.cheats.every((c) => c.price === 1)).toBe(true);
    expect(rerolled.shop!.die.price).toBe(1);
    expect(rerolled.shop!.playbooks.every((p) => p.price === 1)).toBe(true);

    // Leaving shop consumes tag_clearance
    const nextStage = applyAction(rerolled, { type: 'NEXT_ROUND' }).state;
    expect(nextStage.tags).toEqual([]);
  });
});

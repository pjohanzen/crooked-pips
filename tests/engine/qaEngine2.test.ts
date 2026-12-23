import { describe, expect, it } from 'vitest';
import { CHEAT_ORDER, DECK_ORDER, HANDS, HAND_ORDER, STAKES, STAKE_ORDER, goalFor, handBase, roundDef } from '../../src/engine/catalog';
import { createHeat, heatMult, heatTier } from '../../src/engine/heat';
import { maxRelics } from '../../src/engine/relics';
import { Rng } from '../../src/engine/rng';
import { applyAction, createRun, deserializeRun, rerollsPerHand, serializeRun } from '../../src/engine/runMachine';
import type { AuditKind, CheatId, FaceSlot, HandRank, PipFace, RunAction, RunPhase, RunState, ShopState } from '../../src/types';
import { ivory, relics, rolledRun, run } from '../helpers';

const shopStock = (patch: Partial<ShopState> = {}): ShopState => ({
  relics: [{ id: 'magnet', price: 5, sold: false, edition: null }, { id: 'scales', price: 6, sold: false, edition: null }],
  cheats: [{ id: 'mercury_vial', price: 3, sold: false }, { id: 'wax_seal', price: 5, sold: false }],
  die: { id: 'glass', price: 6, sold: false, edition: null },
  playbooks: [{ id: 'pair', price: 3, sold: false }, { id: 'four_kind', price: 4, sold: false }],
  rerollCost: 3,
  couponArmed: false,
  ...patch,
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) {
      deepFreeze(v);
    }
  }
  return value;
}

// ============================================================================
// 6. HEAT, AUDITS, STASH, BRIBE, HEAT SINK
// ============================================================================
describe('6. heat, audits, stash, bribe, and heat_sink', () => {
  it('checks exact tier borders 49/50/79/80/99/100 and clamping 0..100 with Cursed +25%', () => {
    expect(heatTier(49)).toBe('cool');
    expect(heatMult(49)).toBe(1);
    expect(heatTier(50)).toBe('hot');
    expect(heatMult(50)).toBe(1.5);
    expect(heatTier(79)).toBe('hot');
    expect(heatMult(79)).toBe(1.5);
    expect(heatTier(80)).toBe('blazing');
    expect(heatMult(80)).toBe(2.5);
    expect(heatTier(99)).toBe('blazing');
    expect(heatMult(99)).toBe(2.5);
    expect(heatTier(100)).toBe('blazing');
    expect(heatMult(100)).toBe(2.5);

    // Clamp at 0 on honest vent from 5
    const low = rolledRun(ivory(2, 3, 4, 6, 6), {
      goal: 1e9,
      heat: { ...createHeat(), value: 5 },
    });
    expect(applyAction(low, { type: 'KEEP' }).state.heat.value).toBe(0);

    // Cursed Stake +25%: 1 cheat = +22.5, clamped at 100 from 90
    const cursed = rolledRun(ivory(2, 3, 4, 5, 6), {
      stake: 'cursed',
      cheats: ['mercury_vial'],
      heat: { ...createHeat(), value: 90 },
    });
    const res = applyAction(cursed, { type: 'USE_CHEAT', slot: 0, dieId: 1, delta: 1 });
    expect(res.state.heat.value).toBe(100);
  });

  it('watched_hands blocks every one of the 6 cheats, including wax_seal and rigged_coupon', () => {
    const allCheats: readonly CheatId[] = CHEAT_ORDER;
    for (const cheat of allCheats) {
      const s = rolledRun(ivory(2, 3, 4, 5, 6), {
        cheats: [cheat],
        heat: { ...createHeat(), value: 100, audit: 'watched_hands' },
      });
      const res = applyAction(s, { type: 'USE_CHEAT', slot: 0, dieId: 1, delta: 1 });
      expect(res.events[0]?.type).toBe('denied');
      expect(res.state).toBe(s);
    }
  });

  it('bribe works during an active audit (venting heat without lifting audit), respects $3/$1, once/round, and gold check', () => {
    const audited = rolledRun(ivory(5, 5), {
      gold: 3,
      heat: { ...createHeat(), value: 100, audit: 'watched_hands' },
    });
    const bribed = applyAction(audited, { type: 'BRIBE' });
    expect(bribed.events).toEqual([
      { type: 'bribed', cost: 3 },
      { type: 'heat', from: 100, to: 65, reason: 'bribe' },
    ]);
    expect(bribed.state.gold).toBe(0);
    expect(bribed.state.heat.audit).toBe('watched_hands'); // audit remains until round end

    // Second bribe in same round denied even with gold
    const again = applyAction({ ...bribed.state, gold: 10 }, { type: 'BRIBE' });
    expect(again.events[0]?.type).toBe('denied');

    // Too little gold ($2 without bribe_pouch)
    const broke = applyAction({ ...audited, gold: 2 }, { type: 'BRIBE' });
    expect(broke.events[0]?.type).toBe('denied');

    // Confiscated bribe_pouch does NOT reduce bribe cost to $1
    const confPouch = relics('bribe_pouch');
    confPouch[0]!.confiscated = true;
    const confBribe = applyAction({ ...audited, gold: 1, relics: confPouch }, { type: 'BRIBE' });
    expect(confBribe.events[0]?.type).toBe('denied');
  });

  it('stash cannot be claimed twice and blocks relic choice when slots are full', () => {
    const full = run({
      phase: 'round_clear',
      gold: 10,
      relics: relics('crown', 'scales', 'magnet', 'padlock', 'clover'),
      payout: { base: 4, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 4 },
      stash: { relic: { id: 'hourglass', edition: 'paradox' } },
    });
    const deniedRelic = applyAction(full, { type: 'CLAIM_STASH', choice: 'relic' });
    expect(deniedRelic.events[0]?.type).toBe('denied');
    expect(deniedRelic.state).toBe(full);

    const claimedGold = applyAction(full, { type: 'CLAIM_STASH', choice: 'gold' });
    expect(claimedGold.state.gold).toBe(22);
    expect(claimedGold.state.stash).toBeNull();

    // Second claim denied
    const twice = applyAction(claimedGold.state, { type: 'CLAIM_STASH', choice: 'gold' });
    expect(twice.events[0]?.type).toBe('denied');
    expect(twice.state).toBe(claimedGold.state);
  });

  it('lifts every audit kind at round end and resets heat_sink for the next round', () => {
    const kinds: AuditKind[] = ['audited_goal', 'confiscated_relic', 'watched_hands'];
    for (const kind of kinds) {
      const owned = relics('crown', 'heat_sink');
      if (kind === 'confiscated_relic') owned[0]!.confiscated = true;
      const s = rolledRun(ivory(6, 6), {
        goal: 10,
        relics: owned,
        heat: { value: 100, audit: kind, bribed: true, sinkUsed: true, cheatsThisHand: 0 },
      });
      const cleared = applyAction(s, { type: 'KEEP' }).state;
      expect(cleared.heat.audit).toBeNull();
      expect(cleared.heat.value).toBe(25);
      expect(cleared.relics[0]!.confiscated).toBe(false);

      const claimed = applyAction(cleared, { type: 'CLAIM_STASH', choice: 'gold' }).state;
      const shop = applyAction(claimed, { type: 'COLLECT' }).state;
      const stage = applyAction(shop, { type: 'NEXT_ROUND' }).state;
      const nextPlaying = applyAction(stage, { type: 'PLAY_ROUND' }).state;
      expect(nextPlaying.heat.sinkUsed).toBe(false);
      expect(nextPlaying.heat.bribed).toBe(false);
    }
  });
});

// ============================================================================
// 7. PLAYBOOKS & SKIP TAGS
// ============================================================================
describe('7. playbooks and skip tags', () => {
  it('computes exact handBase per-level steps and level 20 for all 10 hand ranks', () => {
    // Hand-calculated from spec: base + 19 * step
    const l20: Record<HandRank, { pips: number; mult: number }> = {
      high_die: { pips: 10 + 19 * 15, mult: 1 + 19 * 1 },
      pair: { pips: 25 + 19 * 15, mult: 1.5 + 19 * 1 },
      two_pair: { pips: 45 + 19 * 20, mult: 2 + 19 * 1.5 },
      three_kind: { pips: 60 + 19 * 20, mult: 2.5 + 19 * 1.5 },
      small_straight: { pips: 80 + 19 * 30, mult: 3 + 19 * 2 },
      full_house: { pips: 100 + 19 * 30, mult: 3.5 + 19 * 2 },
      large_straight: { pips: 130 + 19 * 30, mult: 4 + 19 * 2 },
      four_kind: { pips: 160 + 19 * 45, mult: 4.5 + 19 * 3 },
      five_kind: { pips: 240 + 19 * 45, mult: 6 + 19 * 3 },
      house_break: { pips: 400 + 19 * 45, mult: 8 + 19 * 3 },
    };

    for (const rank of HAND_ORDER) {
      expect(handBase(rank, 20)).toEqual(l20[rank]);
      // Verify step = base(2) - base(1)
      const b1 = handBase(rank, 1);
      const b2 = handBase(rank, 2);
      expect(b2.pips - b1.pips).toBe(HANDS[rank].levelPips);
      expect(b2.mult - b1.mult).toBe(HANDS[rank].levelMult);
    }
  });

  it('stacks two different skip tags in a row and preserves clearance + paradox across rerolls (until paradox is bought)', () => {
    const s0 = createRun({ seed: 'STACKTAG', deck: 'street_hustler', stake: 'ivory' });
    s0.stage = { tag: 'tag_paradox' };
    const s1 = applyAction(s0, { type: 'SKIP_ROUND' }).state;
    expect(s1.round).toBe(2);
    expect(s1.tags).toEqual(['tag_paradox']);

    const s1b: RunState = { ...s1, stage: { tag: 'tag_clearance' } };
    const s2 = applyAction(s1b, { type: 'SKIP_ROUND' }).state;
    expect(s2.round).toBe(3);
    expect(s2.tags).toEqual(['tag_paradox', 'tag_clearance']);

    // Clear R3 and enter shop
    const playing = applyAction(s2, { type: 'PLAY_ROUND' }).state;
    const cleared = applyAction(
      { ...playing, dice: ivory(6, 6), rolled: true, goal: 10, gold: 20 },
      { type: 'KEEP' },
    ).state;
    const shop = applyAction(cleared, { type: 'COLLECT' }).state;
    expect(shop.shop!.relics[0]).toMatchObject({ edition: 'paradox', price: 0 });
    expect(shop.shop!.relics[1]!.price).toBe(1);

    // Reroll once without buying paradox: paradox stays at slot 0 ($0), clearance stays ($1)
    const r1 = applyAction(shop, { type: 'REROLL_SHOP' }).state;
    expect(r1.shop!.relics[0]).toEqual(shop.shop!.relics[0]);
    expect(r1.shop!.relics[1]!.price).toBe(1);
    expect(r1.shop!.rerollCost).toBe(4);

    // Buy the free paradox relic, then reroll: no new free paradox, clearance still $1
    const bought = applyAction(r1, { type: 'BUY_RELIC', index: 0 }).state;
    const r2 = applyAction(bought, { type: 'REROLL_SHOP' }).state;
    expect(r2.shop!.relics.every((r) => r.price === 1)).toBe(true);
  });

  it('two tag_paradox tags in a row give two free Paradox relics', () => {
    const s0 = createRun({ seed: 'TWOPARADOX', deck: 'street_hustler', stake: 'ivory' });
    s0.stage = { tag: 'tag_paradox' };
    const s1 = applyAction(s0, { type: 'SKIP_ROUND' }).state;
    const s2 = applyAction({ ...s1, stage: { tag: 'tag_paradox' } }, { type: 'SKIP_ROUND' }).state;
    expect(s2.tags).toEqual(['tag_paradox', 'tag_paradox']);

    const cleared: RunState = {
      ...s2,
      phase: 'round_clear',
      payout: { base: 4, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 4 },
    };
    const shop = applyAction(cleared, { type: 'COLLECT' }).state;
    const free = (state: RunState): string[] =>
      state.shop!.relics.filter((r) => r.edition === 'paradox' && r.price === 0).map((r) => r.id);
    expect(free(shop)).toHaveLength(2);
    expect(shop.tags).toEqual([]);

    // A third tag finds no room on the shelf and waits. Rerolls keep what was promised.
    const crowded = applyAction({ ...cleared, gold: 50, tags: ['tag_paradox', 'tag_paradox', 'tag_paradox'] }, { type: 'COLLECT' }).state;
    expect(crowded.tags).toEqual(['tag_paradox']);
    const rerolled = applyAction(crowded, { type: 'REROLL_SHOP' }).state;
    expect(free(rerolled)).toEqual(free(crowded));
  });
});

// ============================================================================
// 8. STAKES, FLOW & WRONG-PHASE MATRIX
// ============================================================================
describe('8. stakes, flow, and wrong-phase rejection matrix', () => {
  it('enforces stake inheritance for goals, rerolls, and shop reroll cost', () => {
    // Goals R1: ivory 300, mint 375, gold 450, cursed 585
    expect(goalFor(1, 'ivory')).toBe(300);
    expect(goalFor(1, 'mint')).toBe(375);
    expect(goalFor(1, 'gold')).toBe(450);
    expect(goalFor(1, 'cursed')).toBe(585);

    // Rerolls per hand & shop reroll cost
    const cases: Array<[typeof STAKE_ORDER[number], number, number]> = [
      ['ivory', 3, 3],
      ['mint', 3, 4],
      ['gold', 2, 4],
      ['cursed', 2, 4],
    ];
    for (const [stake, rerolls, shopReroll] of cases) {
      const s = createRun({ seed: 'STAKECHK', deck: 'street_hustler', stake });
      expect(rerollsPerHand(s)).toBe(rerolls);
      expect(STAKES[stake].shopRerollCost).toBe(shopReroll);
    }

    // Endless boss every 3rd round (R11, R14, R17, R20) and non-boss rounds skippable
    for (let r = 9; r <= 20; r++) {
      const isBoss = (r - 11) >= 0 && (r - 11) % 3 === 0;
      expect(roundDef(r).boss !== null).toBe(isBoss);
    }
  });

  it('refuses every action sent in every wrong phase with the exact same state reference and no throw', () => {
    const phases: Record<RunPhase, RunState> = {
      stage: createRun({ seed: 'PHASE', deck: 'street_hustler', stake: 'ivory' }),
      playing: rolledRun(ivory(1, 2, 3, 4, 5), {
        gold: 20,
        relics: relics('crown', 'scales'),
        cheats: ['mercury_vial', 'rigged_coupon'],
        heat: { ...createHeat(), value: 50 },
      }),
      round_clear: run({
        phase: 'round_clear',
        gold: 20,
        relics: relics('crown', 'scales'),
        payout: { base: 4, hands: 1, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 5 },
      }),
      shop: run({
        phase: 'shop',
        gold: 20,
        relics: relics('crown', 'scales'),
        cheats: ['rigged_coupon'],
        shop: shopStock(),
      }),
      victory: run({
        phase: 'victory',
        won: true,
        gold: 20,
        payout: { base: 4, hands: 1, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 5 },
      }),
      bust: run({ phase: 'bust', gold: 20 }),
    };

    const allowedPhases: Array<[RunAction, readonly RunPhase[]]> = [
      [{ type: 'PLAY_ROUND' }, ['stage']],
      [{ type: 'SKIP_ROUND' }, ['stage']],
      [{ type: 'ROLL' }, ['playing']],
      [{ type: 'TOGGLE_LOCK', dieId: 1 }, ['playing']],
      [{ type: 'USE_CHEAT', slot: 0, dieId: 1, delta: 1 }, ['playing']],
      [{ type: 'KEEP' }, ['playing']],
      [{ type: 'BRIBE' }, ['playing']],
      [{ type: 'COLLECT' }, ['round_clear']],
      [{ type: 'CLAIM_STASH', choice: 'gold' }, []], // no stash in any of these fixtures
      [{ type: 'BUY_RELIC', index: 0 }, ['shop']],
      [{ type: 'BUY_CHEAT', index: 0 }, ['shop']],
      [{ type: 'BUY_DIE', dieId: 1 }, ['shop']],
      [{ type: 'BUY_PLAYBOOK', index: 0 }, ['shop']],
      [{ type: 'SELL_RELIC', slot: 0 }, ['shop']],
      [{ type: 'TOGGLE_COUPON' }, ['shop']],
      [{ type: 'REROLL_SHOP' }, ['shop']],
      [{ type: 'NEXT_ROUND' }, ['shop']],
      [{ type: 'FORGE', op: { kind: 'carve', dieId: 1, slot: 0, value: 6 } }, ['shop']],
      [{ type: 'FORGE_DONE' }, []], // no free forge open
      [{ type: 'MOVE_RELIC', slot: 0, to: 1 }, ['playing', 'shop']],
      [{ type: 'MOVE_DIE', dieId: 1, to: 1 }, ['playing', 'shop']],
      [{ type: 'ENTER_ENDLESS' }, ['victory']],
    ];

    for (const [phase, state] of Object.entries(phases) as Array<[RunPhase, RunState]>) {
      const frozen = deepFreeze(JSON.parse(JSON.stringify(state)) as RunState);
      for (const [action, allowed] of allowedPhases) {
        if (allowed.includes(phase)) continue;
        const res = applyAction(frozen, action);
        expect(res.events[0]?.type, `${action.type} in ${phase}`).toBe('denied');
        expect(res.state, `${action.type} in ${phase} identity`).toBe(frozen);
      }
    }
  });
});

// ============================================================================
// 9. PURITY, INVARIANTS & 3000-STEP DEEP-FREEZE FUZZ
// ============================================================================
describe('9. purity, safety invariants, and 3000-step deep-freeze fuzz', () => {
  function assertInvariants(state: RunState): void {
    expect(Number.isFinite(state.gold)).toBe(true);
    expect(state.gold).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(state.heat.value)).toBe(true);
    expect(state.heat.value).toBeGreaterThanOrEqual(0);
    expect(state.heat.value).toBeLessThanOrEqual(100);
    expect(Number.isFinite(state.goal)).toBe(true);
    expect(state.goal).toBeGreaterThan(0);
    expect(Number.isFinite(state.score)).toBe(true);
    expect(state.score).toBeGreaterThanOrEqual(0);
    expect(state.relics.length).toBeLessThanOrEqual(maxRelics(state.relics));
    for (const r of state.relics) {
      expect(Number.isFinite(r.value)).toBe(true);
    }
    for (const d of state.dice) {
      expect(d.faces).toHaveLength(6);
      expect(d.faces.filter((f) => f.weight === 2).length).toBeLessThanOrEqual(2);
    }
  }

  function pickRandomAction(state: RunState, rng: Rng): RunAction {
    // 10% of the time send a deliberately random/wrong-phase action to stress guards
    if (rng.chance(0.1)) {
      const junk: RunAction[] = [
        { type: 'PLAY_ROUND' },
        { type: 'SKIP_ROUND' },
        { type: 'ROLL' },
        { type: 'KEEP' },
        { type: 'COLLECT' },
        { type: 'ENTER_ENDLESS' },
        { type: 'BRIBE' },
        { type: 'CLAIM_STASH', choice: rng.chance(0.5) ? 'gold' : 'relic' },
        { type: 'FORGE_DONE' },
        { type: 'NEXT_ROUND' },
        { type: 'REROLL_SHOP' },
        { type: 'SELL_RELIC', slot: rng.int(6) },
      ];
      return rng.pick(junk);
    }

    switch (state.phase) {
      case 'stage': {
        if (state.forge && state.forge.free > 0 && state.dice.length > 0) {
          const die = rng.pick(state.dice);
          const slot = rng.int(6) as FaceSlot;
          const kind = rng.int(4);
          if (kind === 0) return { type: 'FORGE', op: { kind: 'carve', dieId: die.id, slot, value: ((rng.int(6) + 1) as PipFace) } };
          if (kind === 1) return { type: 'FORGE', op: { kind: 'weight', dieId: die.id, slot } };
          if (kind === 2) return { type: 'FORGE', op: { kind: 'stamp', dieId: die.id, slot, material: 'gold' } };
          return { type: 'FORGE_DONE' };
        }
        if (state.stage?.tag && rng.chance(0.35)) return { type: 'SKIP_ROUND' };
        return { type: 'PLAY_ROUND' };
      }
      case 'playing': {
        if (!state.rolled) return { type: 'ROLL' };
        const roll = rng.next();
        if (roll < 0.2 && state.rerollsLeft > 0) return { type: 'ROLL' };
        if (roll < 0.35 && state.dice.length > 0) {
          return { type: 'TOGGLE_LOCK', dieId: rng.pick(state.dice).id };
        }
        if (roll < 0.45 && state.cheats.length > 0 && state.dice.length > 0) {
          return {
            type: 'USE_CHEAT',
            slot: rng.int(state.cheats.length),
            dieId: rng.pick(state.dice).id,
            delta: rng.chance(0.5) ? 1 : -1,
          };
        }
        if (roll < 0.52) return { type: 'BRIBE' };
        if (roll < 0.58 && state.dice.length > 1) {
          return { type: 'MOVE_DIE', dieId: rng.pick(state.dice).id, to: rng.int(state.dice.length) };
        }
        if (roll < 0.64 && state.relics.length > 1) {
          return { type: 'MOVE_RELIC', slot: rng.int(state.relics.length), to: rng.int(state.relics.length) };
        }
        return { type: 'KEEP' };
      }
      case 'round_clear':
        if (state.stash) {
          return { type: 'CLAIM_STASH', choice: rng.chance(0.5) ? 'relic' : 'gold' };
        }
        return { type: 'COLLECT' };
      case 'shop': {
        const roll = rng.next();
        if (roll < 0.15) return { type: 'BUY_RELIC', index: rng.int(2) };
        if (roll < 0.28) return { type: 'BUY_CHEAT', index: rng.int(2) };
        if (roll < 0.4) return { type: 'BUY_PLAYBOOK', index: rng.int(2) };
        if (roll < 0.5 && state.dice.length > 0) {
          return { type: 'BUY_DIE', dieId: rng.chance(0.2) ? null : rng.pick(state.dice).id };
        }
        if (roll < 0.6 && state.dice.length > 0) {
          const die = rng.pick(state.dice);
          const slot = rng.int(6) as FaceSlot;
          return {
            type: 'FORGE',
            op: rng.chance(0.5)
              ? { kind: 'carve', dieId: die.id, slot, value: ((rng.int(6) + 1) as PipFace) }
              : { kind: 'weight', dieId: die.id, slot },
          };
        }
        if (roll < 0.68) return { type: 'REROLL_SHOP' };
        if (roll < 0.74) return { type: 'TOGGLE_COUPON' };
        if (roll < 0.8 && state.relics.length > 0) return { type: 'SELL_RELIC', slot: rng.int(state.relics.length) };
        return { type: 'NEXT_ROUND' };
      }
      case 'victory':
        return { type: 'ENTER_ENDLESS' };
      case 'bust':
        return { type: 'PLAY_ROUND' };
    }
  }

  it('survives 3000 deep-frozen fuzz steps across all decks and stakes with JSON round-trip equivalence', () => {
    const rng = new Rng(20261224);
    let totalSteps = 0;
    let runIndex = 0;

    while (totalSteps < 3000) {
      const deck = DECK_ORDER[runIndex % DECK_ORDER.length]!;
      const stake = STAKE_ORDER[Math.floor(runIndex / DECK_ORDER.length) % STAKE_ORDER.length]!;
      const seed = `FUZZ${String(runIndex).padStart(4, '0')}`;
      runIndex++;

      let state = createRun({ seed, deck, stake });
      assertInvariants(state);

      let stepsThisRun = 0;
      while (totalSteps < 3000 && stepsThisRun < 150 && state.phase !== 'bust') {
        const frozen = deepFreeze(state);
        const action = pickRandomAction(frozen, rng);
        const next = applyAction(frozen, action);
        assertInvariants(next.state);

        // Periodically verify JSON round-trip plays identically on the next step
        if (totalSteps % 100 === 0 && next.state.phase !== 'victory' && next.state.phase !== 'bust') {
          const roundTripped = deserializeRun(serializeRun(next.state));
          expect(roundTripped).toEqual(next.state);
          const probe = pickRandomAction(roundTripped!, new Rng(totalSteps + 1));
          const a = applyAction(next.state, probe);
          const b = applyAction(roundTripped!, probe);
          expect(b).toEqual(a);
        }

        state = next.state;
        totalSteps++;
        stepsThisRun++;
      }
    }

    expect(totalSteps).toBe(3000);
  });
});

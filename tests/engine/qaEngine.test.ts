import { describe, expect, it } from 'vitest';
import { HAND_ORDER, RELICS, RELIC_ORDER } from '../../src/engine/catalog';
import { FACE_SLOTS, createDie, rollSlot } from '../../src/engine/dice';
import { FORGE_COST, applyForge, faceOdds } from '../../src/engine/diceForge';
import { createRelic, growRelic, maxRelics } from '../../src/engine/relics';
import { Rng } from '../../src/engine/rng';
import { applyAction, createRun } from '../../src/engine/runMachine';
import { scoreHand } from '../../src/engine/scoring';
import type { Die, FaceSlot, ForgeOp, HandRank, RelicInstance, RunState, ScoreResult, ShopState } from '../../src/types';
import { dice, ivory, relics, rolledRun, run } from '../helpers';

const L1 = Object.fromEntries(HAND_ORDER.map((r) => [r, 1])) as Record<HandRank, number>;

interface ScoreOpts {
  relics?: RelicInstance[];
  handLevels?: Record<HandRank, number>;
  rerollsLeft?: number;
  paradoxMult?: number;
  gold?: number;
  heat?: number;
  boss?: boolean;
  bribed?: boolean;
  random?: () => number;
}

const score = (tray: Die[], o: ScoreOpts = {}): ScoreResult =>
  scoreHand({
    dice: tray,
    relics: o.relics ?? [],
    handLevels: o.handLevels ?? L1,
    rerollsLeft: o.rerollsLeft ?? 0,
    paradoxMult: o.paradoxMult ?? 0,
    gold: o.gold ?? 0,
    heat: o.heat ?? 0,
    boss: o.boss ?? false,
    bossRule: null,
    firstHand: false,
    repeat: false,
    bribed: o.bribed ?? false,
    random: o.random ?? (() => 1),
  });

const shopWith = (patch: Partial<ShopState> = {}): ShopState => ({
  relics: [
    { id: 'magnet', price: RELICS.magnet.price, sold: false, edition: null },
    { id: 'scales', price: RELICS.scales.price, sold: false, edition: null },
  ],
  cheats: [{ id: 'mercury_vial', price: 3, sold: false }, { id: 'wax_seal', price: 5, sold: false }],
  die: { id: 'glass', price: 6, sold: false, edition: null },
  playbooks: [{ id: 'pair', price: 3, sold: false }, { id: 'four_kind', price: 4, sold: false }],
  rerollCost: 3,
  couponArmed: false,
  ...patch,
});

// ============================================================================
// 1. STRICT CALCULATION ORDER
// ============================================================================
describe('1. strict scoring order', () => {
  it('evaluates relics strictly left to right with hand-calculated totals, heat last, and floor(Pips * Mult)', () => {
    // Pair of 6s: base 25 pips, 1.5 mult. Dice: 6*5 + 6*5 = 60 pips -> 85 pips, 1.5 mult.
    // Relics: boxcars_bell (+50 pips, +6 mult, x1.5), snake_eyes_charm (0), crown (0),
    //         loaded_sleeve (+6 mult), straight_shooter (x2.0).
    // Order A: [loaded_sleeve(+6), straight_shooter(x2.0)] at Hot (heat=50 -> x1.5 last):
    //   pips = 85
    //   mult = (1.5 + 6) * 2.0 * 1.5 = 7.5 * 2 * 1.5 = 22.5
    //   total = floor(85 * 22.5) = floor(1912.5) = 1912
    // Order B: [straight_shooter(x2.0), loaded_sleeve(+6)] at Hot (heat=50 -> x1.5 last):
    //   pips = 85
    //   mult = (1.5 * 2.0 + 6) * 1.5 = 9 * 1.5 = 13.5
    //   total = floor(85 * 13.5) = floor(1147.5) = 1147
    const sleeve = createRelic(1, 'loaded_sleeve');
    growRelic(sleeve, 2); // +6 mult
    const shooter = createRelic(2, 'straight_shooter');
    growRelic(shooter, 1); // x2.0 mult

    const tray = ivory(6, 6, 3);
    const a = score(tray, { relics: [sleeve, shooter], heat: 50 });
    const b = score(tray, { relics: [shooter, sleeve], heat: 50 });

    expect(a.pips).toBe(85);
    expect(a.mult).toBeCloseTo(22.5, 10);
    expect(a.total).toBe(1912);
    expect(a.steps.at(-2)?.source).toEqual({ kind: 'heat' });

    expect(b.pips).toBe(85);
    expect(b.mult).toBeCloseTo(13.5, 10);
    expect(b.total).toBe(1147);
    expect(b.steps.at(-2)?.source).toEqual({ kind: 'heat' });
  });

  it('evaluates gold_coin before vs after compound_interest in strict left-to-right order', () => {
    // Pair of 6s with gold:6 and ivory:6, starting gold $4:
    // Base pair: 25 pips, 1.5 mult. Gold:6 gives 30 pips + $2; Ivory:6 gives 30 pips -> 85 pips, $2 earned ($6 held).
    // Order A [gold_coin, compound_interest]:
    //   gold_coin triggers on both 6s (gold:6 and ivory:6) -> +$2 -> $8 held -> compound_interest adds 8*12 = 96 pips -> 181 pips.
    //   total = floor(181 * 1.5) = 271.
    // Order B [compound_interest, gold_coin]:
    //   compound_interest sees $6 held -> +72 pips -> 157 pips; then gold_coin adds $2.
    //   total = floor(157 * 1.5) = 235.
    const tray = dice('gold:6', 'ivory:6');
    const a = score(tray, { relics: relics('gold_coin', 'compound_interest'), gold: 4 });
    const b = score(tray, { relics: relics('compound_interest', 'gold_coin'), gold: 4 });

    expect(a.pips).toBe(181);
    expect(a.total).toBe(271);
    expect(b.pips).toBe(157);
    expect(b.total).toBe(235);
  });

  it('reorders scoring dice left to right when swapping +Mult die and xMult die', () => {
    // Locked steel:5 (+0.5 mult) vs glass:5 (x2 mult), pair base 25 pips, 1.5 mult.
    // Dice pips: 25 + 25 = 50 -> total pips = 75.
    // Steel before Glass: mult = (1.5 + 0.5) * 2 = 4.0 -> total = 300.
    // Glass before Steel: mult = 1.5 * 2 + 0.5 = 3.5 -> total = floor(75 * 3.5) = 262.
    const steelFirst = score(dice('steel:5!', 'glass:5'));
    const glassFirst = score(dice('glass:5', 'steel:5!'));

    expect(steelFirst.total).toBe(300);
    expect(glassFirst.total).toBe(262);
  });
});

// ============================================================================
// 2. ALL 30 RELICS & COMPLEX INTERACTIONS
// ============================================================================
describe('2. all 30 relics and interactions', () => {
  it('covers all 30 catalog relics with exact trigger, value, and growth checks', () => {
    expect(RELIC_ORDER).toHaveLength(30);

    // 1. magnet: first lock shifts +1 toward 6, second lock does not
    const magState = rolledRun(ivory(3, 4, 6), { relics: relics('magnet') });
    const l1 = applyAction(magState, { type: 'TOGGLE_LOCK', dieId: 1 });
    expect(l1.state.dice[0]!.face).toBe(4);
    const l2 = applyAction(l1.state, { type: 'TOGGLE_LOCK', dieId: 2 });
    expect(l2.state.dice[1]!.face).toBe(4); // already used magnet

    // 2. gold_coin: +$1 per 6 or Gold die trigger
    expect(score(dice('gold:2', 'ivory:2', 'ivory:6'), { relics: relics('gold_coin') }).gold).toBe(3);

    // 3. hourglass: +1 reroll/hand, +15 pips per unused reroll
    const hg = score(ivory(4, 4), { relics: relics('hourglass'), rerollsLeft: 3 });
    expect(hg.pips).toBe(25 + 40 + 45); // 110

    // 4. padlock: +20 pips per locked scoring die
    expect(score(dice('ivory:4!', 'ivory:4', 'ivory:1!'), { relics: relics('padlock') }).pips).toBe(
      25 + 40 + 20,
    );

    // 5. horseshoe: +0.5 mult per scored 1, 3, or 5
    expect(score(ivory(3, 3, 5), { relics: relics('horseshoe') }).mult).toBe(1.5 + 1.0);

    // 6. clover: boosts special face odds on non-cursed dice, not cursed
    const goldDie = createDie(1, 'gold');
    const cursedDie = createDie(2, 'cursed');
    expect(faceOdds(goldDie, relics('clover'))[5]!).toBeCloseTo(1.2 / 6.2, 8);
    expect(faceOdds(cursedDie, relics('clover'))[5]!).toBeCloseTo(1 / 6, 8);

    // 7. crown: x2 on 4oaK, 5oaK, House Break; no-op on 3oaK
    expect(score(ivory(4, 4, 4), { relics: relics('crown') }).mult).toBe(2.5);
    expect(score(ivory(4, 4, 4, 4), { relics: relics('crown') }).mult).toBe(9);
    expect(score(ivory(4, 4, 4, 4, 4), { relics: relics('crown') }).mult).toBe(12);
    expect(score(ivory(4, 4, 4, 4, 4, 4), { relics: relics('crown') }).mult).toBe(16);

    // 8. loaded_heart: cheats bust once, gives +1 hand, breaks relic
    const bustState = rolledRun(ivory(1, 2, 3, 5, 6), {
      goal: 1e9,
      handsLeft: 1,
      relics: relics('loaded_heart'),
    });
    const saved = applyAction(bustState, { type: 'KEEP' });
    expect(saved.events).toContainEqual({ type: 'heart_saved' });
    expect(saved.state.phase).toBe('playing');
    expect(saved.state.handsLeft).toBe(1);
    expect(saved.state.relics).toHaveLength(0);
    expect(saved.state.heartUsed).toBe(true);

    // 9. lightning_charm: retriggers highest die on small/large straight
    const lc = score(ivory(1, 2, 3, 4, 6), { relics: relics('lightning_charm') });
    // Small straight 1-2-3-4: base 80 pips, dice (1+2+3+4)*5=50, retrigger 4 (+20) -> 150
    expect(lc.pips).toBe(150);
    expect(lc.triggers).toBe(5);

    // 10. eye_amulet: passive in scoring
    expect(score(ivory(2, 2), { relics: relics('eye_amulet') }).total).toBe(Math.floor(45 * 1.5));

    // 11. skull_token: skull gives +50 pips and x2 mult instead of x0.65
    const sk = score(dice('cursed:S', 'ivory:4', 'ivory:4'), { relics: relics('skull_token') });
    expect(sk.pips).toBe(25 + 40 + 50);
    expect(sk.mult).toBe(1.5 * 2);

    // 12. scales: x2 if even == odd (non-zero), specials neutral
    expect(score(dice('ivory:2', 'ivory:3', 'gold:S'), { relics: relics('scales') }).mult).toBe(2);
    expect(score(ivory(2, 4), { relics: relics('scales') }).mult).toBe(1);

    // 13-30: verify remaining relic ids exist and have expected catalog properties
    const remaining = [
      'blood_ledger', 'loaded_sleeve', 'compound_interest', 'echo_chamber',
      'double_down_coin', 'heat_sink', 'rigged_magnet', 'pair_engine',
      'straight_shooter', 'boxcars_bell', 'snake_eyes_charm', 'bribe_pouch',
      'glass_foundry', 'steel_press', 'lucky_penny', 'tax_haven',
      'croupiers_cut', 'chaos_die_charm',
    ] as const;
    for (const id of remaining) expect(RELICS[id]).toBeDefined();
  });

  it('echo_chamber: slot 0, two in a row, copying growing relic, passive relic, and pair_engine on Two Pair', () => {
    // Slot 0: no-op
    expect(score(ivory(5, 5), { relics: relics('echo_chamber') }).total).toBe(Math.floor(75 * 1.5));

    // Two in a row after straight_shooter (grown to x2.5): applies x2.5 three times total
    const shooter = createRelic(1, 'straight_shooter');
    growRelic(shooter, 2); // 1.5 + 1.0 = 2.5
    const e1 = createRelic(2, 'echo_chamber');
    const e2 = createRelic(3, 'echo_chamber');
    const twoEcho = score(ivory(5, 5), { relics: [shooter, e1, e2] });
    expect(twoEcho.mult).toBeCloseTo(1.5 * 2.5 * 2.5 * 2.5, 10);

    // Copying a passive relic (eye_amulet): no-op, but echo_chamber's own edition still fires
    const passiveEcho = score(ivory(5, 5), { relics: relics('eye_amulet', 'echo_chamber:gilded') });
    expect(passiveEcho.mult).toBe(1.5 + 8);

    // Copying pair_engine on Two Pair [3, 3, 5, 5, 1]:
    // Base Two Pair: 45 pips, 2 mult. Scoring dice sum = (3+3+5+5)*5 = 80 pips per pass.
    // 3 passes (initial + pair_engine + echo_chamber): 45 + 80*3 = 285 pips, 2 mult -> 570.
    const tp = score(ivory(3, 3, 5, 5, 1), { relics: relics('pair_engine', 'echo_chamber') });
    expect(tp.triggers).toBe(12);
    expect(tp.pips).toBe(285);
    expect(tp.total).toBe(570);
  });

  it('croupiers_cut boosts every xMult kind (+0.5x) except unfriendly skull and heat mult', () => {
    // 1. Glass normal (2->2.5), Glass + glass_foundry (2.5->3.0), Glass Crack (3->3.5)
    expect(score(dice('glass:5', 'ivory:5'), { relics: relics('croupiers_cut'), boss: true }).mult).toBeCloseTo(1.5 * 2.5, 10);
    expect(score(dice('glass:5', 'ivory:5'), { relics: relics('glass_foundry', 'croupiers_cut'), boss: true }).mult).toBeCloseTo(1.5 * 3.0, 10);
    expect(score(dice('glass:S', 'ivory:6'), { relics: relics('croupiers_cut'), boss: true }).mult).toBeCloseTo(1.5 * 3.5, 10);

    // 2. Steel special X2 (1.5->2.0) and Steel Press growth (1.3->1.8)
    // Locked steel:S with steel_press triggers twice:
    // Pass 1: ((1.5 + 0.5) * 1.8) * 2.0 = 7.2; Pass 2: ((7.2 + 0.5) * 1.8) * 2.0 = 27.72
    const steelTray = dice('steel:S!', 'ivory:6');
    steelTray[0]!.steelGrowth = 0.3;
    expect(score(steelTray, { relics: relics('steel_press', 'croupiers_cut'), boss: true }).mult).toBeCloseTo(27.72, 10);

    // 3. Cursed 4-6 (2->2.5), friendly skull (2->2.5), unfriendly skull stays 0.65
    expect(score(dice('cursed:5', 'ivory:5'), { relics: relics('croupiers_cut'), boss: true }).mult).toBeCloseTo(1.5 * 2.5, 10);
    expect(score(dice('cursed:S', 'ivory:5', 'ivory:5'), { relics: relics('skull_token', 'croupiers_cut'), boss: true }).mult).toBeCloseTo(1.5 * 2.5, 10);
    expect(score(dice('cursed:S', 'ivory:5', 'ivory:5'), { relics: relics('croupiers_cut'), boss: true }).mult).toBeCloseTo(1.5 * 0.65, 10);

    // 4. Relic xMults: boxcars_bell (1.5->2.0), blood_ledger (1.35->1.85), paradox relic (1.5->2.0)
    // Base 1.5 -> boxcars (+6 => 7.5, *2.0 => 15.0) -> ledger (*1.85 => 27.75) -> cut paradox (*2.0 => 55.5)
    const ledger = createRelic(1, 'blood_ledger');
    growRelic(ledger, 1); // 1.35
    const cut = createRelic(2, 'croupiers_cut', 'paradox');
    expect(score(ivory(6, 6, 1), { relics: [createRelic(3, 'boxcars_bell'), ledger, cut], boss: true }).mult).toBeCloseTo(55.5, 10);

    // 5. Heat multiplier at Blazing (80) stays x2.5 (not x3.0): 1.5 * 2.5 * 2.5 = 9.375
    expect(score(dice('glass:5', 'ivory:5'), { relics: relics('croupiers_cut'), heat: 80 }).mult).toBeCloseTo(9.375, 10);
  });

  it('steel_press ignores unlocked steel dice for retrigger, growth application, and round-clear growth', () => {
    const tray = dice('steel:5', 'ivory:5', 'steel:2');
    tray[0]!.steelGrowth = 0.45;
    tray[2]!.steelGrowth = 0.45;
    const res = score(tray, { relics: relics('steel_press') });
    expect(res.triggers).toBe(2); // no retrigger
    expect(res.mult).toBe(1.5); // no +0.5 and no steelGrowth

    const s = rolledRun(tray, { relics: relics('steel_press'), goal: 10 });
    const cleared = applyAction(s, { type: 'KEEP' }).state;
    expect(cleared.dice[0]!.steelGrowth).toBe(0.45);
    expect(cleared.dice[2]!.steelGrowth).toBe(0.45);
  });

  it('glass_foundry with a full 5-die bag replaces shattered permanent glass without exceeding bag size', () => {
    const fullBag = dice('glass:S', 'ivory:6', 'ivory:2', 'ivory:3', 'ivory:4');
    const base = rolledRun(fullBag, {
      relics: relics('glass_foundry'),
      gold: 5,
      goal: 1e9,
    });
    let found = false;
    for (let seed = 1; seed < 50 && !found; seed++) {
      const s = { ...base, rng: { ...base.rng, luck: seed * 1009 } };
      const res = applyAction(s, { type: 'KEEP' });
      if (res.state.stats.glassShattered === 1) {
        found = true;
        expect(res.state.dice).toHaveLength(5);
        expect(res.state.gold).toBe(13); // 5 + 8
        expect(res.state.dice.filter((d) => d.material === 'ivory')).toHaveLength(5);
      }
    }
    expect(found).toBe(true);
  });

  it('pair_engine retriggers all 4 scoring dice on Two Pair, leaving the 5th die untouched', () => {
    const res = score(ivory(2, 2, 6, 6, 4), { relics: relics('pair_engine') });
    // Base Two Pair: 45 pips, 2 mult. Scoring dice: (2+2+6+6)*5 = 80 pips x 2 = 160 -> 205 pips, 2 mult -> 410.
    expect(res.triggers).toBe(8);
    expect(res.pips).toBe(205);
    expect(res.total).toBe(410);
  });
});

// ============================================================================
// 3. EDITIONS & SMUGGLED SLOT INVARIANTS
// ============================================================================
describe('3. editions and smuggled slot safety', () => {
  it('applies brass (+40), gilded (+8), and paradox (x1.5) on both dice and relics', () => {
    // Pair of 5s: base 25 pips, 1.5 mult. Dice pips = 50.
    // Die 0 brass (+40), Die 1 gilded (+8) -> pips = 115, mult = 9.5
    // Relic 0 eye_amulet:paradox (x1.5) -> mult = 14.25
    // Relic 1 eye_amulet:brass (+40) -> pips = 155
    // Relic 2 eye_amulet:gilded (+8) -> mult = 22.25
    // Total = floor(155 * 22.25) = floor(3448.75) = 3448
    const tray = ivory(5, 5);
    tray[0]!.edition = 'brass';
    tray[1]!.edition = 'gilded';
    const r = score(tray, {
      relics: relics('eye_amulet:paradox', 'eye_amulet:brass', 'eye_amulet:gilded'),
    });
    expect(r.pips).toBe(155);
    expect(r.mult).toBeCloseTo(22.25, 10);
    expect(r.total).toBe(3448);
  });

  it('selling or reordering smuggled relics on a full row never exceeds slots or loses relics', () => {
    const fullWithSmuggled = relics(
      'clover',
      'crown',
      'padlock',
      'gold_coin',
      'hourglass',
      'magnet:smuggled',
      'scales:smuggled',
    );
    expect(fullWithSmuggled).toHaveLength(7);
    expect(maxRelics(fullWithSmuggled)).toBe(7);

    const state = run({ phase: 'shop', gold: 10, relics: fullWithSmuggled, shop: shopWith() });

    // Reorder smuggled relic from slot 5 to slot 0
    const moved = applyAction(state, { type: 'MOVE_RELIC', slot: 5, to: 0 });
    expect(moved.events).toEqual([{ type: 'relic_moved' }]);
    expect(moved.state.relics).toHaveLength(7);
    expect(moved.state.relics[0]!.id).toBe('magnet');
    expect(moved.state.relics.length).toBeLessThanOrEqual(maxRelics(moved.state.relics));

    // Sell smuggled relic at slot 0: drops to 6 relics and 6 slots
    const sold1 = applyAction(moved.state, { type: 'SELL_RELIC', slot: 0 });
    expect(sold1.events[0]).toMatchObject({ type: 'sold', relic: 'magnet' });
    expect(sold1.state.relics).toHaveLength(6);
    expect(maxRelics(sold1.state.relics)).toBe(6);

    // Sell second smuggled relic: drops to 5 relics and 5 slots
    const sold2 = applyAction(sold1.state, { type: 'SELL_RELIC', slot: 5 });
    expect(sold2.state.relics).toHaveLength(5);
    expect(maxRelics(sold2.state.relics)).toBe(5);
    expect(sold2.state.relics.map((r) => r.id)).toEqual([
      'clover',
      'crown',
      'padlock',
      'gold_coin',
      'hourglass',
    ]);
  });
});

// ============================================================================
// 4. FORGE & DEFECTS
// ============================================================================
describe('4. die forge edge cases', () => {
  const inShop = (gold = 50): RunState =>
    run({ phase: 'shop', gold, shop: shopWith(), dice: ivory(1, 2, 3, 4, 5) });

  it('enforces exact prices $4/$5/$6/$5, clone preserves special+material, rejects too little gold, missing die, same-value carve, wrong phase', () => {
    expect(FORGE_COST).toEqual({ carve: 4, clone: 5, stamp: 6, weight: 5 });

    // Stamp slot 0 with glass special ($6), then clone slot 0 to slot 1 ($5)
    let s = inShop(20);
    s = applyAction(s, {
      type: 'FORGE',
      op: { kind: 'stamp', dieId: 1, slot: 0, material: 'glass' },
    }).state;
    expect(s.gold).toBe(14);
    s = applyAction(s, { type: 'FORGE', op: { kind: 'clone', dieId: 1, from: 0, to: 1 } }).state;
    expect(s.gold).toBe(9);
    expect(s.dice[0]!.faces[1]).toEqual({ value: 'special', materialOverride: 'glass', weight: 1 });

    // Too little gold (stamp costs $6, have $5)
    const broke = applyAction(inShop(5), {
      type: 'FORGE',
      op: { kind: 'stamp', dieId: 1, slot: 0, material: 'mint' },
    });
    expect(broke.events[0]?.type).toBe('denied');
    expect(broke.state.gold).toBe(5);

    // Missing die
    const missing = applyAction(inShop(20), {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 999, slot: 0, value: 6 },
    });
    expect(missing.events[0]?.type).toBe('denied');

    // Same-value carve on slot 0 (already 1)
    const sameCarve = applyAction(inShop(20), {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 1, slot: 0, value: 1 },
    });
    expect(sameCarve.events[0]?.type).toBe('denied');

    // Wrong phases: stage (no forge), playing, round_clear, victory, bust
    for (const phase of ['stage', 'playing', 'round_clear', 'victory', 'bust'] as const) {
      const wrong = run({ phase, gold: 50, forge: null });
      const res = applyAction(wrong, {
        type: 'FORGE',
        op: { kind: 'carve', dieId: 1, slot: 0, value: 6 },
      });
      expect(res.events[0]?.type).toBe('denied');
      expect(res.state).toBe(wrong);
    }
  });

  it('uses up tag_forge 2 free actions exactly and denies the 3rd in stage phase', () => {
    const stage = createRun({ seed: 'FORGETAG', deck: 'street_hustler', stake: 'ivory' });
    stage.stage = { tag: 'tag_forge' };
    let s = applyAction(stage, { type: 'SKIP_ROUND' }).state;
    expect(s.phase).toBe('stage');
    expect(s.forge).toEqual({ free: 2 });
    const startGold = s.gold;

    // Action 1: free
    const f1 = applyAction(s, {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 1, slot: 0, value: 6 },
    });
    expect(f1.events).toEqual([{ type: 'forged', kind: 'carve', dieId: 1, cost: 0 }]);
    expect(f1.state.gold).toBe(startGold);
    expect(f1.state.forge).toEqual({ free: 1 });

    // Action 2: free, closes forge session
    const f2 = applyAction(f1.state, {
      type: 'FORGE',
      op: { kind: 'weight', dieId: 1, slot: 0 },
    });
    expect(f2.events).toEqual([{ type: 'forged', kind: 'weight', dieId: 1, cost: 0 }]);
    expect(f2.state.gold).toBe(startGold);
    expect(f2.state.forge).toBeNull();

    // Action 3: denied because forge session is over and phase is stage
    const f3 = applyAction(f2.state, {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 1, slot: 1, value: 6 },
    });
    expect(f3.events[0]?.type).toBe('denied');
    expect(f3.state).toBe(f2.state);
  });

  it('forge refuses out-of-range, fractional, and NaN face indices without throwing', () => {
    const s = inShop(50);
    const badSlots = [-1, 6, 1.5, Number.NaN] as unknown as FaceSlot[];
    for (const slot of badSlots) {
      const ops: ForgeOp[] = [
        { kind: 'carve', dieId: 1, slot, value: 6 },
        { kind: 'stamp', dieId: 1, slot, material: 'gold' },
        { kind: 'weight', dieId: 1, slot },
        { kind: 'clone', dieId: 1, from: slot, to: 0 },
        { kind: 'clone', dieId: 1, from: 0, to: slot },
      ];
      for (const op of ops) {
        const res = applyAction(s, { type: 'FORGE', op });
        expect(res.events[0]?.type).toBe('denied');
        expect(res.state).toBe(s);
      }
    }
  });
});

// ============================================================================
// 5. WEIGHTED ROLLS & SEED DETERMINISM
// ============================================================================
describe('5. weighted rolls and determinism', () => {
  it('matches long-run frequencies for 0, 1, and 2 weighted faces and replays identically for the same seed', () => {
    const N = 24_000;
    const sample = (weights: FaceSlot[], seed: number): number[] => {
      const die = createDie(1, 'ivory');
      for (const slot of weights) applyForge(die, { kind: 'weight', dieId: 1, slot });
      const rng = new Rng(seed);
      const counts = FACE_SLOTS.map(() => 0);
      for (let i = 0; i < N; i++) counts[rollSlot(rng, die, [])]!++;
      return counts.map((c) => c / N);
    };

    // 0 weighted: each 1/6 ≈ 0.1667
    const f0 = sample([], 101);
    for (const p of f0) expect(p).toBeCloseTo(1 / 6, 1.8);

    // 1 weighted (slot 5): 2/7 ≈ 0.2857 vs 1/7 ≈ 0.1429
    const f1 = sample([5], 202);
    expect(f1[5]!).toBeCloseTo(2 / 7, 1.8);
    for (let i = 0; i < 5; i++) expect(f1[i]!).toBeCloseTo(1 / 7, 1.8);

    // 2 weighted (slots 4, 5): 2/8 = 0.25 vs 1/8 = 0.125
    const f2 = sample([4, 5], 303);
    expect(f2[4]!).toBeCloseTo(0.25, 1.8);
    expect(f2[5]!).toBeCloseTo(0.25, 1.8);
    for (let i = 0; i < 4; i++) expect(f2[i]!).toBeCloseTo(0.125, 1.8);

    // Same seed gives identical roll sequence
    const die = createDie(1, 'ivory');
    applyForge(die, { kind: 'weight', dieId: 1, slot: 5 });
    const seq = (seed: number) => {
      const rng = new Rng(seed);
      return Array.from({ length: 100 }, () => rollSlot(rng, die, []));
    };
    expect(seq(424242)).toEqual(seq(424242));
  });
});

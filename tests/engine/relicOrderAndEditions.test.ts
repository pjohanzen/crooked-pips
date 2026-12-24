import { describe, expect, it } from 'vitest';
import { HAND_ORDER, RELICS } from '../../src/engine/catalog';
import { createRelic, growRelic, hasRoomFor, maxRelics } from '../../src/engine/relics';
import { applyAction, computePayout, createRun } from '../../src/engine/runMachine';
import { scoreHand } from '../../src/engine/scoring';
import type {
  Die,
  DieEdition,
  Edition,
  HandRank,
  RelicInstance,
  RunState,
  ScoreResult,
  ShopState,
} from '../../src/types';
import { dice, ivory, relics, rolledRun as helperRolledRun, run } from '../helpers';

const LEVEL_ONE = Object.fromEntries(HAND_ORDER.map((r) => [r, 1])) as Record<HandRank, number>;

interface Opts {
  relics?: RelicInstance[];
  rerollsLeft?: number;
  paradoxMult?: number;
  gold?: number;
  heat?: number;
  boss?: boolean;
  bribed?: boolean;
  random?: () => number;
}

const score = (tray: Die[], o: Opts = {}): ScoreResult =>
  scoreHand({
    dice: tray,
    relics: o.relics ?? [],
    handLevels: LEVEL_ONE,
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

const playingRolled = (tray: Die[], patch: Partial<RunState> = {}): RunState =>
  helperRolledRun(tray, { phase: 'playing', ...patch });

describe('relic ordering', () => {
  it('+Mult left of ×Mult beats the reverse', () => {
    const tray = ivory(5, 5, 5, 5);
    const sleeve = createRelic(1, 'loaded_sleeve');
    growRelic(sleeve, 2); // +6 Mult
    const crown = createRelic(2, 'crown'); // ×2 Mult

    const addFirst = score(tray, { relics: [sleeve, crown] });
    const mulFirst = score(tray, { relics: [crown, sleeve] });
    expect(addFirst.mult).toBe((4.5 + 6) * 2);
    expect(mulFirst.mult).toBe(4.5 * 2 + 6);
    expect(addFirst.total).toBeGreaterThan(mulFirst.total);
  });

  it('per-die relics count triggers present at the moment their slot resolves', () => {
    const tray = ivory(6, 6);
    const beforeEngine = score(tray, { relics: relics('boxcars_bell', 'pair_engine') });
    const afterEngine = score(tray, { relics: relics('pair_engine', 'boxcars_bell') });
    // Before pair_engine: 2 sixes -> +50 pips, +6 mult, ×1.5. After: 4 sixes -> +100 pips, +12 mult, ×1.5.
    expect(afterEngine.pips).toBeGreaterThan(beforeEngine.pips);
    expect(afterEngine.mult).toBeGreaterThan(beforeEngine.mult);
    expect(afterEngine.triggers).toBe(4);
    expect(beforeEngine.triggers).toBe(4);
  });

  it('MOVE_DIE reorders dice in playing and shop phases and changes scoring order', () => {
    const d = dice('glass:5', 'ivory:5');
    d[1]!.edition = 'gilded'; // +8 Mult
    const base = playingRolled(d);
    const moved = applyAction(base, { type: 'MOVE_DIE', dieId: 2, to: 0 });
    expect(moved.events).toEqual([{ type: 'die_moved' }]);
    expect(moved.state.dice.map((x) => x.id)).toEqual([2, 1]);

    // Gilded (+8) before Glass (×2) gives (1.5 + 8) * 2 = 19 vs Glass before Gilded = 1.5 * 2 + 8 = 11.
    expect(score(moved.state.dice).mult).toBe((1.5 + 8) * 2);
    expect(score(base.dice).mult).toBe(1.5 * 2 + 8);

    expect(applyAction({ ...base, phase: 'shop' }, { type: 'MOVE_DIE', dieId: 2, to: 0 }).events).toEqual([
      { type: 'die_moved' },
    ]);
    expect(applyAction(base, { type: 'MOVE_DIE', dieId: 1, to: 0 }).events[0]).toEqual({
      type: 'denied',
      reason: 'No room to move',
    });
    expect(applyAction(base, { type: 'MOVE_DIE', dieId: 1, to: 9 }).events[0]).toEqual({
      type: 'denied',
      reason: 'No room to move',
    });
  });
});

describe('18 new relics', () => {
  it('blood_ledger skips at 1, multiplies after growth, and grows on shatter', () => {
    const fresh = createRelic(1, 'blood_ledger');
    expect(score(ivory(5, 5), { relics: [fresh] }).steps.some((s) => s.source.kind === 'relic')).toBe(false);

    const s = playingRolled(dice('glass:S', 'ivory:6'), {
      relics: [fresh],
      goal: 1e9,
    });
    let grew: RunState | null = null;
    for (let i = 0; i < 40 && !grew; i++) {
      s.rng.luck = i * 7919;
      const res = applyAction(s, { type: 'KEEP' });
      if (res.state.stats.diceShattered === 1) {
        expect(res.events).toContainEqual({
          type: 'relic_grew',
          uid: 1,
          relic: 'blood_ledger',
          value: 1.35,
        });
        grew = res.state;
      }
    }
    expect(grew).not.toBeNull();
    expect(score(ivory(5, 5), { relics: grew!.relics }).mult).toBeCloseTo(1.5 * 1.35);
  });

  it('loaded_sleeve skips at 0, grows on cheat use, and adds Mult', () => {
    const fresh = createRelic(1, 'loaded_sleeve');
    expect(score(ivory(5, 5), { relics: [fresh] }).mult).toBe(1.5);

    const s = playingRolled(ivory(1, 2, 3, 4, 6), {
      relics: [fresh],
      cheats: ['mercury_vial'],
    });
    const res = applyAction(s, { type: 'USE_CHEAT', slot: 0, dieId: 1, delta: 1 });
    expect(res.events).toContainEqual({
      type: 'relic_grew',
      uid: 1,
      relic: 'loaded_sleeve',
      value: 3,
    });
    expect(score(ivory(5, 5), { relics: res.state.relics }).mult).toBe(1.5 + 3);
  });

  it('compound_interest gives +12 Pips per $1 held including gold earned earlier in this hand', () => {
    // Gold die earns +$2, gold_coin earns +$1 => $10 starting + $3 = $13 => +156 Pips
    const r = score(dice('gold:2', 'ivory:2'), {
      relics: relics('gold_coin', 'compound_interest'),
      gold: 10,
    });
    expect(r.gold).toBe(3);
    expect(r.pips).toBe(25 + 20 + 13 * 12);
  });

  it('double_down_coin skips at 0, grows +4 Mult on hand-1 sweep', () => {
    const fresh = createRelic(1, 'double_down_coin');
    expect(score(ivory(5, 5), { relics: [fresh] }).mult).toBe(1.5);

    const s = playingRolled(ivory(6, 6), { relics: [fresh], goal: 10 });
    const res = applyAction(s, { type: 'KEEP' });
    expect(res.events).toContainEqual({
      type: 'relic_grew',
      uid: 1,
      relic: 'double_down_coin',
      value: 4,
    });
    expect(score(ivory(5, 5), { relics: res.state.relics }).mult).toBe(1.5 + 4);
  });

  it('heat_sink adds +1.5 Mult per full 10% Heat', () => {
    expect(score(ivory(5, 5), { relics: relics('heat_sink'), heat: 9 }).mult).toBe(1.5);
    expect(score(ivory(5, 5), { relics: relics('heat_sink'), heat: 35 }).mult).toBe(1.5 + 3 * 1.5);
  });

  it('rigged_magnet adds +35 Pips and +2 Mult per trigger with a modified upward face', () => {
    const tray = ivory(5, 5, 2);
    tray[0]!.faces[tray[0]!.slot]!.weight = 2; // modified!
    const r = score(tray, { relics: relics('rigged_magnet') });
    expect(r.pips).toBe(25 + 50 + 35);
    expect(r.mult).toBe(1.5 + 2);
  });

  it('pair_engine retriggers every scoring die once on pair and two_pair only', () => {
    const pair = score(ivory(5, 5, 1), { relics: relics('pair_engine') });
    expect(pair.triggers).toBe(4);
    expect(pair.pips).toBe(25 + 50 * 2);

    const twoPair = score(ivory(3, 3, 5, 5, 1), { relics: relics('pair_engine') });
    expect(twoPair.triggers).toBe(8);
    expect(twoPair.pips).toBe(45 + 80 * 2);

    const trips = score(ivory(5, 5, 5, 1), { relics: relics('pair_engine') });
    expect(trips.triggers).toBe(3);
  });

  it('straight_shooter starts at ×1.5 and grows +0.5 on straights', () => {
    const shooter = createRelic(1, 'straight_shooter');
    expect(score(ivory(5, 5), { relics: [shooter] }).mult).toBeCloseTo(1.5 * 1.5);

    const s = playingRolled(ivory(1, 2, 3, 4, 6), { relics: [shooter], goal: 1e9 });
    const res = applyAction(s, { type: 'KEEP' });
    expect(res.state.stats.straights).toBe(1);
    expect(res.events).toContainEqual({
      type: 'relic_grew',
      uid: 1,
      relic: 'straight_shooter',
      value: 2,
    });
    expect(score(ivory(5, 5), { relics: res.state.relics }).mult).toBe(1.5 * 2);
  });

  it('boxcars_bell gives +25 Pips +3 Mult per 6, and ×1.5 Mult on 2+ sixes', () => {
    const one = score(ivory(6, 1, 2, 3), { relics: relics('boxcars_bell') });
    expect(one.pips).toBe(10 + 30 + 25);
    expect(one.mult).toBe(1 + 3);

    const two = score(ivory(6, 6, 1), { relics: relics('boxcars_bell') });
    expect(two.pips).toBe(25 + 60 + 50);
    expect(two.mult).toBeCloseTo((1.5 + 6) * 1.5);
  });

  it('snake_eyes_charm gives +45 Pips and +5 Mult per 1 trigger', () => {
    const r = score(ivory(1, 1, 4), { relics: relics('snake_eyes_charm') });
    expect(r.pips).toBe(25 + 10 + 90);
    expect(r.mult).toBe(1.5 + 10);
  });

  it('bribe_pouch adds +6 Mult only when bribed', () => {
    expect(score(ivory(5, 5), { relics: relics('bribe_pouch'), bribed: false }).mult).toBe(1.5);
    expect(score(ivory(5, 5), { relics: relics('bribe_pouch'), bribed: true }).mult).toBe(7.5);
  });

  it('glass_foundry boosts normal glass to ×2.5 (Crack stays ×3) and replaces shattered permanent glass with $8 + ivory', () => {
    expect(score(dice('glass:5', 'ivory:5'), { relics: relics('glass_foundry') }).mult).toBe(1.5 * 2.5);
    expect(score(dice('glass:S', 'ivory:6'), { relics: relics('glass_foundry') }).mult).toBe(1.5 * 3);

    const s = playingRolled(dice('glass:S', 'ivory:6'), {
      relics: relics('glass_foundry'),
      gold: 0,
      goal: 1e9,
    });
    let replaced = false;
    for (let i = 0; i < 40 && !replaced; i++) {
      s.rng.luck = i * 7919;
      const res = applyAction(s, { type: 'KEEP' });
      if (res.state.stats.glassShattered === 1) {
        replaced = true;
        expect(res.state.gold).toBe(8);
        expect(res.state.dice).toHaveLength(2);
        expect(res.state.dice.map((d) => d.material)).toEqual(['ivory', 'ivory']);
        expect(res.events.some((e) => e.type === 'die_added')).toBe(true);
      }
    }
    expect(replaced).toBe(true);
  });

  it('steel_press doubles locked steel triggers, applies steelGrowth, and grows +0.15 on round clear', () => {
    // Scored locked steel with growth 0.3: triggers twice -> (+0.5, ×1.3) twice
    const scoredTray = dice('steel:5!', 'ivory:5');
    scoredTray[0]!.steelGrowth = 0.3;
    const scoredRes = score(scoredTray, { relics: relics('steel_press') });
    expect(scoredRes.triggers).toBe(3);
    expect(scoredRes.mult).toBeCloseTo(((1.5 + 0.5) * 1.3 + 0.5) * 1.3);

    // Unscored locked steel with growth 0.15: (+0.5, ×1.15) twice
    const unscoredTray = dice('ivory:5', 'ivory:5', 'steel:2!');
    unscoredTray[2]!.steelGrowth = 0.15;
    const unscoredRes = score(unscoredTray, { relics: relics('steel_press') });
    expect(unscoredRes.mult).toBeCloseTo(((1.5 + 0.5) * 1.15 + 0.5) * 1.15);

    // Round clear grows locked steel die by 0.15
    const s = playingRolled(dice('ivory:6', 'ivory:6', 'steel:2!'), {
      relics: relics('steel_press'),
      goal: 10,
    });
    const cleared = applyAction(s, { type: 'KEEP' }).state;
    expect(cleared.dice[2]!.steelGrowth).toBe(0.15);
  });

  it('lucky_penny skips at 0, grows +10 Pips per reroll, and adds Pips', () => {
    const penny = createRelic(1, 'lucky_penny');
    expect(score(ivory(5, 5), { relics: [penny] }).pips).toBe(75);

    const s = playingRolled(ivory(1, 2, 3, 4, 6), { relics: [penny] });
    const res = applyAction(s, { type: 'ROLL' });
    expect(res.events).toContainEqual({
      type: 'relic_grew',
      uid: 1,
      relic: 'lucky_penny',
      value: 10,
    });
    expect(score(ivory(5, 5), { relics: res.state.relics }).pips).toBe(75 + 10);
  });

  it('tax_haven raises interest cap to 15 and pays $5 on skip', () => {
    expect(computePayout(run({ gold: 100, handsLeft: 0, relics: relics('tax_haven') })).interest).toBe(15);
    const stage = createRun({ seed: 'TAXSKIP', deck: 'street_hustler', stake: 'ivory' });
    stage.relics = relics('tax_haven');
    stage.stage = { tag: 'tag_paradox' };
    stage.gold = 10;
    const skipped = applyAction(stage, { type: 'SKIP_ROUND' });
    expect(skipped.state.gold).toBe(15);
    expect(skipped.events[0]).toMatchObject({ type: 'tag_claimed', gold: 5 });
  });

  it('croupiers_cut boosts every ×Mult > 1 by +0.5 on boss or >= 50 Heat, wherever it sits, excluding skull penalties', () => {
    // Inactive when not boss and heat < 50
    const off = score(dice('glass:5', 'ivory:5'), {
      relics: relics('croupiers_cut', 'scales'),
      boss: false,
      heat: 49,
    });
    expect(off.mult).toBe(1.5 * 2);

    // Active on boss: glass ×2 -> ×2.5, paradox edition ×1.5 -> ×2, crown ×2 -> ×2.5
    const tray = dice('glass:5', 'ivory:5', 'ivory:5', 'ivory:5');
    tray[1]!.edition = 'paradox';
    const onBoss = score(tray, {
      relics: relics('crown', 'croupiers_cut'),
      boss: true,
      heat: 0,
    });
    expect(onBoss.mult).toBeCloseTo(4.5 * 2.5 * 2 * 2.5);

    // Active at heat 50; the unfriendly skull stays ×0.65 and so does Hot's own ×1.5
    const withSkull = score(dice('cursed:S', 'glass:5', 'ivory:5'), {
      relics: relics('croupiers_cut'),
      boss: false,
      heat: 50,
    });
    expect(withSkull.mult).toBeCloseTo(1.5 * 0.65 * 2.5 * 1.5);
  });

  it('chaos_die_charm spawns a random cheat at round start when a slot is free', () => {
    const stage = createRun({ seed: 'CHAOS', deck: 'heavy_metal', stake: 'ivory' });
    stage.relics = relics('chaos_die_charm');
    stage.cheats = [];
    const started = applyAction(stage, { type: 'PLAY_ROUND' });
    expect(started.state.cheats).toHaveLength(1);
    expect(started.events.some((e) => e.type === 'cheat_spawned')).toBe(true);

    // Full cheat slots -> no spawn
    stage.cheats = ['wax_seal', 'wax_seal', 'wax_seal', 'wax_seal'];
    const full = applyAction(stage, { type: 'PLAY_ROUND' });
    expect(full.state.cheats).toHaveLength(4);
    expect(full.events.some((e) => e.type === 'cheat_spawned')).toBe(false);
  });
});

describe('echo_chamber', () => {
  it('copies the nearest non-echo relic to its left with echo_chamber as source', () => {
    const r = score(ivory(5, 5, 5, 5), { relics: relics('crown', 'echo_chamber') });
    expect(r.mult).toBe(4.5 * 2 * 2);
    const echoSteps = r.steps.filter((s) => s.source.kind === 'relic' && s.source.relic === 'echo_chamber');
    expect(echoSteps).toHaveLength(1);
    expect(echoSteps[0]).toMatchObject({ effect: 'mult_mul', label: '×2' });
  });

  it('walks left past other echo_chambers', () => {
    const r = score(ivory(5, 5, 5, 5), { relics: relics('crown', 'echo_chamber', 'echo_chamber') });
    expect(r.mult).toBe(4.5 * 2 * 2 * 2);
  });

  it('does nothing next to nothing or next to a confiscated relic', () => {
    expect(score(ivory(5, 5, 5, 5), { relics: relics('echo_chamber') }).mult).toBe(4.5);

    const list = relics('crown', 'echo_chamber');
    list[0]!.confiscated = true;
    expect(score(ivory(5, 5, 5, 5), { relics: list }).mult).toBe(4.5);
  });

  it('does not double-grow the copied relic', () => {
    const shooter = createRelic(1, 'straight_shooter');
    const echo = createRelic(2, 'echo_chamber');
    const s = playingRolled(ivory(1, 2, 3, 4, 6), { relics: [shooter, echo], goal: 1e9 });
    const res = applyAction(s, { type: 'KEEP' });
    expect(res.state.relics[0]!.value).toBe(2); // grew once from 1.5 -> 2, not twice
  });
});

describe('editions', () => {
  it('applies brass, gilded, and paradox on dice after material effect', () => {
    const runEdition = (edition: DieEdition) => {
      const tray = dice('glass:5', 'ivory:5');
      tray[0]!.edition = edition;
      return score(tray);
    };
    expect(runEdition('brass').pips).toBe(25 + 25 + 40 + 25);
    // Glass (×2) runs before die's gilded (+8): 1.5 * 2 + 8 = 11
    expect(runEdition('gilded').mult).toBe(1.5 * 2 + 8);
    expect(runEdition('paradox').mult).toBe(1.5 * 2 * 1.5);
  });

  it('applies brass/gilded before own effect, paradox after own effect, and fires even when own effect is passive', () => {
    // Gilded Crown: +8 Mult before ×2 => (4.5 + 8) * 2 = 25
    expect(score(ivory(5, 5, 5, 5), { relics: relics('crown:gilded') }).mult).toBe((4.5 + 8) * 2);
    // Paradox Horseshoe on 5,5: +1 Mult then ×1.5 => (1.5 + 1) * 1.5 = 3.75
    expect(score(ivory(5, 5), { relics: relics('horseshoe:paradox') }).mult).toBeCloseTo((1.5 + 1) * 1.5);
    // Brass on passive relic (eye_amulet) still fires once
    expect(score(ivory(5, 5), { relics: relics('eye_amulet:brass') }).pips).toBe(75 + 40);
    // Smuggled has no scoring effect
    expect(score(ivory(5, 5), { relics: relics('eye_amulet:smuggled') }).pips).toBe(75);
    expect(score(ivory(5, 5), { relics: relics('eye_amulet:smuggled') }).mult).toBe(1.5);

    // Confiscated relic skips both edition and effect
    const conf = relics('crown:gilded');
    conf[0]!.confiscated = true;
    expect(score(ivory(5, 5, 5, 5), { relics: conf }).mult).toBe(4.5);
  });

  it('smuggled brings its own relic slot in maxRelics, hasRoomFor, and shop buying', () => {
    const five = relics('clover', 'crown', 'padlock', 'gold_coin', 'hourglass');
    expect(maxRelics(five)).toBe(5);
    expect(hasRoomFor(five, null)).toBe(false);
    expect(hasRoomFor(five, 'smuggled')).toBe(true);

    const shop: ShopState = {
      relics: [
        { id: 'magnet', price: RELICS.magnet.price, sold: false, edition: 'smuggled' as Edition },
        { id: 'scales', price: RELICS.scales.price, sold: false, edition: null },
      ],
      cheats: [],
      die: { id: 'glass', price: 6, sold: false, edition: null },
      playbooks: [],
      rerollCost: 3,
      couponArmed: false,
    };
    const state = run({ phase: 'shop', gold: 20, relics: five, shop });
    const bought = applyAction(state, { type: 'BUY_RELIC', index: 0 });
    expect(bought.events[0]).toMatchObject({ type: 'bought', kind: 'relic', id: 'magnet' });
    expect(bought.state.relics).toHaveLength(6);
    expect(maxRelics(bought.state.relics)).toBe(6);

    // Now 6/6 slots used: cannot buy a normal relic
    const denied = applyAction(bought.state, { type: 'BUY_RELIC', index: 1 });
    expect(denied.events[0]).toEqual({ type: 'denied', reason: 'Relic slots full' });
  });
});

describe('RELICS coverage sanity', () => {
  it('has 30 relics in catalog', () => {
    expect(Object.keys(RELICS)).toHaveLength(30);
  });
});

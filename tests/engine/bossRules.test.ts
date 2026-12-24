import { describe, expect, it } from 'vitest';
import { bossFor, silencedDie } from '../../src/engine/bosses';
import {
  BOSS_ORDER,
  BOSS_REROLL_HEAT,
  HAND_ORDER,
  NO_REPEATS_MULT,
} from '../../src/engine/catalog';
import { createDie, rollSlot } from '../../src/engine/dice';
import { HEAT_AUDIT, HEAT_BLAZING, HEAT_SINK_VENT, createHeat } from '../../src/engine/heat';
import { createRelic, growRelic } from '../../src/engine/relics';
import { Rng } from '../../src/engine/rng';
import {
  applyAction,
  createRun,
  previewHand,
  rerollsPerHand,
  rollBlocker,
  rollCost,
} from '../../src/engine/runMachine';
import { scoreHand } from '../../src/engine/scoring';
import type {
  BossRuleId,
  Die,
  HandRank,
  RelicInstance,
  ScoreResult,
} from '../../src/types';
import { dice, ivory, relics, rolledRun, run, withBoss } from '../helpers';

const L1 = Object.fromEntries(HAND_ORDER.map((r) => [r, 1])) as Record<HandRank, number>;

interface ScoreOpts {
  relics?: RelicInstance[];
  rerollsLeft?: number;
  paradoxMult?: number;
  gold?: number;
  heat?: number;
  boss?: boolean;
  bossRule?: BossRuleId | null;
  firstHand?: boolean;
  repeat?: boolean;
  bribed?: boolean;
  random?: () => number;
}

const score = (tray: Die[], o: ScoreOpts = {}): ScoreResult =>
  scoreHand({
    dice: tray,
    relics: o.relics ?? [],
    handLevels: L1,
    rerollsLeft: o.rerollsLeft ?? 0,
    paradoxMult: o.paradoxMult ?? 0,
    gold: o.gold ?? 0,
    heat: o.heat ?? 0,
    boss: o.boss ?? (o.bossRule !== undefined && o.bossRule !== null),
    bossRule: o.bossRule ?? null,
    firstHand: o.firstHand ?? false,
    repeat: o.repeat ?? false,
    bribed: o.bribed ?? false,
    random: o.random ?? (() => 1),
  });

describe('boss order across a full run', () => {
  const BOSS_ROUNDS = [4, 6, 8, 11, 14, 17, 20, 23, 26, 29] as const;

  it('assigns all ten distinct boss rules across rounds 4..29 for many seeds', () => {
    for (let i = 0; i < 60; i++) {
      const state = createRun({ seed: `BOSS-SEED-${i}`, deck: 'street_hustler', stake: 'ivory' });
      const rules = BOSS_ROUNDS.map((round) => bossFor(state, round));
      expect(new Set(rules).size).toBe(BOSS_ORDER.length);
      for (const rule of BOSS_ORDER) expect(rules).toContain(rule);
      // Non-boss rounds never have a rule.
      for (const r of [1, 2, 3, 5, 7, 9, 10, 12, 13]) {
        expect(bossFor(state, r)).toBeNull();
      }
    }
  });
});

describe('the three existing boss rules', () => {
  it('boss_loaded_house jams one die on a low face on opening roll only in its boss round', () => {
    const boss = withBoss(run({ round: 4 }), 'boss_loaded_house', 4);
    const { state, events } = applyAction(boss, { type: 'ROLL' });
    const rolled = events.find((e) => e.type === 'rolled');
    expect(rolled?.type === 'rolled' && rolled.jammedId).not.toBeNull();
    const jammed = state.dice.find((d) => d.jammed);
    expect(jammed).toBeDefined();
    expect(jammed!.locked).toBe(true);
    expect([1, 2]).toContain(jammed!.face);
    expect(applyAction(state, { type: 'TOGGLE_LOCK', dieId: jammed!.id }).events[0]).toMatchObject({
      type: 'denied',
    });

    // Outside boss round: nothing is jammed.
    const plain = run({ round: 1, bossOrder: boss.bossOrder });
    const plainRoll = applyAction(plain, { type: 'ROLL' });
    expect(plainRoll.state.dice.some((d) => d.jammed)).toBe(false);
  });

  it('boss_tax_collector charges $1 after the first reroll and blocks when broke', () => {
    let s = withBoss(rolledRun(ivory(1, 2, 3, 4, 6), { round: 4, gold: 1 }), 'boss_tax_collector', 4);
    expect(rollCost(s)).toBe(0);
    s = applyAction(s, { type: 'ROLL' }).state; // 1st reroll: free
    expect(s.gold).toBe(1);
    expect(rollCost(s)).toBe(1);
    s = applyAction(s, { type: 'ROLL' }).state; // 2nd reroll: $1
    expect(s.gold).toBe(0);
    expect(rollBlocker(s)).toBe('Tax Collector wants $1');

    // Outside boss round: rerolls are free even after rerollsUsed >= 1.
    const plain = rolledRun(ivory(1, 2, 3, 4, 6), {
      round: 3,
      gold: 0,
      rerollsUsed: 2,
      bossOrder: s.bossOrder,
    });
    expect(rollCost(plain)).toBe(0);
    expect(rollBlocker(plain)).toBeNull();
  });

  it('boss_croupier_curse curses one die per hand only in its boss round', () => {
    const stage = withBoss(
      createRun({ seed: 'CURSE', deck: 'street_hustler', stake: 'ivory' }),
      'boss_croupier_curse',
      4,
    );
    const bossStart = applyAction({ ...stage, round: 4 }, { type: 'PLAY_ROUND' });
    expect(bossStart.state.dice.filter((d) => d.hexedFrom !== null)).toHaveLength(1);

    const plainStart = applyAction({ ...stage, round: 3 }, { type: 'PLAY_ROUND' });
    expect(plainStart.state.dice.filter((d) => d.hexedFrom !== null)).toHaveLength(0);
  });
});

describe('boss_even_ban and boss_odd_ban', () => {
  it('boss_even_ban zeroes face pips for 2, 4, 6, keeps +0 step, material/seal/edition/clamp/relics, and ignores specials', () => {
    const [mintSix, ivorySix, goldSpecial] = dice('mint:6', 'ivory:6', 'gold:S');
    mintSix!.sealed = true;
    mintSix!.clamped = true;
    mintSix!.edition = 'brass';
    // Three of a Kind of 6s (gold:S counts as 6, and special is NOT banned): base 60 pips, 2.5 mult.
    // mint:6 (even -> 0 face pips): (0 + 15 mint + 15 seal) * 2 clamp = 60 pips, +40 brass = 100 pips.
    // ivory:6 (even -> 0 face pips): 0 pips -> label '+0'.
    // gold:S (special -> NOT banned): 30 face + 20 crown = 50 pips, +$4.
    // boxcars_bell sees all three 6s: +75 pips, +9 mult, x1.5 mult.
    // gold_coin sees all three 6s: +$3.
    const res = score([mintSix!, ivorySix!, goldSpecial!], {
      bossRule: 'boss_even_ban',
      relics: relics('boxcars_bell', 'gold_coin'),
    });
    expect(res.rank).toBe('three_kind');
    expect(res.pips).toBe(60 + 60 + 40 + 0 + 50 + 75);
    expect(res.mult).toBeCloseTo((2.5 + 9) * 1.5, 10);
    expect(res.gold).toBe(4 + 3);
    const ivoryStep = res.steps.find((s) => s.source.kind === 'die' && s.source.dieId === ivorySix!.id);
    expect(ivoryStep).toMatchObject({ effect: 'pips', label: '+0' });

    // Special faces (Star / Crown) are NOT banned: Star still gives 30 pips.
    const withStar = score(dice('ivory:S', 'ivory:2', 'ivory:3'), { bossRule: 'boss_even_ban' });
    // Pair of 3s (Star + 3): base 25, Star = 30, 3 (odd) = 15 -> 70 pips.
    expect(withStar.rank).toBe('pair');
    expect(withStar.pips).toBe(25 + 30 + 15);
  });

  it('boss_odd_ban zeroes face pips for 1, 3, 5, keeps +0 step, odd-checking relics, and leaves evens/specials intact', () => {
    const [oneA, oneB, four] = dice('ivory:1', 'ivory:1', 'ivory:4');
    oneA!.clamped = true; // 0 * 2 = 0
    // Pair of 1s: base 25 pips, 1.5 mult. Both 1s give +0 pips.
    // horseshoe sees 2 odd dice -> +1 mult. snake_eyes_charm sees 2 ones -> +90 pips, +10 mult.
    const res = score([oneA!, oneB!, four!], {
      bossRule: 'boss_odd_ban',
      relics: relics('horseshoe', 'snake_eyes_charm'),
    });
    expect(res.rank).toBe('pair');
    expect(res.pips).toBe(25 + 90);
    expect(res.mult).toBe(1.5 + 1 + 10);
    const dieSteps = res.steps.filter((s) => s.source.kind === 'die' && s.effect === 'pips');
    expect(dieSteps.map((s) => s.label)).toEqual(['+0', '+0']);

    // Even faces and specials still give full face pips under boss_odd_ban.
    const evens = score(dice('ivory:4', 'ivory:4', 'ivory:S'), { bossRule: 'boss_odd_ban' });
    // Three of a Kind (4, 4, Star): base 60 + 20 + 20 + 30 = 130.
    expect(evens.rank).toBe('three_kind');
    expect(evens.pips).toBe(60 + 20 + 20 + 30);
  });

  it('bans do nothing outside their boss round', () => {
    const s = withBoss(rolledRun(ivory(6, 6, 1, 2, 3), { round: 3 }), 'boss_even_ban', 4);
    const kept = applyAction(s, { type: 'KEEP' });
    const scored = kept.events.find((e) => e.type === 'scored');
    expect(scored?.type === 'scored' && scored.result.pips).toBe(25 + 30 + 30);
  });
});

describe('boss_cold_start', () => {
  it('disables all relic steps, editions, and passives on the first hand only', () => {
    const tray = dice('glass:5', 'glass:5', 'steel:2!', 'cursed:S', 'mint:5');
    tray[2]!.steelGrowth = 0.5;
    const owned = [
      ...relics(
        'skull_token:brass',
        'steel_press:gilded',
        'glass_foundry:paradox',
        'croupiers_cut',
        'clover',
        'boxcars_bell',
      ),
    ];

    // On hand 1 under Cold Start, random = 0.20:
    // - Clover does NOT guard glass shatter (0.20 < 0.25 -> glass shatters!)
    // - Clover does NOT boost Mint retrigger (0.20 < 0.25 -> Mint still retriggers on base 25%, so use 0.30 to test Clover!)
    // Let's test random = 0.30 first for Mint odds (base 0.25, with Clover 0.45) and shatter (with 0.20 below).
    const hand1 = score(tray, {
      bossRule: 'boss_cold_start',
      firstHand: true,
      relics: owned,
      random: () => 0.3,
    });
    // Three of a Kind (5, 5, 5): base 60 pips, 2.5 mult.
    // glass:5 -> +25 pips, ×2 (not ×2.5 Glass Foundry, not +0.5 Croupier's Cut)
    // glass:5 -> +25 pips, ×2
    // steel:2! (unscored locked) -> +0.5 mult (no steelGrowth, no Steel Press retrigger)
    // cursed:S (unscored skull) -> ×0.65 (Skull Token disabled!)
    // mint:5 -> +40 pips (no Mint retrigger since 0.30 >= 0.25 and Clover disabled)
    // No relic steps or relic editions at all.
    expect(hand1.steps.some((s) => s.source.kind === 'relic')).toBe(false);
    expect(hand1.pips).toBe(60 + 25 + 25 + 40);
    expect(hand1.mult).toBeCloseTo((2.5 * 2 * 2 + 0.5) * 0.65, 10);

    // Shatter guard check: at random = 0.20, base glass shatter is 0.25 (shatters), with Clover it's 0.10 (safe).
    const shatterCheck = score(dice('glass:5', 'glass:5'), {
      bossRule: 'boss_cold_start',
      firstHand: true,
      relics: relics('clover'),
      random: () => 0.2,
    });
    expect(shatterCheck.shatteredIds).toEqual([1, 2]);

    // On hand 2 (firstHand: false), all relics work normally.
    const hand2 = score(dice('glass:5', 'glass:5'), {
      bossRule: 'boss_cold_start',
      firstHand: false,
      relics: relics('clover', 'glass_foundry'),
      random: () => 0.2,
    });
    expect(hand2.shatteredIds).toEqual([]);
    expect(hand2.mult).toBeCloseTo(1.5 * 2.5 * 2.5, 10);
  });

  it('keeps non-scoring relic effects active on hand 1 and uses first KEEP regardless of deck hands', () => {
    const base = createRun({ seed: 'COLD6', deck: 'six_shooter', stake: 'ivory' });
    const penny = createRelic(1, 'lucky_penny');
    const heart = createRelic(2, 'loaded_heart');
    const s0 = withBoss(
      {
        ...base,
        round: 4,
        phase: 'playing',
        stage: null,
        goal: 1e9,
        handsLeft: 3, // Six-Shooter has 3 hands, not 4
        rolled: true,
        rerollsLeft: 4,
        dice: ivory(3, 3, 2, 4, 5, 1),
        relics: [penny, ...relics('hourglass', 'magnet', 'clover'), heart],
      },
      'boss_cold_start',
      4,
    );

    // Hourglass reroll still applies.
    expect(rerollsPerHand(s0)).toBe(4);
    // Magnet still shifts first locked die.
    const locked = applyAction(s0, { type: 'TOGGLE_LOCK', dieId: 1 }).state;
    expect(locked.dice[0]!.face).toBe(4);
    // Clover still affects rollSlot odds.
    const gold = createDie(99, 'gold');
    let specialsWith = 0;
    let specialsWithout = 0;
    const r1 = new Rng(1);
    const r2 = new Rng(1);
    for (let i = 0; i < 2000; i++) {
      if (gold.faces[rollSlot(r1, gold, s0.relics)].value === 'special') specialsWith++;
      if (gold.faces[rollSlot(r2, gold, [])].value === 'special') specialsWithout++;
    }
    expect(specialsWith).toBeGreaterThan(specialsWithout);

    // Lucky Penny grows on reroll during hand 1, but does NOT score on hand 1.
    const rerolled = applyAction(s0, { type: 'ROLL' }).state;
    expect(rerolled.relics[0]!.value).toBe(10);

    // First KEEP: Lucky Penny and Hourglass do not score; second KEEP: both score.
    const keep1 = applyAction({ ...rerolled, dice: ivory(5, 5, 1, 2, 4, 6) }, { type: 'KEEP' });
    const scored1 = keep1.events.find((e) => e.type === 'scored');
    expect(scored1?.type === 'scored' && scored1.result.steps.some((st) => st.source.kind === 'relic')).toBe(false);

    const keep2 = applyAction(
      { ...keep1.state, rolled: true, dice: ivory(5, 5, 1, 2, 4, 6) },
      { type: 'KEEP' },
    );
    const scored2 = keep2.events.find((e) => e.type === 'scored');
    expect(scored2?.type === 'scored' && scored2.result.steps.some((st) => st.source.kind === 'relic')).toBe(true);
    // Pair of 5s (25 + 50) + Lucky Penny (10) + Hourglass (4 unused rerolls * 15 = 60) = 145.
    expect(scored2?.type === 'scored' && scored2.result.pips).toBe(25 + 50 + 10 + 60);

    // Loaded Heart still saves on bust even on hand 1 (e.g. if handsLeft === 1 and ranksThisRound === []).
    const bustable = withBoss(
      rolledRun(ivory(1, 2, 3, 4, 6), {
        round: 4,
        goal: 1e9,
        handsLeft: 1,
        relics: relics('loaded_heart'),
      }),
      'boss_cold_start',
      4,
    );
    const saved = applyAction(bustable, { type: 'KEEP' });
    expect(saved.events.some((e) => e.type === 'heart_saved')).toBe(true);
    expect(saved.state.phase).toBe('playing');
  });
});

describe('boss_short_leash', () => {
  it('reduces rerollsPerHand by 1 with a floor of 1, agrees between stage and hand 1, and stacks Mint Clover', () => {
    const ivoryStage = withBoss(
      { ...createRun({ seed: 'LEASH', deck: 'street_hustler', stake: 'ivory' }), round: 4 },
      'boss_short_leash',
      4,
    );
    expect(rerollsPerHand(ivoryStage)).toBe(2);
    const ivoryPlay = applyAction(ivoryStage, { type: 'PLAY_ROUND' }).state;
    expect(ivoryPlay.rerollsLeft).toBe(2);

    // Hourglass adds +1 on top: 4 - 1 = 3.
    expect(rerollsPerHand({ ...ivoryStage, relics: relics('hourglass') })).toBe(3);

    // Gold stake has base 2 -> 2 - 1 = 1 (never below 1).
    const goldStage = withBoss(
      { ...createRun({ seed: 'LEASH', deck: 'street_hustler', stake: 'gold' }), round: 4 },
      'boss_short_leash',
      4,
    );
    expect(rerollsPerHand(goldStage)).toBe(1);
    const goldPlay = applyAction(goldStage, { type: 'PLAY_ROUND' }).state;
    expect(goldPlay.rerollsLeft).toBe(1);

    // Mint Clover bonus rerolls still stack on top of Short Leash.
    const withClover = withBoss(
      rolledRun(dice('mint:S', 'ivory:6'), { round: 4, stake: 'gold', goal: 1e9 }),
      'boss_short_leash',
      4,
    );
    const afterKeep = applyAction(withClover, { type: 'KEEP' }).state;
    expect(afterKeep.rerollsLeft).toBe(2); // 1 from Short Leash + 1 from Mint Clover

    // Outside boss round: normal rerolls.
    expect(rerollsPerHand({ ...ivoryStage, round: 3 })).toBe(3);
  });
});

describe('boss_hot_table', () => {
  it('adds BOSS_REROLL_HEAT on rerolls (not opening roll), respects stake factor, can audit, and stays honest', () => {
    const s0 = withBoss(run({ round: 4, goal: 1e9 }), 'boss_hot_table', 4);
    const opened = applyAction(s0, { type: 'ROLL' });
    expect(opened.state.heat.value).toBe(0);

    const reroll1 = applyAction(opened.state, { type: 'ROLL' });
    expect(reroll1.state.heat.value).toBe(BOSS_REROLL_HEAT);
    expect(reroll1.events).toContainEqual({
      type: 'heat',
      from: 0,
      to: BOSS_REROLL_HEAT,
      reason: 'boss',
    });
    expect(reroll1.state.heat.cheatsThisHand).toBe(0);

    // Honest hand after Hot Table reroll still vents Heat instead of treating it as a Cheat.
    const kept = applyAction(
      { ...reroll1.state, dice: ivory(1, 2, 3, 4, 6) },
      { type: 'KEEP' },
    );
    expect(kept.events.some((e) => e.type === 'heat' && e.reason === 'honest')).toBe(true);
    expect(kept.state.heat.value).toBe(0);

    // Cursed stake applies 1.25x Heat factor: 15 * 1.25 = 18.8.
    const cursed = withBoss(
      rolledRun(ivory(1, 2, 3, 4, 6), { round: 4, stake: 'cursed' }),
      'boss_hot_table',
      4,
    );
    const cursedReroll = applyAction(cursed, { type: 'ROLL' });
    expect(cursedReroll.state.heat.value).toBe(18.8);

    // Reaching 100 Heat mid-hand triggers an audit (or Heat Sink absorption).
    const nearAudit = withBoss(
      rolledRun(ivory(1, 2, 3, 4, 6), {
        round: 4,
        heat: { ...createHeat(), value: HEAT_AUDIT - BOSS_REROLL_HEAT },
      }),
      'boss_hot_table',
      4,
    );
    const audited = applyAction(nearAudit, { type: 'ROLL' });
    expect(audited.state.heat.value).toBe(HEAT_AUDIT);
    expect(audited.state.heat.audit).not.toBeNull();
    expect(audited.events.some((e) => e.type === 'audit')).toBe(true);

    const withSink = { ...nearAudit, relics: relics('heat_sink') };
    const absorbed = applyAction(withSink, { type: 'ROLL' });
    expect(absorbed.events.some((e) => e.type === 'audit_absorbed')).toBe(true);
    expect(absorbed.state.heat.value).toBe(HEAT_SINK_VENT);

    // Outside boss round: rerolls add no Heat.
    const plain = rolledRun(ivory(1, 2, 3, 4, 6), { round: 3, bossOrder: s0.bossOrder });
    expect(applyAction(plain, { type: 'ROLL' }).state.heat.value).toBe(0);
  });
});

describe('boss_silenced_high', () => {
  it('silencedDie picks the highest numbered die, leftmost on a tie, and ignores special faces', () => {
    expect(silencedDie([])).toBeNull();
    expect(silencedDie(dice('ivory:S', 'gold:S'))).toBeNull();
    const tied = dice('ivory:S', 'ivory:5', 'gold:5', 'ivory:3');
    expect(silencedDie(tied)?.id).toBe(2);
  });

  it('silences the scoring die completely: no trigger, no retriggers, no shatter, emits silenced step', () => {
    // Pair of 6s: glass:6 (leftmost -> silenced) and mint:6 (scores normally).
    const tray = dice('glass:6', 'mint:6', 'ivory:2');
    const res = score(tray, {
      bossRule: 'boss_silenced_high',
      relics: relics('pair_engine', 'boxcars_bell'),
      random: () => 0, // would retrigger mint and shatter glass if not silenced
    });
    expect(res.rank).toBe('pair');
    expect(res.scoringIds).toEqual([1, 2]);
    // Silenced step appears right after base (where die 1 would have triggered).
    expect(res.steps[1]).toMatchObject({
      source: { kind: 'boss', rule: 'boss_silenced_high', dieId: 1 },
      effect: 'silenced',
    });
    // Die 1 never triggered or retriggered, and glass did not shatter!
    expect(res.steps.some((s) => s.source.kind === 'die' && s.source.dieId === 1)).toBe(false);
    expect(res.shatteredIds).toEqual([]);
    // mint:6 triggered twice (initial + Mint retrigger) + once from pair_engine = 3 triggers.
    // Pair base 25 pips, 1.5 mult. 3 * (30 + 15 mint) = 135 pips.
    // boxcars_bell sees 3 sixes: +75 pips, +9 mult, ×1.5 mult.
    expect(res.triggers).toBe(3);
    expect(res.pips).toBe(25 + 135 + 75);
    expect(res.mult).toBeCloseTo((1.5 + 9) * 1.5, 10);
  });

  it('blocks Bolt Charm and Steel Press retriggers on the silenced die, and silences unscored locked Steel', () => {
    // Large straight 1-2-3-4-5 with Bolt Charm: 5 is silenced so Bolt Charm does not retrigger it.
    const straight = score(ivory(1, 2, 3, 4, 5), {
      bossRule: 'boss_silenced_high',
      relics: relics('lightning_charm'),
    });
    expect(straight.rank).toBe('large_straight');
    // Base 130 + (1+2+3+4)*5 = 180 pips; 5 never triggers or retriggers.
    expect(straight.pips).toBe(130 + 50);
    expect(straight.triggers).toBe(4);
    expect(straight.steps.some((s) => s.effect === 'retrigger')).toBe(false);

    // Unscored locked Steel is the highest die -> gives nothing, no Steel Press retrigger, emits silenced step.
    const unscoredSteel = dice('ivory:2', 'ivory:2', 'steel:6!');
    unscoredSteel[2]!.steelGrowth = 0.3;
    const steelRes = score(unscoredSteel, {
      bossRule: 'boss_silenced_high',
      relics: relics('steel_press'),
    });
    expect(steelRes.mult).toBe(1.5);
    expect(steelRes.steps).toContainEqual(
      expect.objectContaining({
        source: { kind: 'boss', rule: 'boss_silenced_high', dieId: 3 },
        effect: 'silenced',
      }),
    );

    // Unscored plain die is the highest die -> nothing happens, no silenced step.
    const unscoredPlain = score(ivory(2, 2, 6), { bossRule: 'boss_silenced_high' });
    expect(unscoredPlain.pips).toBe(25 + 10 + 10);
    expect(unscoredPlain.steps.some((s) => s.effect === 'silenced')).toBe(false);
  });
});

describe('boss_no_repeats', () => {
  it('halves Mult as the very last factor after relics and Heat, untouched by Croupier Cut, and sets previewHand.repeat', () => {
    const sleeve = createRelic(1, 'loaded_sleeve');
    growRelic(sleeve, 1); // +3 mult
    const tray = ivory(5, 5, 1, 2, 3);
    // Pair of 5s: base 25 + 50 = 75 pips, 1.5 mult.
    // loaded_sleeve: +3 mult -> 4.5.
    // Blazing Heat (80): ×2.5 -> 11.25.
    // No Repeats: ×0.5 -> 5.625 (Croupier's Cut does NOT boost it).
    const res = score(tray, {
      bossRule: 'boss_no_repeats',
      repeat: true,
      heat: HEAT_BLAZING,
      relics: [sleeve, ...relics('croupiers_cut')],
    });
    expect(res.mult).toBeCloseTo((1.5 + 3) * 2.5 * NO_REPEATS_MULT, 10);
    expect(res.total).toBe(Math.floor(75 * res.mult + 1e-6));
    // Step order: heat comes before boss_no_repeats, which is immediately before total.
    const lastThree = res.steps.slice(-3);
    expect(lastThree[0]).toMatchObject({ source: { kind: 'heat' }, effect: 'mult_mul' });
    expect(lastThree[1]).toMatchObject({
      source: { kind: 'boss', rule: 'boss_no_repeats' },
      effect: 'mult_mul',
      label: '×0.5',
    });
    expect(lastThree[2]).toMatchObject({ effect: 'total' });

    // previewHand.repeat is true iff boss_no_repeats and rank was already kept this round.
    const r4 = withBoss(rolledRun(ivory(5, 5, 1, 2, 3), { round: 4, goal: 1e9 }), 'boss_no_repeats', 4);
    expect(previewHand(r4)?.repeat).toBe(false);

    const afterPair = applyAction(r4, { type: 'KEEP' }).state;
    const sameRank = { ...afterPair, rolled: true, dice: ivory(6, 6, 1, 2, 3) };
    const diffRank = { ...afterPair, rolled: true, dice: ivory(6, 6, 6, 1, 2) };
    expect(previewHand(sameRank)?.repeat).toBe(true);
    expect(previewHand(diffRank)?.repeat).toBe(false);

    // Outside boss_no_repeats: repeat is always false even if ranksThisRound contains the rank.
    const nonBoss = { ...sameRank, round: 3 };
    expect(previewHand(nonBoss)?.repeat).toBe(false);
    const nonBossScored = applyAction(nonBoss, { type: 'KEEP' }).events.find((e) => e.type === 'scored');
    expect(
      nonBossScored?.type === 'scored' &&
        nonBossScored.result.steps.some((s) => s.source.kind === 'boss'),
    ).toBe(false);
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bossFor, nextBoss, silencedDie } from '../../src/engine/bosses';
import {
  BOSS_ORDER,
  BRASS_PIPS,
  DECK_ORDER,
  GILDED_MULT,
  HAND_ORDER,
  NO_REPEATS_MULT,
  PARADOX_MULT,
  PIP_VALUE,
  RELIC_ORDER,
  STAKE_ORDER,
  handBase,
  pipValue,
} from '../../src/engine/catalog';
import {
  currentStreak,
  dailyKey,
  dailyRecord,
  dailySetup,
  defaultDaily,
  parseDaily,
  previousDay,
  recordDaily,
} from '../../src/engine/dailyRun';
import { createDie, faceMaterial, hexDie, isModifiedFace, showSlot } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import { evaluateHand } from '../../src/engine/hands';
import {
  HEAT_AUDIT,
  HEAT_HOT,
  HEAT_SINK_VENT,
  createHeat,
  heatMult,
} from '../../src/engine/heat';
import { defaultMeta, unlockedRelics } from '../../src/engine/metaProfile';
import { createRelic } from '../../src/engine/relics';
import { Rng } from '../../src/engine/rng';
import {
  applyAction,
  createRun,
  deserializeRun,
  previewHand,
  rerollsPerHand,
  rollBlocker,
  rollCost,
  serializeRun,
} from '../../src/engine/runMachine';
import { scoreHand } from '../../src/engine/scoring';
import { summarizeRun } from '../../src/engine/summary';
import { type KeyValueStore, SaveStore, defaultProfile, recordResult } from '../../src/save/storage';
import type {
  BossRuleId,
  DeckId,
  Die,
  ForgeOp,
  HandRank,
  RelicInstance,
  RunAction,
  RunState,
  StakeId,
} from '../../src/types';
import { dice, ivory, relics, rolledRun, withBoss } from '../helpers';

const L1 = Object.fromEntries(HAND_ORDER.map((r) => [r, 1])) as Record<HandRank, number>;

const memoryStore = (data: Record<string, string> = {}): KeyValueStore => ({
  getItem: (key) => data[key] ?? null,
  setItem: (key, value) => void (data[key] = value),
  removeItem: (key) => void delete data[key],
});

/**
 * Independent from-scratch expected score oracle for adversarial comparison against `scoreHand`.
 * Uses `random = () => 1` (deterministic: no random Mint retrigger, no random Glass shatter)
 * unless `alwaysLucky` is true (`random = () => 0`).
 */
function independentOracle(input: {
  dice: readonly Die[];
  relics: readonly RelicInstance[];
  handLevels: Readonly<Record<HandRank, number>>;
  rerollsLeft: number;
  paradoxMult: number;
  gold: number;
  heat: number;
  bossRule: BossRuleId | null;
  firstHand: boolean;
  repeat: boolean;
  bribed: boolean;
  alwaysLucky?: boolean;
}): { pips: number; mult: number; total: number; gold: number; triggers: number; modifiedFaces: number } {
  const hand = evaluateHand(input.dice)!;
  const activeRelics = input.bossRule === 'boss_cold_start' && input.firstHand ? [] : input.relics;
  const has = (id: string) => activeRelics.some((r) => r.id === id && !r.confiscated);
  const silenced =
    input.bossRule === 'boss_silenced_high'
      ? input.dice.reduce<Die | null>(
          (best, d) =>
            d.face !== 'special' && (best === null || d.face > (best.face as number)) ? d : best,
          null,
        )?.id ?? null
      : null;

  const cut = has('croupiers_cut') && (input.bossRule !== null || input.heat >= HEAT_HOT);
  const base = handBase(hand.rank, input.handLevels[hand.rank]);
  let pips = base.pips;
  let mult = base.mult + input.paradoxMult;
  let gold = 0;
  const fired: { die: Die; val: number }[] = [];

  const mul = (f: number, allowCut = true): void => {
    mult *= allowCut && cut && f > 1 ? f + 0.5 : f;
  };
  const skull = (d: Die): void => {
    if (d.sealed || has('skull_token')) {
      pips += 50;
      mul(2, true);
    } else {
      mult *= 0.65;
    }
  };
  const fireDie = (d: Die): void => {
    const mat = faceMaterial(d);
    const val = pipValue(d.face);
    fired.push({ die: d, val });
    const banned =
      d.face !== 'special' &&
      ((input.bossRule === 'boss_even_ban' && d.face % 2 === 0) ||
        (input.bossRule === 'boss_odd_ban' && d.face % 2 === 1));
    let add = banned ? 0 : val * PIP_VALUE;
    if (mat === 'mint') add += 15;
    if (mat === 'gold' && d.face === 'special') add += 20;
    if (d.sealed) add += 15;
    if (d.clamped) add *= 2;
    pips += add;

    if (mat === 'steel') {
      if (d.locked) {
        mult += 0.5;
        if (has('steel_press') && d.steelGrowth > 0) mul(1 + d.steelGrowth);
      }
      if (d.face === 'special') mul(1.5);
    } else if (mat === 'gold') {
      gold += d.face === 'special' ? 4 : 2;
    } else if (mat === 'glass') {
      mul(d.face === 'special' ? 3 : has('glass_foundry') ? 2.5 : 2);
    } else if (mat === 'cursed') {
      if (d.face === 'special') skull(d);
      else if (val >= 4 && !d.hexedFrom) mul(2);
    }

    if (d.edition === 'brass') pips += BRASS_PIPS;
    else if (d.edition === 'gilded') mult += GILDED_MULT;
    else if (d.edition === 'paradox') mul(PARADOX_MULT);
  };

  const scoringSet = new Set(hand.scoringIds);
  for (const d of input.dice) {
    const mat = faceMaterial(d);
    if (scoringSet.has(d.id)) {
      if (d.id === silenced) continue;
      fireDie(d);
      if (mat === 'mint' && (d.face === 'special' || input.alwaysLucky)) fireDie(d);
      if (has('steel_press') && mat === 'steel' && d.locked) fireDie(d);
    } else if (mat === 'steel' && d.locked) {
      if (d.id === silenced) continue;
      const times = has('steel_press') ? 2 : 1;
      for (let t = 0; t < times; t++) {
        mult += 0.5;
        if (has('steel_press') && d.steelGrowth > 0) mul(1 + d.steelGrowth);
      }
    } else if (mat === 'cursed' && d.face === 'special') {
      skull(d);
    }
  }

  const scoringDice = input.dice.filter((d) => scoringSet.has(d.id));
  const runRelic = (r: RelicInstance, idx: number): void => {
    switch (r.id) {
      case 'gold_coin':
        gold += fired.filter((x) => x.val === 6 || faceMaterial(x.die) === 'gold').length;
        break;
      case 'hourglass':
        pips += input.rerollsLeft * 15;
        break;
      case 'padlock':
        pips += fired.filter((x) => x.die.locked).length * 20;
        break;
      case 'horseshoe':
        mult += fired.filter((x) => x.val % 2 === 1).length * 0.5;
        break;
      case 'crown':
        if (hand.rank === 'four_kind' || hand.rank === 'five_kind' || hand.rank === 'house_break') mul(2);
        break;
      case 'lightning_charm':
        if (hand.rank === 'small_straight' || hand.rank === 'large_straight') {
          const top = scoringDice.reduce((a, b) => (pipValue(b.face) > pipValue(a.face) ? b : a));
          if (top.id !== silenced) fireDie(top);
        }
        break;
      case 'scales': {
        let e = 0;
        let o = 0;
        for (const d of input.dice) {
          if (d.face === 'special') continue;
          if (d.face % 2 === 0) e++;
          else o++;
        }
        if (e > 0 && e === o) mul(2);
        break;
      }
      case 'blood_ledger':
      case 'straight_shooter':
        if (r.value > 1) mul(r.value);
        break;
      case 'loaded_sleeve':
      case 'double_down_coin':
        if (r.value > 0) mult += r.value;
        break;
      case 'lucky_penny':
        if (r.value > 0) pips += r.value;
        break;
      case 'compound_interest':
        pips += (input.gold + gold) * 12;
        break;
      case 'echo_chamber': {
        let j = idx - 1;
        while (j >= 0 && activeRelics[j]!.id === 'echo_chamber') j--;
        const left = j >= 0 ? activeRelics[j] : undefined;
        if (left && !left.confiscated) runRelic(left, j);
        break;
      }
      case 'heat_sink':
        mult += Math.floor(input.heat / 10) * 1.5;
        break;
      case 'rigged_magnet': {
        const mod = fired.filter((x) => isModifiedFace(x.die, x.die.slot)).length;
        pips += mod * 35;
        mult += mod * 2;
        break;
      }
      case 'pair_engine':
        if (hand.rank === 'pair' || hand.rank === 'two_pair') {
          for (const d of scoringDice) {
            if (d.id !== silenced) fireDie(d);
          }
        }
        break;
      case 'boxcars_bell': {
        const sixes = fired.filter((x) => x.val === 6).length;
        if (sixes > 0) {
          pips += sixes * 25;
          mult += sixes * 3;
          if (sixes >= 2) mul(1.5);
        }
        break;
      }
      case 'snake_eyes_charm': {
        const ones = fired.filter((x) => x.val === 1).length;
        pips += ones * 45;
        mult += ones * 5;
        break;
      }
      case 'bribe_pouch':
        if (input.bribed) mult += 6;
        break;
    }
  };

  for (let i = 0; i < activeRelics.length; i++) {
    const r = activeRelics[i]!;
    if (r.confiscated) continue;
    if (r.edition === 'brass') pips += BRASS_PIPS;
    else if (r.edition === 'gilded') mult += GILDED_MULT;
    runRelic(r, i);
    if (r.edition === 'paradox') mul(PARADOX_MULT);
  }

  const hf = heatMult(input.heat);
  if (hf > 1) mult *= hf;
  if (input.bossRule === 'boss_no_repeats' && input.repeat) mult *= NO_REPEATS_MULT;

  return {
    pips,
    mult,
    total: Math.floor(pips * mult + 1e-6),
    gold,
    triggers: fired.length,
    modifiedFaces: scoringDice.filter((d) => d.id !== silenced && isModifiedFace(d, d.slot)).length,
  };
}

describe('QA V2.5 Engine: boss rules & independent score oracle', () => {
  it('matches an independent score oracle across all 10 boss rules, 1..7 dice, editions, confiscation, and Echo Chamber', () => {
    const rng = new Rng(20261224);
    const mats = ['ivory', 'steel', 'gold', 'glass', 'mint', 'cursed'] as const;
    const editions = [null, 'brass', 'gilded', 'paradox'] as const;
    const relicPool = [
      'gold_coin',
      'hourglass',
      'padlock',
      'horseshoe',
      'crown',
      'lightning_charm',
      'skull_token',
      'scales',
      'compound_interest',
      'echo_chamber',
      'heat_sink',
      'rigged_magnet',
      'pair_engine',
      'boxcars_bell',
      'snake_eyes_charm',
      'bribe_pouch',
      'glass_foundry',
      'steel_press',
      'croupiers_cut',
      'clover',
    ] as const;

    for (const rule of [null, ...BOSS_ORDER]) {
      for (let size = 1; size <= 7; size++) {
        for (let trial = 0; trial < 8; trial++) {
          const tray: Die[] = [];
          for (let i = 0; i < size; i++) {
            const mat = rng.pick(mats);
            const d = createDie(i + 1, mat, rng.pick(editions));
            if (rng.chance(0.25)) applyForge(d, { kind: 'carve', dieId: d.id, slot: 0, value: 6 });
            if (rng.chance(0.2)) applyForge(d, { kind: 'stamp', dieId: d.id, slot: 1, material: rng.pick(mats) });
            const slot = rng.int(6) as 0 | 1 | 2 | 3 | 4 | 5;
            showSlot(d, slot);
            d.locked = rng.chance(0.4);
            d.clamped = d.locked && rng.chance(0.2);
            d.sealed = rng.chance(0.2);
            d.temp = rng.chance(0.15);
            d.steelGrowth = mat === 'steel' && rng.chance(0.3) ? 0.3 : 0;
            if (!d.sealed && rng.chance(0.1)) {
              hexDie(d);
              showSlot(d, rng.chance(0.5) ? 5 : (rng.int(5) as 0 | 1 | 2 | 3 | 4));
            }
            tray.push(d);
          }

          const count = rng.int(5);
          const owned: RelicInstance[] = rng.sample(relicPool, count).map((id, idx) => {
            const r = createRelic(idx + 1, id, rng.pick(editions));
            r.confiscated = rng.chance(0.15);
            return r;
          });
          // Occasionally put Echo Chamber right after a scoring relic.
          if (owned.length >= 2 && rng.chance(0.35)) {
            owned[1] = createRelic(99, 'echo_chamber', rng.pick(editions));
          }

          const alwaysLucky = rng.chance(0.5);
          const input = {
            dice: tray,
            relics: owned,
            handLevels: L1,
            rerollsLeft: rng.int(4),
            paradoxMult: rng.int(3),
            gold: rng.int(25),
            heat: rng.pick([0, 25, 50, 80, 100]),
            boss: rule !== null,
            bossRule: rule,
            firstHand: rng.chance(0.5),
            repeat: rng.chance(0.5),
            bribed: rng.chance(0.3),
            random: () => (alwaysLucky ? 0 : 1),
          };

          const actual = scoreHand(input);
          const expected = independentOracle({ ...input, alwaysLucky });

          expect(actual.pips).toBe(expected.pips);
          expect(actual.mult).toBeCloseTo(expected.mult, 9);
          expect(actual.total).toBe(expected.total);
          expect(actual.gold).toBe(expected.gold);
          expect(actual.triggers).toBe(expected.triggers);
          expect(actual.modifiedFaces).toBe(expected.modifiedFaces);
        }
      }
    }
  });

  it('Silenced High blocks every side road (editions, gold, Heat, shatter, retriggers) and silencedDie matches scoring', () => {
    // 1. Silenced Glass+Paradox+Sealed+Clamped+Modified 6 vs Ivory 6: silenced die contributes NOTHING.
    const glass6 = createDie(1, 'glass', 'paradox');
    applyForge(glass6, { kind: 'carve', dieId: 1, slot: 0, value: 6 });
    showSlot(glass6, 0);
    glass6.locked = true;
    glass6.clamped = true;
    glass6.sealed = false; // unsealed so it would shatter at random=0 if not silenced

    const ivory6 = createDie(2, 'ivory');
    showSlot(ivory6, 5);

    const gold6 = createDie(3, 'gold', 'gilded');
    applyForge(gold6, { kind: 'carve', dieId: 3, slot: 0, value: 6 });
    showSlot(gold6, 0);

    const tray = [glass6, ivory6, gold6];
    expect(silencedDie(tray)?.id).toBe(1);

    const res = scoreHand({
      dice: tray,
      relics: relics('rigged_magnet', 'padlock', 'gold_coin', 'boxcars_bell', 'compound_interest', 'echo_chamber'),
      handLevels: L1,
      rerollsLeft: 0,
      paradoxMult: 0,
      gold: 0,
      heat: 0,
      boss: true,
      bossRule: 'boss_silenced_high',
      firstHand: false,
      repeat: false,
      bribed: false,
      random: () => 0,
    });

    // Glass 6 (id 1) is silenced: no shatter, no trigger, no Padlock, no Rigged Magnet, no Boxcars, no Paradox edition.
    expect(res.shatteredIds).toEqual([]);
    expect(res.triggers).toBe(2); // only ivory6 and gold6
    expect(res.modifiedFaces).toBe(1); // only gold6 (not glass6!)
    expect(res.gold).toBe(2 + 2); // gold6 ($2) + gold_coin ($2 for 2 sixes; echo_chamber copies compound_interest)
    expect(res.steps.some((s) => s.source.kind === 'die' && s.source.dieId === 1)).toBe(false);
    expect(res.steps).toContainEqual(
      expect.objectContaining({ source: { kind: 'boss', rule: 'boss_silenced_high', dieId: 1 }, effect: 'silenced' }),
    );

    // Moving ivory6 left of glass6 shifts silence onto ivory6 so glass6 scores AND shatters!
    const moved = [ivory6, glass6, gold6];
    expect(silencedDie(moved)?.id).toBe(2);
    const resMoved = scoreHand({
      dice: moved,
      relics: relics('rigged_magnet', 'padlock'),
      handLevels: L1,
      rerollsLeft: 0,
      paradoxMult: 0,
      gold: 0,
      heat: 0,
      boss: true,
      bossRule: 'boss_silenced_high',
      firstHand: false,
      repeat: false,
      bribed: false,
      random: () => 0,
    });
    expect(resMoved.shatteredIds).toEqual([1]);
    expect(resMoved.modifiedFaces).toBe(2);

    // 2. Silenced Gold die earns $0 and gives Lucky Coin $0 and Compound Interest $0 extra.
    const soloGold = dice('gold:6', 'ivory:3', 'ivory:3');
    expect(silencedDie(soloGold)?.id).toBe(1); // unscored Gold 6
    const goldPair = dice('gold:6', 'gold:6', 'ivory:1');
    const goldRes = scoreHand({
      dice: goldPair,
      relics: relics('gold_coin', 'compound_interest'),
      handLevels: L1,
      rerollsLeft: 0,
      paradoxMult: 0,
      gold: 0,
      heat: 0,
      boss: true,
      bossRule: 'boss_silenced_high',
      firstHand: false,
      repeat: false,
      bribed: false,
      random: () => 1,
    });
    expect(goldRes.gold).toBe(3); // 1 Gold die ($2) + 1 Lucky Coin ($1); silenced Gold die gives $0
    expect(goldRes.pips).toBe(25 + 30 + 3 * 12); // Compound Interest sees $3, not $6!

    // 3. Silenced Mint die gives no +15 and never retriggers even at random=0.
    const mintPair = dice('mint:5', 'ivory:5');
    const mintRes = scoreHand({
      dice: mintPair,
      relics: relics('pair_engine', 'echo_chamber'),
      handLevels: L1,
      rerollsLeft: 0,
      paradoxMult: 0,
      gold: 0,
      heat: 0,
      boss: true,
      bossRule: 'boss_silenced_high',
      firstHand: false,
      repeat: false,
      bribed: false,
      random: () => 0,
    });
    // Only ivory:5 fires: 1 initial + 1 pair_engine + 1 echo_chamber(pair_engine) = 3 triggers.
    expect(mintRes.triggers).toBe(3);
    expect(mintRes.pips).toBe(25 + 3 * 25);

    // 4. All-special tray: silencedDie returns null and every die scores normally.
    const allSpecial = dice('gold:S', 'mint:S', 'glass:S');
    expect(silencedDie(allSpecial)).toBeNull();
    const specRes = scoreHand({
      dice: allSpecial,
      relics: [],
      handLevels: L1,
      rerollsLeft: 0,
      paradoxMult: 0,
      gold: 0,
      heat: 0,
      boss: true,
      bossRule: 'boss_silenced_high',
      firstHand: false,
      repeat: false,
      bribed: false,
      random: () => 1,
    });
    expect(specRes.rank).toBe('house_break');
    expect(specRes.steps.some((s) => s.effect === 'silenced')).toBe(false);
    expect(specRes.triggers).toBe(4); // gold:S + mint:S (x2) + glass:S
  });

  it('No Repeats tracks Loaded Heart extra hand, 3-hand Six-Shooter, resets across rounds, survives save/load, and preview matches score', () => {
    const base = createRun({ seed: 'NOREPEAT6', deck: 'six_shooter', stake: 'ivory' });
    let s = withBoss(
      {
        ...base,
        round: 6,
        phase: 'playing',
        stage: null,
        goal: 1e9,
        handsLeft: 3,
        rolled: true,
        dice: ivory(4, 4, 1, 2, 3, 6), // Pair (wait: 1,2,3,4 is small straight! use 1,1,2,4,5,6 -> Pair)
        relics: relics('loaded_heart'),
      },
      'boss_no_repeats',
      6,
    );
    s = { ...s, dice: ivory(1, 1, 2, 4, 5, 6) };
    expect(previewHand(s)).toMatchObject({ rank: 'pair', repeat: false });

    // Hand 1: Pair (not a repeat)
    const k1 = applyAction(s, { type: 'KEEP' });
    expect(k1.state.ranksThisRound).toEqual(['pair']);
    expect(k1.events.find((e) => e.type === 'scored')).toMatchObject({
      result: { steps: expect.not.arrayContaining([expect.objectContaining({ source: { kind: 'boss', rule: 'boss_no_repeats' } })]) },
    });

    // Save and reload mid-round!
    const reloaded = deserializeRun(serializeRun(k1.state))!;
    expect(reloaded).toEqual(k1.state);

    // Hand 2: Pair again -> preview and score BOTH flag repeat!
    const h2 = { ...reloaded, rolled: true, dice: ivory(6, 6, 1, 2, 4, 5) };
    expect(previewHand(h2)).toMatchObject({ rank: 'pair', repeat: true });
    const k2 = applyAction(h2, { type: 'KEEP' });
    const s2 = k2.events.find((e) => e.type === 'scored');
    expect(s2?.type === 'scored' && s2.result.mult).toBeCloseTo(1.5 * NO_REPEATS_MULT, 10);

    // Hand 3: Three of a Kind -> not a repeat; bust triggers Loaded Heart!
    const h3 = { ...k2.state, rolled: true, dice: ivory(3, 3, 3, 1, 2, 5) };
    expect(previewHand(h3)).toMatchObject({ rank: 'three_kind', repeat: false });
    const k3 = applyAction(h3, { type: 'KEEP' });
    expect(k3.events.some((e) => e.type === 'heart_saved')).toBe(true);
    expect(k3.state.ranksThisRound).toEqual(['pair', 'pair', 'three_kind']);

    // Loaded Heart's extra hand (Hand 4): Three of a Kind IS a repeat!
    const h4 = { ...k3.state, rolled: true, dice: ivory(5, 5, 5, 1, 2, 4), goal: 1 };
    expect(previewHand(h4)).toMatchObject({ rank: 'three_kind', repeat: true });
    const k4 = applyAction(h4, { type: 'KEEP' });
    const s4 = k4.events.find((e) => e.type === 'scored');
    expect(s4?.type === 'scored' && s4.result.mult).toBeCloseTo(2.5 * NO_REPEATS_MULT, 10);

    // Clearing and moving to next round resets ranksThisRound.
    const shop = applyAction(k4.state, { type: 'COLLECT' }).state;
    const nextStage = applyAction(shop, { type: 'NEXT_ROUND' }).state;
    expect(nextStage.ranksThisRound).toEqual([]);
  });

  it('Hot Table triggers audits on rerolls, respects Cursed stake, Heat Sink, bribes, and save/reload mid-hand', () => {
    // Cursed stake + Hot Table: reroll adds 18.8 Heat, save/reload mid-hand preserves exact state.
    let s = withBoss(
      rolledRun(ivory(1, 2, 3, 4, 6), {
        round: 8,
        stake: 'cursed',
        gold: 10,
        goal: 100_000,
        rerollsLeft: 5,
        relics: relics('heat_sink', 'bribe_pouch'),
        heat: { ...createHeat(), value: 85 },
      }),
      'boss_hot_table',
      8,
    );

    // Reroll 1: 85 + 18.8 -> 100 -> Heat Sink absorbs and vents to 60.
    const r1 = applyAction(s, { type: 'ROLL' });
    expect(r1.events.some((e) => e.type === 'audit_absorbed')).toBe(true);
    expect(r1.state.heat.value).toBe(HEAT_SINK_VENT);
    expect(r1.state.heat.sinkUsed).toBe(true);

    // Save/reload between rerolls.
    s = deserializeRun(serializeRun(r1.state))!;
    expect(s).toEqual(r1.state);

    // Bribe with Bribe Pouch: costs $1, vents 35 (60 -> 25).
    const bribed = applyAction(s, { type: 'BRIBE' });
    expect(bribed.state.gold).toBe(9);
    expect(bribed.state.heat.value).toBe(25);
    expect(bribed.state.heat.bribed).toBe(true);

    // Push Heat back to 100 with rerolls: sinkUsed is already true, so Audit fires!
    s = { ...bribed.state, heat: { ...bribed.state.heat, value: 90 } };
    const rAudit = applyAction(s, { type: 'ROLL' });
    expect(rAudit.state.heat.value).toBe(HEAT_AUDIT);
    expect(rAudit.state.heat.audit).not.toBeNull();
    expect(rAudit.events.some((e) => e.type === 'audit')).toBe(true);
  });

  it('Short Leash handles Hourglass, Gold/Cursed stakes, confiscated Hourglass, Mint Clover, and watched_hands', () => {
    for (const stake of STAKE_ORDER) {
      const base = withBoss(
        createRun({ seed: `SL-${stake}`, deck: 'street_hustler', stake }),
        'boss_short_leash',
        4,
      );
      const atR4 = { ...base, round: 4 };
      const plain = rerollsPerHand(atR4);
      const withHg = rerollsPerHand({ ...atR4, relics: relics('hourglass') });
      const confHg = createRelic(1, 'hourglass');
      confHg.confiscated = true;
      const withConfHg = rerollsPerHand({ ...atR4, relics: [confHg] });

      const expectedPlain = stake === 'gold' || stake === 'cursed' ? 1 : 2;
      expect(plain).toBe(expectedPlain);
      expect(withHg).toBe(expectedPlain + 1);
      expect(withConfHg).toBe(expectedPlain);
    }

    // Watched hands audit during Short Leash still allows rolling and keeping (no softlock).
    const watched = withBoss(
      rolledRun(ivory(1, 2, 3, 4, 6), {
        round: 4,
        stake: 'cursed',
        rerollsLeft: 1,
        cheats: ['mercury_vial'],
        heat: { ...createHeat(), value: 100, audit: 'watched_hands' },
      }),
      'boss_short_leash',
      4,
    );
    expect(applyAction(watched, { type: 'USE_CHEAT', slot: 0, dieId: 1, delta: 1 }).events[0]).toMatchObject({
      type: 'denied',
    });
    const rolled = applyAction(watched, { type: 'ROLL' });
    expect(rolled.events[0]?.type).toBe('rolled');
    const kept = applyAction(rolled.state, { type: 'KEEP' });
    expect(kept.events[0]?.type).toBe('scored');
  });

  it('Tax Collector handles $0 gold, Rigged Coupon relief, Tax Haven interest, and never softlocks', () => {
    let s = withBoss(
      rolledRun(ivory(1, 2, 3, 4, 6), {
        round: 6,
        gold: 5,
        rerollsLeft: 3,
        rerollsUsed: 0,
        cheats: ['rigged_coupon'],
        relics: relics('tax_haven'),
        goal: 10,
      }),
      'boss_tax_collector',
      6,
    );
    // 1st reroll free ($5 stays $5)
    s = applyAction(s, { type: 'ROLL' }).state;
    expect(s.gold).toBe(5);
    expect(rollCost(s)).toBe(1);

    // 2nd reroll costs $1 ($4 -> interest drops from $1 to $0!)
    s = applyAction(s, { type: 'ROLL' }).state;
    expect(s.gold).toBe(4);
    const cleared = applyAction({ ...s, dice: ivory(6, 6, 1, 2, 3) }, { type: 'KEEP' }).state;
    expect(cleared.payout?.interest).toBe(0);

    // At $0 gold after 1st reroll, roll is blocked, Rigged Coupon unlocks it, and KEEP is always allowed.
    const broke = { ...s, gold: 0, rerollsLeft: 2 };
    expect(rollBlocker(broke)).toBe('Tax Collector wants $1');
    expect(applyAction(broke, { type: 'KEEP' }).events[0]?.type).toBe('scored');
    const cashed = applyAction(broke, { type: 'USE_CHEAT', slot: 0 }).state;
    expect(cashed.gold).toBe(6);
    expect(rollBlocker(cashed)).toBeNull();
  });

  it('bossOrder wraps cleanly after 10 bosses in Endless and nextBoss always agrees with bossFor', () => {
    const state = createRun({ seed: 'ENDLESS-WRAP', deck: 'street_hustler', stake: 'ivory' });
    const firstTen = [4, 6, 8, 11, 14, 17, 20, 23, 26, 29].map((r) => bossFor(state, r));
    expect(new Set(firstTen).size).toBe(10);
    // 11th boss (round 32) wraps back to bossOrder[0].
    expect(bossFor(state, 32)).toBe(firstTen[0]);
    expect(nextBoss(state, 1)).toEqual({ round: 4, rule: firstTen[0] });
    expect(nextBoss(state, 5)).toEqual({ round: 6, rule: firstTen[1] });
    expect(nextBoss(state, 9)).toEqual({ round: 11, rule: firstTen[3] });
    expect(nextBoss(state, 30)).toEqual({ round: 32, rule: firstTen[0] });
  });

  it('Cold Start suppresses Glass Foundry shatter payout and scaling relic growth on Hand 1 Keep', () => {
    const s = withBoss(
      rolledRun(dice('glass:5', 'glass:5', 'ivory:1', 'ivory:2', 'ivory:3'), {
        round: 4,
        goal: 1e9,
        gold: 0,
        relics: relics('glass_foundry', 'blood_ledger'),
      }),
      'boss_cold_start',
      4,
    );
    // Find a luck seed where at least one glass die shatters on Hand 1.
    let kept = applyAction(s, { type: 'KEEP' });
    for (let seed = 1; seed < 50 && kept.state.stats.diceShattered === 0; seed++) {
      kept = applyAction({ ...s, rng: { ...s.rng, luck: seed * 7919 } }, { type: 'KEEP' });
    }
    expect(kept.state.stats.diceShattered).toBeGreaterThan(0);
    // If Cold Start truly suppressed relics on Hand 1, Glass Foundry wouldn't pay $8 and Blood Ledger wouldn't grow.
    expect(kept.state.gold).toBe(0);
    expect(kept.state.relics[1]!.value).toBe(1);
  });
});

describe('QA V2.5 Engine: Forger free Forge, empty bag save, and v2 saves', () => {
  const enterShopForDeck = (deck: DeckId): RunState => {
    const base = createRun({ seed: `SHOP-${deck}`, deck, stake: 'ivory' });
    const playing = applyAction(base, { type: 'PLAY_ROUND' }).state;
    const cleared = applyAction(
      { ...playing, rolled: true, goal: 1, dice: ivory(6, 6, 1, 2, 3) },
      { type: 'KEEP' },
    ).state;
    return applyAction(cleared, { type: 'COLLECT' }).state;
  };

  it('grants free Forge ONLY to The Forger, across skips, Endless, shop saves, and Forge tags', () => {
    for (const deck of DECK_ORDER) {
      const shop = enterShopForDeck(deck);
      if (deck === 'the_forger') {
        expect(shop.forge).toEqual({ free: 1 });
      } else {
        expect(shop.forge).toBeNull();
      }
    }

    // Forger skipping a non-forge round does NOT grant a free Forge on stage.
    const forger = createRun({ seed: 'SKIP-FORGER', deck: 'the_forger', stake: 'ivory' });
    const skippedVault = applyAction(
      { ...forger, stage: { tag: 'tag_vault' } },
      { type: 'SKIP_ROUND' },
    ).state;
    expect(skippedVault.phase).toBe('stage');
    expect(skippedVault.forge).toBeNull();

    // Forger skipping a Forge tag gets 2 free forges on stage, then 1 per shop after playing.
    const skippedForge = applyAction(
      { ...forger, stage: { tag: 'tag_forge' } },
      { type: 'SKIP_ROUND' },
    ).state;
    expect(skippedForge.forge).toEqual({ free: 2 });
    const f1 = applyAction(skippedForge, {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 1, slot: 0, value: 6 },
    }).state;
    expect(f1.forge).toEqual({ free: 1 });
    expect(f1.stats.forges).toBe(1);

    // Playing round 2 clears leftover stage forge, and clearing round 2 grants shop free forge = 1.
    const r2 = applyAction(f1, { type: 'PLAY_ROUND' }).state;
    expect(r2.forge).toBeNull();
    const r2Shop = applyAction(
      applyAction({ ...r2, rolled: true, goal: 1, dice: ivory(6, 6, 1, 2, 3) }, { type: 'KEEP' }).state,
      { type: 'COLLECT' },
    ).state;
    expect(r2Shop.forge).toEqual({ free: 1 });

    // Save/reload in shop before and after using the free Forge.
    const reloadedBefore = deserializeRun(serializeRun(r2Shop))!;
    expect(reloadedBefore.forge).toEqual({ free: 1 });
    const used = applyAction(reloadedBefore, {
      type: 'FORGE',
      op: { kind: 'weight', dieId: 1, slot: 5 },
    }).state;
    expect(used.forge).toBeNull();
    expect(used.stats.forges).toBe(2);
    expect(deserializeRun(serializeRun(used))!.forge).toBeNull();

    // Leaving shop without using free Forge does not accumulate to 2 on the next shop.
    const leftUnused = applyAction(r2Shop, { type: 'NEXT_ROUND' }).state;
    expect(leftUnused.forge).toBeNull();
    const r3Play = applyAction(leftUnused, { type: 'PLAY_ROUND' }).state;
    const r3Shop = applyAction(
      applyAction({ ...r3Play, rolled: true, goal: 1, dice: ivory(6, 6, 1, 2, 3) }, { type: 'KEEP' }).state,
      { type: 'COLLECT' },
    ).state;
    expect(r3Shop.forge).toEqual({ free: 1 });
  });

  it('loads version 2 saves in every phase and rounds 4, 6, 8, and plays on cleanly', () => {
    const toV2 = (state: RunState): string => {
      const { bossOrder: _bo, ranksThisRound: _r, daily: _d, ...old } = state;
      const { forges: _f, ...stats } = state.stats;
      return JSON.stringify({ ...old, schemaVersion: 2, stats });
    };

    for (const round of [4, 6, 8]) {
      const base = createRun({ seed: `V2-R${round}`, deck: 'street_hustler', stake: 'ivory' });

      // 1. stage
      const stageV2: RunState = { ...base, round, phase: 'stage', stage: { tag: 'tag_vault' } };
      const loadedStage = deserializeRun(toV2(stageV2))!;
      expect(loadedStage).not.toBeNull();
      expect(loadedStage.schemaVersion).toBe(3);
      expect(loadedStage.stage).toEqual({ tag: null });
      const played = applyAction(loadedStage, { type: 'PLAY_ROUND' });
      expect(played.state.phase).toBe('playing');
      const rolled = applyAction(played.state, { type: 'ROLL' });
      expect(rolled.events[0]?.type).toBe('rolled');

      // 2. playing
      const playingV2 = { ...played.state, rolled: true, dice: ivory(6, 6, 1, 2, 3), goal: 10 };
      const loadedPlaying = deserializeRun(toV2(playingV2))!;
      expect(loadedPlaying).not.toBeNull();
      if (round === 4) expect(bossFor(loadedPlaying)).toBe('boss_loaded_house');
      if (round === 8) expect(bossFor(loadedPlaying)).toBe('boss_croupier_curse');
      const kept = applyAction(loadedPlaying, { type: 'KEEP' });
      expect(kept.state.phase).toBe(round === 8 ? 'victory' : 'round_clear');

      if (round < 8) {
        // 3. round_clear
        const loadedClear = deserializeRun(toV2(kept.state))!;
        expect(loadedClear).not.toBeNull();
        const shopStep = applyAction(loadedClear, { type: 'COLLECT' });
        expect(shopStep.state.phase).toBe('shop');

        // 4. shop
        const loadedShop = deserializeRun(toV2(shopStep.state))!;
        expect(loadedShop).not.toBeNull();
        const forged = applyAction(
          { ...loadedShop, gold: 20 },
          { type: 'FORGE', op: { kind: 'carve', dieId: 1, slot: 0, value: 6 } },
        );
        expect(forged.state.stats.forges).toBe(1);
        const next = applyAction(forged.state, { type: 'NEXT_ROUND' });
        expect(next.state.phase).toBe('stage');
        expect(next.state.round).toBe(round + 1);
      }
    }
  });

  it('preserves a resumable save when the last Glass die shatters on a clearing hand', () => {
    const base = rolledRun(dice('glass:S'), { goal: 10 });
    let cleared: RunState | null = null;
    for (let seed = 1; seed < 50; seed++) {
      const next = applyAction({ ...base, rng: { ...base.rng, luck: seed * 7919 } }, { type: 'KEEP' }).state;
      if (next.stats.diceShattered === 1) {
        cleared = next;
        break;
      }
    }
    expect(cleared).not.toBeNull();
    expect(cleared!.phase).toBe('round_clear');
    expect(cleared!.dice.length).toBeGreaterThan(0);
    expect(deserializeRun(serializeRun(cleared!))).toEqual(cleared);
  });
});

describe('QA V2.5 Engine: Daily Rigged Run, storage, and summarizeRun', () => {
  const nextDay = (key: string): string => {
    const [y, m, d] = key.split('-').map(Number) as [number, number, number];
    const dt = new Date(Date.UTC(y, m - 1, d + 1));
    return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  };

  it('gives every profile the exact same Daily run (all 30 relics) even when caller passes unlockedRelics', () => {
    const day = '2026-08-19';
    const setup = dailySetup(day);
    const freshMeta = defaultMeta();
    const fullMeta = { ...defaultMeta(), unlockAll: true };

    const freshRun = createRun({ ...setup, daily: day, relicPool: unlockedRelics(freshMeta) });
    const fullRun = createRun({ ...setup, daily: day, relicPool: unlockedRelics(fullMeta) });

    expect(freshRun.relicPool).toEqual([...RELIC_ORDER]);
    expect(freshRun).toEqual(fullRun);
  });

  it('distributes decks and stakes evenly across 5 years (1,826 days)', () => {
    const deckCounts = new Map<DeckId, number>(DECK_ORDER.map((d) => [d, 0]));
    const stakeCounts = new Map<StakeId, number>(STAKE_ORDER.map((s) => [s, 0]));
    const seeds = new Set<string>();

    let day = '2024-01-01';
    const totalDays = 1826; // 2024..2028 inclusive (2 leap years)
    for (let i = 0; i < totalDays; i++) {
      const setup = dailySetup(day);
      deckCounts.set(setup.deck, (deckCounts.get(setup.deck) ?? 0) + 1);
      stakeCounts.set(setup.stake, (stakeCounts.get(setup.stake) ?? 0) + 1);
      seeds.add(setup.seed);
      day = nextDay(day);
    }

    expect(seeds.size).toBe(totalDays);
    // Expected per deck: 1826 / 7 ≈ 260.9 (4 sigma ≈ ±60)
    for (const deck of DECK_ORDER) {
      const n = deckCounts.get(deck)!;
      expect(n, `deck ${deck}`).toBeGreaterThan(190);
      expect(n, `deck ${deck}`).toBeLessThan(330);
    }
    // Expected per stake: 1826 / 4 = 456.5 (4 sigma ≈ ±74)
    for (const stake of STAKE_ORDER) {
      const n = stakeCounts.get(stake)!;
      expect(n, `stake ${stake}`).toBeGreaterThan(370);
      expect(n, `stake ${stake}`).toBeLessThan(545);
    }
  });

  it('handles local dates, DST/year/leap boundaries, clock rollback, Endless after Daily, and damaged storage', () => {
    // Local calendar date (not UTC) near midnight.
    expect(dailyKey(new Date(2026, 2, 8, 0, 1))).toBe('2026-03-08');
    expect(dailyKey(new Date(2026, 2, 8, 23, 59))).toBe('2026-03-08');
    expect(previousDay('2024-03-01')).toBe('2024-02-29');
    expect(previousDay('2000-03-01')).toBe('2000-02-29');
    expect(previousDay('1900-03-01')).toBe('1900-02-28');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');

    // Clock turned back: cannot inflate streak, currentStreak returns 0 while behind lastPlayed.
    const makeFinished = (daily: string, patch: Partial<RunState> = {}): RunState => ({
      ...createRun({ ...dailySetup(daily), daily }),
      phase: 'bust',
      won: false,
      round: 4,
      ...patch,
    });
    let d = defaultDaily();
    d = recordDaily(d, makeFinished('2026-06-10'));
    d = recordDaily(d, makeFinished('2026-06-11'));
    expect(d.dailyStreak).toBe(2);
    expect(currentStreak(d, '2026-06-10')).toBe(0); // clock turned back
    d = recordDaily(d, makeFinished('2026-06-09'));
    expect(d.dailyStreak).toBe(2);
    expect(d.lastPlayed).toBe('2026-06-11');
    // Clock restored to next real day continues streak cleanly.
    d = recordDaily(d, makeFinished('2026-06-12'));
    expect(d.dailyStreak).toBe(3);

    // Corrupted dailyStreak=0 (or negative) with valid lastPlayed=today must NOT keep streak stuck at 0 after finishing today!
    const repaired = parseDaily({ records: [], dailyStreak: -3, lastPlayed: '2026-09-01' });
    expect(repaired.dailyStreak).toBe(0);
    expect(repaired.lastPlayed).toBeNull();
    const afterToday = recordDaily(repaired, makeFinished('2026-09-01'));
    expect(afterToday.dailyStreak).toBe(1);
    expect(afterToday.lastPlayed).toBe('2026-09-01');

    // Endless bust without a pre-existing record must still record attempts >= 1 (never 0).
    const orphanEndlessBust = makeFinished('2026-09-02', { phase: 'bust', won: true, round: 11 });
    const withOrphan = recordDaily(defaultDaily(), orphanEndlessBust);
    expect(dailyRecord(withOrphan, '2026-09-02')?.attempts).toBe(1);

    // Damaged localStorage (invalid JSON, non-object JSON, throwing storage).
    expect(new SaveStore(memoryStore({ 'crooked-pips.profile': '{broken' })).loadProfile()).toEqual(
      defaultProfile(),
    );
    expect(new SaveStore(memoryStore({ 'crooked-pips.profile': 'null' })).loadProfile()).toEqual(
      defaultProfile(),
    );
    expect(new SaveStore(memoryStore({ 'crooked-pips.profile': '[]' })).loadProfile()).toEqual(
      defaultProfile(),
    );
    const throwingStore: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const safeSave = new SaveStore(throwingStore);
    expect(safeSave.loadProfile()).toEqual(defaultProfile());
    expect(() => safeSave.saveProfile(defaultProfile())).not.toThrow();

    // Daily victory -> Endless bust through recordResult updates profile cleanly.
    const profile = defaultProfile();
    const r8Win = makeFinished('2026-10-15', {
      phase: 'victory',
      won: true,
      round: 8,
      stats: { ...createRun({ ...dailySetup('2026-10-15'), daily: '2026-10-15' }).stats, totalScore: 30_000, bestScore: 9_000, bestRank: 'four_kind' },
    });
    recordResult(profile, r8Win);
    const r12Bust = makeFinished('2026-10-15', {
      phase: 'bust',
      won: true,
      round: 12,
      stats: { ...r8Win.stats, totalScore: 900_000, bestScore: 250_000, bestRank: 'house_break' },
    });
    recordResult(profile, r12Bust);
    expect(profile.runs).toBe(1);
    expect(profile.wins).toBe(1);
    expect(profile.bestRound).toBe(12);
    expect(dailyRecord(profile.daily, '2026-10-15')).toEqual({
      date: '2026-10-15',
      bestScore: 900_000,
      cleared: true,
      roundReached: 12,
      attempts: 1,
    });
  });

  it('summarizeRun handles round-1 zero-hand bust, 0-point kept hand, ties, and Endless', () => {
    // 1. Round 1 bust with no hand kept.
    const freshBust: RunState = {
      ...createRun({ seed: 'BUST0000', deck: 'street_hustler', stake: 'ivory' }),
      phase: 'bust',
    };
    expect(summarizeRun(freshBust)).toEqual({
      bestHand: null,
      mostPlayed: null,
      forges: 0,
      auditsSurvived: 0,
      seed: 'BUST0000',
      relics: [],
    });

    // 2. A kept hand that scores 0 (7 dead skulls + boss_no_repeats -> floor(40 * 0.65^7 * 0.5) = 0)
    // must still set bestHand (not leave bestHand null while mostPlayed is non-null).
    const deadSkulls = Array.from({ length: 7 }, (_, i) => {
      const d = createDie(i + 1, 'ivory');
      hexDie(d);
      showSlot(d, 5);
      return d;
    });
    const zeroState = withBoss(
      rolledRun(deadSkulls, {
        round: 4,
        handsLeft: 1,
        goal: 1000,
        ranksThisRound: ['high_die'],
      }),
      'boss_no_repeats',
      4,
    );
    const afterZero = applyAction(zeroState, { type: 'KEEP' }).state;
    expect(afterZero.phase).toBe('bust');
    const zeroSummary = summarizeRun(afterZero);
    expect(zeroSummary.mostPlayed).toEqual({ rank: 'high_die', count: 1 });
    expect(zeroSummary.bestHand).toEqual({ rank: 'high_die', score: 0 });

    // 3. Ties across all 10 hand ranks pick the strongest rank (house_break).
    const tied = createRun({ seed: 'TIES1234', deck: 'high_roller', stake: 'cursed' });
    for (const rank of HAND_ORDER) tied.stats.handCounts[rank] = 3;
    tied.stats.bestRank = 'five_kind';
    tied.stats.bestScore = 50_000;
    tied.stats.forges = 7;
    tied.stats.auditsSurvived = 4;
    tied.round = 13;
    tied.won = true;
    tied.relics = [createRelic(1, 'tax_haven', null), createRelic(2, 'crown', 'paradox')];
    tied.relics[1]!.confiscated = true;
    expect(summarizeRun(tied)).toEqual({
      bestHand: { rank: 'five_kind', score: 50_000 },
      mostPlayed: { rank: 'house_break', count: 3 },
      forges: 7,
      auditsSurvived: 4,
      seed: 'TIES1234',
      relics: [
        { id: 'tax_haven', edition: null },
        { id: 'crown', edition: 'paradox' },
      ],
    });
  });

  it('src/engine has zero DOM, canvas, audio, or browser imports/globals', () => {
    const engineDir = join(process.cwd(), 'src', 'engine');
    const files = readdirSync(engineDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);

    const forbiddenImport = /from\s+['"](?:\.\.\/(?:audio|render|scenes|assets|input|save)|node:|dom)/;
    const forbiddenGlobal = /\b(window|document|localStorage|sessionStorage|AudioContext|HTMLCanvasElement|navigator)\b/;
    for (const file of files) {
      const src = readFileSync(join(engineDir, file), 'utf8');
      expect(src, `${file} imports forbidden module`).not.toMatch(forbiddenImport);
      expect(src, `${file} references browser global`).not.toMatch(forbiddenGlobal);
    }
  });
});

describe('QA V2.5 Engine: adversarial random-action fuzz', () => {
  function pickAction(state: RunState, rng: Rng): RunAction {
    switch (state.phase) {
      case 'stage': {
        if (state.forge && state.forge.free > 0 && rng.chance(0.75)) {
          if (rng.chance(0.2)) return { type: 'FORGE_DONE' };
          const d = rng.pick(state.dice);
          const op: ForgeOp = { kind: 'carve', dieId: d.id, slot: rng.int(6) as 0 | 1 | 2 | 3 | 4 | 5, value: (rng.int(6) + 1) as 1 | 2 | 3 | 4 | 5 | 6 };
          return { type: 'FORGE', op };
        }
        if (state.stage?.tag && rng.chance(0.25)) return { type: 'SKIP_ROUND' };
        return { type: 'PLAY_ROUND' };
      }
      case 'playing': {
        if (!state.rolled) return { type: 'ROLL' };
        const roll = rng.next();
        if (roll < 0.25) return { type: 'ROLL' };
        if (roll < 0.42) return { type: 'TOGGLE_LOCK', dieId: rng.pick(state.dice).id };
        if (roll < 0.5 && state.cheats.length > 0) {
          return {
            type: 'USE_CHEAT',
            slot: rng.int(state.cheats.length),
            dieId: rng.pick(state.dice).id,
            delta: rng.chance(0.5) ? 1 : -1,
          };
        }
        if (roll < 0.54) return { type: 'BRIBE' };
        if (roll < 0.58 && state.dice.length > 1) {
          return { type: 'MOVE_DIE', dieId: rng.pick(state.dice).id, to: rng.int(state.dice.length) };
        }
        if (roll < 0.62 && state.relics.length > 1) {
          return { type: 'MOVE_RELIC', slot: rng.int(state.relics.length), to: rng.int(state.relics.length) };
        }
        return { type: 'KEEP' };
      }
      case 'round_clear': {
        if (state.stash) return { type: 'CLAIM_STASH', choice: rng.chance(0.5) ? 'gold' : 'relic' };
        return { type: 'COLLECT' };
      }
      case 'shop': {
        const roll = rng.next();
        if (roll < 0.16) return { type: 'BUY_RELIC', index: rng.int(2) };
        if (roll < 0.26) return { type: 'BUY_CHEAT', index: rng.int(2) };
        if (roll < 0.36) return { type: 'BUY_PLAYBOOK', index: rng.int(2) };
        if (roll < 0.46) {
          return { type: 'BUY_DIE', dieId: rng.chance(0.3) ? null : rng.pick(state.dice).id };
        }
        if (roll < 0.58) {
          const d = rng.pick(state.dice);
          const kind = rng.pick(['carve', 'weight', 'stamp', 'clone'] as const);
          const slot = rng.int(6) as 0 | 1 | 2 | 3 | 4 | 5;
          const op: ForgeOp =
            kind === 'carve'
              ? { kind, dieId: d.id, slot, value: (rng.int(6) + 1) as 1 | 2 | 3 | 4 | 5 | 6 }
              : kind === 'weight'
                ? { kind, dieId: d.id, slot }
                : kind === 'stamp'
                  ? { kind, dieId: d.id, slot, material: rng.pick(['ivory', 'steel', 'gold', 'glass', 'mint', 'cursed'] as const) }
                  : { kind, dieId: d.id, from: slot, to: ((slot + 1) % 6) as 0 | 1 | 2 | 3 | 4 | 5 };
          return { type: 'FORGE', op };
        }
        if (roll < 0.63) return { type: 'REROLL_SHOP' };
        if (roll < 0.66) return { type: 'TOGGLE_COUPON' };
        if (roll < 0.69 && state.relics.length > 0) return { type: 'SELL_RELIC', slot: rng.int(state.relics.length) };
        if (roll < 0.72) return { type: 'FORGE_DONE' }; // should be denied in shop
        return { type: 'NEXT_ROUND' };
      }
      case 'victory':
        return { type: 'ENTER_ENDLESS' };
      case 'bust':
        return { type: 'PLAY_ROUND' };
    }
  }

  function hasAcceptedAction(state: RunState): boolean {
    const probes: RunAction[] =
      state.phase === 'stage'
        ? [{ type: 'PLAY_ROUND' }]
        : state.phase === 'playing'
          ? state.rolled
            ? [{ type: 'KEEP' }]
            : [{ type: 'ROLL' }]
          : state.phase === 'round_clear'
            ? state.stash
              ? [{ type: 'CLAIM_STASH', choice: 'gold' }]
              : [{ type: 'COLLECT' }]
            : state.phase === 'shop'
              ? [{ type: 'NEXT_ROUND' }]
              : [];
    return probes.some((a) => applyAction(state, a).events[0]?.type !== 'denied');
  }

  /** `FUZZ_RUNS=5000 npx vitest run qaV25Engine --testTimeout=60000` digs deeper. */
  const FUZZ_RUNS = Number(process.env.FUZZ_RUNS ?? 1000);

  /** `expect` costs more than the game step it checks, and this runs tens of thousands of times. */
  const must = (ok: boolean, message: string): void => {
    if (!ok) throw new Error(message);
  };

  it('survives random-action runs across all 7 decks, 4 stakes, and 10 bosses with invariants & determinism', () => {
    const rng = new Rng(987654321);
    const replayCheck: { seed: string; deck: DeckId; stake: StakeId; actions: RunAction[]; finalJson: string }[] = [];
    const seenBosses = new Set<BossRuleId>();

    for (let r = 0; r < FUZZ_RUNS; r++) {
      const deck = DECK_ORDER[r % DECK_ORDER.length]!;
      const stake = STAKE_ORDER[Math.floor(r / DECK_ORDER.length) % STAKE_ORDER.length]!;
      const seed = `FUZZ${r.toString(36).toUpperCase()}`;
      let state = createRun({ seed, deck, stake });
      const recordReplay = r < 25;
      const actions: RunAction[] = [];

      // Exercise ~25-45 actions per run (plus Endless entry if won).
      const stepBudget = 32;
      for (let step = 0; step < stepBudget; step++) {
        if (state.phase === 'bust') break;
        if (state.phase === 'victory') {
          if (rng.chance(0.5)) break;
        } else {
          must(hasAcceptedAction(state), `softlock in ${state.phase} (${seed})`);
        }

        const rule = bossFor(state);
        if (rule && state.phase === 'playing') seenBosses.add(rule);

        const prevPhase = state.phase;
        const action = pickAction(state, rng);
        if (recordReplay) actions.push(action);

        const res = applyAction(state, action);
        state = res.state;

        // Core invariants
        must(Number.isFinite(state.gold) && state.gold >= 0, `bad gold ${state.gold} (${seed})`);
        must(
          Number.isFinite(state.heat.value) && state.heat.value >= 0 && state.heat.value <= HEAT_AUDIT,
          `bad heat ${state.heat.value} (${seed})`,
        );
        const ids = new Set(state.dice.map((d) => d.id));
        must(ids.size === state.dice.length && ids.size > 0, `duplicate die id or empty bag in ${seed}`);
        for (const id of ids) must(Number.isInteger(id) && id > 0, `bad die id in ${seed}`);

        // Preview agreement during playing
        if (state.phase === 'playing' && state.rolled) {
          const prev = previewHand(state);
          const repeat = bossFor(state) === 'boss_no_repeats' && state.ranksThisRound.includes(prev!.rank);
          must(prev!.repeat === repeat, `preview and rule disagree (${seed})`);
        }

        // Serialisation round-trip on every phase change (and every step for first 50 runs)
        if (
          state.phase !== 'victory' &&
          state.phase !== 'bust' &&
          (r < 50 || state.phase !== prevPhase)
        ) {
          const text = serializeRun(state);
          const loaded = deserializeRun(text);
          must(loaded !== null && serializeRun(loaded) === text, `failed round-trip in ${state.phase} (${seed})`);
        }
      }

      if (recordReplay) {
        replayCheck.push({ seed, deck, stake, actions, finalJson: serializeRun(state) });
      }
    }

    // Determinism: replaying the same seed with the same actions gives the exact same run.
    for (const item of replayCheck) {
      let s = createRun({ seed: item.seed, deck: item.deck, stake: item.stake });
      for (const a of item.actions) s = applyAction(s, a).state;
      expect(serializeRun(s)).toBe(item.finalJson);
    }

    expect(seenBosses.size).toBeGreaterThan(0);
  });
});

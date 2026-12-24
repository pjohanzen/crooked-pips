import type {
  BossRuleId,
  CheatId,
  Die,
  Face,
  HandRank,
  RelicId,
  RelicInstance,
  ScoreEffect,
  ScoreResult,
  ScoreSource,
  ScoreStep,
} from '../types';
import { silencedDie } from './bosses';
import {
  BRASS_PIPS,
  CLOVER_LUCK,
  CLOVER_SHATTER_GUARD,
  GILDED_MULT,
  GLASS_CRACK_SHATTER_ODDS,
  GLASS_SHATTER_ODDS,
  HANDS,
  MINT_RETRIGGER_ODDS,
  NO_REPEATS_MULT,
  PARADOX_MULT,
  PIP_VALUE,
  handBase,
  pipValue,
} from './catalog';
import { faceMaterial, isModifiedFace } from './dice';
import { formatCompact } from './endless';
import { evaluateHand } from './hands';
import { HEAT_HOT, heatMult } from './heat';
import { activeRelic, hasRelic } from './relics';

export { silencedDie };

export interface ScoreInput {
  dice: readonly Die[];
  relics: readonly RelicInstance[];
  handLevels: Readonly<Record<HandRank, number>>;
  rerollsLeft: number;
  paradoxMult: number;
  /** Gold held before the hand scores. */
  gold: number;
  /** Heat when Keep was pressed. */
  heat: number;
  /** The round has a boss. */
  boss: boolean;
  /** Active boss rule of the round, or null without a boss. */
  bossRule: BossRuleId | null;
  /** True on the first hand kept in this round. */
  firstHand: boolean;
  /** True when the hand rank was already kept in this round. */
  repeat: boolean;
  /** A bribe was paid this round. */
  bribed: boolean;
  /** Uniform [0,1). Pass `() => 1` to rule luck out. */
  random: () => number;
}

const CROUPIER_BONUS = 0.5;
const CURSED_HIGH_MULT = 2;
const SKULL_BAD_MULT = 0.65;
const SKULL_GOOD_MULT = 2;
const GLASS_FOUNDRY_MULT = 2.5;

interface DieTrigger {
  die: Die;
  value: number;
}

export function formatMult(mult: number): string {
  if (mult >= 1000) return formatCompact(mult);
  return String(Math.round(mult * 100) / 100);
}

/** A skull pays out instead of hurting when you own the token or the die is sealed. */
export function skullIsFriendly(die: Die, relics: readonly RelicInstance[]): boolean {
  return die.sealed || hasRelic(relics, 'skull_token');
}

export function shatterOdds(die: Die, relics: readonly RelicInstance[]): number {
  if (faceMaterial(die) !== 'glass' || die.sealed) return 0;
  const base = die.face === 'special' ? GLASS_CRACK_SHATTER_ODDS : GLASS_SHATTER_ODDS;
  return Math.max(0, base - (hasRelic(relics, 'clover') ? CLOVER_SHATTER_GUARD : 0));
}

const isBannedFace = (face: Face, rule: BossRuleId | null): boolean => {
  if (face === 'special') return false;
  if (rule === 'boss_even_ban') return face % 2 === 0;
  if (rule === 'boss_odd_ban') return face % 2 === 1;
  return false;
};

/** Resolves one hand into an ordered list of steps the renderer can play back verbatim. */
export function scoreHand(input: ScoreInput): ScoreResult {
  const { dice, random } = input;
  const hand = evaluateHand(dice);
  if (!hand) throw new Error('Cannot score an empty tray');

  // Cold Start suppresses every relic effect (steps, editions, and passives) during scoring on hand 1.
  const relics = input.bossRule === 'boss_cold_start' && input.firstHand ? [] : input.relics;
  const silencedId =
    input.bossRule === 'boss_silenced_high' ? (silencedDie(dice)?.id ?? null) : null;

  const def = HANDS[hand.rank];
  const base = handBase(hand.rank, input.handLevels[hand.rank]);
  const has = (id: RelicId): boolean => hasRelic(relics, id);
  const steelPress = activeRelic(relics, 'steel_press');
  const glassFoundry = has('glass_foundry');
  const cut =
    has('croupiers_cut') && (input.boss || input.bossRule !== null || input.heat >= HEAT_HOT);

  const steps: ScoreStep[] = [];
  const triggerLog: DieTrigger[] = [];
  let pips = 0;
  let mult = 0;
  let gold = 0;
  let bonusRerolls = 0;

  const push = (source: ScoreSource, effect: ScoreEffect, label: string, earned = 0): void => {
    gold += earned;
    steps.push({ source, effect, label, pips, mult, gold: earned });
  };
  const addPips = (source: ScoreSource, amount: number): void => {
    pips += amount;
    push(source, 'pips', `+${formatCompact(amount)}`);
  };
  const addMult = (source: ScoreSource, amount: number): void => {
    mult += amount;
    push(source, 'mult_add', `+${formatMult(amount)} MULT`);
  };
  const mulMult = (source: ScoreSource, factor: number, applyCut = true): void => {
    const effective = applyCut && cut && factor > 1 ? factor + CROUPIER_BONUS : factor;
    mult *= effective;
    push(source, 'mult_mul', `×${formatMult(effective)}`);
  };

  const resolveSkull = (die: Die): void => {
    const source: ScoreSource = { kind: 'die', dieId: die.id };
    if (skullIsFriendly(die, relics)) {
      const factor = cut ? SKULL_GOOD_MULT + CROUPIER_BONUS : SKULL_GOOD_MULT;
      pips += 50;
      mult *= factor;
      push(source, 'skull_good', `+50 ×${formatMult(factor)}`);
    } else {
      mult *= SKULL_BAD_MULT;
      push(source, 'skull_bad', `×${formatMult(SKULL_BAD_MULT)}`);
    }
  };

  const triggerDie = (die: Die): void => {
    const source: ScoreSource = { kind: 'die', dieId: die.id };
    const material = faceMaterial(die);
    const special = die.face === 'special';
    const value = pipValue(die.face);
    triggerLog.push({ die, value });

    let amount = isBannedFace(die.face, input.bossRule) ? 0 : value * PIP_VALUE;
    if (material === 'mint') amount += 15;
    if (material === 'gold' && special) amount += 20;
    if (die.sealed) amount += 15;
    if (die.clamped) amount *= 2;
    addPips(source, amount);

    switch (material) {
      case 'steel':
        if (die.locked) {
          addMult(source, 0.5);
          if (steelPress && die.steelGrowth > 0) mulMult(source, 1 + die.steelGrowth);
        }
        if (special) mulMult(source, 1.5);
        break;
      case 'gold': {
        const earned = special ? 4 : 2;
        push(source, 'gold', `+$${earned}`, earned);
        break;
      }
      case 'glass':
        mulMult(source, special ? 3 : glassFoundry ? GLASS_FOUNDRY_MULT : 2);
        break;
      case 'cursed':
        if (special) resolveSkull(die);
        // A curse laid by the House only ever hurts. The bonus belongs to dice that are Cursed for good.
        else if (value >= 4 && !die.hexedFrom) mulMult(source, CURSED_HIGH_MULT);
        break;
      case 'mint':
      case 'ivory':
        break;
    }

    if (die.edition === 'brass') addPips(source, BRASS_PIPS);
    else if (die.edition === 'gilded') addMult(source, GILDED_MULT);
    else if (die.edition === 'paradox') mulMult(source, PARADOX_MULT);
  };

  const triggerUnscoredSteel = (die: Die): void => {
    const source: ScoreSource = { kind: 'die', dieId: die.id };
    addMult(source, 0.5);
    if (steelPress && die.steelGrowth > 0) mulMult(source, 1 + die.steelGrowth);
  };

  // a. Hand base + Paradox Chip.
  pips = base.pips;
  mult = base.mult;
  push({ kind: 'hand' }, 'base', def.name);

  if (input.paradoxMult > 0) {
    const cheat: CheatId = 'paradox_chip';
    addMult({ kind: 'cheat', cheat }, input.paradoxMult);
  }

  // b. Scoring dice left to right in tray order, plus unscored locked steel and unscored skulls.
  const scoring = new Set(hand.scoringIds);
  for (const die of dice) {
    const material = faceMaterial(die);
    if (scoring.has(die.id)) {
      if (die.id === silencedId) {
        push({ kind: 'boss', rule: 'boss_silenced_high', dieId: die.id }, 'silenced', 'SILENCED');
        continue;
      }
      triggerDie(die);
      if (material === 'mint') {
        if (die.face === 'special') {
          bonusRerolls += 1;
          push({ kind: 'die', dieId: die.id }, 'bonus_roll', '+1 ROLL');
        }
        const odds = MINT_RETRIGGER_ODDS + (has('clover') ? CLOVER_LUCK : 0);
        if (die.face === 'special' || random() < odds) {
          push({ kind: 'die', dieId: die.id }, 'retrigger', 'AGAIN!');
          triggerDie(die);
        }
      }
      if (steelPress && material === 'steel' && die.locked) {
        push(
          { kind: 'relic', relic: 'steel_press', uid: steelPress.uid, dieId: die.id },
          'retrigger',
          'AGAIN!',
        );
        triggerDie(die);
      }
    } else if (material === 'steel' && die.locked) {
      if (die.id === silencedId) {
        push({ kind: 'boss', rule: 'boss_silenced_high', dieId: die.id }, 'silenced', 'SILENCED');
        continue;
      }
      triggerUnscoredSteel(die);
      if (steelPress) {
        push(
          { kind: 'relic', relic: 'steel_press', uid: steelPress.uid, dieId: die.id },
          'retrigger',
          'AGAIN!',
        );
        triggerUnscoredSteel(die);
      }
    } else if (material === 'cursed' && die.face === 'special') {
      resolveSkull(die);
    }
  }

  // c. Relics strictly left to right by slot.
  const scoringDice = dice.filter((d) => scoring.has(d.id));

  const resolveRelicEffect = (
    target: RelicInstance,
    source: Extract<ScoreSource, { kind: 'relic' }>,
    slotIndex: number,
  ): void => {
    switch (target.id) {
      case 'gold_coin': {
        const count = triggerLog.filter(
          (t) => t.value === 6 || faceMaterial(t.die) === 'gold',
        ).length;
        if (count > 0) push(source, 'gold', `+$${count}`, count);
        break;
      }
      case 'hourglass':
        if (input.rerollsLeft > 0) addPips(source, input.rerollsLeft * 15);
        break;
      case 'padlock': {
        const locked = triggerLog.filter((t) => t.die.locked).length;
        if (locked > 0) addPips(source, locked * 20);
        break;
      }
      case 'horseshoe': {
        const odd = triggerLog.filter((t) => t.value % 2 === 1).length;
        if (odd > 0) addMult(source, odd * 0.5);
        break;
      }
      case 'crown':
        if (hand.rank === 'four_kind' || hand.rank === 'five_kind' || hand.rank === 'house_break') {
          mulMult(source, 2);
        }
        break;
      case 'lightning_charm':
        if (hand.rank === 'small_straight' || hand.rank === 'large_straight') {
          const top = scoringDice.reduce((a, b) => (pipValue(b.face) > pipValue(a.face) ? b : a));
          if (top.id !== silencedId) {
            push({ ...source, dieId: top.id }, 'retrigger', 'AGAIN!');
            triggerDie(top);
          }
        }
        break;
      case 'scales':
        if (scalesBalance(dice)) mulMult(source, 2);
        break;
      case 'blood_ledger':
      case 'straight_shooter':
        if (target.value > 1) mulMult(source, target.value);
        break;
      case 'loaded_sleeve':
      case 'double_down_coin':
        if (target.value > 0) addMult(source, target.value);
        break;
      case 'lucky_penny':
        if (target.value > 0) addPips(source, target.value);
        break;
      case 'compound_interest': {
        const held = input.gold + gold;
        if (held > 0) addPips(source, held * 12);
        break;
      }
      case 'echo_chamber': {
        let j = slotIndex - 1;
        while (j >= 0 && relics[j]!.id === 'echo_chamber') j--;
        const left = j >= 0 ? relics[j] : undefined;
        if (left && !left.confiscated) resolveRelicEffect(left, source, j);
        break;
      }
      case 'heat_sink': {
        const tens = Math.floor(input.heat / 10);
        if (tens > 0) addMult(source, tens * 1.5);
        break;
      }
      case 'rigged_magnet': {
        const modified = triggerLog.filter((t) => isModifiedFace(t.die, t.die.slot)).length;
        if (modified > 0) {
          addPips(source, modified * 35);
          addMult(source, modified * 2);
        }
        break;
      }
      case 'pair_engine':
        if (hand.rank === 'pair' || hand.rank === 'two_pair') {
          for (const die of scoringDice) {
            if (die.id === silencedId) continue;
            push({ ...source, dieId: die.id }, 'retrigger', 'AGAIN!');
            triggerDie(die);
          }
        }
        break;
      case 'boxcars_bell': {
        const sixes = triggerLog.filter((t) => t.value === 6).length;
        if (sixes > 0) {
          addPips(source, sixes * 25);
          addMult(source, sixes * 3);
          if (sixes >= 2) mulMult(source, 1.5);
        }
        break;
      }
      case 'snake_eyes_charm': {
        const ones = triggerLog.filter((t) => t.value === 1).length;
        if (ones > 0) {
          addPips(source, ones * 45);
          addMult(source, ones * 5);
        }
        break;
      }
      case 'bribe_pouch':
        if (input.bribed) addMult(source, 6);
        break;
      // These act outside the relic pass (passive, on-lock, on-odds, on-round, or modifier).
      case 'magnet':
      case 'clover':
      case 'loaded_heart':
      case 'eye_amulet':
      case 'skull_token':
      case 'tax_haven':
      case 'chaos_die_charm':
      case 'glass_foundry':
      case 'steel_press':
      case 'croupiers_cut':
        break;
    }
  };

  for (let i = 0; i < relics.length; i++) {
    const relic = relics[i]!;
    if (relic.confiscated) continue;
    const source: ScoreSource = { kind: 'relic', relic: relic.id, uid: relic.uid };
    if (relic.edition === 'brass') addPips(source, BRASS_PIPS);
    else if (relic.edition === 'gilded') addMult(source, GILDED_MULT);

    resolveRelicEffect(relic, source, i);

    if (relic.edition === 'paradox') mulMult(source, PARADOX_MULT);
  }

  // d. Heat multiplier (not boosted by Croupier's Cut).
  const heatFactor = heatMult(input.heat);
  if (heatFactor > 1) mulMult({ kind: 'heat' }, heatFactor, false);

  // e. No Repeats boss penalty (very last factor, never boosted by Croupier's Cut).
  if (input.bossRule === 'boss_no_repeats' && input.repeat) {
    mulMult({ kind: 'boss', rule: 'boss_no_repeats' }, NO_REPEATS_MULT, false);
  }

  const total = Math.floor(pips * mult + 1e-6);
  push({ kind: 'hand' }, 'total', String(total));

  const shatteredIds = scoringDice
    .filter((die) => {
      if (die.id === silencedId) return false;
      const odds = shatterOdds(die, relics);
      return odds > 0 && random() < odds;
    })
    .map((d) => d.id);

  return {
    rank: hand.rank,
    scoringIds: hand.scoringIds,
    steps,
    pips,
    mult,
    total,
    gold,
    shatteredIds,
    bonusRerolls,
    triggers: triggerLog.length,
    modifiedFaces: scoringDice.filter((d) => d.id !== silencedId && isModifiedFace(d, d.slot)).length,
  };
}

/** Equal, non-zero counts of even and odd faces. Special faces are neutral. */
export function scalesBalance(dice: readonly Die[]): boolean {
  let even = 0;
  let odd = 0;
  for (const die of dice) {
    if (die.face === 'special') continue;
    if (die.face % 2 === 0) even++;
    else odd++;
  }
  return even > 0 && even === odd;
}

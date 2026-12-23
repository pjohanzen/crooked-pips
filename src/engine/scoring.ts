import type {
  CheatId,
  Die,
  HandRank,
  RelicId,
  RelicInstance,
  ScoreEffect,
  ScoreResult,
  ScoreSource,
  ScoreStep,
} from '../types';
import {
  CLOVER_LUCK,
  CLOVER_SHATTER_GUARD,
  GLASS_CRACK_SHATTER_ODDS,
  GLASS_SHATTER_ODDS,
  HANDS,
  MINT_RETRIGGER_ODDS,
  PIP_VALUE,
  handBase,
  pipValue,
} from './catalog';
import { faceMaterial, isModifiedFace } from './dice';
import { evaluateHand } from './hands';
import { hasRelic } from './relics';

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
  /** A bribe was paid this round. */
  bribed: boolean;
  /** Uniform [0,1). Pass `() => 1` to rule luck out. */
  random: () => number;
}

export function formatMult(mult: number): string {
  if (mult >= 1000) return String(Math.round(mult));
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

/** Resolves one hand into an ordered list of steps the renderer can play back verbatim. */
export function scoreHand(input: ScoreInput): ScoreResult {
  const { dice, relics, random } = input;
  const hand = evaluateHand(dice);
  if (!hand) throw new Error('Cannot score an empty tray');

  const def = HANDS[hand.rank];
  const base = handBase(hand.rank, input.handLevels[hand.rank]);
  const has = (id: RelicId): boolean => hasRelic(relics, id);
  const steps: ScoreStep[] = [];
  let pips = 0;
  let mult = 0;
  let gold = 0;
  let bonusRerolls = 0;
  let triggers = 0;

  const push = (source: ScoreSource, effect: ScoreEffect, label: string, earned = 0): void => {
    gold += earned;
    steps.push({ source, effect, label, pips, mult, gold: earned });
  };
  const addPips = (source: ScoreSource, amount: number): void => {
    pips += amount;
    push(source, 'pips', `+${amount}`);
  };
  const addMult = (source: ScoreSource, amount: number): void => {
    mult += amount;
    push(source, 'mult_add', `+${formatMult(amount)}×`);
  };
  const mulMult = (source: ScoreSource, factor: number): void => {
    mult *= factor;
    push(source, 'mult_mul', `×${formatMult(factor)}`);
  };

  const resolveSkull = (die: Die): void => {
    const source: ScoreSource = { kind: 'die', dieId: die.id };
    if (skullIsFriendly(die, relics)) {
      pips += 50;
      mult *= 2;
      push(source, 'skull_good', '+50 ×2');
    } else {
      mult *= 0.75;
      push(source, 'skull_bad', '×0.75');
    }
  };

  const triggerDie = (die: Die): void => {
    const source: ScoreSource = { kind: 'die', dieId: die.id };
    const material = faceMaterial(die);
    const special = die.face === 'special';
    const value = pipValue(die.face);
    triggers++;

    let amount = value * PIP_VALUE;
    if (material === 'mint') amount += 15;
    if (material === 'gold' && special) amount += 20;
    if (die.sealed) amount += 15;
    if (die.clamped) amount *= 2;
    addPips(source, amount);

    switch (material) {
      case 'steel':
        if (die.locked) addMult(source, 0.5);
        if (special) mulMult(source, 1.5);
        break;
      case 'gold': {
        const earned = special ? 4 : 2;
        push(source, 'gold', `+$${earned}`, earned);
        break;
      }
      case 'glass':
        mulMult(source, special ? 3 : 2);
        break;
      case 'cursed':
        if (special) resolveSkull(die);
        else if (value >= 4) mulMult(source, 2.5);
        break;
      case 'mint':
      case 'ivory':
        break;
    }

    const coin = relics.find((r) => r.id === 'gold_coin' && !r.confiscated);
    if (coin && (value === 6 || material === 'gold')) {
      push({ kind: 'relic', relic: 'gold_coin', uid: coin.uid, dieId: die.id }, 'gold', '+$1', 1);
    }
  };

  pips = base.pips;
  mult = base.mult;
  push({ kind: 'hand' }, 'base', def.name);

  if (input.paradoxMult > 0) {
    const cheat: CheatId = 'paradox_chip';
    addMult({ kind: 'cheat', cheat }, input.paradoxMult);
  }

  const scoring = new Set(hand.scoringIds);
  for (const die of dice) {
    if (scoring.has(die.id)) {
      triggerDie(die);
      if (faceMaterial(die) === 'mint') {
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
    } else if (faceMaterial(die) === 'steel' && die.locked) {
      addMult({ kind: 'die', dieId: die.id }, 0.5);
    } else if (faceMaterial(die) === 'cursed' && die.face === 'special') {
      resolveSkull(die);
    }
  }

  const scoringDice = dice.filter((d) => scoring.has(d.id));
  for (const relic of relics) {
    if (relic.confiscated) continue;
    const source: ScoreSource = { kind: 'relic', relic: relic.id, uid: relic.uid };
    switch (relic.id) {
      case 'hourglass':
        if (input.rerollsLeft > 0) addPips(source, input.rerollsLeft * 15);
        break;
      case 'padlock': {
        const locked = scoringDice.filter((d) => d.locked).length;
        if (locked > 0) addPips(source, locked * 20);
        break;
      }
      case 'horseshoe': {
        const odd = scoringDice.filter((d) => pipValue(d.face) % 2 === 1).length;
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
          push({ ...source, dieId: top.id }, 'retrigger', 'AGAIN!');
          triggerDie(top);
        }
        break;
      case 'scales':
        if (scalesBalance(dice)) mulMult(source, 2);
        break;
      // These act outside the relic pass: on lock, on trigger, on odds, on bust or on display.
      case 'magnet':
      case 'gold_coin':
      case 'clover':
      case 'loaded_heart':
      case 'eye_amulet':
      case 'skull_token':
      default:
        break;
    }
  }

  const total = Math.floor(pips * mult + 1e-6);
  push({ kind: 'hand' }, 'total', String(total));

  const shatteredIds = scoringDice
    .filter((die) => {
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
    triggers,
    modifiedFaces: scoringDice.filter((d) => isModifiedFace(d, d.slot)).length,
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

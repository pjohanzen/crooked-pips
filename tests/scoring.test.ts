import { describe, expect, it } from 'vitest';
import { scalesBalance, scoreHand, shatterOdds } from '../src/engine/scoring';
import type { Die, HandRank, RelicId, ScoreResult } from '../src/types';
import { HAND_ORDER } from '../src/engine/catalog';
import { dice, ivory, relics } from './helpers';

interface Opts {
  relics?: RelicId[];
  rerollsLeft?: number;
  paradoxMult?: number;
  random?: () => number;
}
const LEVEL_ONE = Object.fromEntries(HAND_ORDER.map((r) => [r, 1])) as Record<HandRank, number>;

/** Defaults to no luck: nothing retriggers and nothing shatters. */
const score = (tray: Die[], o: Opts = {}): ScoreResult =>
  scoreHand({
    dice: tray,
    relics: relics(...(o.relics ?? [])),
    handLevels: LEVEL_ONE,
    rerollsLeft: o.rerollsLeft ?? 0,
    paradoxMult: o.paradoxMult ?? 0,
    random: o.random ?? (() => 1),
    gold: 0,
    heat: 0,
    boss: false,
    bossRule: null,
    firstHand: false,
    repeat: false,
    bribed: false,
  });

describe('base formula', () => {
  it('is (hand pips + faces x5) x mult', () => {
    // Full House: (100 + (3+3+3+6+6) * 5) * 3.5
    expect(score(ivory(3, 3, 3, 6, 6)).total).toBe(Math.floor((100 + 105) * 3.5));
  });
  it('ignores dice outside the hand', () => {
    expect(score(ivory(6, 6, 1, 2, 4)).pips).toBe(25 + 60);
  });
  it('counts a star as 6 pips', () => {
    expect(score(ivory('S', 1)).pips).toBe(25 + 30 + 5);
  });
  it('emits steps whose running totals end on the total', () => {
    const r = score(dice('ivory:5', 'glass:5'), { relics: ['hourglass'], rerollsLeft: 2 });
    expect(r.steps[0]).toMatchObject({ effect: 'base', pips: 25, mult: 1.5 });
    expect(r.steps.at(-1)).toMatchObject({ effect: 'total', pips: r.pips, mult: r.mult });
    expect(r.total).toBe(Math.floor(r.pips * r.mult));
  });
});

describe('materials', () => {
  it('steel adds 0.5 only while locked, scored or not', () => {
    expect(score(dice('steel:5', 'ivory:5')).mult).toBe(1.5);
    expect(score(dice('steel:5!', 'ivory:5')).mult).toBe(2);
    expect(score(dice('ivory:5', 'ivory:5', 'steel:2!')).mult).toBe(2);
  });
  it('steel X2 multiplies by 1.5 when scored', () => {
    expect(score(dice('steel:S', 'ivory:6')).mult).toBe(1.5 * 1.5);
  });
  it('gold pays $2, the crown pays $4 and 20 pips', () => {
    expect(score(dice('gold:5', 'ivory:5')).gold).toBe(2);
    const crown = score(dice('gold:S', 'ivory:6'));
    expect(crown.gold).toBe(4);
    expect(crown.pips).toBe(25 + 30 + 20 + 30);
  });
  it('glass doubles, the crack triples', () => {
    expect(score(dice('glass:5', 'ivory:5')).mult).toBe(3);
    expect(score(dice('glass:S', 'ivory:6')).mult).toBe(4.5);
  });
  it('glass shatters at 25% and 50%', () => {
    const at = (v: number) => () => v;
    expect(score(dice('glass:5', 'ivory:5'), { random: at(0.24) }).shatteredIds).toEqual([1]);
    expect(score(dice('glass:5', 'ivory:5'), { random: at(0.25) }).shatteredIds).toEqual([]);
    expect(score(dice('glass:S', 'ivory:6'), { random: at(0.49) }).shatteredIds).toEqual([1]);
  });
  it('unscored glass never shatters', () => {
    expect(score(dice('ivory:5', 'ivory:5', 'glass:1'), { random: () => 0 }).shatteredIds).toEqual([]);
  });
  it('mint adds 15 pips and retriggers once on luck', () => {
    expect(score(dice('mint:5', 'ivory:5')).pips).toBe(25 + 25 + 15 + 25);
    expect(score(dice('mint:5', 'ivory:5'), { random: () => 0.24 }).pips).toBe(25 + 40 * 2 + 25);
  });
  it('mint clover always retriggers and grants a reroll per trigger', () => {
    const r = score(dice('mint:S', 'ivory:6'));
    expect(r.pips).toBe(25 + 45 * 2 + 30);
    expect(r.steps.filter((s) => s.effect === 'retrigger')).toHaveLength(1);
    expect(r.bonusRerolls).toBe(1);
  });
  it('cursed dice give x2 on 4 to 6 only', () => {
    expect(score(dice('cursed:4', 'ivory:4')).mult).toBe(1.5 * 2);
    expect(score(dice('cursed:3', 'ivory:3')).mult).toBe(1.5);
  });
  it('skulls hurt even when unscored', () => {
    expect(score(dice('cursed:S', 'ivory:5', 'ivory:5')).mult).toBeCloseTo(1.5 * 0.65);
  });
  it('skull token and wax seal both invert the skull', () => {
    const token = score(dice('cursed:S', 'ivory:5', 'ivory:5'), { relics: ['skull_token'] });
    expect([token.pips, token.mult]).toEqual([25 + 50 + 50, 3]);
    const sealed = dice('cursed:S', 'ivory:5', 'ivory:5');
    sealed[0]!.sealed = true;
    expect(score(sealed).mult).toBe(3);
  });
});

describe('relics', () => {
  it('gold coin pays for every 6 and gold trigger in the relic pass', () => {
    const sixes = score(dice('ivory:6', 'ivory:6', 'ivory:2'), { relics: ['gold_coin'] });
    expect(sixes.gold).toBe(2);
    expect(sixes.steps.filter((s) => s.source.kind === 'relic' && s.source.relic === 'gold_coin')).toEqual([
      expect.objectContaining({ effect: 'gold', label: '+$2', gold: 2 }),
    ]);
    expect(score(dice('gold:2', 'ivory:2'), { relics: ['gold_coin'] }).gold).toBe(3);
  });
  it('hourglass turns unused rerolls into 15 pips each', () => {
    expect(score(ivory(5, 5), { relics: ['hourglass'], rerollsLeft: 3 }).pips).toBe(75 + 45);
  });
  it('padlock gives 20 pips per locked scoring die', () => {
    const tray = dice('ivory:5!', 'ivory:5!', 'ivory:1!');
    expect(score(tray, { relics: ['padlock'] }).pips).toBe(75 + 40);
  });
  it('horseshoe gives 0.5 mult per odd scoring die', () => {
    expect(score(ivory(5, 5, 1), { relics: ['horseshoe'] }).mult).toBe(2.5);
    expect(score(ivory(4, 4, 1), { relics: ['horseshoe'] }).mult).toBe(1.5);
  });
  it('clover lifts mint odds to 45% and cuts shatter odds by 15 points', () => {
    const lucky = { relics: ['clover'] as RelicId[], random: () => 0.44 };
    expect(score(dice('mint:5', 'ivory:5'), lucky).pips).toBe(25 + 80 + 25);
    const [glass, crack] = dice('glass:5', 'glass:S') as [Die, Die];
    expect(shatterOdds(glass, relics('clover'))).toBeCloseTo(0.1);
    expect(shatterOdds(crack, relics('clover'))).toBeCloseTo(0.35);
  });
  it('crown doubles four of a kind and better', () => {
    expect(score(ivory(5, 5, 5, 5), { relics: ['crown'] }).mult).toBe(9);
    expect(score(ivory(5, 5, 5, 5, 5), { relics: ['crown'] }).mult).toBe(12);
    expect(score(ivory(5, 5, 5, 5, 5, 5), { relics: ['crown'] }).mult).toBe(16);
    expect(score(ivory(5, 5, 5), { relics: ['crown'] }).mult).toBe(2.5);
  });
  it('bolt charm rescores the highest die of a straight', () => {
    const r = score(ivory(1, 2, 3, 4), { relics: ['lightning_charm'] });
    expect(r.pips).toBe(80 + 50 + 20);
    expect(score(ivory(4, 4), { relics: ['lightning_charm'] }).pips).toBe(25 + 40);
  });
  it('scales need equal evens and odds, ignoring specials', () => {
    expect(scalesBalance(ivory(1, 2, 3, 4))).toBe(true);
    expect(scalesBalance(ivory(1, 2, 3, 4, 'S'))).toBe(true);
    expect(scalesBalance(ivory(1, 2, 3, 4, 5))).toBe(false);
    expect(scalesBalance(ivory('S', 'S'))).toBe(false);
    expect(score(ivory(2, 2, 1, 5), { relics: ['scales'] }).mult).toBe(3);
  });
  it('resolve left to right, so order changes the result', () => {
    const tray = ivory(5, 5, 5, 5);
    expect(score(tray, { relics: ['horseshoe', 'crown'] }).mult).toBe((4.5 + 2) * 2);
    expect(score(tray, { relics: ['crown', 'horseshoe'] }).mult).toBe(4.5 * 2 + 2);
  });
});

describe('cheat marks', () => {
  it('clamp doubles a die, seal adds 15', () => {
    const tray = ivory(5, 5);
    tray[0]!.clamped = true;
    expect(score(tray).pips).toBe(25 + 50 + 25);
    tray[1]!.sealed = true;
    expect(score(tray).pips).toBe(25 + 50 + 40);
  });
  it('sealed glass never shatters', () => {
    const tray = dice('glass:5', 'ivory:5');
    tray[0]!.sealed = true;
    expect(score(tray, { random: () => 0 }).shatteredIds).toEqual([]);
  });
  it('paradox adds its mult before the dice score with +MULT label', () => {
    const r = score(dice('glass:5', 'ivory:5'), { paradoxMult: 1 });
    expect(r.mult).toBe(5);
    expect(r.steps[1]).toMatchObject({ effect: 'mult_add', label: '+1 MULT' });
  });
});

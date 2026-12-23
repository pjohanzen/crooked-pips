import { describe, expect, it } from 'vitest';
import { HANDS } from '../src/engine/catalog';
import { evaluateHand } from '../src/engine/hands';
import type { Die, HandRank } from '../src/types';
import { dice, ivory } from './helpers';

const rank = (d: Die[]): HandRank | undefined => evaluateHand(d)?.rank;

describe('hand table', () => {
  it('uses the briefed values', () => {
    const table = Object.fromEntries(Object.entries(HANDS).map(([k, v]) => [k, [v.pips, v.mult]]));
    expect(table).toEqual({
      high_die: [10, 1],
      pair: [25, 1.5],
      two_pair: [45, 2],
      three_kind: [60, 2.5],
      small_straight: [80, 3],
      full_house: [100, 3.5],
      large_straight: [130, 4],
      four_kind: [160, 4.5],
      five_kind: [240, 6],
      house_break: [400, 8],
    });
  });
});

describe('evaluateHand', () => {
  it.each<[HandRank, (number | 'S')[]]>([
    ['high_die', [1, 2, 4, 6]],
    ['pair', [2, 2, 4, 6, 1]],
    ['two_pair', [2, 2, 5, 5, 1]],
    ['three_kind', [4, 4, 4, 1, 6]],
    ['small_straight', [2, 3, 4, 5, 5]],
    ['full_house', [3, 3, 3, 6, 6]],
    ['large_straight', [6, 3, 5, 2, 4]],
    ['four_kind', [1, 1, 1, 1, 5]],
    ['five_kind', [5, 5, 5, 5, 5]],
    ['house_break', [4, 4, 4, 4, 4, 4]],
  ])('finds %s', (expected, faces) => {
    expect(rank(ivory(...faces))).toBe(expected);
  });

  it('returns null only for an empty tray', () => {
    expect(evaluateHand([])).toBeNull();
    expect(rank(ivory(3))).toBe('high_die');
  });

  describe('wild stars', () => {
    it('complete a set', () => {
      expect(rank(ivory(5, 5, 'S', 1, 2))).toBe('three_kind');
      expect(rank(ivory(5, 5, 5, 5, 'S'))).toBe('five_kind');
    });
    it('fill the gap in a straight', () => {
      expect(rank(ivory(1, 2, 'S', 4, 5))).toBe('large_straight');
      expect(rank(ivory(1, 2, 'S', 4, 4))).toBe('small_straight');
    });
    it('turn two pair into a full house', () => {
      expect(rank(ivory(2, 2, 6, 6, 'S'))).toBe('full_house');
    });
    it('make at least a pair from anything', () => {
      expect(rank(ivory('S', 1, 2, 5, 6))).toBe('pair');
    });
    it('are only wild on ivory', () => {
      // A gold Crown is worth 6 but is not wild: 5-5-Crown is only a pair.
      expect(rank(dice('ivory:5', 'ivory:5', 'gold:S', 'ivory:1', 'ivory:2'))).toBe('pair');
      expect(rank(dice('ivory:6', 'ivory:6', 'gold:S', 'ivory:1', 'ivory:2'))).toBe('three_kind');
    });
  });

  describe('House Break', () => {
    it('triggers on three special faces of any material and scores every die', () => {
      const hand = evaluateHand(dice('steel:S', 'gold:S', 'cursed:S', 'ivory:1', 'ivory:2'));
      expect(hand).toEqual({ rank: 'house_break', scoringIds: [1, 2, 3, 4, 5] });
    });
    it('needs six alike, not five', () => {
      expect(rank(ivory(4, 4, 4, 4, 4, 1))).toBe('five_kind');
      expect(rank(ivory(4, 4, 4, 4, 4, 'S'))).toBe('house_break');
    });
  });

  describe('scoring dice', () => {
    it('are only the dice in the hand, in tray order', () => {
      expect(evaluateHand(ivory(1, 6, 2, 6, 3))).toEqual({ rank: 'pair', scoringIds: [2, 4] });
    });
    it('pick the highest pairs when there are three', () => {
      expect(evaluateHand(ivory(1, 1, 3, 3, 6, 6))?.scoringIds).toEqual([3, 4, 5, 6]);
    });
    it('prefer the better material when two dice fill one straight slot', () => {
      const hand = evaluateHand(dice('ivory:3', 'glass:3', 'ivory:2', 'ivory:4', 'ivory:5'));
      expect(hand).toEqual({ rank: 'small_straight', scoringIds: [2, 3, 4, 5] });
    });
    it('take the higher straight when both fit', () => {
      expect(evaluateHand(ivory(1, 2, 3, 4, 5, 6))?.scoringIds).toEqual([2, 3, 4, 5, 6]);
    });
  });
});

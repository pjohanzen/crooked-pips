import { describe, expect, it } from 'vitest';
import { endlessBoss, endlessGoal, formatCompact } from '../../src/engine/endless';

describe('endless rules', () => {
  describe('endlessGoal', () => {
    it('matches fixed goals R9-R14 and multiplies by 4.5 from R15 to R20', () => {
      expect(endlessGoal(9)).toBe(45_000);
      expect(endlessGoal(10)).toBe(120_000);
      expect(endlessGoal(11)).toBe(350_000);
      expect(endlessGoal(12)).toBe(1_200_000);
      expect(endlessGoal(13)).toBe(5_000_000);
      expect(endlessGoal(14)).toBe(25_000_000);

      let prev = 25_000_000;
      for (let round = 15; round <= 20; round++) {
        const expected = Math.round(prev * 4.5);
        expect(endlessGoal(round)).toBe(expected);
        prev = expected;
      }
    });

    it('stays finite and strictly rising up to round 200', () => {
      let prev = endlessGoal(9);
      for (let round = 10; round <= 200; round++) {
        const next = endlessGoal(round);
        expect(Number.isFinite(next)).toBe(true);
        expect(next).toBeGreaterThan(prev);
        prev = next;
      }
    });

    it('rejects rounds below 9', () => {
      expect(() => endlessGoal(8)).toThrow(RangeError);
    });
  });

  describe('endlessBoss', () => {
    it('is null below 11 and rotates every 3 rounds starting at R11', () => {
      expect(endlessBoss(9)).toBeNull();
      expect(endlessBoss(10)).toBeNull();
      expect(endlessBoss(11)).toBe('loaded_house');
      expect(endlessBoss(12)).toBeNull();
      expect(endlessBoss(13)).toBeNull();
      expect(endlessBoss(14)).toBe('tax_collector');
      expect(endlessBoss(15)).toBeNull();
      expect(endlessBoss(16)).toBeNull();
      expect(endlessBoss(17)).toBe('the_house');
      expect(endlessBoss(20)).toBe('loaded_house');
      expect(endlessBoss(23)).toBe('tax_collector');
      expect(endlessBoss(26)).toBe('the_house');
    });
  });

  describe('formatCompact', () => {
    it('returns "0" for negative and non-finite inputs', () => {
      expect(formatCompact(-1)).toBe('0');
      expect(formatCompact(-999_999)).toBe('0');
      expect(formatCompact(Number.NaN)).toBe('0');
      expect(formatCompact(Number.POSITIVE_INFINITY)).toBe('0');
      expect(formatCompact(Number.NEGATIVE_INFINITY)).toBe('0');
      expect(formatCompact(-0)).toBe('0');
    });

    it('formats values below 10,000 with commas after rounding to a whole number', () => {
      expect(formatCompact(0)).toBe('0');
      expect(formatCompact(950)).toBe('950');
      expect(formatCompact(3_800)).toBe('3,800');
      expect(formatCompact(9_999.4)).toBe('9,999');
      expect(formatCompact(9_999.6)).toBe('10.0K');
    });

    it('formats K, M, B with 3 significant digits and scientific notation from 1e12', () => {
      expect(formatCompact(12_400)).toBe('12.4K');
      expect(formatCompact(45_000)).toBe('45.0K');
      expect(formatCompact(120_000)).toBe('120K');
      expect(formatCompact(1_850_000)).toBe('1.85M');
      expect(formatCompact(4_200_000_000)).toBe('4.20B');
      expect(formatCompact(1.2e12)).toBe('1.2E12');
      expect(formatCompact(4.5e15)).toBe('4.5E15');
    });

    it('carries rounding across precision and suffix boundaries', () => {
      expect(formatCompact(99_960)).toBe('100K');
      expect(formatCompact(999_999)).toBe('1.00M');
      expect(formatCompact(9_996_000)).toBe('10.0M');
      expect(formatCompact(999_999_999)).toBe('1.00B');
      expect(formatCompact(999_999_999_999)).toBe('1.0E12');
      expect(formatCompact(9.96e12)).toBe('1.0E13');
    });

    it('is never longer than 7 characters for values up to 1e99', () => {
      for (let exp = 0; exp <= 99; exp++) {
        for (const mult of [1, 1.85, 4.2, 9.94, 9.99]) {
          const val = mult * 10 ** exp;
          if (val > 1e99) continue;
          const out = formatCompact(val);
          expect(out.length, `${val} -> ${out}`).toBeLessThanOrEqual(7);
        }
      }
      expect(formatCompact(1e99)).toBe('1.0E99');
      expect(formatCompact(1e99).length).toBeLessThanOrEqual(7);
    });
  });
});

import { describe, expect, it } from 'vitest';
import { cascadeDelay } from '../../src/render/cascade';

describe('cascadeDelay', () => {
  it('starts at 280ms on the first hit', () => {
    expect(cascadeDelay(0)).toBe(280);
  });

  it('accelerates smoothly with each hit by 0.92x', () => {
    expect(cascadeDelay(1)).toBeCloseTo(280 * 0.92, 6);
    expect(cascadeDelay(5)).toBeCloseTo(280 * 0.92 ** 5, 6);
    expect(cascadeDelay(10)).toBeLessThan(cascadeDelay(5));
    expect(cascadeDelay(5)).toBeLessThan(cascadeDelay(1));
  });

  it('floors at 75ms for long combos', () => {
    expect(cascadeDelay(15)).toBeGreaterThan(75);
    expect(cascadeDelay(20)).toBe(75);
    expect(cascadeDelay(100)).toBe(75);
  });
});

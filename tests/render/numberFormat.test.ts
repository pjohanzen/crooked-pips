import { describe, expect, it } from 'vitest';
import { Odometer, formatCompact } from '../../src/render/numberFormat';

describe('formatCompact re-export', () => {
  it('re-exports formatCompact from engine/endless', () => {
    expect(typeof formatCompact).toBe('function');
    expect(typeof formatCompact(1234)).toBe('string');
  });
});

describe('Odometer', () => {
  it('starts settled at the initial value and snaps immediately', () => {
    const odo = new Odometer(42);
    expect(odo.value).toBe(42);
    expect(odo.settled).toBe(true);

    odo.set(500);
    expect(odo.settled).toBe(false);
    odo.snap(123);
    expect(odo.value).toBe(123);
    expect(odo.settled).toBe(true);
  });

  it('rolls smoothly upward with ~70ms half-life and never overshoots', () => {
    const odo = new Odometer(0);
    odo.set(1000);
    odo.update(70);
    expect(odo.value).toBeGreaterThanOrEqual(450);
    expect(odo.value).toBeLessThanOrEqual(550);

    let prev = odo.value;
    for (let i = 0; i < 40; i++) {
      odo.update(16);
      expect(odo.value).toBeGreaterThanOrEqual(prev);
      expect(odo.value).toBeLessThanOrEqual(1000);
      expect(Number.isInteger(odo.value)).toBe(true);
      prev = odo.value;
    }
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(1000);
  });

  it('rolls smoothly downward without overshooting', () => {
    const odo = new Odometer(500);
    odo.set(100);
    let prev = odo.value;
    for (let i = 0; i < 40; i++) {
      odo.update(16);
      expect(odo.value).toBeLessThanOrEqual(prev);
      expect(odo.value).toBeGreaterThanOrEqual(100);
      expect(Number.isInteger(odo.value)).toBe(true);
      prev = odo.value;
    }
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(100);
  });

  it('is frame-rate independent', () => {
    const fast = new Odometer(0);
    const slow = new Odometer(0);
    fast.set(1000);
    slow.set(1000);

    for (let i = 0; i < 8; i++) fast.update(16);
    for (let i = 0; i < 4; i++) slow.update(32);

    expect(Math.abs(fast.value - slow.value)).toBeLessThanOrEqual(1);
  });

  it('keeps at most 2 decimals for fractional targets and lands exactly', () => {
    const odo = new Odometer(1);
    odo.set(22.5);
    for (let i = 0; i < 40; i++) {
      odo.update(16);
      const scaled = odo.value * 100;
      expect(Math.abs(scaled - Math.round(scaled))).toBeLessThan(1e-9);
      expect(odo.value).toBeLessThanOrEqual(22.5);
    }
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(22.5);
  });

  it('handles huge jumps up to 1e60 in log space without NaN or overshoot', () => {
    const odo = new Odometer(1);
    odo.set(1e60);
    const samples: number[] = [];
    let prev = odo.value;

    for (let t = 0; t < 600; t += 16) {
      odo.update(16);
      expect(Number.isFinite(odo.value)).toBe(true);
      expect(odo.value).toBeGreaterThanOrEqual(prev);
      expect(odo.value).toBeLessThanOrEqual(1e60);
      samples.push(odo.value);
      prev = odo.value;
    }
    // Visibly climbs through intermediate orders of magnitude instead of snapping on frame 1.
    expect(samples[0]!).toBeGreaterThan(10);
    expect(samples[0]!).toBeLessThan(1e50);
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(1e60);
  });

  it('handles 0 to 1e60 and 1e60 back to 0 within 600ms', () => {
    const odo = new Odometer(0);
    odo.set(1e60);
    for (let t = 0; t < 600; t += 20) odo.update(20);
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(1e60);

    odo.set(0);
    let prev = odo.value;
    for (let t = 0; t < 600; t += 20) {
      odo.update(20);
      expect(Number.isFinite(odo.value)).toBe(true);
      expect(odo.value).toBeLessThanOrEqual(prev);
      expect(odo.value).toBeGreaterThanOrEqual(0);
      prev = odo.value;
    }
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(0);
  });

  it('ignores non-positive dt and settles any jump within 600ms', () => {
    const odo = new Odometer(10);
    odo.set(999_999_999);
    odo.update(0);
    odo.update(-50);
    expect(odo.value).toBe(10);
    expect(odo.settled).toBe(false);

    odo.update(600);
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(999_999_999);
  });
});

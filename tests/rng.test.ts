import { describe, expect, it } from 'vitest';
import { Rng, SEED_LENGTH, hashSeed, makeSeed, normaliseSeed } from '../src/engine/rng';

describe('Rng', () => {
  it('replays the same sequence from the same state', () => {
    const a = new Rng(42);
    const first = Array.from({ length: 20 }, () => a.next());
    const b = new Rng(42);
    expect(Array.from({ length: 20 }, () => b.next())).toEqual(first);
  });

  it('matches the reference mulberry32 output', () => {
    const reference = (a: number) => () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const ref = reference(123456);
    const rng = new Rng(123456);
    for (let i = 0; i < 50; i++) expect(rng.next()).toBe(ref());
  });

  it('resumes mid-stream from its saved state', () => {
    const rng = new Rng(7);
    rng.next();
    const resumed = new Rng(rng.state);
    expect(resumed.next()).toBe(rng.next());
  });

  it('covers a die evenly', () => {
    const rng = new Rng(1);
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60000; i++) counts[rng.int(6)]!++;
    for (const c of counts) expect(Math.abs(c - 10000)).toBeLessThan(400);
  });

  it('samples without repeats', () => {
    expect(new Set(new Rng(3).sample([1, 2, 3, 4, 5], 5)).size).toBe(5);
    expect(new Rng(3).sample([1], 4)).toEqual([1]);
  });
});

describe('seeds', () => {
  it('hashes different seeds apart and the same seed together', () => {
    expect(hashSeed('ABC')).toBe(hashSeed('ABC'));
    expect(hashSeed('ABC')).not.toBe(hashSeed('ABD'));
  });
  it('makes seeds that survive being typed back in', () => {
    const seed = makeSeed(Math.random);
    expect(seed).toHaveLength(SEED_LENGTH);
    expect(normaliseSeed(seed.toLowerCase())).toBe(seed);
  });
  it('cleans typed seeds', () => {
    expect(normaliseSeed(' lucky-7! extra')).toBe('LUCKY7EX');
  });
});

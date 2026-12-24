import { describe, expect, it } from 'vitest';
import { applyAction } from '../../src/engine/runMachine';
import { cascadeDelay, reachedScore } from '../../src/render/cascade';
import type { RunState } from '../../src/types';
import { dice, rolledRun, withBoss } from '../helpers';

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

describe('reachedScore', () => {
  /** The score shown after each step of keeping this hand, and where it ends. */
  const count = (run: RunState): { shown: number[]; raw: number[]; end: number } => {
    const { events, state } = applyAction(run, { type: 'KEEP' });
    const scored = events.find((e) => e.type === 'scored')!;
    const hand = { scoreBefore: run.score, scoreAfter: run.score + scored.result.total };
    return {
      shown: scored.result.steps.map((s) => reachedScore(hand, s.pips, s.mult)),
      raw: scored.result.steps.map((s) => run.score + Math.floor(s.pips * s.mult)),
      end: state.score,
    };
  };

  it('never passes the end of a hand that No Repeats halves', () => {
    const tray = dice('ivory:6', 'ivory:6', 'ivory:1', 'ivory:3', 'ivory:4');
    const run = withBoss(rolledRun(tray, { round: 4, goal: 1e6, score: 50, ranksThisRound: ['pair'] }), 'boss_no_repeats');
    const { shown, raw, end } = count(run);
    expect(Math.max(...raw)).toBeGreaterThan(end);
    expect(Math.max(...shown)).toBe(end);
    expect(shown.at(-1)).toBe(end);
  });

  it('never passes the end of a hand that a Skull cuts down', () => {
    const { shown, raw, end } = count(rolledRun(dice('ivory:6', 'ivory:6', 'ivory:1', 'ivory:3', 'cursed:S'), { goal: 1e6 }));
    expect(Math.max(...raw)).toBeGreaterThan(end);
    expect(Math.max(...shown)).toBe(end);
  });
});

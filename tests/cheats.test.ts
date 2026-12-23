import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/engine/runMachine';
import { hexDie } from '../src/engine/dice';
import type { CheatId, RunState, StepResult } from '../src/types';
import { dice, ivory, rolledRun, run } from './helpers';

const use = (state: RunState, dieId?: number, delta?: 1 | -1): StepResult =>
  applyAction(state, { type: 'USE_CHEAT', slot: 0, dieId, delta });
const holding = (cheat: CheatId, tray = ivory(1, 2, 3, 4, 6), patch: Partial<RunState> = {}) =>
  rolledRun(tray, { phase: 'playing', cheats: [cheat], ...patch });
const faces = (s: RunState) => s.dice.map((d) => d.face);

describe('cheats', () => {
  it('are spent on use and leave the old state untouched', () => {
    const before = holding('mercury_vial');
    const { state } = use(before, 1, 1);
    expect(state.cheats).toEqual([]);
    expect(state.stats.cheatsUsed).toBe(1);
    expect(before.cheats).toEqual(['mercury_vial']);
    expect(faces(before)).toEqual([1, 2, 3, 4, 6]);
  });

  it('mercury vial bends by one and wraps both ways', () => {
    expect(faces(use(holding('mercury_vial'), 2, 1).state)[1]).toBe(3);
    expect(faces(use(holding('mercury_vial'), 5, 1).state)[4]).toBe(1);
    expect(faces(use(holding('mercury_vial'), 1, -1).state)[0]).toBe(6);
  });

  it('mercury vial needs a die and a direction', () => {
    const state = holding('mercury_vial');
    expect(use(state).events[0]).toMatchObject({ type: 'denied' });
    expect(use(state, 1).events[0]).toMatchObject({ type: 'denied' });
    expect(use(state, 1).state).toBe(state);
  });

  it('splitter clones the die beside the original for one hand', () => {
    const { state, events } = use(holding('the_splitter', dice('glass:5', 'ivory:5')), 1);
    expect(state.dice.map((d) => [d.material, d.face, d.temp])).toEqual([
      ['glass', 5, false],
      ['glass', 5, true],
      ['ivory', 5, false],
    ]);
    expect(events[0]).toMatchObject({ type: 'cheat_used', cloneId: 3 });
    const after = applyAction({ ...state, goal: 1e9 }, { type: 'KEEP' }).state;
    expect(after.dice.some((d) => d.temp)).toBe(false);
  });

  it('splitter stops at seven dice', () => {
    const state = holding('the_splitter', ivory(1, 2, 3, 4, 5, 6, 6));
    expect(use(state, 1).events[0]).toEqual({ type: 'denied', reason: 'Tray is full' });
  });

  it('paradox chip flips parity on every die, holds specials, adds 1 mult', () => {
    const { state } = use(holding('paradox_chip', ivory(1, 2, 5, 6, 'S')));
    expect(faces(state)).toEqual([2, 1, 6, 5, 'special']);
    expect(state.paradoxMult).toBe(1);
  });

  it('fixer clamp locks and marks the die, and cannot be shaken off', () => {
    const { state } = use(holding('fixer_clamp'), 3);
    expect(state.dice[2]).toMatchObject({ locked: true, clamped: true });
    const unlock = applyAction(state, { type: 'TOGGLE_LOCK', dieId: 3 });
    expect(unlock.events[0]).toMatchObject({ type: 'denied' });
  });

  it('wax seal is permanent and breaks a curse on the die', () => {
    const tray = ivory(1, 2, 3, 4, 6);
    hexDie(tray[0]!);
    const sealed = use(holding('wax_seal', tray, { goal: 1e9 }), 1).state;
    expect(sealed.dice[0]).toMatchObject({ sealed: true, material: 'ivory', hexedFrom: null });
    const next = applyAction(sealed, { type: 'KEEP' }).state;
    expect(next.dice[0]!.sealed).toBe(true);
  });

  it('coupon cashes in for $6 even before the roll', () => {
    const { state } = use(run({ phase: 'playing', cheats: ['rigged_coupon'], gold: 1 }));
    expect(state.gold).toBe(7);
  });

  it('dice cheats wait for the opening roll', () => {
    const state = run({ phase: 'playing', cheats: ['mercury_vial'] });
    expect(use(state, 1, 1).events[0]).toEqual({ type: 'denied', reason: 'Roll first' });
  });

  it('watched hands blocks all cheats during play including coupon cash-in', () => {
    const watched = holding('rigged_coupon', ivory(1, 2, 3, 4, 6), {
      heat: { value: 100, audit: 'watched_hands', bribed: false, sinkUsed: false, cheatsThisHand: 0 },
    });
    expect(use(watched).events[0]).toEqual({ type: 'denied', reason: 'The House is watching' });
  });
});

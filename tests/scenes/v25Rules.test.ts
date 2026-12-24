import { describe, expect, it } from 'vitest';
import { HANDS, HAND_ORDER } from '../../src/engine/catalog';
import { hexDie } from '../../src/engine/dice';
import { applyAction } from '../../src/engine/runMachine';
import { isPortrait, placeBar } from '../../src/render/rotateBar';
import { REPEAT_TAG, addsNoPips, bossDieLine, repeatLabel, silencedId } from '../../src/scenes/bossMarks';
import { type HintState, hintFor } from '../../src/scenes/hints';
import { driftFor, tableHeat } from '../../src/scenes/livingTable';
import { awakeRelics, dieTip } from '../../src/scenes/pieces';
import { padStep } from '../../src/scenes/tablePad';
import { dice, ivory, relics, rolledRun, withBoss } from '../helpers';

describe('hintFor', () => {
  const start: HintState = {
    onboardingDone: false,
    phase: 'playing',
    rolled: false,
    handsPlayed: 0,
    sinceKeep: Infinity,
  };
  const cases: [string, Partial<HintState>, string | null][] = [
    ['before the opening roll', {}, null],
    ['from the first roll until Keep', { rolled: true }, 'roll'],
    ['while the first hand is counted', { handsPlayed: 1, sinceKeep: 0 }, 'keep'],
    ['until the next roll, however long that takes', { handsPlayed: 1, sinceKeep: 60_000 }, 'keep'],
    ['at least three seconds after a quick roll', { handsPlayed: 1, rolled: true, sinceKeep: 2900 }, 'keep'],
    ['no longer than that', { handsPlayed: 1, rolled: true, sinceKeep: 3100 }, null],
    ['resumed on the second hand', { handsPlayed: 1, rolled: true }, null],
    ['on later hands', { handsPlayed: 2, sinceKeep: 0 }, null],
    ['behind the payout card', { phase: 'round_clear', handsPlayed: 1, sinceKeep: 0 }, null],
    ['in the first shop', { phase: 'shop', handsPlayed: 3 }, 'shop'],
  ];
  it.each(cases)('%s', (_, patch, hint) => {
    expect(hintFor({ ...start, ...patch })).toBe(hint);
    expect(hintFor({ ...start, ...patch, onboardingDone: true })).toBeNull();
  });
});

describe('boss marks', () => {
  it('bans even or odd numbers, never a special face', () => {
    const banned = (rule: 'boss_even_ban' | 'boss_odd_ban'): number[] =>
      ([1, 2, 3, 4, 5, 6] as const).filter((face) => addsNoPips(face, rule));
    expect(banned('boss_even_ban')).toEqual([2, 4, 6]);
    expect(banned('boss_odd_ban')).toEqual([1, 3, 5]);
    expect(addsNoPips('special', 'boss_even_ban')).toBe(false);
    expect(addsNoPips(2, null)).toBe(false);
    expect(addsNoPips(2, 'boss_cold_start')).toBe(false);
  });

  it('silences the leftmost highest number, only under Silenced High', () => {
    const tray = ivory(2, 5, 5, 1);
    expect(silencedId(tray, 'boss_silenced_high')).toBe(tray[1]!.id);
    expect(silencedId(tray, 'boss_even_ban')).toBeNull();
    expect(silencedId(dice('gold:S'), 'boss_silenced_high')).toBeNull();
  });

  it('explains itself in the tooltip of the die', () => {
    const [two, three] = ivory(2, 3);
    expect(bossDieLine(two!, 'boss_even_ban', false)).toContain('Even Ban');
    expect(bossDieLine(three!, 'boss_even_ban', false)).toBeNull();
    expect(bossDieLine(three!, 'boss_silenced_high', true)).toContain('Silenced');
  });

  it('says that a Skull hurts while Cold Start keeps the Skull Token asleep', () => {
    const tray = dice('cursed:S', 'ivory:6', 'ivory:6', 'ivory:1', 'ivory:3');
    const first = withBoss(rolledRun(tray, { round: 4, goal: 1e6, relics: relics('skull_token') }), 'boss_cold_start');
    const second = { ...first, ranksThisRound: ['pair' as const] };
    for (const [run, effect, text] of [[first, 'skull_bad', '×0.65'], [second, 'skull_good', '×2 Mult']] as const) {
      const scored = applyAction(run, { type: 'KEEP' }).events.find((e) => e.type === 'scored')!;
      expect(scored.result.steps.some((s) => s.effect === effect)).toBe(true);
      expect(dieTip(run.dice[0]!, awakeRelics(run), { x: 0, y: 0, w: 1, h: 1 }).body).toContain(text);
    }
  });

  it('promises no Mult for a die that is cursed for one hand', () => {
    const tray = ivory(6, 6, 1, 3, 4);
    hexDie(tray[0]!);
    const run = rolledRun(tray, { goal: 1e6 });
    const scored = applyAction(run, { type: 'KEEP' }).events.find((e) => e.type === 'scored')!;
    expect(scored.result.steps.some((s) => s.effect === 'mult_mul')).toBe(false);
    expect(dieTip(tray[0]!, [], { x: 0, y: 0, w: 1, h: 1 }).body).not.toContain('×2');
  });

  it('keeps the repeat mark inside its room, for every hand', () => {
    const measure = (s: string): number => Math.max(0, s.length * 6 - 1);
    for (const rank of HAND_ORDER) {
      for (let room = 0; room <= 160; room++) {
        const { name, tag } = repeatLabel(rank, room, measure);
        const width = name ? measure(name) + 5 + measure(tag) : measure(tag);
        expect(width).toBeLessThanOrEqual(room);
        if (room >= measure(REPEAT_TAG)) expect(tag).toBe(REPEAT_TAG);
      }
      expect(repeatLabel(rank, 200, measure).name).toBe(HANDS[rank].name);
    }
  });
});

describe('living table', () => {
  it('drifts faster with Heat, and calmly without Screen Shake', () => {
    expect(tableHeat(20, false)).toBe('cool');
    expect(tableHeat(50, false)).toBe('hot');
    expect(tableHeat(80, false)).toBe('blazing');
    expect(tableHeat(20, true)).toBe('blazing');
    expect([driftFor('cool', false), driftFor('hot', false), driftFor('blazing', false)]).toEqual([1, 1.6, 2.4]);
    expect([driftFor('cool', true), driftFor('hot', true), driftFor('blazing', true)]).toEqual([1, 1, 1]);
  });
});

describe('padStep', () => {
  const rows = [[{ id: 'a', x: 10 }], [], [{ id: 'b', x: 0 }, { id: 'c', x: 40 }, { id: 'd', x: 90 }], [{ id: 'e', x: 85 }]];
  it.each([
    ['b', 'ArrowRight', 'c'],
    ['b', 'ArrowLeft', 'b'],
    ['d', 'ArrowRight', 'd'],
    ['a', 'ArrowDown', 'b'],
    ['c', 'ArrowUp', 'a'],
    ['a', 'ArrowUp', 'a'],
    ['e', 'ArrowUp', 'd'],
    ['e', 'ArrowDown', 'e'],
    ['gone', 'ArrowDown', 'gone'],
  ])('%s %s leads to %s', (from, key, to) => expect(padStep(rows, from, key)).toBe(to));
});

describe('portrait hint', () => {
  it('shows below 0.8 only', () => {
    expect(isPortrait(412, 915)).toBe(true);
    expect(isPortrait(800, 1000)).toBe(false);
    expect(isPortrait(1280, 720)).toBe(false);
  });

  it('stays in the black, inside the window, at a whole scale', () => {
    for (let width = 320; width <= 1400; width += 37) {
      for (let height = Math.ceil(width / 0.8); height <= width * 2.6; height += 53) {
        const scale = Math.max(1, Math.floor(width / 320));
        const [w, h] = [320 * scale, 180 * scale];
        const game = { x: (width - w) >> 1, y: (height - h) >> 1, w, h };
        const bar = placeBar(width, height, game, 158, 15);
        if (!bar) continue;
        expect(Number.isInteger(bar.scale) && Number.isInteger(bar.x) && Number.isInteger(bar.y)).toBe(true);
        expect(bar.x).toBeGreaterThanOrEqual(0);
        expect(bar.x + bar.w).toBeLessThanOrEqual(width);
        expect(bar.y).toBeGreaterThanOrEqual(game.y + game.h);
        expect(bar.y + bar.h).toBeLessThanOrEqual(height);
      }
    }
  });

  it('is not shown without room', () => {
    expect(placeBar(320, 200, { x: 0, y: 10, w: 320, h: 180 }, 158, 15)).toBeNull();
  });
});

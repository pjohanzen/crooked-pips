import { describe, expect, it } from 'vitest';
import { HAND_ORDER, MAX_HAND_LEVEL, handBase } from '../../src/engine/catalog';
import { createDie, hexDie } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import { createRelic } from '../../src/engine/relics';
import { formatMult } from '../../src/engine/scoring';
import { formatCompact } from '../../src/render/numberFormat';
import { C } from '../../src/render/palette';
import { formatOdds, oddsColor, summarizeOdds } from '../../src/scenes/dieNet';
import { buildForgeOp, dieForgeBlocker, forgeNextHint } from '../../src/scenes/forgeModal';
import { LABEL_GAP, handLabel, handNextLine } from '../../src/scenes/handLevelsModal';
import { tagToast } from '../../src/scenes/preRoundScene';

describe('dieNet pure helpers', () => {
  it('colours odds relative to an even sixth', () => {
    expect(oddsColor(1 / 6)).toBe(C.slate100);
    expect(oddsColor(2 / 7)).toBe(C.goldHi);
    expect(oddsColor(1 / 7)).toBe(C.slate500);
  });

  it('formats whole percentages', () => {
    expect(formatOdds(1 / 6)).toBe('17%');
    expect(formatOdds(2 / 7)).toBe('29%');
    expect(formatOdds(0)).toBe('0%');
  });

  it('summarizes grouped odds highest first with special names', () => {
    const die = createDie(1, 'ivory');
    applyForge(die, { kind: 'carve', dieId: 1, slot: 0, value: 6 });
    applyForge(die, { kind: 'weight', dieId: 1, slot: 5 });
    applyForge(die, { kind: 'stamp', dieId: 1, slot: 1, material: 'ivory' });
    const rows = summarizeOdds(die, []);
    // Slot 5 is weighted 6 (2/7), slot 0 is 6 (1/7) => 6 is 3/7 = 43%
    expect(rows[0]!.label).toBe('6');
    expect(rows[0]!.pct).toBe(43);
    expect(rows.some((r) => r.label === 'STAR' && r.pct === 14)).toBe(true);
  });

  it('accounts for Clover relic when summarizing special odds', () => {
    const die = createDie(1, 'gold');
    const rows = summarizeOdds(die, [createRelic(1, 'clover')]);
    // Crown is weighted 1.2 out of 6.2 => ~19%
    expect(rows[0]!.label).toBe('CROWN');
    expect(rows[0]!.pct).toBe(19);
  });
});

describe('forgeModal pure helpers', () => {
  it('identifies unforgeable cursed and temporary dice', () => {
    const normal = createDie(1, 'ivory');
    expect(dieForgeBlocker(normal)).toBeNull();

    const cursed = createDie(2, 'ivory');
    hexDie(cursed);
    expect(dieForgeBlocker(cursed)).toBe('Die is cursed');

    const temp = createDie(3, 'ivory');
    temp.temp = true;
    expect(dieForgeBlocker(temp)).toBe('Temporary die');
  });

  it('builds forge ops only when required inputs are present', () => {
    expect(buildForgeOp('carve', 1, 0, null, null, null)).toBeNull();
    expect(buildForgeOp('carve', 1, 0, null, 6, null)).toEqual({
      kind: 'carve',
      dieId: 1,
      slot: 0,
      value: 6,
    });
    expect(buildForgeOp('clone', 1, null, 2, null, null)).toBeNull();
    expect(buildForgeOp('clone', 1, 3, 2, null, null)).toEqual({
      kind: 'clone',
      dieId: 1,
      from: 2,
      to: 3,
    });
    expect(buildForgeOp('stamp', 1, 4, null, null, 'gold')).toEqual({
      kind: 'stamp',
      dieId: 1,
      slot: 4,
      material: 'gold',
    });
    expect(buildForgeOp('weight', 1, 5, null, null, null)).toEqual({
      kind: 'weight',
      dieId: 1,
      slot: 5,
    });
  });

  it('returns clear next-step hints', () => {
    expect(forgeNextHint('carve', null, null)).toBe('Pick a side');
    expect(forgeNextHint('carve', 1, null)).toBe('Pick a number');
    expect(forgeNextHint('clone', null, null)).toBe('Pick the side to copy');
    expect(forgeNextHint('clone', null, 2)).toBe('Pick target side');
    expect(forgeNextHint('stamp', null, null)).toBe('Pick a side');
    expect(forgeNextHint('stamp', 0, null)).toBe('Pick a special');
    expect(forgeNextHint('weight', null, null)).toBe('Pick a side');
  });
});

describe('handNextLine and tagToast', () => {
  const measure = (s: string): number => s.length * 6 - 1;

  it('formats next level line within max width for every hand including house_break', () => {
    expect(handNextLine('four_kind', 278, measure)).toBe('4 ALIKE. NEXT LEVEL: +45 PIPS +3 MULT');
    const hb = handNextLine('house_break', 278, measure);
    expect(measure(hb)).toBeLessThanOrEqual(278);
    expect(hb).toContain('+45 PIPS +3 MULT');
  });

  it('shows every hand and its level on the table, at every level', () => {
    for (const rank of HAND_ORDER) {
      for (let level = 1; level <= MAX_HAND_LEVEL; level++) {
        const base = handBase(rank, level);
        // As drawHandLine lays it out: 164 px, 5 px margins, 3 px around the ×, 4 px before the numbers.
        const numbers = measure(formatCompact(base.pips)) + 11 + measure(formatMult(base.mult));
        const room = 154 - numbers - 4;
        const { name, tag } = handLabel(rank, level, room, measure);
        expect(tag, `${rank} ${level}`).toBe(`LV.${level}`);
        expect(measure(name) + LABEL_GAP + measure(tag)).toBeLessThanOrEqual(room);
      }
    }
  });

  it('shortens the name, then drops the level, then the name when the numbers grow', () => {
    expect(handLabel('three_kind', 5, 117, measure)).toEqual({ name: 'Three of a Kind', tag: 'LV.5' });
    expect(handLabel('three_kind', 5, 116, measure)).toEqual({ name: '3 of a Kind', tag: 'LV.5' });
    expect(handLabel('three_kind', 5, 92, measure)).toEqual({ name: '3 Alike', tag: 'LV.5' });
    expect(handLabel('three_kind', 5, 68, measure)).toEqual({ name: '3 of a Kind', tag: '' });
    expect(handLabel('three_kind', 5, 60, measure)).toEqual({ name: '3 Alike', tag: '' });
    expect(handLabel('three_kind', 5, 40, measure)).toEqual({ name: '', tag: '' });
  });

  it('builds informative tag toasts', () => {
    const vault = tagToast({ type: 'tag_claimed', tag: 'tag_vault', gold: 12, cheats: [], ranks: [] });
    expect(vault.title).toBe('VAULT TAG');
    expect(vault.text).toBe('+$12');

    const playbook = tagToast({
      type: 'tag_claimed',
      tag: 'tag_playbook',
      gold: 0,
      cheats: [],
      ranks: ['pair', 'two_pair'],
    });
    expect(playbook.title).toBe('PLAYBOOK TAG');
    expect(playbook.text).toContain('Pair +2');
    expect(playbook.text).toContain('Two Pair +2');
  });
});

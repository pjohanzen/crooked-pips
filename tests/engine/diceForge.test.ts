import { describe, expect, it } from 'vitest';
import { createDie, hexDie, slotMaterial } from '../../src/engine/dice';
import {
  MAX_WEIGHTED_FACES,
  applyForge,
  faceOdds,
  forgeBlocker,
  identicalFaces,
} from '../../src/engine/diceForge';
import type { ForgeOp } from '../../src/types';
import { dice, relics } from '../helpers';

describe('diceForge', () => {
  describe('faceOdds', () => {
    it('sums to 1 for fresh, weighted, and clover-boosted dice', () => {
      const die = createDie(1, 'ivory');
      const fresh = faceOdds(die, []);
      expect(fresh.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
      expect(fresh[0]).toBeCloseTo(1 / 6, 10);

      applyForge(die, { kind: 'weight', dieId: 1, slot: 5 });
      const oneWeight = faceOdds(die, []);
      expect(oneWeight.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
      expect(oneWeight[5]).toBeCloseTo(2 / 7, 10);
      expect(oneWeight[0]).toBeCloseTo(1 / 7, 10);

      applyForge(die, { kind: 'weight', dieId: 1, slot: 4 });
      const twoWeights = faceOdds(die, []);
      expect(twoWeights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
      expect(twoWeights[5]).toBeCloseTo(2 / 8, 10);
      expect(twoWeights[4]).toBeCloseTo(2 / 8, 10);
      expect(twoWeights[0]).toBeCloseTo(1 / 8, 10);

      const gold = createDie(2, 'gold');
      const withClover = faceOdds(gold, relics('clover'));
      expect(withClover.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
      expect(withClover[5]!).toBeGreaterThan(withClover[0]!);
    });
  });

  describe('forgeBlocker', () => {
    it('blocks hexed and temporary dice with short player-facing reasons', () => {
      const hexed = createDie(1, 'ivory');
      hexDie(hexed);
      const hexReason = forgeBlocker(hexed, { kind: 'carve', dieId: 1, slot: 0, value: 6 });
      expect(hexReason).not.toBeNull();
      expect(hexReason!.length).toBeLessThanOrEqual(25);

      const temp = createDie(2, 'ivory');
      temp.temp = true;
      const tempReason = forgeBlocker(temp, { kind: 'weight', dieId: 2, slot: 0 });
      expect(tempReason).not.toBeNull();
      expect(tempReason!.length).toBeLessThanOrEqual(25);
    });

    it('blocks carve only when value matches and there is no materialOverride', () => {
      const die = createDie(1, 'ivory');
      expect(forgeBlocker(die, { kind: 'carve', dieId: 1, slot: 0, value: 1 })).toBe('No change');
      expect(forgeBlocker(die, { kind: 'carve', dieId: 1, slot: 0, value: 6 })).toBeNull();

      die.faces[0] = { value: 1, materialOverride: 'gold', weight: 1 };
      expect(forgeBlocker(die, { kind: 'carve', dieId: 1, slot: 0, value: 1 })).toBeNull();
    });

    it('blocks clone on same slot or identical value and scoring material', () => {
      const die = createDie(1, 'ivory');
      const sameSlot = forgeBlocker(die, { kind: 'clone', dieId: 1, from: 2, to: 2 });
      expect(sameSlot).not.toBeNull();
      expect(sameSlot!.length).toBeLessThanOrEqual(25);

      expect(forgeBlocker(die, { kind: 'clone', dieId: 1, from: 5, to: 0 })).toBeNull();
      applyForge(die, { kind: 'clone', dieId: 1, from: 5, to: 0 });
      expect(forgeBlocker(die, { kind: 'clone', dieId: 1, from: 5, to: 0 })).toBe('No change');

      // Native special and stamped special of the same material count as identical.
      const gold = createDie(2, 'gold');
      applyForge(gold, { kind: 'stamp', dieId: 2, slot: 0, material: 'gold' });
      expect(forgeBlocker(gold, { kind: 'clone', dieId: 2, from: 5, to: 0 })).toBe('No change');

      // Different scoring material on the same value is allowed.
      applyForge(gold, { kind: 'stamp', dieId: 2, slot: 1, material: 'glass' });
      expect(forgeBlocker(gold, { kind: 'clone', dieId: 2, from: 1, to: 0 })).toBeNull();
    });

    it('blocks stamp when side is already a special of that scoring material', () => {
      const gold = createDie(1, 'gold');
      expect(forgeBlocker(gold, { kind: 'stamp', dieId: 1, slot: 5, material: 'gold' })).toBe(
        'No change',
      );
      expect(forgeBlocker(gold, { kind: 'stamp', dieId: 1, slot: 5, material: 'glass' })).toBeNull();
      expect(forgeBlocker(gold, { kind: 'stamp', dieId: 1, slot: 0, material: 'gold' })).toBeNull();
    });

    it('blocks weight when already weighted or at the two-weight cap', () => {
      const die = createDie(1, 'ivory');
      applyForge(die, { kind: 'weight', dieId: 1, slot: 0 });
      expect(forgeBlocker(die, { kind: 'weight', dieId: 1, slot: 0 })).toBe('Already weighted');

      applyForge(die, { kind: 'weight', dieId: 1, slot: 1 });
      expect(die.faces.filter((f) => f.weight === 2)).toHaveLength(MAX_WEIGHTED_FACES);
      expect(forgeBlocker(die, { kind: 'weight', dieId: 1, slot: 2 })).toBe('Two weights at most');
    });
  });

  describe('applyForge', () => {
    it('carves value, removes materialOverride, keeps weight, and updates face when facing up', () => {
      const die = createDie(1, 'ivory');
      die.slot = 2;
      die.face = 3;
      applyForge(die, { kind: 'weight', dieId: 1, slot: 2 });
      applyForge(die, { kind: 'stamp', dieId: 1, slot: 2, material: 'glass' });
      expect(die.face).toBe('special');

      applyForge(die, { kind: 'carve', dieId: 1, slot: 2, value: 6 });
      expect(die.faces[2]).toEqual({ value: 6, weight: 2 });
      expect('materialOverride' in die.faces[2]).toBe(false);
      expect(die.face).toBe(6);
    });

    it('clones value and materialOverride, keeps target weight, and never shares references', () => {
      const die = createDie(1, 'ivory');
      applyForge(die, { kind: 'weight', dieId: 1, slot: 0 });
      applyForge(die, { kind: 'stamp', dieId: 1, slot: 0, material: 'mint' });

      // Cloning weighted stamped slot 0 onto unweighted slot 1 keeps target weight (1).
      applyForge(die, { kind: 'clone', dieId: 1, from: 0, to: 1 });
      expect(die.faces[1]).toEqual({ value: 'special', materialOverride: 'mint', weight: 1 });
      expect(die.faces[1]).not.toBe(die.faces[0]);

      // Cloning an un-overridden slot deletes materialOverride on the target.
      applyForge(die, { kind: 'clone', dieId: 1, from: 2, to: 1 });
      expect(die.faces[1]).toEqual({ value: 3, weight: 1 });
      expect('materialOverride' in die.faces[1]).toBe(false);
      expect(slotMaterial(die, 1)).toBe('ivory');
    });

    it('updates die.face only when the upward slot is changed', () => {
      const [die] = dice('ivory:4');
      expect(die!.slot).toBe(3);
      expect(die!.face).toBe(4);

      const ops: ForgeOp[] = [
        { kind: 'carve', dieId: 1, slot: 0, value: 6 },
        { kind: 'stamp', dieId: 1, slot: 1, material: 'gold' },
      ];
      for (const op of ops) applyForge(die!, op);
      expect(die!.face).toBe(4);

      applyForge(die!, { kind: 'clone', dieId: 1, from: 1, to: 3 });
      expect(die!.face).toBe('special');
    });
  });

  describe('identicalFaces', () => {
    it('returns the size of the largest group of equal face values', () => {
      const die = createDie(1, 'ivory');
      expect(identicalFaces(die)).toBe(1);

      applyForge(die, { kind: 'carve', dieId: 1, slot: 0, value: 6 });
      applyForge(die, { kind: 'carve', dieId: 1, slot: 1, value: 6 });
      applyForge(die, { kind: 'carve', dieId: 1, slot: 2, value: 6 });
      expect(identicalFaces(die)).toBe(4);

      const gold = createDie(2, 'gold');
      applyForge(gold, { kind: 'stamp', dieId: 2, slot: 0, material: 'glass' });
      applyForge(gold, { kind: 'stamp', dieId: 2, slot: 1, material: 'mint' });
      expect(identicalFaces(gold)).toBe(3);
    });
  });
});

import { describe, expect, it } from 'vitest';
import { FACE_SLOTS, createDie, hexDie, rollSlot, slotMaterial } from '../../src/engine/dice';
import {
  MAX_WEIGHTED_FACES,
  applyForge,
  faceOdds,
  forgeBlocker,
  identicalFaces,
} from '../../src/engine/diceForge';
import { Rng } from '../../src/engine/rng';
import { applyAction, createRun, deserializeRun, serializeRun } from '../../src/engine/runMachine';
import type { ForgeOp, RunState } from '../../src/types';
import { dice, ivory, relics, rolledRun } from '../helpers';
import { play } from './bot';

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

describe('the forge in the shop', () => {
  /** In the shop after round 1, with plenty of gold. */
  const inShop = (gold = 40): RunState => {
    const cleared = applyAction(rolledRun(ivory(6, 6, 1, 2, 3), { goal: 10 }), { type: 'KEEP' }).state;
    return { ...applyAction(cleared, { type: 'COLLECT' }).state, gold };
  };

  it.each<[ForgeOp, number, object]>([
    [{ kind: 'carve', dieId: 1, slot: 0, value: 6 }, 4, { value: 6, weight: 1 }],
    [{ kind: 'clone', dieId: 1, from: 5, to: 0 }, 5, { value: 6, weight: 1 }],
    [{ kind: 'stamp', dieId: 1, slot: 0, material: 'mint' }, 6, { value: 'special', materialOverride: 'mint' }],
    [{ kind: 'weight', dieId: 1, slot: 0 }, 5, { value: 1, weight: 2 }],
  ])('%o costs $%i and changes that one side', (op, cost, side) => {
    const before = inShop();
    const { state, events } = applyAction(before, { type: 'FORGE', op });
    expect(events).toEqual([{ type: 'forged', kind: op.kind, dieId: 1, cost }]);
    expect(state.gold).toBe(before.gold - cost);
    expect(state.dice[0]!.faces[0]).toMatchObject(side);
    expect(state.dice[0]!.faces.slice(1)).toEqual(before.dice[0]!.faces.slice(1));
    expect(state.dice.slice(1)).toEqual(before.dice.slice(1));
    expect(deserializeRun(serializeRun(state))).toEqual(state);
  });

  it('refuses without the gold, outside the shop, and a third weight', () => {
    const op: ForgeOp = { kind: 'weight', dieId: 1, slot: 0 };
    const refused = (state: RunState, o: ForgeOp = op) =>
      applyAction(state, { type: 'FORGE', op: o }).events[0]?.type === 'denied';
    expect(refused(inShop(4))).toBe(true);
    expect(refused(rolledRun(ivory(6, 6), { gold: 40 }))).toBe(true);
    let state = inShop();
    for (const slot of [0, 1] as const) {
      state = applyAction(state, { type: 'FORGE', op: { ...op, slot } }).state;
    }
    expect(refused(state, { ...op, slot: 2 })).toBe(true);
  });

  it('rolls a weighted side twice as often, exactly as the odds say', () => {
    const die = createDie(1, 'ivory');
    applyForge(die, { kind: 'carve', dieId: 1, slot: 4, value: 6 });
    applyForge(die, { kind: 'weight', dieId: 1, slot: 5 });
    const rng = new Rng(7);
    const rolls = 20_000;
    const seen = FACE_SLOTS.map(() => 0);
    for (let i = 0; i < rolls; i++) seen[rollSlot(rng, die, [])]!++;
    faceOdds(die, []).forEach((odds, slot) => expect(seen[slot]! / rolls).toBeCloseTo(odds, 1.7));
    // Two sixes, one of them weighted: 3 chances in 7.
    const sixes = die.faces.reduce((sum, f, i) => sum + (f.value === 6 ? seen[i]! : 0), 0);
    expect(sixes / rolls).toBeCloseTo(3 / 7, 1.7);
  });

  it('gives The Forger one free Forge per shop visit, uses it before gold, drops leftovers on NEXT_ROUND, and blocks FORGE_DONE in shop', () => {
    const forgerRun = createRun({ seed: 'FORGER', deck: 'the_forger', stake: 'ivory' });
    const cleared = applyAction(
      { ...forgerRun, phase: 'playing', stage: null, rolled: true, goal: 10, dice: ivory(6, 6, 1, 2, 3) },
      { type: 'KEEP' },
    ).state;
    const shop = applyAction(cleared, { type: 'COLLECT' }).state;
    expect(shop.phase).toBe('shop');
    expect(shop.forge).toEqual({ free: 1 });

    // Non-Forger decks do not get a free Forge in the shop.
    expect(inShop().forge).toBeNull();

    // FORGE_DONE must not throw away the free Forge in the shop.
    const deniedDone = applyAction(shop, { type: 'FORGE_DONE' });
    expect(deniedDone.events[0]).toMatchObject({ type: 'denied' });
    expect(deniedDone.state).toBe(shop);
    expect(deniedDone.state.forge).toEqual({ free: 1 });

    // Free Forge works even at $0 gold and runs before paid Forges.
    const brokeShop = { ...shop, gold: 0 };
    const freeStep = applyAction(brokeShop, {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 1, slot: 0, value: 6 },
    });
    expect(freeStep.events).toEqual([{ type: 'forged', kind: 'carve', dieId: 1, cost: 0 }]);
    expect(freeStep.state.forge).toBeNull();
    expect(freeStep.state.gold).toBe(0);
    expect(freeStep.state.stats.forges).toBe(1);

    // A second Forge in the same visit costs gold as usual and increments stats.forges.
    const paidStep = applyAction(
      { ...freeStep.state, gold: 10 },
      { type: 'FORGE', op: { kind: 'weight', dieId: 1, slot: 0 } },
    );
    expect(paidStep.events).toEqual([{ type: 'forged', kind: 'weight', dieId: 1, cost: 5 }]);
    expect(paidStep.state.gold).toBe(5);
    expect(paidStep.state.stats.forges).toBe(2);

    // Unused free Forge is dropped by NEXT_ROUND and never opens on stage.
    const nextStage = applyAction(shop, { type: 'NEXT_ROUND' }).state;
    expect(nextStage.phase).toBe('stage');
    expect(nextStage.forge).toBeNull();
  });

  it('gives The Forger its free Forge on ENTER_ENDLESS, keeps Forge Tag working on stage, and counts all forges in stats.forges', () => {
    // ENTER_ENDLESS
    const forgerRun = createRun({ seed: 'ENDLESS-FORGER', deck: 'the_forger', stake: 'ivory' });
    const won = applyAction(
      {
        ...forgerRun,
        round: 8,
        phase: 'playing',
        stage: null,
        rolled: true,
        goal: 10,
        dice: ivory(6, 6, 1, 2, 3),
      },
      { type: 'KEEP' },
    ).state;
    expect(won.phase).toBe('victory');
    const endlessShop = applyAction(won, { type: 'ENTER_ENDLESS' }).state;
    expect(endlessShop.phase).toBe('shop');
    expect(endlessShop.forge).toEqual({ free: 1 });

    // Forge Tag on stage screen works as before for The Forger.
    const stageWithTag: RunState = {
      ...forgerRun,
      phase: 'stage',
      round: 1,
      stage: { tag: 'tag_forge' },
    };
    const skipped = applyAction(stageWithTag, { type: 'SKIP_ROUND' }).state;
    expect(skipped.phase).toBe('stage');
    expect(skipped.forge).toEqual({ free: 2 });

    const forgedOnStage = applyAction(skipped, {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 1, slot: 0, value: 6 },
    }).state;
    expect(forgedOnStage.forge).toEqual({ free: 1 });
    expect(forgedOnStage.stats.forges).toBe(1);

    // FORGE_DONE still closes the Forge Tag on the stage screen.
    const closed = applyAction(forgedOnStage, { type: 'FORGE_DONE' }).state;
    expect(closed.forge).toBeNull();

    // Denied Forge does not increment stats.forges.
    const denied = applyAction(inShop(0), {
      type: 'FORGE',
      op: { kind: 'carve', dieId: 1, slot: 0, value: 6 },
    });
    expect(denied.events[0]).toMatchObject({ type: 'denied' });
    expect(denied.state.stats.forges).toBe(0);
  });

  it('bot plays deterministically with The Forger and Six-Shooter', () => {
    expect(play('the_forger', 'ivory', 'BOT-DET-1')).toEqual(
      play('the_forger', 'ivory', 'BOT-DET-1'),
    );
    expect(play('six_shooter', 'ivory', 'BOT-DET-2')).toEqual(
      play('six_shooter', 'ivory', 'BOT-DET-2'),
    );
  });
});

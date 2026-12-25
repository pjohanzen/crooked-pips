import type { Die, DieFace, Face, FaceSlot, ForgeKind, ForgeOp, RelicInstance } from '../types';
import { FACE_SLOTS, faceWeights, slotMaterial } from './dice';

export const FORGE_COST: Record<ForgeKind, number> = { carve: 4, clone: 5, stamp: 6, weight: 5 };
export const MAX_WEIGHTED_FACES = 2;

/** Live chance (0 to 1) of landing on each side. Sums to 1. */
export function faceOdds(die: Die, relics: readonly RelicInstance[]): number[] {
  const weights = faceWeights(die, relics);
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

/** Why this change cannot be made to this die, or null when it can. */
export function forgeBlocker(die: Die, op: ForgeOp): string | null {
  if (die.hexedFrom) return 'Die is cursed';
  if (die.temp) return 'Temporary die';
  const slots = op.kind === 'clone' ? [op.from, op.to] : [op.slot];
  if (!slots.every((slot) => FACE_SLOTS.includes(slot))) return 'No such face';

  switch (op.kind) {
    case 'carve': {
      const face = die.faces[op.slot];
      if (face.value === op.value && face.materialOverride === undefined) return 'No change';
      return null;
    }
    case 'clone': {
      if (op.from === op.to) return 'Same face';
      const src = die.faces[op.from];
      const dst = die.faces[op.to];
      if (src.value === dst.value && slotMaterial(die, op.from) === slotMaterial(die, op.to)) {
        return 'No change';
      }
      return null;
    }
    case 'stamp': {
      const face = die.faces[op.slot];
      if (face.value === 'special' && slotMaterial(die, op.slot) === op.material) {
        return 'No change';
      }
      return null;
    }
    case 'weight': {
      if (die.faces[op.slot].weight === 2) return 'Already weighted';
      const weighted = die.faces.filter((f) => f.weight > 1).length;
      if (weighted >= MAX_WEIGHTED_FACES) return 'Two weights at most';
      return null;
    }
  }
}

/** Makes the change to a draft die. The caller has already checked forgeBlocker. */
export function applyForge(die: Die, op: ForgeOp): void {
  let changedSlot: FaceSlot;

  switch (op.kind) {
    case 'carve': {
      const prev = die.faces[op.slot];
      die.faces[op.slot] = { value: op.value, weight: prev.weight };
      changedSlot = op.slot;
      break;
    }
    case 'clone': {
      const src = die.faces[op.from];
      const dst = die.faces[op.to];
      // Keep the target's weight so cloning can never exceed MAX_WEIGHTED_FACES.
      const next: DieFace = { value: src.value, weight: dst.weight };
      if (src.materialOverride !== undefined) next.materialOverride = src.materialOverride;
      die.faces[op.to] = next;
      changedSlot = op.to;
      break;
    }
    case 'stamp': {
      const prev = die.faces[op.slot];
      die.faces[op.slot] = { value: 'special', materialOverride: op.material, weight: prev.weight };
      changedSlot = op.slot;
      break;
    }
    case 'weight': {
      const prev = die.faces[op.slot];
      const next: DieFace = { value: prev.value, weight: 2 };
      if (prev.materialOverride !== undefined) next.materialOverride = prev.materialOverride;
      die.faces[op.slot] = next;
      changedSlot = op.slot;
      break;
    }
  }

  if (changedSlot === die.slot) {
    die.face = die.faces[die.slot].value;
  }
}

/** Size of the largest group of sides with the same value. */
export function identicalFaces(die: Die): number {
  const counts = new Map<Face, number>();
  let best = 1;
  for (const side of die.faces) {
    const next = (counts.get(side.value) ?? 0) + 1;
    counts.set(side.value, next);
    if (next > best) best = next;
  }
  return best;
}

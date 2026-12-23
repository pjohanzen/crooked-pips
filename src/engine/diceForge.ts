import type { Die, ForgeKind, ForgeOp, RelicInstance } from '../types';
import { faceWeights } from './dice';

export const FORGE_COST: Record<ForgeKind, number> = { carve: 4, clone: 5, stamp: 6, weight: 5 };
export const MAX_WEIGHTED_FACES = 2;

/** Live chance (0 to 1) of landing on each side. Sums to 1. */
export function faceOdds(die: Die, relics: readonly RelicInstance[]): number[] {
  const weights = faceWeights(die, relics);
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
}

/** Why this change cannot be made to this die, or null when it can. */
export function forgeBlocker(_die: Die, _op: ForgeOp): string | null {
  return 'Forge not built';
}

/** Makes the change to a draft die. The caller has already checked forgeBlocker. */
export function applyForge(_die: Die, _op: ForgeOp): void {}

/** Size of the largest group of sides with the same value. */
export function identicalFaces(_die: Die): number {
  return 1;
}

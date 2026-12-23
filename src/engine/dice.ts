import type { Die, Face, Material, PipFace, RelicId } from '../types';
import { CLOVER_LUCK, CURSED_SPECIAL_ODDS, SPECIAL_ODDS } from './catalog';
import type { Rng } from './rng';

export function specialOdds(material: Material, relics: readonly RelicId[]): number {
  if (material === 'cursed') return CURSED_SPECIAL_ODDS;
  return SPECIAL_ODDS * (relics.includes('clover') ? 1 + CLOVER_LUCK : 1);
}

export function rollFace(rng: Rng, material: Material, relics: readonly RelicId[]): Face {
  // Two draws every time keeps the stream aligned whatever the odds are.
  const special = rng.next() < specialOdds(material, relics);
  const pip = (rng.int(6) + 1) as PipFace;
  return special ? 'special' : pip;
}

/** Bends a face up or down, wrapping 6 to 1. Special faces bend from their value of 6. */
export function shiftFace(face: Face, delta: 1 | -1): PipFace {
  const value = face === 'special' ? 6 : face;
  return ((((value - 1 + delta) % 6) + 6) % 6 + 1) as PipFace;
}

/** Paradox Chip: evens drop one, odds rise one, specials hold. */
export function flipParity(face: Face): Face {
  if (face === 'special') return face;
  return (face % 2 === 0 ? face - 1 : face + 1) as PipFace;
}

export function createDie(id: number, material: Material, face: Face, next: Face): Die {
  return {
    id,
    material,
    face,
    next,
    locked: false,
    jammed: false,
    clamped: false,
    sealed: false,
    temp: false,
    hexedFrom: null,
  };
}

import type {
  Die,
  DieEdition,
  DieFace,
  DieFaces,
  Face,
  FaceSlot,
  Material,
  PipFace,
  RelicInstance,
} from '../types';
import { CLOVER_LUCK, pipValue } from './catalog';
import { hasRelic } from './relics';
import type { Rng } from './rng';

export const FACE_SLOTS: readonly FaceSlot[] = [0, 1, 2, 3, 4, 5];

/** A die as it leaves the factory. Ivory is honest; other materials carry their special on the 6. */
export function nativeFaces(material: Material): DieFaces {
  const side = (value: Face): DieFace => ({ value, weight: 1 });
  return [side(1), side(2), side(3), side(4), side(5), side(material === 'ivory' ? 6 : 'special')];
}

export function slotMaterial(die: Die, slot: FaceSlot): Material {
  return die.faces[slot].materialOverride ?? die.material;
}

/** The material the die scores and draws as right now. */
export function faceMaterial(die: Die): Material {
  return slotMaterial(die, die.slot);
}

/** Whether the Forge has changed this side in any way. */
export function isModifiedFace(die: Die, slot: FaceSlot): boolean {
  const face = die.faces[slot];
  return (
    face.weight > 1 ||
    slotMaterial(die, slot) !== die.material ||
    face.value !== nativeFaces(die.material)[slot].value
  );
}

/** Relative chance of each side. The Clover favours specials that help you. */
export function faceWeights(die: Die, relics: readonly RelicInstance[]): number[] {
  const lucky = hasRelic(relics, 'clover');
  return FACE_SLOTS.map((slot) => {
    const { value, weight } = die.faces[slot];
    const helps = value === 'special' && slotMaterial(die, slot) !== 'cursed';
    return weight * (lucky && helps ? 1 + CLOVER_LUCK : 1);
  });
}

/** Weighted draw of one side. Always takes exactly one number from the stream. */
export function rollSlot(rng: Rng, die: Die, relics: readonly RelicInstance[]): FaceSlot {
  const weights = faceWeights(die, relics);
  let left = rng.next() * weights.reduce((a, b) => a + b, 0);
  for (const slot of FACE_SLOTS) {
    left -= weights[slot]!;
    if (left < 0) return slot;
  }
  return 5;
}

/** Turns a side up, dropping whatever had bent the die before. */
export function showSlot(die: Die, slot: FaceSlot): void {
  die.slot = slot;
  die.face = die.faces[slot].value;
}

/** The two lowest sides, for a boss to jam a die on. */
export function lowSlots(die: Die): [FaceSlot, FaceSlot] {
  const sorted = [...FACE_SLOTS].sort(
    (a, b) => pipValue(die.faces[a].value) - pipValue(die.faces[b].value),
  );
  return [sorted[0]!, sorted[1]!];
}

/** Puts a boss curse on a die for one hand: it becomes a real Cursed die that lands on its Skull. */
export function hexDie(die: Die): void {
  die.hexedFrom = { material: die.material, faces: die.faces };
  die.material = 'cursed';
  die.faces = nativeFaces('cursed');
  die.next = 5;
}

export function liftHex(die: Die): void {
  if (!die.hexedFrom) return;
  die.material = die.hexedFrom.material;
  die.faces = die.hexedFrom.faces;
  die.hexedFrom = null;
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

/** A factory-fresh die, showing its last side. Roll `next` before the die is used. */
export function createDie(id: number, material: Material, edition: DieEdition | null = null): Die {
  const faces = nativeFaces(material);
  return {
    id,
    material,
    edition,
    faces,
    slot: 5,
    face: faces[5].value,
    next: 5,
    steelGrowth: 0,
    locked: false,
    jammed: false,
    clamped: false,
    sealed: false,
    temp: false,
    hexedFrom: null,
  };
}

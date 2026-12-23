import type { Edition, RelicId, RelicInstance } from '../types';
import { MAX_RELICS, RELICS } from './catalog';

export function createRelic(
  uid: number,
  id: RelicId,
  edition: Edition | null = null,
): RelicInstance {
  return { uid, id, edition, value: RELICS[id].scale?.start ?? 0, confiscated: false };
}

/** The working copy of a relic, or undefined when it is missing or confiscated. */
export function activeRelic(
  relics: readonly RelicInstance[],
  id: RelicId,
): RelicInstance | undefined {
  return relics.find((r) => r.id === id && !r.confiscated);
}

export function hasRelic(relics: readonly RelicInstance[], id: RelicId): boolean {
  return activeRelic(relics, id) !== undefined;
}

/** Slots in play. Every smuggled relic brings its own. */
export function maxRelics(relics: readonly RelicInstance[]): number {
  return MAX_RELICS + relics.filter((r) => r.edition === 'smuggled').length;
}

/** Whether a relic with this edition fits, counting the slot a smuggled one brings. */
export function hasRoomFor(relics: readonly RelicInstance[], edition: Edition | null): boolean {
  return relics.length < maxRelics(relics) + (edition === 'smuggled' ? 1 : 0);
}

/** Permanent growth. Returns the new value, or null for a relic that does not grow. */
export function growRelic(relic: RelicInstance, times = 1): number | null {
  const scale = RELICS[relic.id].scale;
  if (!scale) return null;
  relic.value = Math.round((relic.value + scale.step * times) * 100) / 100;
  return relic.value;
}

/** The live value line for a tooltip, or null when there is nothing to track. */
export function relicCurrent(
  relic: RelicInstance,
  context: { gold: number; heat: number },
): string | null {
  switch (RELICS[relic.id].scale?.kind) {
    case 'pips':
      return `+${relic.value} Pips`;
    case 'mult':
      return `+${relic.value} Mult`;
    case 'xmult':
      return `×${relic.value.toFixed(2)}`;
    case undefined:
      if (relic.id === 'compound_interest') return `+${context.gold * 12} Pips`;
      if (relic.id === 'heat_sink') return `+${Math.floor(context.heat / 10) * 1.5} Mult`;
      return null;
  }
}

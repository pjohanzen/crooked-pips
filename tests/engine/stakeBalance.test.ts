import { describe, expect, it } from 'vitest';
import { DECK_ORDER, STAKE_ORDER } from '../../src/engine/catalog';
import type { DeckId, StakeId } from '../../src/types';
import { winRate } from './bot';

const RUNS = 40;

describe('stake balance', () => {
  it('separates stakes cleanly across all decks', () => {
    const table: Record<StakeId, Record<DeckId, number>> = {
      ivory: { street_hustler: 0, heavy_metal: 0, glass_cannon: 0, house_cursed: 0 },
      mint: { street_hustler: 0, heavy_metal: 0, glass_cannon: 0, house_cursed: 0 },
      gold: { street_hustler: 0, heavy_metal: 0, glass_cannon: 0, house_cursed: 0 },
      cursed: { street_hustler: 0, heavy_metal: 0, glass_cannon: 0, house_cursed: 0 },
    };
    const totals: Record<StakeId, number> = { ivory: 0, mint: 0, gold: 0, cursed: 0 };

    for (const stake of STAKE_ORDER) {
      for (const deck of DECK_ORDER) {
        const res = winRate(deck, stake, RUNS);
        table[stake][deck] = res.wins;
        totals[stake] += res.wins;
      }
    }

    for (const deck of DECK_ORDER) {
      expect(table.cursed[deck]).toBeLessThan(table.gold[deck]);
    }
    expect(totals.ivory).toBeGreaterThan(totals.mint);
    expect(totals.mint).toBeGreaterThan(totals.gold);
    expect(totals.gold).toBeGreaterThan(totals.cursed);
  }, 40_000);
});

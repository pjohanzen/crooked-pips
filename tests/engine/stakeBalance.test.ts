import { beforeAll, describe, expect, it } from 'vitest';
import { DECK_ORDER, STAKE_ORDER } from '../../src/engine/catalog';
import type { DeckId, StakeId } from '../../src/types';
import { simulate, type Cell } from './simPool';

/** Enough seeded runs that a real gap between two stakes shows in every deck. */
const RUNS = 100;

describe('stake balance', () => {
  let cells: Cell[] = [];
  const wins = (stake: StakeId, deck?: DeckId): number =>
    cells
      .filter((c) => c.stake === stake && (!deck || c.deck === deck))
      .reduce((sum, c) => sum + c.wins, 0);

  beforeAll(async () => {
    cells = await simulate(STAKE_ORDER, RUNS);
  }, 180_000);

  it.each(DECK_ORDER)('%s wins less on Cursed Stake than on Gold Stake', (deck) => {
    expect(wins('cursed', deck)).toBeLessThan(wins('gold', deck));
  });

  it('gets harder with every stake', () => {
    expect(wins('ivory')).toBeGreaterThan(wins('mint'));
    expect(wins('mint')).toBeGreaterThan(wins('gold'));
    expect(wins('gold')).toBeGreaterThan(wins('cursed'));
  });

  it('leaves every deck a fair chance on every stake', () => {
    for (const cell of cells) {
      expect(cell.rate, `${cell.deck} on ${cell.stake}`).toBeGreaterThan(0.08);
      expect(cell.rate, `${cell.deck} on ${cell.stake}`).toBeLessThan(1);
    }
  });
});

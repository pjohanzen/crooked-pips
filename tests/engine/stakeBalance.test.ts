import { beforeAll, describe, expect, it } from 'vitest';
import { DECKS, DECK_ORDER, STAKE_ORDER } from '../../src/engine/catalog';
import type { DeckId, StakeId } from '../../src/types';
import { simulate, type Cell } from './simPool';

/** Seeded runs per deck and stake. Enough that a real gap between two stakes shows in every deck. */
const RUNS = 300;

describe('stake balance', () => {
  let cells: Cell[] = [];
  const rate = (deck: DeckId, stake: StakeId): number =>
    cells.find((c) => c.deck === deck && c.stake === stake)!.rate;

  beforeAll(async () => {
    cells = await simulate(STAKE_ORDER, RUNS);
    const row = (deck: DeckId): string =>
      `${deck.padEnd(15)}${STAKE_ORDER.map((s) => `${(rate(deck, s) * 100).toFixed(1)}%`.padStart(8)).join('')}`;
    console.log(`win rate over ${RUNS} runs: ${STAKE_ORDER.join(', ')}\n${DECK_ORDER.map(row).join('\n')}`);
  }, 900_000);

  it.each(DECK_ORDER)('%s gets harder with every stake', (deck) => {
    expect(rate(deck, 'ivory')).toBeGreaterThan(rate(deck, 'mint'));
    expect(rate(deck, 'mint')).toBeGreaterThan(rate(deck, 'gold'));
    expect(rate(deck, 'gold')).toBeGreaterThan(rate(deck, 'cursed'));
  });

  it('keeps House Cursed in line on Cursed Stake', () => {
    expect(rate('house_cursed', 'cursed')).toBeLessThanOrEqual(0.45);
  });

  it('gives no deck more than twice the Cursed win rate of the weakest starter deck', () => {
    const starters = DECK_ORDER.filter((deck) => DECKS[deck].unlock === null);
    const weakest = Math.min(...starters.map((deck) => rate(deck, 'cursed')));
    for (const deck of DECK_ORDER) expect(rate(deck, 'cursed'), deck).toBeLessThanOrEqual(2 * weakest);
  });

  it('leaves every deck a fair chance on every stake', () => {
    for (const cell of cells) {
      expect(cell.rate, `${cell.deck} on ${cell.stake}`).toBeGreaterThan(0.08);
      expect(cell.rate, `${cell.deck} on ${cell.stake}`).toBeLessThan(1);
    }
  });
});

/**
 * Balance bot: plays full runs with a decent-but-not-perfect policy and prints how far it gets.
 * Run with `npm run sim`. It asserts only that the game is neither trivial nor hopeless.
 */
import { expect, it } from 'vitest';
import { DECK_ORDER, RELICS, STAKE_ORDER } from '../src/engine/catalog';
import type { StakeId } from '../src/types';
import { winRate } from '../tests/engine/bot';

const RUNS = Number(process.env.RUNS ?? 40);
/** Comma-separated subset, so stakes can be simulated in parallel processes. */
const STAKES_TO_PLAY = (process.env.STAKES?.split(',') ?? STAKE_ORDER) as StakeId[];

it('plays every deck and stake', () => {
  const rows: string[] = [];
  let ivoryWins = 0;
  for (const stake of STAKES_TO_PLAY) {
    for (const deck of DECK_ORDER) {
      const res = winRate(deck, stake, RUNS);
      if (stake === 'ivory') ivoryWins += res.wins;
      rows.push(
        `${stake.padEnd(7)} ${deck.padEnd(15)} win ${String(Math.round(res.rate * 100)).padStart(3)}%  ` +
          `ended in R1-8: ${res.reached.slice(1).map((n) => String(n).padStart(2)).join(' ')}  best hand ${res.best}`,
      );
    }
  }
  console.log(`\n${rows.join('\n')}\n(${RUNS} runs per row, ${Object.keys(RELICS).length} relics)`);
  if (!STAKES_TO_PLAY.includes('ivory')) return;
  const rate = ivoryWins / (RUNS * DECK_ORDER.length);
  expect(rate).toBeGreaterThan(0.05);
  expect(rate).toBeLessThan(0.75);
});

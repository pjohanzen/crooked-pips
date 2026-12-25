/**
 * Balance table: a decent-but-not-perfect bot plays full runs on every deck and stake.
 * Run with `npm run sim`, or `RUNS=800 npm run sim` for a finer table. `DECKS`, `STAKES` (comma
 * separated ids) and `CORES` narrow it down.
 */
import { expect, it } from 'vitest';
import { DECK_ORDER, STAKE_ORDER } from '../src/engine/catalog';
import { simulate } from '../tests/engine/simPool';

const { env } = process;
const RUNS = Number(env.RUNS ?? 200);
const pick = <T extends string>(list: string | undefined, all: readonly T[]): readonly T[] =>
  list ? all.filter((id) => list.split(',').includes(id)) : all;

it('plays every deck and stake', async () => {
  const cells = await simulate(
    pick(env.STAKES, STAKE_ORDER),
    RUNS,
    pick(env.DECKS, DECK_ORDER),
    env.CORES ? Number(env.CORES) : undefined,
  );
  const rows = cells.map(
    (c) =>
      `${c.stake.padEnd(7)} ${c.deck.padEnd(15)} win ${(c.rate * 100).toFixed(1).padStart(5)}%  ` +
      `ended in R1-8: ${c.reached.map((n) => String(n).padStart(3)).join(' ')}  best hand ${c.best}`,
  );
  console.log(`\n${rows.join('\n')}\n(${RUNS} runs per row)`);
  // Neither trivial nor hopeless: some runs are lost even on Ivory, some are won even on Cursed.
  for (const c of cells) {
    expect(c.rate).toBeGreaterThan(0);
    expect(c.rate).toBeLessThan(1);
  }
});

import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { build } from 'vite';
import { DECK_ORDER } from '../../src/engine/catalog';
import type { DeckId, StakeId } from '../../src/types';
import type { PlayResult } from './bot';
import type { SimJob } from './simWorker';

/** One deck on one stake, over the same seeds as every other cell. */
export interface Cell {
  deck: DeckId;
  stake: StakeId;
  wins: number;
  rate: number;
  /** Runs that ended in rounds 1 to 8. */
  reached: number[];
  best: number;
}

/** Bundles the engine and the bot into one module that a plain Node worker can run. */
async function bundleWorker(): Promise<URL> {
  const built = await build({
    configFile: false,
    logLevel: 'error',
    build: { ssr: fileURLToPath(new URL('./simWorker.ts', import.meta.url)), write: false },
  });
  const [bundle] = [built].flat();
  if (!bundle || !('output' in bundle)) throw new Error('The simulation worker did not build');
  return new URL(`data:text/javascript,${encodeURIComponent(bundle.output[0].code)}`);
}

/** Plays `runs` seeded runs per deck and stake across `cores`. The results do not depend on the cores. */
export async function simulate(
  stakes: readonly StakeId[],
  runs: number,
  decks: readonly DeckId[] = DECK_ORDER,
  cores = Math.max(1, availableParallelism() - 1),
): Promise<Cell[]> {
  const cells = stakes.flatMap((stake) =>
    decks.map((deck): Cell => ({ deck, stake, wins: 0, rate: 0, reached: Array(8).fill(0), best: 0 })),
  );
  const jobs = Array.from({ length: runs }, (_, i) =>
    cells.map((cell) => ({ cell, job: { deck: cell.deck, stake: cell.stake, seed: `SIM${i}` } satisfies SimJob })),
  ).flat();

  const source = await bundleWorker();
  let next = 0;
  const work = (): Promise<void> =>
    new Promise((resolve, reject) => {
      const worker = new Worker(source);
      let current: Cell | null = null;
      const step = (): void => {
        const task = jobs[next++];
        if (!task) {
          void worker.terminate();
          resolve();
          return;
        }
        current = task.cell;
        worker.postMessage(task.job);
      };
      worker.on('error', reject);
      worker.on('message', (result: PlayResult) => {
        if (current) {
          if (result.won) current.wins++;
          current.reached[Math.min(8, result.round) - 1]!++;
          current.best = Math.max(current.best, result.best);
        }
        step();
      });
      step();
    });
  await Promise.all(Array.from({ length: cores }, work));

  for (const cell of cells) cell.rate = cell.wins / runs;
  return cells;
}

import { parentPort } from 'node:worker_threads';
import type { DeckId, StakeId } from '../../src/types';
import { play } from './bot';

export interface SimJob {
  deck: DeckId;
  stake: StakeId;
  seed: string;
}

/** Plays every job it is sent and answers with the result. Bundled and started by simPool.ts. */
parentPort?.on('message', (job: SimJob) => {
  parentPort?.postMessage(play(job.deck, job.stake, job.seed));
});

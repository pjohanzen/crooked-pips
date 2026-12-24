import type { RunState, RunSummaryStats } from '../types';
import { HAND_ORDER } from './catalog';

/** End-of-run breakdown derived purely from the final state. */
export function summarizeRun(run: RunState): RunSummaryStats {
  const bestHand =
    run.stats.bestRank === null
      ? null
      : { rank: run.stats.bestRank, score: run.stats.bestScore };

  let mostPlayed: RunSummaryStats['mostPlayed'] = null;
  for (const rank of HAND_ORDER) {
    const count = run.stats.handCounts[rank];
    if (count > 0 && (mostPlayed === null || count >= mostPlayed.count)) {
      mostPlayed = { rank, count };
    }
  }

  return {
    bestHand,
    mostPlayed,
    forges: run.stats.forges,
    auditsSurvived: run.stats.auditsSurvived,
    seed: run.seed,
    relics: run.relics.map((r) => ({ id: r.id, edition: r.edition })),
  };
}

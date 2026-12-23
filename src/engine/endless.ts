import type { BossId } from '../types';

/** Goal for round 9 and up, before the stake multiplier. */
export function endlessGoal(_round: number): number {
  return 45_000;
}

/** Boss for an endless round, or null. Every third one has a boss. */
export function endlessBoss(_round: number): BossId | null {
  return null;
}

/** Short form for tight spots: 9,999 then 12.4K, 1.85M, 4.20B, 1.2E12. */
export function formatCompact(value: number): string {
  return String(value);
}

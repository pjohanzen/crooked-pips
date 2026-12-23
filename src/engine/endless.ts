import type { BossId } from '../types';

const ENDLESS_FIRST_ROUND = 9;
const ENDLESS_FIXED_GOALS: readonly number[] = [
  45_000,
  120_000,
  350_000,
  1_200_000,
  5_000_000,
  25_000_000,
];
const ENDLESS_GROWTH = 4.5;

const ENDLESS_BOSS_START = 11;
const ENDLESS_BOSS_STEP = 3;
const ENDLESS_BOSS_ORDER: readonly BossId[] = ['loaded_house', 'tax_collector', 'the_house'];

const COMPACT_SUFFIXES = ['K', 'M', 'B'] as const;

/** Goal for round 9 and up, before the stake multiplier. */
export function endlessGoal(round: number): number {
  if (round < ENDLESS_FIRST_ROUND) {
    throw new RangeError(`Endless starts at round ${ENDLESS_FIRST_ROUND}, got ${round}`);
  }
  const index = round - ENDLESS_FIRST_ROUND;
  if (index < ENDLESS_FIXED_GOALS.length) return ENDLESS_FIXED_GOALS[index]!;

  let goal = ENDLESS_FIXED_GOALS[ENDLESS_FIXED_GOALS.length - 1]!;
  for (let r = ENDLESS_FIRST_ROUND + ENDLESS_FIXED_GOALS.length; r <= round; r++) {
    goal = Math.round(goal * ENDLESS_GROWTH);
  }
  return goal;
}

/** Boss for an endless round, or null. Every third one has a boss. */
export function endlessBoss(round: number): BossId | null {
  if (round < ENDLESS_BOSS_START || (round - ENDLESS_BOSS_START) % ENDLESS_BOSS_STEP !== 0) {
    return null;
  }
  const step = (round - ENDLESS_BOSS_START) / ENDLESS_BOSS_STEP;
  return ENDLESS_BOSS_ORDER[step % ENDLESS_BOSS_ORDER.length]!;
}

/**
 * Short form for tight spots: 9,999 then 12.4K, 1.85M, 4.20B, 1.2E12.
 * Always rounds down, so a score just short of its goal never reads as if it got there.
 */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0';

  const n = Math.floor(value);
  if (n < 1_000) return String(n);
  if (n < 10_000) return `${Math.floor(n / 1_000)},${String(n % 1_000).padStart(3, '0')}`;
  if (n >= 1e12) {
    const [mantissa, exponent] = n.toExponential().split('e+') as [string, string];
    return `${mantissa.includes('.') ? mantissa.slice(0, 3) : `${mantissa}.0`}E${exponent}`;
  }

  const tier = n < 1e6 ? 0 : n < 1e9 ? 1 : 2;
  const unit = 1_000 ** (tier + 1);
  const decimals = n < unit * 10 ? 2 : n < unit * 100 ? 1 : 0;
  // Cutting whole digits off first keeps 1,150,000 from turning into 1.14M.
  const digits = Math.floor(n / (unit / 10 ** decimals));
  return `${(digits / 10 ** decimals).toFixed(decimals)}${COMPACT_SUFFIXES[tier]!}`;
}

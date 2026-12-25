/** Delay in ms before the next scoring step. Accelerates with each pips/mult hit, flooring at 75ms. */
export function cascadeDelay(hit: number): number {
  return Math.max(75, 280 * 0.92 ** hit);
}

/**
 * The score to show while a hand is being counted. Never more than it ends at: a Skull or No Repeats
 * can still take away what the numbers so far would be worth.
 */
export const reachedScore = (
  hand: { scoreBefore: number; scoreAfter: number },
  pips: number,
  mult: number,
): number => Math.min(hand.scoreAfter, hand.scoreBefore + Math.floor(pips * mult));

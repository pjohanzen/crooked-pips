/** Delay in ms before the next scoring step. Accelerates with each pips/mult hit, flooring at 75ms. */
export function cascadeDelay(hit: number): number {
  return Math.max(75, 280 * 0.92 ** hit);
}

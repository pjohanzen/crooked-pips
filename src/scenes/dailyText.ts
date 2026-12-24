import { currentStreak, dailyRecord } from '../engine/dailyRun';
import { formatCompact } from '../render/numberFormat';
import { C, type PaletteColor } from '../render/palette';
import type { DailyRunState } from '../types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-04` as `Dec 4`. */
export function shortDate(key: string): string {
  const [, month, day] = key.split('-').map(Number);
  return `${MONTHS[month! - 1]} ${day}`;
}

/** `2026-12-04` as `Dec 4, 2026`. */
export const longDate = (key: string): string => `${shortDate(key)}, ${key.slice(0, 4)}`;

/** The lines under the DAILY button of the main menu. */
export function dailyStatus(daily: DailyRunState, today: string): { text: string; color: PaletteColor }[] {
  const record = dailyRecord(daily, today);
  const streak = currentStreak(daily, today);
  const lines: { text: string; color: PaletteColor }[] = [
    !record
      ? { text: 'Not played yet', color: C.slate100 }
      : record.cleared
        ? { text: 'Cleared', color: C.mintHi }
        : { text: `Best ${formatCompact(record.bestScore)}`, color: C.goldHi },
  ];
  if (streak > 1) lines.push({ text: `Streak ${formatCompact(streak)}`, color: C.slate100 });
  return lines;
}

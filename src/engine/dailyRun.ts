import type { DailyRecord, DailyRunState, DeckId, RunState, StakeId } from '../types';
import { DECK_ORDER, STAKE_ORDER } from './catalog';
import { Rng, hashSeed, makeSeed } from './rng';

export const MAX_DAILY_RECORDS = 30;

const DAILY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

const formatUtcDate = (date: Date): string =>
  `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;

const parseUtcDate = (key: string): Date => {
  const [, y, m, d] = DAILY_KEY_RE.exec(key)!;
  const date = new Date(0);
  // setUTCFullYear avoids the 1900 offset Date.UTC applies to years 00..99.
  date.setUTCFullYear(Number(y), Number(m) - 1, Number(d));
  return date;
};

/** Local calendar day as `YYYY-MM-DD`. */
export function dailyKey(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

/** True only for real calendar days formatted as `YYYY-MM-DD`. */
export function isDailyKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DAILY_KEY_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Calendar day immediately before `key`, computed in UTC to avoid DST shifts. */
export function previousDay(key: string): string {
  if (!isDailyKey(key)) throw new RangeError(`Invalid daily key: ${key}`);
  const date = parseUtcDate(key);
  date.setUTCDate(date.getUTCDate() - 1);
  return formatUtcDate(date);
}

/** Deterministic daily run setup for a calendar day, regardless of unlocks. */
export function dailySetup(key: string): { seed: string; deck: DeckId; stake: StakeId } {
  const rng = new Rng(hashSeed(`daily:${key}`));
  return {
    seed: makeSeed(() => rng.next()),
    deck: rng.pick(DECK_ORDER),
    stake: rng.pick(STAKE_ORDER),
  };
}

export const defaultDaily = (): DailyRunState => ({
  records: [],
  dailyStreak: 0,
  lastPlayed: null,
});

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

function parseRecord(raw: unknown): DailyRecord | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  if (!isDailyKey(data.date)) return null;
  if (!isCount(data.bestScore) || !isCount(data.roundReached) || !isCount(data.attempts)) {
    return null;
  }
  if (typeof data.cleared !== 'boolean') return null;
  return {
    date: data.date,
    bestScore: data.bestScore,
    cleared: data.cleared,
    roundReached: data.roundReached,
    attempts: data.attempts,
  };
}

const byNewest = (a: DailyRecord, b: DailyRecord): number =>
  a.date < b.date ? 1 : a.date > b.date ? -1 : 0;

/** Reads stored daily state, dropping malformed records and invalid dates. */
export function parseDaily(raw: unknown): DailyRunState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return defaultDaily();
  const data = raw as Record<string, unknown>;

  const seen = new Set<string>();
  const records: DailyRecord[] = [];
  if (Array.isArray(data.records)) {
    for (const item of data.records) {
      const record = parseRecord(item);
      if (record && !seen.has(record.date)) {
        seen.add(record.date);
        records.push(record);
      }
    }
  }
  records.sort(byNewest);

  const streak = isCount(data.dailyStreak) && Number.isInteger(data.dailyStreak) ? data.dailyStreak : 0;
  // One without the other is damage. Starting over beats a day that no longer counts.
  const lastPlayed = streak > 0 && isDailyKey(data.lastPlayed) ? data.lastPlayed : null;
  const dailyStreak = lastPlayed === null ? 0 : streak;

  return {
    records: records.slice(0, MAX_DAILY_RECORDS),
    dailyStreak,
    lastPlayed,
  };
}

/** Updates daily records and streak for a finished daily run. Pure. */
export function recordDaily(daily: DailyRunState, run: RunState): DailyRunState {
  if ((run.phase !== 'victory' && run.phase !== 'bust') || !isDailyKey(run.daily)) {
    return daily;
  }
  const key = run.daily;
  // A bust after winning in Endless extends the same attempt rather than starting a new one.
  const newAttempt = run.phase === 'victory' || !run.won;
  const existing = dailyRecord(daily, key);

  const updated: DailyRecord = existing
    ? {
        date: key,
        bestScore: Math.max(existing.bestScore, run.stats.totalScore),
        cleared: existing.cleared || run.won,
        roundReached: Math.max(existing.roundReached, run.round),
        attempts: existing.attempts + (newAttempt ? 1 : 0),
      }
    : {
        date: key,
        bestScore: run.stats.totalScore,
        cleared: run.won,
        roundReached: run.round,
        attempts: 1,
      };

  const records = [...daily.records.filter((r) => r.date !== key), updated]
    .sort(byNewest)
    .slice(0, MAX_DAILY_RECORDS);

  let { dailyStreak, lastPlayed } = daily;
  if (newAttempt) {
    if (lastPlayed === null) {
      dailyStreak = 1;
      lastPlayed = key;
    } else if (key > lastPlayed) {
      dailyStreak = previousDay(key) === lastPlayed ? dailyStreak + 1 : 1;
      lastPlayed = key;
    }
  }

  return { records, dailyStreak, lastPlayed };
}

/** Active streak if the player last finished a daily today or yesterday, else 0. */
export function currentStreak(daily: DailyRunState, today: string): number {
  if (!daily.lastPlayed || !isDailyKey(today)) return 0;
  return daily.lastPlayed === today || daily.lastPlayed === previousDay(today)
    ? daily.dailyStreak
    : 0;
}

export function dailyRecord(daily: DailyRunState, key: string): DailyRecord | null {
  return daily.records.find((r) => r.date === key) ?? null;
}

import { describe, expect, it } from 'vitest';
import {
  DECK_ORDER,
  STAKE_ORDER,
  STAKES,
  goalFor,
  handsPerRound,
  roundDef,
} from '../../src/engine/catalog';
import {
  MAX_DAILY_RECORDS,
  currentStreak,
  dailyKey,
  dailyRecord,
  dailySetup,
  defaultDaily,
  isDailyKey,
  parseDaily,
  previousDay,
  recordDaily,
} from '../../src/engine/dailyRun';
import { createDie } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import { defaultMeta, newFeats, unlockedDecks } from '../../src/engine/metaProfile';
import { normaliseSeed } from '../../src/engine/rng';
import { applyAction, createRun } from '../../src/engine/runMachine';
import { summarizeRun } from '../../src/engine/summary';
import { type KeyValueStore, SaveStore, defaultProfile, recordResult } from '../../src/save/storage';
import type { DailyRunState, DeckId, FeatId, RunState, StakeId } from '../../src/types';
import { dice, relics, run } from '../helpers';

const memory = (data: Record<string, string> = {}): KeyValueStore => ({
  getItem: (key) => data[key] ?? null,
  setItem: (key, value) => void (data[key] = value),
  removeItem: (key) => void delete data[key],
});

const nextDay = (key: string): string => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + 1);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
};

const finishedDaily = (
  daily: string | null,
  patch: Partial<RunState> & { totalScore?: number } = {},
): RunState => {
  const { totalScore = 100, ...rest } = patch;
  const base = createRun({ seed: 'DAILY', deck: 'street_hustler', stake: 'ivory', daily });
  return {
    ...base,
    phase: 'bust',
    won: false,
    round: 3,
    ...rest,
    stats: {
      ...base.stats,
      totalScore,
      ...(rest.stats ?? {}),
    },
  };
};

describe('new decks', () => {
  it('sets starting dice, gold, relics, cheats and hands for the three new decks', () => {
    const forger = createRun({ seed: 'FORGER', deck: 'the_forger', stake: 'ivory' });
    expect(forger.dice.map((d) => d.material)).toEqual(['ivory', 'ivory', 'ivory', 'ivory', 'ivory']);
    expect(forger.gold).toBe(0);
    expect(forger.relics).toEqual([]);
    expect(forger.cheats).toEqual([]);
    expect(forger.handsLeft).toBe(4);

    const shooter = createRun({ seed: 'SHOOTER', deck: 'six_shooter', stake: 'ivory' });
    expect(shooter.dice).toHaveLength(6);
    expect(shooter.dice.every((d) => d.material === 'ivory')).toBe(true);
    expect(shooter.gold).toBe(6);
    expect(shooter.relics).toEqual([]);
    expect(shooter.cheats).toEqual([]);
    expect(shooter.handsLeft).toBe(3);

    const roller = createRun({ seed: 'ROLLER', deck: 'high_roller', stake: 'ivory' });
    expect(roller.dice.map((d) => d.material)).toEqual(['ivory', 'ivory', 'ivory', 'ivory', 'ivory']);
    expect(roller.gold).toBe(20);
    expect(roller.relics.map((r) => r.id)).toEqual(['tax_haven']);
    expect(roller.cheats).toEqual([]);
    expect(roller.handsLeft).toBe(4);
  });

  it('scales High Roller goals by x1.2 on every stake', () => {
    for (const stake of STAKE_ORDER) {
      for (let round = 1; round <= 8; round++) {
        const expected = Math.round(roundDef(round).goal * STAKES[stake].goalMult * 1.2);
        expect(goalFor(round, stake, 'high_roller'), `${stake} R${round}`).toBe(expected);
        const state = createRun({ seed: 'HRGOAL', deck: 'high_roller', stake });
        if (round === 1) expect(state.goal).toBe(expected);
      }
    }
  });

  it('lets Six-Shooter buy back a shattered sixth die', () => {
    let state = createRun({ seed: 'SHATTER6', deck: 'six_shooter', stake: 'ivory' });
    expect(state.dice).toHaveLength(6);
    // Simulate having lost one die and entering the shop with enough gold.
    state = {
      ...state,
      phase: 'shop',
      gold: 20,
      dice: state.dice.slice(0, 5),
      shop: {
        relics: [],
        cheats: [],
        die: { id: 'steel', price: 5, sold: false, edition: null },
        playbooks: [],
        rerollCost: 3,
        couponArmed: false,
      },
    };
    const bought = applyAction(state, { type: 'BUY_DIE', dieId: null });
    expect(bought.events[0]).toMatchObject({ type: 'bought', kind: 'die', id: 'steel' });
    expect(bought.state.dice).toHaveLength(6);
    expect(bought.state.dice[5]?.material).toBe('steel');

    // A full 6-die bag cannot buy another empty slot.
    const full = {
      ...bought.state,
      shop: {
        ...bought.state.shop!,
        die: { id: 'gold' as const, price: 5, sold: false, edition: null },
      },
    };
    const denied = applyAction(full, { type: 'BUY_DIE', dieId: null });
    expect(denied.events[0]).toMatchObject({ type: 'denied', reason: 'Bag is full' });
  });

  it('pays a sweep on the first hand with Six-Shooter (3 hands) and triggers first_hand feat', () => {
    const start = createRun({ seed: 'SWEEP6', deck: 'six_shooter', stake: 'ivory' });
    expect(handsPerRound('six_shooter')).toBe(3);
    const playing = applyAction(start, { type: 'PLAY_ROUND' }).state;
    const ready: RunState = {
      ...playing,
      dice: dice('ivory:6', 'ivory:6', 'ivory:6', 'ivory:6', 'ivory:6', 'ivory:6'),
      rolled: true,
      goal: 100,
    };
    const cleared = applyAction(ready, { type: 'KEEP' });
    expect(cleared.state.handsLeft).toBe(2);
    expect(cleared.state.phase).toBe('round_clear');
    expect(cleared.state.payout?.sweep).toBe(3);
    expect(newFeats(defaultMeta(), cleared.state, cleared.events)).toContain('first_hand');

    const r8Cleared = applyAction({ ...ready, round: 8 }, { type: 'KEEP' });
    expect(r8Cleared.state.phase).toBe('victory');
    expect(r8Cleared.state.handsLeft).toBe(2);
    expect(r8Cleared.state.payout?.sweep).toBe(3);
    expect(newFeats(defaultMeta(), r8Cleared.state, r8Cleared.events)).toContain('first_hand');
  });
});

describe('unlockedDecks', () => {
  const baseDecks: DeckId[] = ['street_hustler', 'heavy_metal', 'glass_cannon', 'house_cursed'];

  it('always unlocks the four base decks and nothing else with no feats', () => {
    expect(unlockedDecks(defaultMeta())).toEqual(baseDecks);
  });

  it('unlocks each new deck only by its own feat(s), played through newFeats', () => {
    // The Forger: four_faces
    const sculpted = createDie(1, 'ivory');
    applyForge(sculpted, { kind: 'carve', dieId: 1, slot: 0, value: 6 });
    applyForge(sculpted, { kind: 'carve', dieId: 1, slot: 1, value: 6 });
    applyForge(sculpted, { kind: 'carve', dieId: 1, slot: 2, value: 6 });
    const forgedFeats = newFeats(defaultMeta(), run({ dice: [sculpted] }), []);
    expect(forgedFeats).toContain('four_faces');
    expect(unlockedDecks({ feats: forgedFeats, unlockAll: false })).toEqual([
      ...baseDecks,
      'the_forger',
    ]);

    // High Roller: high_roller
    const rollerFeats = newFeats(defaultMeta(), run({ gold: 40 }), []);
    expect(rollerFeats).toContain('high_roller');
    expect(unlockedDecks({ feats: rollerFeats, unlockAll: false })).toEqual([
      ...baseDecks,
      'high_roller',
    ]);

    // Six-Shooter: win_mint, win_gold or win_cursed (not ivory win)
    const ivoryWin = newFeats(defaultMeta(), run({ won: true, stake: 'ivory' }), []);
    expect(unlockedDecks({ feats: ivoryWin, unlockAll: false })).toEqual(baseDecks);

    for (const stake of ['mint', 'gold', 'cursed'] as const) {
      const feats = newFeats(defaultMeta(), run({ won: true, stake }), []);
      expect(feats).toEqual([`win_${stake}`]);
      expect(unlockedDecks({ feats, unlockAll: false })).toEqual([...baseDecks, 'six_shooter']);
    }

    // Unrelated feats unlock no new deck.
    const unrelated: FeatId[] = [
      'big_hand',
      'glass_breaker',
      'audit_survivor',
      'hand_master',
      'first_hand',
      'endless_ten',
      'card_sharp',
      'full_house_relics',
      'straight_run',
    ];
    expect(unlockedDecks({ feats: unrelated, unlockAll: false })).toEqual(baseDecks);
  });

  it('unlocks all 7 decks when unlockAll is true', () => {
    expect(unlockedDecks({ feats: [], unlockAll: true })).toEqual([...DECK_ORDER]);
  });
});

describe('dailyRun helpers', () => {
  it('dailyKey formats local calendar day with padding', () => {
    expect(dailyKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(dailyKey(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
    const early = new Date(0);
    early.setFullYear(42, 2, 7);
    expect(dailyKey(early)).toBe('0042-03-07');
  });

  it('isDailyKey accepts only real YYYY-MM-DD calendar days', () => {
    expect(isDailyKey('2026-01-01')).toBe(true);
    expect(isDailyKey('2024-02-29')).toBe(true);
    expect(isDailyKey('2000-02-29')).toBe(true);
    expect(isDailyKey('2026-02-28')).toBe(true);
    expect(isDailyKey('2026-02-29')).toBe(false);
    expect(isDailyKey('2026-02-30')).toBe(false);
    expect(isDailyKey('1900-02-29')).toBe(false);
    expect(isDailyKey('2026-04-31')).toBe(false);
    expect(isDailyKey('2026-13-01')).toBe(false);
    expect(isDailyKey('2026-00-10')).toBe(false);
    expect(isDailyKey('2026-1-1')).toBe(false);
    expect(isDailyKey('2026-01-01T00:00:00Z')).toBe(false);
    expect(isDailyKey(null)).toBe(false);
    expect(isDailyKey(20260101)).toBe(false);
    expect(isDailyKey({})).toBe(false);
  });

  it('previousDay handles month ends, year boundaries, leap years, and DST transitions', () => {
    expect(previousDay('2026-05-15')).toBe('2026-05-14');
    expect(previousDay('2026-05-01')).toBe('2026-04-30');
    expect(previousDay('2026-01-01')).toBe('2025-12-31');
    expect(previousDay('2024-03-01')).toBe('2024-02-29');
    expect(previousDay('2024-02-29')).toBe('2024-02-28');
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    // Common US/EU DST transition dates
    expect(previousDay('2026-03-09')).toBe('2026-03-08');
    expect(previousDay('2026-11-02')).toBe('2026-11-01');
    expect(previousDay('2026-03-30')).toBe('2026-03-29');
    expect(previousDay('2026-10-26')).toBe('2026-10-25');
    expect(() => previousDay('2026-02-30')).toThrow(RangeError);
  });

  it('dailySetup is deterministic, changes seed every day across 400 days, covers all decks and stakes, and makes identical playable runs', () => {
    const first = dailySetup('2026-06-15');
    expect(dailySetup('2026-06-15')).toEqual(first);

    const decks = new Set<DeckId>();
    const stakes = new Set<StakeId>();
    let day = '2026-01-01';
    let prevSeed = '';
    for (let i = 0; i < 400; i++) {
      const setup = dailySetup(day);
      expect(setup.seed).not.toBe(prevSeed);
      expect(normaliseSeed(setup.seed)).toBe(setup.seed);
      decks.add(setup.deck);
      stakes.add(setup.stake);
      prevSeed = setup.seed;
      day = nextDay(day);
    }
    expect(decks.size).toBe(DECK_ORDER.length);
    expect(stakes.size).toBe(STAKE_ORDER.length);

    // Two createRun calls for one day are equal and playable even with a locked deck.
    const lockedDeck: DeckId = 'high_roller';
    expect(unlockedDecks(defaultMeta())).not.toContain(lockedDeck);
    const setupDay = '2026-02-01';
    const setup = dailySetup(setupDay);
    const runA = createRun({ ...setup, daily: setupDay });
    const runB = createRun({ ...setup, daily: setupDay });
    expect(runA).toEqual(runB);

    const lockedRun = createRun({ seed: 'LOCKEDOK', deck: lockedDeck, stake: 'cursed', daily: setupDay });
    expect(lockedRun.deck).toBe(lockedDeck);
    expect(lockedRun.daily).toBe(setupDay);
    const rolled = applyAction(applyAction(lockedRun, { type: 'PLAY_ROUND' }).state, { type: 'ROLL' });
    expect(rolled.events[0]?.type).toBe('rolled');
  });

  it('parseDaily drops damaged records, invalid/doubled dates, negative/non-finite numbers, caps at 30 newest first, and clears orphaned streaks', () => {
    expect(parseDaily(null)).toEqual(defaultDaily());
    expect(parseDaily('bad')).toEqual(defaultDaily());
    expect(parseDaily([])).toEqual(defaultDaily());

    const damaged = parseDaily({
      records: [
        null,
        'oops',
        { date: '2026-02-30', bestScore: 100, cleared: false, roundReached: 2, attempts: 1 },
        { date: '2026-01-05', bestScore: -1, cleared: false, roundReached: 2, attempts: 1 },
        { date: '2026-01-05', bestScore: 200, cleared: false, roundReached: 3, attempts: 1 },
        { date: '2026-01-05', bestScore: 999, cleared: true, roundReached: 8, attempts: 2 },
        { date: '2026-01-06', bestScore: Number.NaN, cleared: false, roundReached: 2, attempts: 1 },
        { date: '2026-01-07', bestScore: Number.POSITIVE_INFINITY, cleared: false, roundReached: 2, attempts: 1 },
        { date: '2026-01-08', bestScore: 10, cleared: 'yes', roundReached: 2, attempts: 1 },
        { date: '2026-01-09', bestScore: 10, cleared: false, roundReached: -2, attempts: 1 },
        { date: '2026-01-10', bestScore: 10, cleared: false, roundReached: 2, attempts: Number.NaN },
      ],
      dailyStreak: 5,
      lastPlayed: '2026-02-30',
    });
    expect(damaged.records).toEqual([
      { date: '2026-01-05', bestScore: 200, cleared: false, roundReached: 3, attempts: 1 },
    ]);
    expect(damaged.lastPlayed).toBeNull();
    expect(damaged.dailyStreak).toBe(0);

    // Non-integer or negative streak resets to 0.
    expect(parseDaily({ records: [], dailyStreak: 2.5, lastPlayed: '2026-01-05' }).dailyStreak).toBe(0);
    expect(parseDaily({ records: [], dailyStreak: -3, lastPlayed: '2026-01-05' }).dailyStreak).toBe(0);

    // Sorts newest first and caps at MAX_DAILY_RECORDS (30).
    let day = '2026-01-01';
    const many = [];
    for (let i = 0; i < 35; i++) {
      many.push({ date: day, bestScore: i * 10, cleared: false, roundReached: 1, attempts: 1 });
      day = nextDay(day);
    }
    const parsed = parseDaily({ records: many, dailyStreak: 4, lastPlayed: '2026-02-04' });
    expect(parsed.records).toHaveLength(MAX_DAILY_RECORDS);
    expect(parsed.records[0]?.date).toBe('2026-02-04');
    expect(parsed.records[29]?.date).toBe('2026-01-06');
    expect(parsed.dailyStreak).toBe(4);
    expect(parsed.lastPlayed).toBe('2026-02-04');
  });
});

describe('recordDaily and streaks', () => {
  it('returns the exact same daily object for unfinished runs or non-daily runs', () => {
    const start = defaultDaily();
    const playing = createRun({ seed: 'LIVE', deck: 'street_hustler', stake: 'ivory', daily: '2026-03-01' });
    expect(recordDaily(start, playing)).toBe(start);
    expect(recordDaily(start, finishedDaily(null))).toBe(start);
    expect(recordDaily(start, finishedDaily('2026-02-30'))).toBe(start);
  });

  it('tracks bestScore (totalScore), roundReached, cleared, attempts, and endless bust as one attempt', () => {
    let daily = defaultDaily();
    const win = finishedDaily('2026-05-10', { phase: 'victory', won: true, round: 8, totalScore: 40_000 });
    daily = recordDaily(daily, win);
    expect(dailyRecord(daily, '2026-05-10')).toEqual({
      date: '2026-05-10',
      bestScore: 40_000,
      cleared: true,
      roundReached: 8,
      attempts: 1,
    });
    expect(dailyRecord(daily, '2026-05-11')).toBeNull();

    // Endless bust on the same run extends bestScore and roundReached without adding an attempt.
    const endlessBust = finishedDaily('2026-05-10', { phase: 'bust', won: true, round: 11, totalScore: 250_000 });
    daily = recordDaily(daily, endlessBust);
    expect(dailyRecord(daily, '2026-05-10')).toEqual({
      date: '2026-05-10',
      bestScore: 250_000,
      cleared: true,
      roundReached: 11,
      attempts: 1,
    });

    // A second, weaker bust attempt keeps cleared/bestScore/roundReached and bumps attempts.
    const retryBust = finishedDaily('2026-05-10', { phase: 'bust', won: false, round: 2, totalScore: 500 });
    daily = recordDaily(daily, retryBust);
    expect(dailyRecord(daily, '2026-05-10')).toEqual({
      date: '2026-05-10',
      bestScore: 250_000,
      cleared: true,
      roundReached: 11,
      attempts: 2,
    });
    expect(daily.dailyStreak).toBe(1);
    expect(daily.lastPlayed).toBe('2026-05-10');
  });

  it('tracks streaks over gaps, New Year, Feb 28/29, twice on one day, and late finishes', () => {
    let daily: DailyRunState = defaultDaily();

    // New Year crossover
    daily = recordDaily(daily, finishedDaily('2025-12-31'));
    expect(daily.dailyStreak).toBe(1);
    daily = recordDaily(daily, finishedDaily('2026-01-01'));
    expect(daily.dailyStreak).toBe(2);
    // Twice on one day
    daily = recordDaily(daily, finishedDaily('2026-01-01', { totalScore: 999 }));
    expect(daily.dailyStreak).toBe(2);
    expect(dailyRecord(daily, '2026-01-01')?.attempts).toBe(2);

    // Gap resets streak to 1
    daily = recordDaily(daily, finishedDaily('2026-01-03'));
    expect(daily.dailyStreak).toBe(1);
    expect(currentStreak(daily, '2026-01-03')).toBe(1);
    expect(currentStreak(daily, '2026-01-04')).toBe(1);
    expect(currentStreak(daily, '2026-01-05')).toBe(0);
    expect(currentStreak(daily, 'not-a-day')).toBe(0);

    // Late finish of an older day never lowers streak or lastPlayed, and does not mutate input
    const prevRef = daily;
    const beforeLate = structuredClone(daily);
    daily = recordDaily(daily, finishedDaily('2026-01-02', { totalScore: 555 }));
    expect(daily.dailyStreak).toBe(beforeLate.dailyStreak);
    expect(daily.lastPlayed).toBe('2026-01-03');
    expect(dailyRecord(daily, '2026-01-02')?.bestScore).toBe(555);
    expect(prevRef).toEqual(beforeLate);

    // Leap year Feb 28 -> Feb 29 -> Mar 1
    let leap = defaultDaily();
    leap = recordDaily(leap, finishedDaily('2024-02-28'));
    leap = recordDaily(leap, finishedDaily('2024-02-29'));
    leap = recordDaily(leap, finishedDaily('2024-03-01'));
    expect(leap.dailyStreak).toBe(3);

    // Non-leap year Feb 28 -> Mar 1
    let nonLeap = defaultDaily();
    nonLeap = recordDaily(nonLeap, finishedDaily('2026-02-28'));
    nonLeap = recordDaily(nonLeap, finishedDaily('2026-03-01'));
    expect(nonLeap.dailyStreak).toBe(2);

    // Run started before midnight and finished after still counts for run.daily
    expect(nonLeap.records[0]?.date).toBe('2026-03-01');
    const startedYesterday = recordDaily(nonLeap, finishedDaily('2026-02-27', { totalScore: 777 }));
    expect(dailyRecord(startedYesterday, '2026-02-27')?.bestScore).toBe(777);
    expect(startedYesterday.lastPlayed).toBe('2026-03-01');
    expect(startedYesterday.dailyStreak).toBe(2);
  });
});

describe('summarizeRun', () => {
  it('returns null bestHand and mostPlayed when nothing was scored', () => {
    const state = run({ relics: relics('padlock:brass', 'crown') });
    expect(summarizeRun(state)).toEqual({
      bestHand: null,
      mostPlayed: null,
      forges: 0,
      auditsSurvived: 0,
      seed: 'TESTSEED',
      relics: [
        { id: 'padlock', edition: 'brass' },
        { id: 'crown', edition: null },
      ],
    });
  });

  it('picks the stronger hand on a mostPlayed tie and preserves relic order', () => {
    const base = run({
      seed: 'SUMM1234',
      relics: relics('scales:gilded', 'magnet', 'crown:paradox'),
    });
    const state: RunState = {
      ...base,
      stats: {
        ...base.stats,
        bestRank: 'full_house',
        bestScore: 4_321,
        forges: 3,
        auditsSurvived: 2,
        handCounts: {
          ...base.stats.handCounts,
          pair: 4,
          two_pair: 2,
          three_kind: 4,
        },
      },
    };
    expect(summarizeRun(state)).toEqual({
      bestHand: { rank: 'full_house', score: 4_321 },
      mostPlayed: { rank: 'three_kind', count: 4 },
      forges: 3,
      auditsSurvived: 2,
      seed: 'SUMM1234',
      relics: [
        { id: 'scales', edition: 'gilded' },
        { id: 'magnet', edition: null },
        { id: 'crown', edition: 'paradox' },
      ],
    });
  });
});

describe('profile storage with onboardingDone and daily', () => {
  it('defaults onboardingDone to false on new profiles and infers it from runs > 0 on legacy profiles', () => {
    expect(defaultProfile().onboardingDone).toBe(false);
    expect(defaultProfile().daily).toEqual(defaultDaily());

    const legacyPlayed = new SaveStore(
      memory({ 'crooked-pips.profile': JSON.stringify({ runs: 3, wins: 1 }) }),
    ).loadProfile();
    expect(legacyPlayed.onboardingDone).toBe(true);
    expect(legacyPlayed.daily).toEqual(defaultDaily());

    const legacyFresh = new SaveStore(
      memory({ 'crooked-pips.profile': JSON.stringify({ runs: 0 }) }),
    ).loadProfile();
    expect(legacyFresh.onboardingDone).toBe(false);

    const explicitFalse = new SaveStore(
      memory({ 'crooked-pips.profile': JSON.stringify({ runs: 5, onboardingDone: false }) }),
    ).loadProfile();
    expect(explicitFalse.onboardingDone).toBe(false);
  });

  it('round-trips daily and onboardingDone via recordResult and tolerates damaged daily data', () => {
    const store = new SaveStore(memory());
    const profile = defaultProfile();
    profile.onboardingDone = true;

    const won = finishedDaily('2026-07-04', { phase: 'victory', won: true, round: 8, totalScore: 50_000 });
    recordResult(profile, won);
    const endlessBust = finishedDaily('2026-07-04', { phase: 'bust', won: true, round: 10, totalScore: 150_000 });
    recordResult(profile, endlessBust);
    store.saveProfile(profile);

    const loaded = store.loadProfile();
    expect(loaded).toEqual(profile);
    expect(loaded.runs).toBe(1);
    expect(loaded.wins).toBe(1);
    expect(dailyRecord(loaded.daily, '2026-07-04')).toEqual({
      date: '2026-07-04',
      bestScore: 150_000,
      cleared: true,
      roundReached: 10,
      attempts: 1,
    });
    expect(loaded.daily.dailyStreak).toBe(1);
    expect(loaded.daily.lastPlayed).toBe('2026-07-04');

    const damaged = new SaveStore(
      memory({
        'crooked-pips.profile': JSON.stringify({
          runs: 2,
          daily: {
            records: [
              { date: 'bad-date', bestScore: 1, cleared: false, roundReached: 1, attempts: 1 },
              { date: '2026-07-04', bestScore: -99, cleared: false, roundReached: 1, attempts: 1 },
              { date: '2026-07-03', bestScore: 500, cleared: false, roundReached: 2, attempts: 1 },
            ],
            dailyStreak: 9,
            lastPlayed: '2026-02-31',
          },
        }),
      }),
    ).loadProfile();
    expect(damaged.daily).toEqual({
      records: [{ date: '2026-07-03', bestScore: 500, cleared: false, roundReached: 2, attempts: 1 }],
      dailyStreak: 0,
      lastPlayed: null,
    });
    expect(damaged.onboardingDone).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { SaveStore, defaultProfile, parseProfile } from '../../src/save/storage';

const load = (text: string) =>
  new SaveStore({
    getItem: (key) => (key === 'crooked-pips.profile' ? text : null),
    setItem: () => {},
    removeItem: () => {},
  }).loadProfile();

describe('parseProfile', () => {
  it('is the pure parser behind loadProfile and leaves its input alone', () => {
    const raws = [
      '{}',
      JSON.stringify({
        runs: -1,
        bestRank: 'nope',
        onboardingDone: 'yes',
        dice: ['gold', 'bogus', 'ivory'],
        relics: ['padlock', 'unknown'],
        cleared: { street_hustler: ['mint', 'bogus'] },
        meta: { feats: ['first_hand', 'unknown'], unlockAll: 1 },
        daily: { dailyStreak: -2 },
      }),
      JSON.stringify({ runs: 3, relics: ['padlock'] }),
    ];
    for (const text of raws) {
      const raw = JSON.parse(text) as Record<string, unknown>;
      const before = structuredClone(raw);
      expect(parseProfile(raw)).toEqual(load(text));
      expect(raw).toEqual(before);
    }
    expect(parseProfile({})).toEqual(defaultProfile());
  });

  it('matches loadProfile when the stored profile is damaged', () => {
    for (const text of ['', '{broken', 'null', '[]', '7']) {
      expect(load(text)).toEqual(defaultProfile());
    }
  });
});

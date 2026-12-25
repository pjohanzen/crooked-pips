import { describe, expect, it } from 'vitest';
import { DECK_ORDER, HAND_ORDER, STAKE_ORDER } from '../../src/engine/catalog';
import { FEAT_ORDER } from '../../src/engine/metaProfile';
import {
  MAX_SAVE_CODE_LENGTH,
  SAVE_BACKUP_PREFIX,
  SAVE_BACKUP_VERSION,
  decodeSave,
  encodeSave,
} from '../../src/platform/saveCodec';
import { defaultProfile, type Profile } from '../../src/save/storage';
import type { DeckId, FeatId, HandRank, StakeId } from '../../src/types';

const richProfile = (): Profile => ({
  dice: ['ivory', 'steel', 'gold', 'glass', 'mint', 'cursed'],
  relics: ['magnet', 'hourglass', 'crown', 'blood_ledger', 'chaos_die_charm'],
  cheats: ['mercury_vial', 'wax_seal', 'rigged_coupon'],
  runs: 42,
  wins: 7,
  bestRound: 9,
  bestScore: 123_456,
  bestRank: 'house_break',
  cleared: {
    street_hustler: ['ivory', 'mint', 'gold'],
    heavy_metal: ['ivory'],
    glass_cannon: ['ivory', 'mint'],
    house_cursed: [],
    the_forger: ['gold', 'cursed'],
    six_shooter: ['mint'],
    high_roller: ['ivory', 'mint', 'gold', 'cursed'],
  },
  meta: {
    feats: ['big_hand', 'first_hand', 'win_mint', 'high_roller', 'straight_run'],
    unlockAll: true,
  },
  onboardingDone: true,
  daily: {
    records: [
      { date: '2026-12-25', bestScore: 42_000, cleared: true, roundReached: 8, attempts: 2 },
      { date: '2026-12-24', bestScore: 18_000, cleared: false, roundReached: 6, attempts: 1 },
    ],
    dailyStreak: 4,
    lastPlayed: '2026-12-25',
  },
});

/** Builds a code from arbitrary JSON text, like a hand-edited or damaged backup. */
const fromJson = (json: string): string =>
  `${SAVE_BACKUP_PREFIX}${Buffer.from(json, 'utf8').toString('base64')}`;
const fromPayload = (payload: unknown): string => fromJson(JSON.stringify(payload));
const richPayload = (): { v: number; profile: Record<string, unknown> } => {
  const profile = richProfile() as unknown as Record<string, unknown>;
  return { v: SAVE_BACKUP_VERSION, profile: { ...profile } };
};
const expectRejected = (code: string): string => {
  const result = decodeSave(code);
  expect(result.ok).toBe(false);
  return result.ok ? '' : result.error;
};

describe('save backup codec', () => {
  it('exposes the frozen prefix, version and length limit', () => {
    expect(SAVE_BACKUP_VERSION).toBe(1);
    expect(SAVE_BACKUP_PREFIX).toBe('CP1:');
    expect(MAX_SAVE_CODE_LENGTH).toBe(65_536);
  });

  it('round-trips a rich profile with unlocks, feats, daily and cleared stakes', () => {
    const profile = richProfile();
    const before = structuredClone(profile);
    const code = encodeSave(profile);
    expect(code.startsWith('CP1:')).toBe(true);
    expect(code).not.toContain('{');
    expect(profile).toEqual(before);
    expect(decodeSave(code)).toEqual({ ok: true, profile });
  });

  it('encodes the compact versioned payload as UTF-8 standard Base64', () => {
    const profile = richProfile();
    const code = encodeSave(profile);
    const inner = Buffer.from(code.slice(SAVE_BACKUP_PREFIX.length), 'base64').toString('utf8');
    expect(inner).toBe(JSON.stringify({ v: SAVE_BACKUP_VERSION, profile }));
    expect(inner).not.toContain('\n');
  });

  it('normalises a profile before encoding without touching the caller', () => {
    const raw = {
      ...defaultProfile(),
      dice: ['bogus', 'gold', 'ivory', 'gold', 'steel'],
      relics: ['not_a_relic', 'crown', 'magnet', 'magnet'],
      cheats: ['made_up', 'rigged_coupon'],
      runs: -5,
      wins: Number.NaN,
      bestRound: 3.5,
      bestScore: Number.POSITIVE_INFINITY,
      bestRank: 'royal_flush',
      cleared: { street_hustler: ['cursed', 'bogus', 'ivory'], unknown_deck: ['gold'] },
      meta: { feats: ['nope', 'first_hand', 'first_hand'], unlockAll: false },
      onboardingDone: 'yes',
      daily: { records: [{ date: 'bad', bestScore: 1 }], dailyStreak: -2, lastPlayed: 'bad' },
    } as unknown as Profile;
    const before = structuredClone(raw);
    const result = decodeSave(encodeSave(raw));
    expect(raw).toEqual(before);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile).toEqual({
      dice: ['ivory', 'steel', 'gold'],
      relics: ['magnet', 'crown'],
      cheats: ['rigged_coupon'],
      runs: 0,
      wins: 0,
      bestRound: 3.5,
      bestScore: 0,
      bestRank: null,
      cleared: Object.fromEntries(DECK_ORDER.map((deck) => [deck, deck === 'street_hustler' ? ['ivory', 'cursed'] : []])) as unknown as Record<DeckId, StakeId[]>,
      meta: { feats: ['first_hand'], unlockAll: false },
      onboardingDone: true,
      daily: { records: [], dailyStreak: 0, lastPlayed: null },
    });
  });

  it('trims surrounding whitespace from a code and never alters the input string', () => {
    const code = encodeSave(richProfile());
    const padded = `  \n\t${code}\r\n  `;
    const snapshot = padded;
    expect(decodeSave(padded)).toEqual({ ok: true, profile: richProfile() });
    expect(padded).toBe(snapshot);
  });

  it('removes ASCII whitespace inside a code after CP1:', () => {
    const code = encodeSave(richProfile());
    const body = code.slice(SAVE_BACKUP_PREFIX.length);
    const wrap = (text: string, separator: string): string => text.match(/.{1,20}/g)!.join(separator);
    for (const separator of ['\n', ' ', '\r\n', '\t', ' \r\n\t ']) {
      const wrapped = `${SAVE_BACKUP_PREFIX}${wrap(body, separator)}`;
      expect(decodeSave(wrapped)).toEqual({ ok: true, profile: richProfile() });
    }
    // A code split in the middle of every 4-character Base64 block still decodes.
    const split = `${SAVE_BACKUP_PREFIX}${body.slice(0, 2)} ${body.slice(2, 5)}\n${body.slice(5)}`;
    expect(decodeSave(split)).toEqual({ ok: true, profile: richProfile() });
  });

  it('rejects empty and whitespace-only codes', () => {
    expect(expectRejected('')).toMatch(/empty/i);
    expect(expectRejected('   \n\t ')).toMatch(/empty/i);
  });

  it('rejects codes without the exact CP1: prefix', () => {
    const code = encodeSave(richProfile());
    expect(expectRejected(code.slice(4))).toMatch(/CP1/i);
    expect(expectRejected(`CP2:${code.slice(4)}`)).toMatch(/CP1/i);
    expect(expectRejected(`cp1:${code.slice(4)}`)).toMatch(/CP1/i);
    expect(expectRejected(' CP1: ')).toMatch(/Base64/i);
  });

  it('rejects malformed or non-canonical Base64', () => {
    expect(expectRejected('CP1:not base64!!!')).toMatch(/Base64/i);
    expect(expectRejected('CP1:AAAAA')).toMatch(/Base64/i);
    expect(expectRejected('CP1:A')).toMatch(/Base64/i);
    expect(expectRejected('CP1:AB==')).toMatch(/Base64/i);
    expect(expectRejected('CP1:AA=A')).toMatch(/Base64/i);
    expect(expectRejected(`CP1:${'-'.repeat(8)}`)).toMatch(/Base64/i);
    expect(expectRejected('CP1:')).toMatch(/Base64/i);
  });

  it('rejects invalid UTF-8 and invalid or truncated JSON', () => {
    const invalidUtf8 = Buffer.from([0xff, 0xfe, 0xfd]).toString('base64');
    expect(expectRejected(`CP1:${invalidUtf8}`)).toMatch(/UTF-8/i);
    expect(expectRejected(fromJson('{bad'))).toMatch(/JSON/i);
    expect(expectRejected(fromJson('   '))).toMatch(/JSON/i);
    const code = encodeSave(richProfile());
    expect(expectRejected(code.slice(0, code.length - 8))).toMatch(/Base64|JSON|UTF-8/i);
    const truncated = Buffer.from(
      JSON.stringify({ v: 1, profile: richProfile() }).slice(0, 80),
      'utf8',
    ).toString('base64');
    expect(expectRejected(`CP1:${truncated}`)).toMatch(/JSON/i);
  });

  it('rejects payloads that are not a versioned object', () => {
    for (const json of ['null', '[]', '123', '"text"', 'true']) {
      expect(expectRejected(fromJson(json))).toMatch(/object/i);
    }
    expect(expectRejected(fromPayload({ v: 2, profile: richProfile() }))).toMatch(/version/i);
    expect(expectRejected(fromPayload({ v: 0, profile: richProfile() }))).toMatch(/version/i);
    expect(expectRejected(fromPayload({ v: '1', profile: richProfile() }))).toMatch(/version/i);
    expect(expectRejected(fromPayload({ profile: richProfile() }))).toMatch(/version/i);
  });

  it('rejects a missing or non-object profile', () => {
    expect(expectRejected(fromPayload({ v: 1 }))).toMatch(/profile/i);
    for (const profile of [null, [], 123, 'profile', true]) {
      expect(expectRejected(fromPayload({ v: 1, profile }))).toMatch(/profile/i);
    }
  });

  it('rejects missing or wrong-typed required sections', () => {
    for (const section of ['meta', 'daily', 'cleared', 'dice', 'relics', 'cheats']) {
      const payload = richPayload();
      delete payload.profile[section];
      expect(expectRejected(fromPayload(payload))).not.toBe('');
    }
    for (const section of ['meta', 'daily', 'cleared']) {
      for (const bad of [null, [], 'text', 7, true]) {
        const payload = richPayload();
        payload.profile[section] = bad;
        expect(expectRejected(fromPayload(payload))).toMatch(new RegExp(section, 'i'));
      }
    }
    for (const section of ['dice', 'relics', 'cheats']) {
      for (const bad of [null, {}, 'text', 7]) {
        const payload = richPayload();
        payload.profile[section] = bad;
        expect(expectRejected(fromPayload(payload))).toMatch(new RegExp(section, 'i'));
      }
    }
  });

  it('rejects arrays containing non-strings, but sanitises unknown string IDs', () => {
    for (const section of ['dice', 'relics', 'cheats']) {
      for (const bad of [[1], [null], ['ok', 2], [['nested']]]) {
        const payload = richPayload();
        payload.profile[section] = bad;
        expect(expectRejected(fromPayload(payload))).toMatch(new RegExp(section, 'i'));
      }
    }
    const clearedBad = richPayload();
    clearedBad.profile.cleared = { street_hustler: 'gold' };
    expect(expectRejected(fromPayload(clearedBad))).toMatch(/cleared/i);
    const clearedMember = richPayload();
    clearedMember.profile.cleared = { street_hustler: ['gold', 3] };
    expect(expectRejected(fromPayload(clearedMember))).toMatch(/cleared/i);

    const payload = richPayload();
    payload.profile.dice = ['cursed', 'bogus', 'ivory', 'steel', 'ivory'];
    payload.profile.relics = ['unknown', 'crown', 'magnet', 'crown'];
    payload.profile.cheats = ['nope', 'rigged_coupon', 'mercury_vial'];
    payload.profile.cleared = {
      high_roller: ['bogus', 'cursed', 'ivory', 'cursed'],
      bogus_deck: ['gold'],
    };
    payload.profile.meta = { feats: ['bogus', 'high_roller', 'win_mint', 'high_roller'], unlockAll: 'yes' };
    payload.profile.daily = {
      records: [
        { date: '2026-02-30', bestScore: 5, cleared: true, roundReached: 1, attempts: 1 },
        { date: '2026-12-25', bestScore: 100, cleared: true, roundReached: 8, attempts: 2 },
        { date: '2026-12-25', bestScore: 7, cleared: false, roundReached: 2, attempts: 1 },
        'bad',
      ],
      dailyStreak: 3.5,
      lastPlayed: '2026-12-25',
    };
    const result = decodeSave(fromPayload(payload));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile.dice).toEqual(['ivory', 'steel', 'cursed']);
    expect(result.profile.relics).toEqual(['magnet', 'crown']);
    expect(result.profile.cheats).toEqual(['mercury_vial', 'rigged_coupon']);
    expect(Object.keys(result.profile.cleared)).toEqual([...DECK_ORDER]);
    expect(result.profile.cleared.high_roller).toEqual(['ivory', 'cursed']);
    expect(result.profile.cleared.street_hustler).toEqual([]);
    expect(STAKE_ORDER.some((stake) => result.profile.cleared.high_roller.includes(stake))).toBe(true);
    expect(result.profile.meta).toEqual({ feats: ['high_roller', 'win_mint'], unlockAll: false });
    expect(result.profile.daily).toEqual({
      records: [{ date: '2026-12-25', bestScore: 100, cleared: true, roundReached: 8, attempts: 2 }],
      dailyStreak: 0,
      lastPlayed: null,
    });
  });

  it('fills missing cleared decks but keeps known cleared stakes in catalog order', () => {
    const payload = richPayload();
    payload.profile.cleared = {
      street_hustler: ['gold', 'ivory', 'gold'],
      unknown_deck: ['cursed'],
    };
    const result = decodeSave(fromPayload(payload));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile.cleared.street_hustler).toEqual(['ivory', 'gold']);
    expect(result.profile.cleared.high_roller).toEqual([]);
    expect(Object.keys(result.profile.cleared)).toEqual([...DECK_ORDER]);
    expect('unknown_deck' in result.profile.cleared).toBe(false);
  });

  it('rejects missing, negative, NaN-like and non-number stats', () => {
    for (const key of ['runs', 'wins', 'bestRound', 'bestScore']) {
      const missing = richPayload();
      delete missing.profile[key];
      expect(expectRejected(fromPayload(missing))).toMatch(/invalid/i);
      for (const bad of [-1, -0.5, '5', null, true, {}, []]) {
        const payload = richPayload();
        payload.profile[key] = bad;
        expect(expectRejected(fromPayload(payload))).toMatch(/invalid/i);
      }
      // NaN and Infinity are not JSON numbers: they arrive as null or break JSON parsing.
      expect(expectRejected(fromPayload({ ...richPayload(), profile: { ...richPayload().profile, [key]: Number.NaN } }))).not.toBe('');
      expect(expectRejected(fromJson(JSON.stringify(richPayload()).replace('"runs":42', '"runs":NaN')))).toMatch(/JSON/i);
    }
  });

  it('accepts null or known hand ranks for bestRank and sanitises anything else to null', () => {
    for (const rank of [null, ...HAND_ORDER] as (HandRank | null)[]) {
      const payload = richPayload();
      payload.profile.bestRank = rank;
      const result = decodeSave(fromPayload(payload));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.profile.bestRank).toBe(rank);
    }
    for (const bad of ['royal_flush', 'HIGH_DIE', 1, {}, undefined]) {
      const payload = richPayload();
      if (bad === undefined) delete payload.profile.bestRank;
      else payload.profile.bestRank = bad;
      const result = decodeSave(fromPayload(payload));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.profile.bestRank).toBeNull();
    }
  });

  it('sanitises a non-boolean onboardingDone with the storage fallback', () => {
    for (const bad of ['yes', 'true', 1, 0, null, {}]) {
      const payload = richPayload();
      payload.profile.onboardingDone = bad;
      const result = decodeSave(fromPayload(payload));
      expect(result.ok).toBe(true);
      // rich Profile has runs > 0, so the fallback says the player has played.
      if (result.ok) expect(result.profile.onboardingDone).toBe(true);
    }
    for (const bad of ['yes', 1, null, {}]) {
      const payload = richPayload();
      payload.profile.runs = 0;
      payload.profile.wins = 0;
      payload.profile.relics = ['magnet'];
      payload.profile.onboardingDone = bad;
      const result = decodeSave(fromPayload(payload));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.profile.onboardingDone).toBe(false);
    }
    for (const value of [true, false]) {
      const payload = richPayload();
      payload.profile.onboardingDone = value;
      const result = decodeSave(fromPayload(payload));
      expect(result.ok && result.profile.onboardingDone).toBe(value);
    }
    const fresh = richPayload();
    delete fresh.profile.onboardingDone;
    const without = decodeSave(fromPayload(fresh));
    expect(without.ok).toBe(true);
    if (without.ok) expect(typeof without.profile.onboardingDone).toBe('boolean');
  });

  it('sanitises feats with parseMeta and keeps strict booleans', () => {
    const result = decodeSave(
      fromPayload({
        v: 1,
        profile: {
          ...richProfile(),
          meta: { feats: ['high_roller', 'straight_run', 'high_roller', 'unknown_feat', 7], unlockAll: true },
        },
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.profile.meta.feats).toEqual(['high_roller', 'straight_run']);
      expect(result.profile.meta.unlockAll).toBe(true);
    }
    const extra = decodeSave(
      fromPayload({
        v: 1,
        profile: {
          ...richProfile(),
          meta: { feats: ['straight_run', 'unknown_feat', 'straight_run'], unlockAll: 1 },
        },
      }),
    );
    expect(extra.ok && extra.profile.meta).toEqual({ feats: ['straight_run'], unlockAll: false });
    const typed: FeatId[] = extra.ok ? extra.profile.meta.feats : [];
    expect(typed.every((feat) => FEAT_ORDER.includes(feat))).toBe(true);
  });

  it('resists prototype pollution keys in the payload and profile', () => {
    const base = JSON.stringify(richPayload());
    const polluted = base
      .replace('{"v":1,"profile":{', '{"v":1,"__proto__":{"polluted":true},"profile":{"__proto__":{"polluted":true},')
      .replace('"meta":{', '"meta":{"__proto__":{"polluted":true},');
    const result = decodeSave(fromJson(polluted));
    expect(result.ok).toBe(true);
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    expect((Object.prototype as { polluted?: unknown }).polluted).toBeUndefined();
    if (!result.ok) return;
    expect(Object.getPrototypeOf(result.profile)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(result.profile.meta)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(result.profile.cleared)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(result.profile.daily)).toBe(Object.prototype);
    expect(Object.hasOwn(result.profile, '__proto__')).toBe(false);
    expect(result.profile.runs).toBe(42);
  });

  it('rejects codes over the maximum length', () => {
    const huge = `${SAVE_BACKUP_PREFIX}${'A'.repeat(MAX_SAVE_CODE_LENGTH)}`;
    expect(huge.length).toBeGreaterThan(MAX_SAVE_CODE_LENGTH);
    expect(expectRejected(huge)).toMatch(/long/i);
    expect(expectRejected(' '.repeat(MAX_SAVE_CODE_LENGTH + 1))).toMatch(/empty|long/i);
  });

  it('never throws on malformed runtime inputs', () => {
    const weird: unknown[] = [null, undefined, 1, {}, [], true, Symbol('x')];
    for (const value of weird) {
      expect(() => decodeSave(value as string)).not.toThrow();
      expect(decodeSave(value as string).ok).toBe(false);
    }
    expect(() => decodeSave(`CP1:${'%'.repeat(4000)}`)).not.toThrow();
    expect(() => encodeSave(defaultProfile())).not.toThrow();
  });
});

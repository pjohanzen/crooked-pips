import {
  CHEAT_ORDER,
  DECK_ORDER,
  HAND_ORDER,
  MATERIAL_ORDER,
  RELIC_ORDER,
  STAKE_ORDER,
} from '../engine/catalog';
import { parseDaily } from '../engine/dailyRun';
import { parseMeta } from '../engine/metaProfile';
import type { Profile } from '../save/storage';
import type { DeckId, HandRank, StakeId } from '../types';

export const SAVE_BACKUP_VERSION = 1;
export const SAVE_BACKUP_PREFIX = 'CP1:';
export const MAX_SAVE_CODE_LENGTH = 65_536;

export type DecodeSaveResult =
  | { ok: true; profile: Profile }
  | { ok: false; error: string };

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i++) table[BASE64_ALPHABET.charCodeAt(i)] = i;
  return table;
})();
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const known = <T extends string>(value: unknown, all: readonly T[]): T[] =>
  Array.isArray(value) ? all.filter((item) => value.includes(item)) : [];

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;

function encodeBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triple >> 18) & 63]!;
    out += BASE64_ALPHABET[(triple >> 12) & 63]!;
    out += i + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63]! : '=';
    out += i + 2 < bytes.length ? BASE64_ALPHABET[triple & 63]! : '=';
  }
  return out;
}

function decodeBase64(text: string): Uint8Array | null {
  if (text.length === 0 || text.length % 4 !== 0 || !BASE64_RE.test(text)) return null;
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let offset = 0;
  for (let i = 0; i < text.length; i += 4) {
    const c0 = BASE64_LOOKUP[text.charCodeAt(i)] ?? -1;
    const c1 = BASE64_LOOKUP[text.charCodeAt(i + 1)] ?? -1;
    const c2 = text[i + 2] === '=' ? 0 : (BASE64_LOOKUP[text.charCodeAt(i + 2)] ?? -1);
    const c3 = text[i + 3] === '=' ? 0 : (BASE64_LOOKUP[text.charCodeAt(i + 3)] ?? -1);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return null;
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (offset < bytes.length) bytes[offset++] = (triple >> 16) & 255;
    if (offset < bytes.length) bytes[offset++] = (triple >> 8) & 255;
    if (offset < bytes.length) bytes[offset++] = triple & 255;
  }
  // Reject non-canonical trailing bits as well as stray padding.
  return encodeBase64(bytes) === text ? bytes : null;
}

function normalizeProfile(raw: unknown): Profile {
  const data = isPlainObject(raw) ? raw : {};
  const dice = known(Array.isArray(data.dice) ? data.dice : [], MATERIAL_ORDER);
  const relics = known(Array.isArray(data.relics) ? data.relics : [], RELIC_ORDER);
  const cheats = known(Array.isArray(data.cheats) ? data.cheats : [], CHEAT_ORDER);
  const runs = count(data.runs);
  const clearedRaw = isPlainObject(data.cleared) ? data.cleared : {};
  const cleared = Object.fromEntries(DECK_ORDER.map((deck) => [deck, known(clearedRaw[deck], STAKE_ORDER)])) as unknown as Record<
    DeckId,
    StakeId[]
  >;
  return {
    dice: known(['ivory', ...dice], MATERIAL_ORDER),
    relics,
    cheats,
    runs,
    wins: count(data.wins),
    bestRound: count(data.bestRound),
    bestScore: count(data.bestScore),
    bestRank: HAND_ORDER.find((rank) => rank === data.bestRank) ?? null,
    cleared,
    meta: parseMeta(data.meta),
    onboardingDone:
      typeof data.onboardingDone === 'boolean' ? data.onboardingDone : runs > 0 || relics.length > 1,
    daily: parseDaily(data.daily),
  };
}

const fail = (error: string): DecodeSaveResult => ({ ok: false, error });

/** Serialises a profile as a compact, prefixed save-backup code. */
export function encodeSave(profile: Profile): string {
  const normalized = normalizeProfile(profile);
  const json = JSON.stringify({ v: SAVE_BACKUP_VERSION, profile: normalized });
  return `${SAVE_BACKUP_PREFIX}${encodeBase64(textEncoder.encode(json))}`;
}

/** Reads a save-backup code, rejecting anything malformed and never touching its input. */
export function decodeSave(raw: string): DecodeSaveResult {
  try {
    if (typeof raw !== 'string') return fail('Save code must be text.');
    const code = raw.trim();
    if (code.length === 0) return fail('Save code is empty.');
    if (code.length > MAX_SAVE_CODE_LENGTH) return fail('Save code is too long.');
    if (!code.startsWith(SAVE_BACKUP_PREFIX)) return fail('Code must start with CP1:.');

    const bytes = decodeBase64(code.slice(SAVE_BACKUP_PREFIX.length));
    if (!bytes) return fail('Save code is not valid Base64.');

    let json: string;
    try {
      json = textDecoder.decode(bytes);
    } catch {
      return fail('Save code is not valid UTF-8.');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(json) as unknown;
    } catch {
      return fail('Save code is not valid JSON.');
    }
    if (!isPlainObject(payload)) return fail('Save data must be an object.');
    if (payload.v !== SAVE_BACKUP_VERSION) return fail('Unsupported save version.');

    const profile = payload.profile;
    if (!isPlainObject(profile)) return fail('Save is missing its profile.');
    if (!isPlainObject(profile.meta)) return fail('Invalid meta.');
    if (!isPlainObject(profile.daily)) return fail('Invalid daily.');
    if (!isPlainObject(profile.cleared)) return fail('Invalid cleared.');
    if (!isStringArray(profile.dice)) return fail('Invalid dice list.');
    if (!isStringArray(profile.relics)) return fail('Invalid relics list.');
    if (!isStringArray(profile.cheats)) return fail('Invalid cheats list.');

    for (const deck of DECK_ORDER) {
      const stakes = profile.cleared[deck];
      if (stakes === undefined) continue;
      if (!isStringArray(stakes)) return fail('Invalid cleared.');
    }

    for (const key of ['runs', 'wins', 'bestRound', 'bestScore'] as const) {
      const value = profile[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return fail(`Invalid ${key}.`);
      }
    }

    const bestRank = profile.bestRank;
    if (bestRank !== null && !HAND_ORDER.includes(bestRank as HandRank)) {
      return fail('Invalid bestRank.');
    }
    if (profile.onboardingDone !== undefined && typeof profile.onboardingDone !== 'boolean') {
      return fail('Invalid onboardingDone.');
    }

    // The strict checks above prove these are safe to sanitize with the same rules as storage.
    return { ok: true, profile: normalizeProfile(profile) };
  } catch {
    return fail('Save code could not be read.');
  }
}

import {
  CHEAT_ORDER,
  DECK_ORDER,
  HAND_ORDER,
  MATERIAL_ORDER,
  RELIC_ORDER,
  STAKE_ORDER,
} from '../engine/catalog';
import { defaultDaily, parseDaily, recordDaily } from '../engine/dailyRun';
import { deserializeRun, serializeRun } from '../engine/runMachine';
import { defaultMeta, parseMeta } from '../engine/metaProfile';
import type {
  CheatId,
  DailyRunState,
  DeckId,
  HandRank,
  Material,
  MetaProfile,
  RelicId,
  RunState,
  StakeId,
} from '../types';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Settings {
  sfx: number;
  music: number;
  muted: boolean;
  crt: boolean;
  shake: boolean;
  integerScale: boolean;
  speed: 1 | 2 | 4;
  /** Offer to turn a phone that is held upright. False once dismissed. */
  rotateHint: boolean;
}

export interface Profile {
  dice: Material[];
  relics: RelicId[];
  cheats: CheatId[];
  runs: number;
  wins: number;
  bestRound: number;
  bestScore: number;
  bestRank: HandRank | null;
  /** Stakes beaten with each deck. */
  cleared: Record<DeckId, StakeId[]>;
  meta: MetaProfile;
  onboardingDone: boolean;
  daily: DailyRunState;
}

const RUN_KEY = 'crooked-pips.run';
const SETTINGS_KEY = 'crooked-pips.settings';
const PROFILE_KEY = 'crooked-pips.profile';

export const defaultSettings = (reducedMotion = false): Settings => ({
  sfx: 0.75,
  music: 0.5,
  muted: false,
  crt: false,
  shake: !reducedMotion,
  integerScale: true,
  speed: 1,
  rotateHint: true,
});

export const defaultProfile = (): Profile => ({
  dice: ['ivory'],
  relics: [],
  cheats: [],
  runs: 0,
  wins: 0,
  bestRound: 0,
  bestScore: 0,
  bestRank: null,
  cleared: Object.fromEntries(DECK_ORDER.map((deck) => [deck, []])) as unknown as Record<DeckId, StakeId[]>,
  meta: defaultMeta(),
  onboardingDone: false,
  daily: defaultDaily(),
});

const known = <T extends string>(value: unknown, all: readonly T[]): T[] =>
  Array.isArray(value) ? all.filter((item) => value.includes(item)) : [];
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
const unit = (value: unknown, fallback: number): number =>
  typeof value === 'number' && value >= 0 && value <= 1 ? value : fallback;
const flag = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

/** Turns a stored or imported profile object into a safe, normalised profile. Never throws or mutates input. */
export function parseProfile(raw: Record<string, unknown>): Profile {
  const base = defaultProfile();
  const cleared = (typeof raw.cleared === 'object' && raw.cleared !== null
    ? raw.cleared
    : {}) as Record<string, unknown>;
  for (const deck of DECK_ORDER) base.cleared[deck] = known(cleared[deck], STAKE_ORDER);
  const runs = count(raw.runs);
  const relics = known(raw.relics, RELIC_ORDER);
  return {
    ...base,
    dice: known(['ivory', ...known(raw.dice, MATERIAL_ORDER)], MATERIAL_ORDER),
    relics,
    cheats: known(raw.cheats, CHEAT_ORDER),
    runs,
    wins: count(raw.wins),
    bestRound: count(raw.bestRound),
    bestScore: count(raw.bestScore),
    bestRank: HAND_ORDER.find((rank) => rank === raw.bestRank) ?? null,
    meta: parseMeta(raw.meta),
    // Version 2 did not know. A deck brings one relic at most, so two mean a visit to the shop.
    onboardingDone: flag(raw.onboardingDone, runs > 0 || relics.length > 1),
    daily: parseDaily(raw.daily),
  };
}

/** Persists the run, settings and codex. Storage may be missing or full; play goes on regardless. */
export class SaveStore {
  constructor(private readonly store: KeyValueStore | null) {}

  loadRun(): RunState | null {
    return deserializeRun(this.read(RUN_KEY));
  }

  /** Finished runs are cleared rather than saved, so CONTINUE never offers one. */
  saveRun(run: RunState): void {
    if (run.phase === 'victory' || run.phase === 'bust') this.clearRun();
    else this.write(RUN_KEY, serializeRun(run));
  }

  clearRun(): void {
    try {
      this.store?.removeItem(RUN_KEY);
    } catch {
      // Storage is blocked: there is nothing saved to clear.
    }
  }

  loadSettings(reducedMotion: boolean): Settings {
    const base = defaultSettings(reducedMotion);
    const raw = this.readObject(SETTINGS_KEY);
    return {
      sfx: unit(raw.sfx, base.sfx),
      music: unit(raw.music, base.music),
      muted: flag(raw.muted, base.muted),
      crt: flag(raw.crt, base.crt),
      shake: flag(raw.shake, base.shake),
      integerScale: flag(raw.integerScale, base.integerScale),
      speed: raw.speed === 2 || raw.speed === 4 ? raw.speed : 1,
      rotateHint: flag(raw.rotateHint, base.rotateHint),
    };
  }

  saveSettings(settings: Settings): void {
    this.write(SETTINGS_KEY, JSON.stringify(settings));
  }

  loadProfile(): Profile {
    return parseProfile(this.readObject(PROFILE_KEY));
  }

  saveProfile(profile: Profile): void {
    this.write(PROFILE_KEY, JSON.stringify(profile));
  }

  private read(key: string): string | null {
    try {
      return this.store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private readObject(key: string): Record<string, unknown> {
    try {
      const value: unknown = JSON.parse(this.read(key) ?? '{}');
      return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  private write(key: string, value: string): void {
    try {
      this.store?.setItem(key, value);
    } catch {
      // Quota or privacy mode. Losing the autosave must not interrupt the hand.
    }
  }
}

const addNew = <T>(list: T[], items: readonly T[]): boolean => {
  const fresh = items.filter((item) => !list.includes(item));
  list.push(...new Set(fresh));
  return fresh.length > 0;
};

/** Marks everything the player can currently see as discovered. Returns true when it changed. */
export function discover(profile: Profile, run: RunState): boolean {
  const dice = run.dice.map((d) => d.material);
  const relics = run.relics.map((r) => r.id);
  const cheats = [...run.cheats];
  if (run.shop) {
    dice.push(run.shop.die.id);
    relics.push(...run.shop.relics.map((o) => o.id));
    cheats.push(...run.shop.cheats.map((o) => o.id));
  }
  const changes = [
    addNew(profile.dice, dice),
    addNew(profile.relics, relics),
    addNew(profile.cheats, cheats),
  ];
  return changes.includes(true);
}

export function recordResult(profile: Profile, run: RunState): void {
  const won = run.phase === 'victory';
  // A win already counted the run. Endless only extends it.
  if (won || !run.won) profile.runs++;
  if (won) profile.wins++;
  profile.bestRound = Math.max(profile.bestRound, run.round);
  if (run.stats.bestScore > profile.bestScore) {
    profile.bestScore = run.stats.bestScore;
    profile.bestRank = run.stats.bestRank;
  }
  if (won) addNew(profile.cleared[run.deck], [run.stake]);
  profile.daily = recordDaily(profile.daily, run);
}

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bossFor } from '../../src/engine/bosses';
import { roundDef } from '../../src/engine/catalog';
import { unlockedDecks, unlockedRelics } from '../../src/engine/metaProfile';
import { applyAction, deserializeRun, relicsAsleep, serializeRun } from '../../src/engine/runMachine';
import { type Profile, SaveStore } from '../../src/save/storage';
import type { BossRuleId, RunAction, RunState } from '../../src/types';

/** What a V2 player has in the browser: played and written by the code of branch `feat/crooked-pips-v2`. */
const v2 = JSON.parse(readFileSync(process.env.V2_SAVES ?? new URL('./v2Saves.json', import.meta.url), 'utf8')) as {
  settings: Record<string, unknown>;
  profile: Partial<Profile>;
  runs: Record<string, RunState>;
};
const runs = Object.entries(v2.runs);

const storeWith = (entries: Record<string, string>): SaveStore => {
  const box = new Map(Object.entries(entries));
  return new SaveStore({
    getItem: (key) => box.get(key) ?? null,
    setItem: (key, value) => void box.set(key, value),
    removeItem: (key) => void box.delete(key),
  });
};
const loadRun = (raw: unknown): RunState | null => storeWith({ 'crooked-pips.run': JSON.stringify(raw) }).loadRun();

const onwards = (run: RunState): RunAction => {
  if (run.phase === 'stage') return { type: 'PLAY_ROUND' };
  if (run.phase === 'playing') return { type: run.rolled ? 'KEEP' : 'ROLL' };
  if (run.phase === 'shop') return { type: 'NEXT_ROUND' };
  if (run.phase === 'victory') return { type: 'ENTER_ENDLESS' };
  return run.stash ? { type: 'CLAIM_STASH', choice: 'gold' } : { type: 'COLLECT' };
};

describe('a run saved by version 2', () => {
  it.each(runs)('%s: nothing is lost, and it plays on', (_, saved) => {
    let run = loadRun(saved)!;
    expect(run).not.toBeNull();
    const skippable = !roundDef(saved.round).boss;
    expect(run).toMatchObject({
      ...saved,
      schemaVersion: 3,
      // Bosses cannot be skipped, and round 6 has one now.
      stage: saved.stage && !skippable ? { tag: null } : saved.stage,
    });

    for (let i = 0; i < 60; i++) {
      // The rest of the run has to be long, not fair.
      if (run.phase === 'playing' && run.handsLeft === 1) run = { ...run, goal: 0 };
      const { state, events } = applyAction(run, onwards(run));
      expect(events[0]?.type).not.toBe('denied');
      run = state;
      if (run.phase !== 'victory') expect(deserializeRun(serializeRun(run))).toEqual(run);
    }
    expect(run.round).toBeGreaterThan(saved.round + 1);
  });

  it('keeps the boss of a round that has begun', () => {
    const boss: Record<number, BossRuleId> = { 4: 'boss_loaded_house', 8: 'boss_croupier_curse', 11: 'boss_loaded_house' };
    const begun = runs.filter(([, run]) => run.phase === 'playing' && run.round in boss);
    expect(begun.length).toBeGreaterThan(2);
    for (const [, run] of begun) expect(bossFor(loadRun(run)!)).toBe(boss[run.round]);
  });

  it('never puts the relics to sleep halfway through round 6, which had no boss', () => {
    const [, saved] = runs.find(([name]) => name.startsWith('table-second-hand-r6'))!;
    for (let i = 0; i < 200; i++) {
      const run = loadRun({ ...saved, seed: `SEED${i}` })!;
      expect(run.stats.handsPlayed).toBeGreaterThan(0);
      expect(relicsAsleep(run)).toBe(false);
    }
  });
});

describe('a profile and settings from version 2', () => {
  const store = storeWith({
    'crooked-pips.profile': JSON.stringify(v2.profile),
    'crooked-pips.settings': JSON.stringify(v2.settings),
  });

  it('keep every record, and bring the new decks they have earned', () => {
    const profile = store.loadProfile();
    // What was found comes back in the order of the catalog.
    const sorted = (value: unknown): unknown =>
      JSON.parse(JSON.stringify(value), (_, part: unknown) => (Array.isArray(part) ? part.sort() : part));
    expect(sorted(profile)).toMatchObject(sorted(v2.profile) as object);
    expect(profile.onboardingDone).toBe(true);
    expect(profile.daily).toEqual({ records: [], dailyStreak: 0, lastPlayed: null });
    expect(unlockedDecks(profile.meta)).toEqual(expect.arrayContaining(['the_forger', 'six_shooter', 'high_roller']));
    expect(unlockedRelics(profile.meta).length).toBe(16 + v2.profile.meta!.feats.length);
    expect(store.loadSettings(false)).toEqual({ ...v2.settings, rotateHint: true });
  });

  it('show no first-run hints to somebody who never finished a run but has been in the shop', () => {
    const old = { ...v2.profile, runs: 0, wins: 0 };
    const load = (raw: object): Profile => storeWith({ 'crooked-pips.profile': JSON.stringify(raw) }).loadProfile();
    expect(load(old).onboardingDone).toBe(true);
    // Heavy Metal starts with a relic, so one alone says nothing.
    expect(load({ ...old, relics: ['padlock'] }).onboardingDone).toBe(false);
    expect(load({ ...old, onboardingDone: false }).onboardingDone).toBe(false);
  });
});

describe('damaged saves', () => {
  it('half of a save is no save, and never an error', () => {
    for (const [, run] of runs.slice(0, 4)) {
      const text = JSON.stringify(run);
      for (let cut = 0; cut < text.length; cut += 97) {
        expect(storeWith({ 'crooked-pips.run': text.slice(0, cut) }).loadRun()).toBeNull();
      }
    }
    const text = JSON.stringify(v2.profile);
    for (let cut = 0; cut < text.length; cut += 7) {
      expect(storeWith({ 'crooked-pips.profile': text.slice(0, cut) }).loadProfile().runs).toBe(0);
    }
  });
});

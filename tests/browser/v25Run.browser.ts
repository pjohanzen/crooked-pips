import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { bossFor, nextBoss } from '../../src/engine/bosses';
import { BOSSES, DECKS, HAND_ORDER, TOTAL_ROUNDS } from '../../src/engine/catalog';
import { dailyKey, dailySetup, previousDay } from '../../src/engine/dailyRun';
import { FEAT_ORDER } from '../../src/engine/metaProfile';
import { applyAction } from '../../src/engine/runMachine';
import type { BossRuleId, DailyRunState, HandRank, RunAction, RunState } from '../../src/types';
import { stageWithTag } from './qaMenusStates';
import { DEVICES, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { readLines, readScreen, see } from './screenText';
import { ENTER_ENDLESS, FORGE, MENU, SHOP, STAGE, START_RUN, STASH_GOLD, TABLE, collectButton, die, face } from './spots';
import * as states from './states';
import * as v25 from './v25MenusStates';

/** Whole runs and Dailies as a customer plays them, and a reload at every point of a run. */

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined), 120_000);
afterAll(quit, 120_000);

const CONTINUE: Spot = [160, 108];
const DAILY_BUTTON: Spot = [54, 89];
const ROLL: Spot = [164, 163];
const PAUSE_GEAR: Spot = [310, 10];
const SAVE_QUIT: Spot = [160, 157];
const LONE_STASH_GOLD: Spot = [200, 125];
const SUMMARY = { retry: [83, 162], menu: [237, 162] } satisfies Record<string, Spot>;

/** Every hand is worth far more than any goal up to round 9. */
const UNBEATABLE = Object.fromEntries(HAND_ORDER.map((rank) => [rank, 99])) as Record<HandRank, number>;

const daily = (p: Player): Promise<DailyRunState> =>
  p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.profile') ?? '{}').daily);

/** The screen shows the name of this boss, on one line or wrapped over two. */
async function seeBoss(p: Player, rule: BossRuleId): Promise<void> {
  const lines = await readScreen(p);
  const name = BOSSES[rule].name.toUpperCase();
  const shown = lines.some((line) => line.includes(name)) || name.split(' ').every((word) => lines.includes(word));
  expect(shown, `${name} in ${lines.join(' | ')}`).toBe(true);
}

/** No letter hangs over the edge of the screen. */
async function fits(p: Player): Promise<void> {
  const cut = (await readLines(p)).filter(({ text, x, y }) => x < 0 || y < 0 || x + text.length * 6 - 1 > 320 || y + 7 > 180);
  expect(cut).toEqual([]);
}

/** Rolls once and keeps, then goes through the Stash and the payout card into the shop. */
async function clearRound(p: Player): Promise<void> {
  await p.tap(ROLL, 100);
  await p.until((r) => r.rolled);
  await p.wait(700);
  await p.tap(TABLE.keep, 100);
  const cleared = await p.until((r) => r.phase === 'round_clear');
  await see(p, cleared.stash ? 'HIGH-ROLLER STASH' : 'ROUND CLEAR!');
  if (cleared.stash) await p.tap(cleared.stash.relic ? STASH_GOLD : LONE_STASH_GOLD, 300);
  await see(p, 'TOTAL');
  await p.tap(collectButton((await p.run()).payout), 200);
  await p.until((r) => r.phase === 'shop');
  await see(p, "BROKER'S");
  // The wipe ends after the shop is there.
  await p.wait(300);
}

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));

  scenario('a whole run to victory and a round of Endless, each boss as announced', {}, async (p) => {
    await p.tap(MENU.play, 700);
    await p.tap(START_RUN, 900);
    const start = await p.run();
    expect([start.round, start.phase, start.gold, start.deck]).toEqual([1, 'stage', 10, 'street_hustler']);
    await p.reload({ run: { ...start, handLevels: UNBEATABLE, gold: 60 } });

    const met: string[] = [];
    let announced = nextBoss(start);
    for (let round = 1; round <= TOTAL_ROUNDS + 1; round++) {
      const stage = await p.until((r) => r.phase === 'stage' && r.round === round);
      const rule = bossFor(stage);
      await see(p, `ROUND ${round}`);
      await p.wait(300);
      if (!rule) await see(p, `NEXT BOSS: ROUND ${announced.round}`);
      await seeBoss(p, announced.rule);
      await fits(p);
      if (round < 5 || rule) await p.shot(`run_r${round}_1stage`);
      await p.tap(STAGE.play, 100);
      await p.until((r) => r.phase === 'playing');
      if (rule) {
        expect([round, rule]).toEqual([announced.round, announced.rule]);
        await see(p, BOSSES[rule].name);
        await p.wait(300);
        await p.shot(`run_r${round}_2boss`);
        // The first tap of the round only sends the banner away.
        await p.tap(TABLE.felt, 500);
        met.push(rule);
      } else await p.wait(900);
      await fits(p);

      if (round === TOTAL_ROUNDS) {
        await p.tap(ROLL, 100);
        await p.until((r) => r.rolled);
        await p.wait(700);
        await p.tap(TABLE.keep, 100);
        await see(p, 'YOU BROKE THE HOUSE');
        const summary = await see(p, 'ENTER ENDLESS');
        expect(summary).toContain(`SEED ${start.seed}`);
        expect(await p.hasRun()).toBe(false);
        expect((await p.profile()).wins).toBe(1);
        await fits(p);
        await p.shot('run_victory');
        await p.tap(ENTER_ENDLESS, 200);
        await see(p, "BROKER'S");
        await p.wait(300);
      } else await clearRound(p);

      const shop = await p.run();
      expect([shop.phase, shop.round]).toEqual(['shop', round]);
      announced = nextBoss(shop, round + 1);
      await seeBoss(p, announced.rule);
      await fits(p);
      if (round === 3 || round >= 7) await p.shot(`run_r${round}_3shop`);
      if (round <= TOTAL_ROUNDS) await p.tap(SHOP.next, 200);
    }
    expect(met).toEqual(start.bossOrder.slice(0, 3));
    expect((await p.run()).won).toBe(true);
    await see(p, 'ENDLESS');
  });

  const today = dailyKey(new Date());
  const yesterday = [v25.record(previousDay(today), { roundReached: 3 })];
  scenario('a Daily from the menu to its record and streak, and the same again', { profile: v25.profileWith([], false, yesterday, 1) }, async (p) => {
    const { deck, stake, seed } = dailySetup(today);
    await see(p, 'NOT PLAYED YET');
    await p.tap(DAILY_BUTTON, 700);
    const card = await see(p, 'PLAY DAILY');
    expect(card).toContain('NEW RUN');
    expect(card).toContain(DECKS[deck].name.toUpperCase());
    await p.shot('daily_card');
    await p.tap(START_RUN, 900);
    const dealt = await p.run();
    expect(dealt).toMatchObject({ seed, deck, stake, daily: today, phase: 'stage', round: 1 });

    // One poor hand, honestly played, then the last one.
    await p.tap(STAGE.play, 1200);
    await p.tap(ROLL, 100);
    const table = await p.until((r) => r.rolled);
    await p.reload({ run: { ...table, handsLeft: 1, goal: 1e9 } });
    await p.tap(TABLE.keep, 100);
    await see(p, 'THE HOUSE WINS');
    const summary = await see(p, 'RETRY DAILY');
    expect(summary).toContain(`SEED ${seed}`);
    expect(summary.some((line) => line.startsWith('DAILY · '))).toBe(true);
    await fits(p);
    await p.shot('daily_summary');
    const { records, dailyStreak } = await daily(p);
    expect(dailyStreak).toBe(2);
    expect(records[0]).toMatchObject({ date: today, attempts: 1, cleared: false, roundReached: 1 });
    expect(records[0]!.bestScore).toBeGreaterThan(0);

    await p.tap(SUMMARY.retry, 900);
    expect(await p.run()).toEqual(dealt);
    await p.tap(PAUSE_GEAR, 250);
    await p.tap(SAVE_QUIT, 900);
    const menu = await see(p, 'STREAK 2');
    expect(menu.some((line) => line.startsWith('BEST '))).toBe(true);
    await p.shot('daily_menu');
    // The run just saved would be lost. The screen says so.
    await p.tap(DAILY_BUTTON, 700);
    await see(p, 'ENDS YOUR SAVED RUN');
    await fits(p);
    await p.shot('daily_card_saved_run');
  });

  /** Reloads and continues. The saved run and the words on the screen must be what they were. */
  async function sameAfterReload(p: Player, name: string): Promise<void> {
    // Toasts, badges and counting numbers come to rest first. A tooltip under the mouse is not part of
    // the save either, so the pointer goes to a corner where nothing is drawn over the table.
    if (!device.touch) await p.page.mouse.move(1, 1);
    await p.wait(1500);
    const [run, screen] = [await p.run(), await readScreen(p)];
    await p.reload();
    await p.wait(1500);
    expect(await p.run(), name).toEqual(run);
    // What the broker says is a new line every time.
    const words = (lines: string[]): string[] => lines.filter((line) => !/[a-z]{3,}.*[.?]$/i.test(line));
    expect(words(await readScreen(p)), name).toEqual(words(screen));
  }
  /** Does it on the screen, and expects exactly what the engine makes of the run saved before. */
  async function likeEngine(p: Player, action: RunAction, spot: Spot): Promise<RunState> {
    const { state: expected, events } = applyAction(await p.run(), action);
    expect(events[0]?.type, action.type).not.toBe('denied');
    await p.tap(spot, 100);
    const after = await p.until((r) => JSON.stringify(r) === JSON.stringify(expected)).catch(() => p.run());
    expect(after).toEqual(expected);
    return after;
  }

  scenario('a reload at any point of a round continues exactly', { run: states.stageOne(), profile: v25.profileWith([...FEAT_ORDER]) }, async (p) => {
    await sameAfterReload(p, 'stage');
    await likeEngine(p, { type: 'PLAY_ROUND' }, STAGE.play);
    await p.wait(800);
    await sameAfterReload(p, 'table before the roll');
    const rolled = await likeEngine(p, { type: 'ROLL' }, ROLL);
    await p.wait(900);
    await likeEngine(p, { type: 'TOGGLE_LOCK', dieId: rolled.dice[1]!.id }, die(1));
    await sameAfterReload(p, 'table after the roll');
    await likeEngine(p, { type: 'ROLL' }, ROLL);
    await p.wait(900);
    // In the middle of the counting.
    const kept = await likeEngine(p, { type: 'KEEP' }, TABLE.keep);
    await sameAfterReload(p, 'after a Keep');
    expect(kept.stats.handsPlayed).toBe(1);

    await p.reload({ run: states.sweepTable() });
    const cleared = await likeEngine(p, { type: 'KEEP' }, TABLE.keep);
    await see(p, 'TOTAL');
    await sameAfterReload(p, 'payout card');
    await likeEngine(p, { type: 'COLLECT' }, collectButton(cleared.payout));
    await p.wait(500);
    await sameAfterReload(p, 'shop');
    await likeEngine(p, { type: 'NEXT_ROUND' }, SHOP.next);
  });

  scenario('a reload keeps free Forge jobs, on the stage and in the shop', { run: stageWithTag('tag_forge') }, async (p) => {
    const run = await likeEngine(p, { type: 'SKIP_ROUND' }, STAGE.skip);
    expect(run.forge).toEqual({ free: 2 });
    await see(p, '2 FREE');
    // The tag is announced for a while.
    await p.wait(3000);
    await sameAfterReload(p, 'Forge on the stage');
    await p.tap(face(0));
    await p.tap(FORGE.value6);
    await likeEngine(p, { type: 'FORGE', op: { kind: 'carve', dieId: run.dice[0]!.id, slot: 0, value: 6 } }, FORGE.pay);
    await p.wait(1000);
    await sameAfterReload(p, 'Forge with one job left');
    await see(p, '1 FREE');

    await p.reload({ run: v25.shopAfter(1, 'the_forger') });
    await sameAfterReload(p, 'free job in the shop');
    await see(p, '1 FREE');
  });

  scenario('a reload on the summary counts the run once and offers no way back into it', { run: states.losingTable() }, async (p) => {
    await p.tap(TABLE.keep, 100);
    await see(p, 'QUICK RESTART');
    const before = await p.profile();
    await p.page.reload({ waitUntil: 'networkidle' });
    await p.wait(1200);
    await see(p, 'NOT PLAYED YET');
    expect(await p.profile()).toEqual(before);
    await p.tap(CONTINUE, 700);
    expect(await p.hasRun()).toBe(false);
    // Drawn as text only while there is nothing to continue.
    await see(p, 'CONTINUE');
  });

  const v2 = JSON.parse(readFileSync(new URL('../save/v2Saves.json', import.meta.url), 'utf8')) as {
    profile: NonNullable<Saves['profile']>;
    runs: Record<string, RunState>;
  };
  const old = Object.entries(v2.runs);
  // Two halves, because every save is a page of its own.
  for (const half of [0, 1]) {
    const part = old.filter((_, i) => i % 2 === half);
    scenario(`runs saved by version 2 continue (${half + 1} of 2)`, { run: part[0]![1], profile: v2.profile }, async (p) => {
      for (const [i, [name, saved]] of part.entries()) {
        if (i > 0) await p.reload({ run: saved });
        const screen = await readScreen(p);
        await p.shot(`v2_${name}`);
        // CONTINUE only opens the run. It is saved again with the next action.
        expect((await p.run()).seed, name).toBe(saved.seed);
        const sign = { stage: saved.forge ? 'FORGE' : `ROUND ${saved.round}`, playing: 'ROLLS', round_clear: saved.stash ? 'STASH' : 'ROUND CLEAR!', shop: "BROKER'S" };
        expect(screen.some((line) => line.includes(sign[saved.phase as keyof typeof sign])), `${name}: ${screen.join(' | ')}`).toBe(true);
        // Somebody who has played before needs no first steps.
        expect(screen.some((line) => /TAP DICE TO|RELICS TRIGGER|BUY RELICS/.test(line)), name).toBe(false);
        await fits(p);
        expect(p.problems, name).toEqual([]);
      }
    });
  }
});

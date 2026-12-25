import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { applyAction } from '../../src/engine/runMachine';
import type { Settings } from '../../src/save/storage';
import type { RunState } from '../../src/types';
import { dice, relics, rolledRun } from '../helpers';
import { plugPad, press, presses, stick, unplugPad } from './pad';
import { DEVICES, type Device, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { MENU, OPTIONS, PAUSE, SHOP, STAGE, START_RUN, TABLE, collectButton, die } from './spots';
import * as states from './states';
import * as menus from './v25MenusStates';
import * as v25 from './v25TableStates';

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined), 120_000);
afterAll(quit, 120_000);

const [DESKTOP, TOUCH] = DEVICES as [Device, Device];
const TEST_SFX: Spot = [160, 126];
const MUTE: Spot = [214, 101];
const SFX_TRACK = { x: 166, y: 65, w: 58 };
const VIDEO_TAB: Spot = [156, 44];
const RESET_HINTS: Spot = [160, 122];
const SEED_FIELD: Spot = [107, 165];
/** Where the focus corners go on the PLAY button and on a die of five. */
const PLAY = [116, 80, 88, 18] as const;
const dieRect = (i: number) => [101 + 42 * i, 66, 30, 34] as const;
const GOLD_HI = [0xff, 0xe3, 0x80] as const;

const at = (device: Device, width: number, height: number, deviceScaleFactor?: number): Device => ({
  ...device,
  name: `${width}x${height}`,
  options: { ...device.options, viewport: { width, height }, ...(deviceScaleFactor ? { deviceScaleFactor } : {}) },
});

const settingsOf = (p: Player): Promise<Partial<Settings>> =>
  p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.settings') ?? '{}'));

/** Starts over with these settings in storage, exactly as written. */
async function withSettings(p: Player, saved: string): Promise<void> {
  await p.page.evaluate((s) => localStorage.setItem('crooked-pips.settings', s), saved);
  await p.page.reload({ waitUntil: 'networkidle' });
  await p.wait(1200);
}

/** Whether the gold corners of the focus are around this control. */
function focused(p: Player, x: number, y: number, w: number, h: number): Promise<boolean> {
  return p.page.evaluate(
    ([rx, ry, rw, rh, gold]) => {
      const c = document.querySelector('canvas')!;
      const scale = Math.floor(Math.min(c.width / 320, c.height / 180));
      const left = (c.width - 320 * scale) >> 1;
      const top = (c.height - 180 * scale) >> 1;
      const copy = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!;
      copy.drawImage(c, 0, 0);
      return [[rx, ry], [rx + rw - 1, ry], [rx, ry + rh - 1], [rx + rw - 1, ry + rh - 1]].every(([px, py]) => {
        const { data } = copy.getImageData(left + px! * scale + (scale >> 1), top + py! * scale + (scale >> 1), 1, 1);
        return gold.every((v, i) => data[i] === v);
      });
    },
    [x, y, w, h, GOLD_HI] as const,
  );
}

const locks = (run: RunState): number[] => run.dice.filter((d) => d.locked).map((d) => d.id);
const order = (run: RunState): number[] => run.dice.map((d) => d.id);

/** Five different dice, three relics, a Vial and money: something to do in every row of the table. */
const busyTable = (patch: Partial<RunState> = {}): RunState =>
  rolledRun(dice('ivory:2', 'ivory:3', 'ivory:4', 'ivory:5', 'ivory:1'), {
    round: 2,
    goal: 100_000,
    gold: 20,
    cheats: ['mercury_vial', 'rigged_coupon'],
    relics: relics('lucky_penny', 'crown', 'scales'),
    nextRelicUid: 4,
    heat: { value: 45, audit: null, bribed: false, sinkUsed: false, cheatsThisHand: 0 },
    ...patch,
  });

describe.concurrent('gamepad alone', () => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () =>
      playTest(DESKTOP, url, saves, async (p) => {
        await plugPad(p);
        await play(p);
      }));

  scenario('New Run: pages, decks, stakes, B, the Daily and the way back', { profile: menus.profileWith(['four_faces']) }, async (p) => {
    await press(p, 'A', 700);
    await p.shot('pad_new_run');
    // B goes back to the menu, which starts on PLAY again.
    await press(p, 'B', 700);
    expect(await focused(p, ...PLAY)).toBe(true);
    await press(p, 'A', 700);
    // Metal, Mint Stake, START RUN.
    await presses(p, 'RIGHT A');
    await presses(p, 'DOWN RIGHT UP');
    await press(p, 'A');
    await p.shot('pad_new_run_stake');
    await presses(p, 'DOWN');
    await p.shot('pad_new_run_start');
    await press(p, 'A', 900);
    const metal = await p.run();
    expect([metal.deck, metal.stake, metal.phase]).toEqual(['heavy_metal', 'mint', 'stage']);
    await p.shot('pad_stage');
    // SAVE & QUIT and on to the Daily, which sits on the second page.
    await press(p, 'START', 300);
    await presses(p, 'UP UP');
    await p.shot('pad_pause_seed');
    await presses(p, 'DOWN DOWN DOWN DOWN');
    await press(p, 'A', 900);
    await presses(p, 'UP');
    await press(p, 'A', 700);
    await presses(p, 'RIGHT RIGHT RIGHT RIGHT A');
    await p.shot('pad_new_run_page2');
    await presses(p, 'RIGHT A');
    await p.shot('pad_new_run_locked');
    await presses(p, 'RIGHT RIGHT A');
    await p.shot('pad_new_run_daily');
    await presses(p, 'DOWN');
    await press(p, 'A', 900);
    const daily = await p.run();
    expect(daily.daily).not.toBeNull();
    expect(daily.phase).toBe('stage');
    // From the stage to the table and to the first hand.
    await press(p, 'A', 900);
    await p.until((r) => r.phase === 'playing');
    await p.wait(2500);
    await press(p, 'X', 1500);
    await p.until((r) => r.rolled);
  });

  scenario('skip a round, look into the bag and the hands on the stage', { run: states.stageOne() }, async (p) => {
    await presses(p, 'DOWN');
    await press(p, 'A', 300);
    await p.shot('pad_stage_bag');
    await press(p, 'B', 300);
    expect((await p.run()).round).toBe(1);
    await presses(p, 'UP');
    await press(p, 'A', 700);
    expect((await p.run()).round).toBe(2);
  });

  scenario('table: lock, carry, roll, bag, bribe and keep', { run: busyTable() }, async (p) => {
    // The first press only shows where the pad is.
    await press(p, 'A');
    expect(locks(await p.run())).toEqual([]);
    await p.shot('pad_table_die');
    await press(p, 'A');
    expect(locks(await p.run())).toEqual([1]);
    await presses(p, 'RB RB');
    expect(order(await p.run())).toEqual([2, 3, 1, 4, 5]);
    await presses(p, 'LB');
    expect(order(await p.run())).toEqual([2, 1, 3, 4, 5]);
    // Still on the die it carries. Held down, LB does not run away with it.
    await press(p, 'LB', 200, 700);
    await press(p, 'LB');
    expect(order(await p.run())).toEqual([1, 2, 3, 4, 5]);
    await p.shot('pad_table_locked');
    await press(p, 'X', 1500, 500);
    const rolled = await p.run();
    expect(rolled.rerollsLeft).toBe(busyTable().rerollsLeft - 1);
    expect(rolled.dice[0]!.face).toBe(2);

    await presses(p, 'DOWN');
    await p.shot('pad_table_bribe');
    await press(p, 'A', 600);
    const bribed = await p.run();
    expect([bribed.heat.bribed, bribed.heat.value < 45]).toEqual([true, true]);
    await presses(p, 'DOWN');
    await press(p, 'A', 400);
    await p.shot('pad_table_bag');
    await presses(p, 'UP LEFT LEFT A');
    await p.shot('pad_table_bag_next');
    await press(p, 'B', 300);
    await presses(p, 'RIGHT RIGHT');
    await p.shot('pad_table_keep');
    // Y keeps once, however long it is held.
    await press(p, 'Y', 300, 900);
    await p.wait(3000);
    expect((await p.run()).stats.handsPlayed).toBe(1);
  });

  scenario('the Vial: other die, other face, B takes it back', { run: busyTable() }, async (p) => {
    await presses(p, 'A DOWN RIGHT');
    await p.shot('pad_cheat');
    await press(p, 'A', 300);
    await p.shot('pad_cheat_target');
    await presses(p, 'RIGHT RIGHT');
    await press(p, 'A', 300);
    await p.shot('pad_cheat_bend');
    await press(p, 'B', 300);
    expect((await p.run()).cheats).toHaveLength(2);
    await presses(p, 'DOWN');
    await presses(p, 'LEFT LEFT RIGHT A');
    await press(p, 'A', 300);
    await presses(p, 'LEFT');
    await p.shot('pad_cheat_bend_down');
    const before = await p.run();
    await press(p, 'A', 800);
    const { cheats, dice: tray } = await p.run();
    expect(cheats).toEqual(['rigged_coupon']);
    const changed = tray.filter((d, i) => d.face !== before.dice[i]!.face);
    expect(changed).toHaveLength(1);
    expect(changed[0]!.face).toBe((before.dice.find((d) => d.id === changed[0]!.id)!.face as number) - 1);
    // A cheat without a target is used with a second A.
    await presses(p, 'DOWN');
    await presses(p, 'LEFT LEFT RIGHT');
    await press(p, 'A', 200);
    await p.shot('pad_cheat_again');
    await press(p, 'A', 800);
    expect((await p.run()).cheats).toEqual([]);
  });

  scenario('relics: carried along the row on the table, moved and sold in the shop', { run: busyTable() }, async (p) => {
    const ids = async (): Promise<string[]> => (await p.run()).relics.map((r) => r.id);
    await presses(p, 'A UP UP');
    await presses(p, 'LEFT LEFT');
    await p.shot('pad_relic');
    await press(p, 'RB');
    expect(await ids()).toEqual(['crown', 'lucky_penny', 'scales']);
    await press(p, 'A', 300);
    await p.shot('pad_relic_popup');
    await presses(p, 'RIGHT A');
    expect(await ids()).toEqual(['crown', 'scales', 'lucky_penny']);
    await press(p, 'B', 300);
    await p.reload({ run: states.shop() });
    await plugPad(p);
    const { length } = await ids();
    const gold = (await p.run()).gold;
    await presses(p, 'UP RIGHT');
    await press(p, 'A', 300);
    await p.shot('pad_shop_relic_popup');
    await press(p, 'B', 300);
    await p.shot('pad_shop_relic_after_b');
    expect(await ids()).toHaveLength(length);
    await press(p, 'A', 300);
    await press(p, 'A', 500);
    expect(await ids()).toHaveLength(length - 1);
    expect((await p.run()).gold).toBeGreaterThan(gold);
    await p.shot('pad_shop_relic_sold');
  });

  scenario('payout, shopping, a die, the Forge and the next stage', { run: v25.clearingTable() }, async (p) => {
    await press(p, 'Y', 300);
    const cleared = await p.until((r) => r.phase === 'round_clear');
    await p.wait(3000);
    await p.shot('pad_payout');
    await press(p, 'A', 900);
    const shop = await p.until((r) => r.phase === 'shop');
    expect(shop.gold).toBe(cleared.gold + (cleared.payout?.total ?? 0));
    // X and Y belong to the table.
    await presses(p, 'X Y');
    expect(await p.run()).toEqual(shop);
    // Held down, A buys one thing.
    await press(p, 'A', 700, 700);
    const bought = await p.run();
    expect(bought.relics).toHaveLength(shop.relics.length + 1);
    expect(bought.shop!.relics.filter((o) => o.sold)).toHaveLength(1);
    await p.shot('pad_shop_bought');
    await presses(p, 'RIGHT RIGHT RIGHT');
    await press(p, 'A', 300);
    await p.shot('pad_shop_swap');
    await press(p, 'B', 300);
    expect((await p.run()).shop!.die.sold).toBe(false);
    await presses(p, 'DOWN DOWN LEFT');
    await press(p, 'A', 600);
    expect((await p.run()).gold).toBeLessThan(bought.gold);
    await presses(p, 'RIGHT');
    await press(p, 'A', 600);
    await p.shot('pad_forge');
    // Third die, side 3, a 6.
    await presses(p, 'UP LEFT LEFT');
    await press(p, 'A');
    await presses(p, 'DOWN DOWN RIGHT');
    await press(p, 'A');
    await presses(p, 'RIGHT RIGHT RIGHT RIGHT RIGHT RIGHT RIGHT');
    await press(p, 'A');
    await p.shot('pad_forge_ready');
    await presses(p, 'DOWN LEFT');
    await p.shot('pad_forge_apply');
    const before = await p.run();
    await press(p, 'A', 900);
    const forged = await p.run();
    expect(forged.stats.forges).toBe(before.stats.forges + 1);
    expect(forged.gold).toBe(before.gold - 4);
    expect([before, forged].map((r) => r.dice[2]!.faces[2].value)).toEqual([3, 6]);
    await p.shot('pad_forge_done');
    await press(p, 'B', 300);
    await presses(p, 'RIGHT');
    await press(p, 'A', 900);
    await p.until((r) => r.phase === 'stage');
  });

  scenario('Start, Help, Hands, Options and the restart in Pause', { run: busyTable() }, async (p) => {
    const run = await p.run();
    await press(p, 'START', 300);
    await p.shot('pad_pause');
    // HELP: three pages.
    await presses(p, 'DOWN RIGHT');
    await press(p, 'A', 300);
    await presses(p, 'LEFT A');
    await p.shot('pad_help_heat');
    await press(p, 'A');
    await p.shot('pad_help_controls');
    await presses(p, 'RIGHT A');
    await presses(p, 'LEFT A');
    await p.shot('pad_hands');
    await press(p, 'B', 300);
    // OPTIONS.
    await presses(p, 'DOWN A');
    await presses(p, 'RIGHT RIGHT DOWN');
    await p.shot('pad_options_slider');
    const { sfx, music } = await settingsOf(p);
    await presses(p, 'LEFT LEFT');
    expect((await settingsOf(p)).sfx).toBeCloseTo(sfx! - 0.2);
    // Held, the slider runs on, and it stays a slider at its end.
    await press(p, 'LEFT', 200, 1500);
    expect((await settingsOf(p)).sfx).toBe(0);
    await p.shot('pad_options_silent');
    // The stick pushed a little askew does not leave it either.
    await stick(p, 0.85, 0.52);
    await p.wait(900);
    await stick(p, 0, 0);
    await p.wait(200);
    const { sfx: louder, music: same } = await settingsOf(p);
    expect(louder).toBeGreaterThan(0.2);
    expect(same).toBe(music);
    await presses(p, 'DOWN DOWN A');
    expect((await settingsOf(p)).muted).toBe(true);
    await press(p, 'A');
    expect((await settingsOf(p)).muted).toBe(false);
    await presses(p, 'DOWN UP UP UP UP LEFT');
    await press(p, 'A');
    await presses(p, 'RIGHT DOWN');
    await press(p, 'A');
    await p.shot('pad_options_video');
    expect((await settingsOf(p)).crt).toBe(true);
    await presses(p, 'DOWN DOWN A');
    await p.wait(300);
    await presses(p, 'LEFT');
    await press(p, 'A');
    await presses(p, 'DOWN');
    await press(p, 'A');
    expect((await settingsOf(p)).speed).toBe(1);
    await p.shot('pad_options_game');
    await presses(p, 'DOWN A');
    expect((await settingsOf(p)).shake).toBe(false);
    await presses(p, 'DOWN DOWN A');
    expect((await p.profile()).onboardingDone).toBe(false);
    await press(p, 'B', 300);
    // Nothing of all this reached the table.
    expect(await p.run()).toEqual(run);
    await press(p, 'START', 300);
    await press(p, 'START', 300);
    // Twice on QUICK RESTART.
    await presses(p, 'DOWN DOWN RIGHT A');
    expect((await p.run()).seed).toBe(run.seed);
    await p.shot('pad_pause_sure');
    await press(p, 'A', 900);
    const fresh = await p.run();
    expect([fresh.phase, fresh.round]).toEqual(['stage', 1]);
    expect(fresh.seed).not.toBe(run.seed);
  });

  scenario('a bust to the summary: COPY SEED, restart, menu', { run: { ...states.losingTable(), relics: relics('lucky_penny', 'crown') } }, async (p) => {
    await p.page.evaluate(() => {
      const w = window as unknown as { copied: string[] };
      w.copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s: string) => void w.copied.push(s) }, configurable: true });
    });
    const { seed } = await p.run();
    await press(p, 'Y', 300);
    for (let i = 0; i < 80 && (await p.hasRun()); i++) await p.wait(100);
    await p.wait(4500);
    await p.shot('pad_summary');
    await presses(p, 'RIGHT UP');
    await press(p, 'A', 200);
    await p.shot('pad_summary_copied');
    expect(await p.page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([seed]);
    await presses(p, 'DOWN LEFT');
    await press(p, 'A', 900);
    expect((await p.run()).phase).toBe('stage');
  });

  scenario('a win leads on into Endless', { run: states.winningTable() }, async (p) => {
    await press(p, 'Y', 300);
    for (let i = 0; i < 80 && (await p.hasRun()); i++) await p.wait(100);
    await p.wait(6500);
    await p.shot('pad_victory');
    await press(p, 'A', 900);
    // The shop after round 8 comes first.
    const shop = await p.run();
    expect([shop.phase, shop.round, shop.won]).toEqual(['shop', 8, true]);
    await presses(p, 'DOWN DOWN DOWN RIGHT RIGHT');
    await p.shot('pad_endless_shop');
    await press(p, 'A', 900);
    const nine = await p.run();
    expect([nine.phase, nine.round]).toEqual(['stage', 9]);
  });

  scenario('the Collection and HOW TO PLAY', { profile: { runs: 3 } }, async (p) => {
    await presses(p, 'DOWN');
    await press(p, 'A', 700);
    await presses(p, 'RIGHT A');
    await presses(p, 'DOWN DOWN RIGHT');
    await p.shot('pad_collection');
    await press(p, 'B', 700);
    await presses(p, 'DOWN DOWN DOWN');
    await press(p, 'A', 500);
    await p.shot('pad_how_to_play');
    // B backs out to the menu, where focus is still on row 5.
    await press(p, 'B', 500);
    await press(p, 'A', 500);
    // A on GOT IT closes the overlay cleanly as well.
    await press(p, 'A', 700);
    await p.shot('pad_back_from_how_to_play');
  });
});

describe.concurrent('changing hands', () => {
  const scenario = (name: string, device: Device, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(`${name} (${device.name})`, () => playTest(device, url, saves, play));

  scenario('mouse and keyboard take over from the pad and back', DESKTOP, { run: busyTable() }, async (p) => {
    await plugPad(p);
    await presses(p, 'RIGHT RIGHT');
    expect(await focused(p, ...dieRect(1))).toBe(true);
    await p.hover([200, 120]);
    expect(await focused(p, ...dieRect(1))).toBe(false);
    await p.tap(die(3));
    expect(locks(await p.run())).toEqual([4]);
    await p.key('2');
    expect(locks(await p.run())).toEqual([2, 4]);
    // The pad starts at the die used last, and its first A only shows that.
    await press(p, 'A');
    expect(await focused(p, ...dieRect(1))).toBe(true);
    expect(locks(await p.run())).toEqual([2, 4]);
    await press(p, 'A');
    expect(locks(await p.run())).toEqual([4]);
    // Arrows move the die on the keyboard again.
    await p.key('ArrowRight');
    expect(order(await p.run())).toEqual([1, 3, 2, 4, 5]);
    await press(p, 'START', 300);
    await p.tap(PAUSE.options, 300);
    // In a menu that the mouse opened, A only shows where it is.
    await press(p, 'A', 300);
    await p.shot('pad_after_mouse_in_options');
    await presses(p, 'B');
    await p.key('Escape', 300);
    expect((await p.run()).stats.handsPlayed).toBe(0);
    await p.key('Enter', 400);
    expect((await p.run()).stats.handsPlayed).toBe(1);
  });

  scenario('a finger and a pad on the same table', TOUCH, { run: busyTable() }, async (p) => {
    await plugPad(p);
    await presses(p, 'RIGHT RIGHT A');
    expect(locks(await p.run())).toEqual([2]);
    await p.tap(die(4));
    expect(locks(await p.run())).toEqual([2, 5]);
    await p.shot('pad_after_finger');
    await presses(p, 'LEFT LEFT A');
    expect(locks(await p.run())).toEqual([2, 4, 5]);
    await p.drag(die(0), die(2));
    expect(order(await p.run())).toEqual([2, 3, 1, 4, 5]);
  });

  scenario('unplugged with a button down, plugged in again, and a second pad', DESKTOP, { run: busyTable() }, async (p) => {
    await plugPad(p);
    await press(p, 'A');
    const pressing = press(p, 'A', 0, 400);
    await p.wait(200);
    await p.page.evaluate(() => Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true }));
    await pressing;
    expect(locks(await p.run())).toEqual([1]);
    await p.key('2');
    expect(locks(await p.run())).toEqual([1, 2]);
    await plugPad(p);
    await press(p, 'A');
    expect(locks(await p.run())).toEqual([1, 2]);
    await press(p, 'A');
    expect(locks(await p.run())).toEqual([1]);
    await plugPad(p, 1);
    await press(p, 'RIGHT', 200, 70, 1);
    await press(p, 'A', 200, 70, 0);
    expect(locks(await p.run())).toEqual([1, 3]);
    // Both at once: one press each, none twice.
    await Promise.all([press(p, 'A', 200, 70, 0), press(p, 'LEFT', 200, 70, 1)]);
    await unplugPad(p, 0);
    await press(p, 'X', 1500, 70, 1);
    expect((await p.run()).rerollsLeft).toBe(busyTable().rerollsLeft - 1);
  });

  scenario('a drifting stick moves nothing and keeps the mouse in charge', DESKTOP, { run: busyTable() }, async (p) => {
    await plugPad(p);
    await stick(p, 0.42, -0.3);
    await p.tap(die(0));
    await p.wait(800);
    expect(await focused(p, ...dieRect(0))).toBe(false);
    await press(p, 'A');
    await press(p, 'A');
    expect(locks(await p.run())).toEqual([]);
    await p.wait(600);
    expect(await focused(p, ...dieRect(0))).toBe(true);
  });

  scenario('the seed field: typed by keyboard, left and used by pad', DESKTOP, { profile: { runs: 3 } }, async (p) => {
    await plugPad(p);
    await p.tap(MENU.play, 700);
    await p.tap(SEED_FIELD, 200);
    await p.page.keyboard.type('PADSEED1');
    // None of these may type into it or start anything.
    await presses(p, 'X Y LB RB');
    await p.shot('pad_seed_open');
    await presses(p, 'RIGHT RIGHT RIGHT');
    await p.shot('pad_seed_left');
    await press(p, 'A', 900);
    expect((await p.run()).seed).toBe('PADSEED1');
  });

  scenario('the gear has room for a finger on stage, table and shop', TOUCH, { run: states.stageOne() }, async (p) => {
    const pauses = async (): Promise<void> => {
      await p.tap([301, 17]);
      // Only Pause has a RESUME there, and OPTIONS below it.
      await p.tap(PAUSE.options);
      const { muted } = await settingsOf(p);
      await p.tap(MUTE);
      expect((await settingsOf(p)).muted).toBe(!muted);
      await p.tap([160, 155]);
      await p.tap(PAUSE.resume);
    };
    await pauses();
    await p.reload({ run: busyTable() });
    await pauses();
    await p.reload({ run: states.shop() });
    await pauses();
  });
});

describe.concurrent('sound and settings', () => {
  /** Counts every sound source the page starts. */
  const listen = (p: Player): Promise<void> =>
    p.page.evaluate(() => {
      const w = window as unknown as { started: number };
      w.started = 0;
      const start = AudioScheduledSourceNode.prototype.start;
      AudioScheduledSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
        w.started++;
        return start.apply(this, args);
      };
    });
  const started = (p: Player): Promise<number> => p.page.evaluate(() => (window as unknown as { started: number }).started);

  it.each([DESKTOP, TOUCH])('TEST SFX: loud, muted, at volume 0 and loud again ($name)', (device) =>
    playTest(device, url, { profile: { runs: 3 } }, async (p) => {
      // No music, so that only effects start a sound.
      await withSettings(p, JSON.stringify({ sfx: 0.7, music: 0, muted: false, speed: 4 }));
      await listen(p);
      const test = async (): Promise<number> => {
        const before = await started(p);
        await p.tap(TEST_SFX, 900);
        return (await started(p)) - before;
      };
      await p.tap(MENU.options, 500);
      await p.shot('options_audio');
      expect(await test()).toBeGreaterThanOrEqual(6);
      expect(await test()).toBeGreaterThanOrEqual(6);
      await p.tap(MUTE, 300);
      expect(await test()).toBe(0);
      if (!device.touch) await p.hover(TEST_SFX);
      await p.wait(400);
      await p.shot('options_audio_muted');
      await p.tap(MUTE, 300);
      const track = (part: number): Spot => [SFX_TRACK.x + SFX_TRACK.w * part, SFX_TRACK.y];
      await p.drag(track(0.7), track(-0.2));
      expect((await settingsOf(p)).sfx).toBe(0);
      expect(await test()).toBe(0);
      await p.shot('options_audio_zero');
      await p.drag(track(0), track(1.3));
      expect((await settingsOf(p)).sfx).toBe(1);
      expect(await test()).toBeGreaterThanOrEqual(6);
      await p.tap(VIDEO_TAB, 300);
      await p.shot('options_video');
      await p.tap(OPTIONS.game, 300);
      await p.shot('options_game');
    }));

  it('TEST SFX by keyboard as the first press that may open the sound', () =>
    playTest(DESKTOP, url, { profile: { runs: 3 } }, async (p) => {
      await listen(p);
      await plugPad(p);
      // The pad opens Options. In a browser that does not count it as a gesture, there is no sound yet.
      await presses(p, 'DOWN DOWN A');
      await presses(p, 'DOWN DOWN DOWN DOWN');
      await p.shot('pad_options_test');
      const before = await started(p);
      await p.key('Enter', 1200);
      expect((await started(p)) - before).toBeGreaterThanOrEqual(6);
    }));

  it('settings of a V2 save and damaged settings', () =>
    playTest(TOUCH, url, { profile: { runs: 3 } }, async (p) => {
      await withSettings(p, JSON.stringify({ sfx: 0.25, music: 0.1, muted: true, crt: true, integerScale: false, speed: 2, shake: false }));
      expect(await bar(p)).not.toBeNull();
      await p.tap(MENU.options, 500);
      await p.shot('options_v2_save');
      await p.tap(MUTE, 300);
      expect(await settingsOf(p)).toEqual({
        sfx: 0.25, music: 0.1, muted: false, crt: true, integerScale: false, speed: 2, shake: false, rotateHint: true,
      });
      for (const saved of ['{"sfx":', 'null', '[]', '7', JSON.stringify({ sfx: 'loud', music: -3, muted: 'no', crt: null, speed: 3, shake: 1, integerScale: {}, rotateHint: 'x' })]) {
        await withSettings(p, saved);
        await p.tap(MENU.options, 500);
        await p.tap(MUTE, 300);
        expect(await settingsOf(p)).toEqual({
          sfx: 0.75, music: 0.5, muted: true, crt: false, integerScale: true, speed: 1, shake: true, rotateHint: true,
        });
      }
    }));
});

/** The box of the portrait hint in CSS pixels, with the edges of the game. Null when it is not there. */
interface Bar {
  x: number;
  y: number;
  w: number;
  h: number;
  gameTop: number;
  gameBottom: number;
}

/** Looks for its gold frame in the black around the game. */
function bar(p: Player): Promise<Bar | null> {
  return p.page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    const fit = Math.min(c.width / 320, c.height / 180);
    const { integerScale = true } = JSON.parse(localStorage.getItem('crooked-pips.settings') ?? '{}');
    const scale = integerScale === true && fit >= 1 ? Math.floor(fit) : fit;
    const height = Math.round(180 * scale);
    const top = (c.height - height) >> 1;
    const copy = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!;
    copy.drawImage(c, 0, 0);
    const { data } = copy.getImageData(0, 0, c.width, c.height);
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -1, -1];
    for (let y = 0; y < c.height; y++) {
      if (y >= top && y < top + height) continue;
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (data[i] !== 0xe8 || data[i + 1] !== 0xb5 || data[i + 2] !== 0x4a) continue;
        [minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
      }
    }
    if (maxX < 0) return null;
    const k = c.getBoundingClientRect().width / c.width;
    return { x: minX * k, y: minY * k, w: (maxX - minX + 1) * k, h: (maxY - minY + 1) * k, gameTop: top * k, gameBottom: (top + height) * k };
  });
}

/** Taps with a finger in window coordinates. */
async function tapWindow(p: Player, x: number, y: number): Promise<void> {
  await p.page.touchscreen.tap(x, y);
  await p.wait(400);
}

describe.concurrent('portrait hint', () => {
  it.each([at(TOUCH, 412, 915), at(TOUCH, 390, 664, 3), at(TOUCH, 360, 640, 1), at(TOUCH, 768, 1024, 2)])(
    'below the game, large enough to hit, gone for good after one tap that does nothing else ($name)',
    (device) =>
      playTest(device, url, { profile: { runs: 3 } }, async (p) => {
        const width = device.options.viewport!.width;
        const box = (await bar(p))!;
        expect(box).not.toBeNull();
        expect(box.y).toBeGreaterThanOrEqual(box.gameBottom);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.w).toBeLessThanOrEqual(width);
        await p.shot(`portrait_hint_${device.name}`);
        // Over an open pop-up, which any other tap outside it closes.
        await p.tap(MENU.options, 500);
        await tapWindow(p, box.x + 3, box.y + box.h - 3);
        expect(await bar(p)).toBeNull();
        await p.tap(MUTE, 300);
        expect(await settingsOf(p)).toMatchObject({ rotateHint: false, muted: true });
        await p.page.reload({ waitUntil: 'networkidle' });
        await p.wait(1200);
        expect(await bar(p)).toBeNull();
        // The place where it was is ordinary black again: a tap there closes the pop-up.
        await p.tap(MENU.options, 500);
        await p.tap(OPTIONS.game, 300);
        await p.tap(RESET_HINTS, 300);
        expect((await bar(p))!.y).toBe(box.y);
        await p.shot(`portrait_hint_back_${device.name}`);
        expect((await p.profile()).onboardingDone).toBe(false);
      }),
  );

  it('comes and goes with turning the phone', () =>
    playTest(TOUCH, url, { profile: { runs: 3 } }, async (p) => {
      expect(await bar(p)).not.toBeNull();
      await p.page.setViewportSize({ width: 915, height: 412 });
      await p.wait(300);
      expect(await bar(p)).toBeNull();
      await p.shot('landscape_no_hint');
      await p.page.setViewportSize({ width: 412, height: 915 });
      await p.wait(300);
      expect(await bar(p)).not.toBeNull();
    }));

  it.each([
    DESKTOP,
    at(DESKTOP, 500, 900),
    at(TOUCH, 915, 412),
    at(TOUCH, 667, 375, 2),
  ])('not on a computer, however narrow its window, nor on a phone held sideways ($name)', (device) =>
    playTest(device, url, { profile: { runs: 3 } }, async (p) => {
      expect(await bar(p)).toBeNull();
    }));
});

describe.concurrent('small phones held sideways', () => {
  it.each([at(TOUCH, 667, 375, 2), at(TOUCH, 740, 360, 3)])('from the menu to the shop and the Forge by finger ($name)', (device) =>
    playTest(device, url, { profile: { runs: 3 } }, async (p) => {
      const shot = (name: string): Promise<void> => p.shot(`${name}_${device.name}`);
      await shot('small_menu');
      await p.tap(MENU.play, 700);
      await shot('small_new_run');
      await p.tap(START_RUN, 900);
      await shot('small_stage');
      await p.tap(STAGE.play, 900);
      await p.tap([164, 163], 1500);
      await p.tap(die(2));
      const run = await p.until((r) => r.rolled);
      expect(locks(run)).toEqual([3]);
      await shot('small_table');
      await p.tap(TABLE.pause);
      await shot('small_pause');
      await p.tap(PAUSE.options);
      await shot('small_options');
      await p.tap([160, 155]);
      await p.tap(PAUSE.resume);
      const { state } = applyAction(run, { type: 'KEEP' });
      await p.tap(TABLE.keep, 300);
      expect((await p.until((r) => r.stats.handsPlayed === 1)).score).toBe(state.score);
      await p.reload({ run: v25.clearingTable() });
      await p.tap(TABLE.keep, 300);
      const cleared = await p.until((r) => r.phase === 'round_clear');
      await p.wait(2500);
      await p.tap(collectButton(cleared.payout), 900);
      await p.until((r) => r.phase === 'shop');
      await shot('small_shop');
      await p.tap(SHOP.forge, 500);
      await shot('small_forge');
    }));
});

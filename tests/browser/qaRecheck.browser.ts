import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { applyAction } from '../../src/engine/runMachine';
import type { HandRank, RunState } from '../../src/types';
import { relics } from '../helpers';
import { DEVICES, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { FORGE, OPTIONS, PAUSE, SHOP, STASH_GOLD, TABLE, collectButton, die, face, relic } from './spots';
import * as menus from './qaMenusStates';
import * as qa from './qaTableStates';

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined), 120_000);
afterAll(quit, 120_000);

/** Right of every pop-up, and on NEXT ROUND: a tap that leaks through a layer leaves the shop. */
const EDGE: Spot = [309, 163];
const REROLL: Spot = [127, 163];
const SWAP_OFFER: Spot = [230, 68];
const HELP: Spot = [209, 117];
const cheatSlot = (slot: number): Spot => [154 + slot * 30, 131];
const uids = (r: RunState): number[] => r.relics.map((x) => x.uid);
const phase = async (p: Player): Promise<string> => (await p.run()).phase;
const sfx = (p: Player): Promise<number> =>
  p.page.evaluate(() => (JSON.parse(localStorage.getItem('crooked-pips.settings')!) as { sfx: number }).sfx);

/** Taps EDGE until the shop is left. Every open layer must cost exactly one tap. */
async function layersOpen(p: Player): Promise<number> {
  for (let taps = 0; taps < 6; taps++) {
    await p.tap(EDGE, 350);
    if ((await phase(p)) === 'stage') return taps;
  }
  throw new Error('The shop never answered.');
}

/** Presses the mouse at `from`, does something, and lets go at `to`. */
async function pressWhile(p: Player, from: Spot, act: () => Promise<void>, to: Spot): Promise<void> {
  await p.hover(from);
  await p.page.mouse.down();
  await p.wait(60);
  await act();
  await p.hover(to);
  await p.page.mouse.up();
  await p.wait(250);
}

interface Line {
  /** Right end of the hand's name and level. -1 when there is none. */
  label: number;
  level: boolean;
  /** Left end of the pips. */
  pips: number;
  /** First and last lit column of the whole line. */
  from: number;
  to: number;
}

/** Reads the line above the dice from the screen, once per frame for `ms`, by its colours. */
function readLine(p: Player, ms = 0): Promise<Line[]> {
  return p.page.evaluate(async (time) => {
    const canvas = document.querySelector('canvas')!;
    const scale = Math.floor(Math.min(canvas.width / 320, canvas.height / 180));
    const left = (canvas.width - 320 * scale) >> 1;
    const top = (canvas.height - 180 * scale) >> 1;
    const copy = new OffscreenCanvas(164, 9).getContext('2d', { willReadFrequently: true })!;
    copy.imageSmoothingEnabled = false;
    const read = (): Line => {
      copy.drawImage(canvas, left + 89 * scale, top + 41 * scale, 164 * scale, 9 * scale, 0, 0, 164, 9);
      const { data } = copy.getImageData(0, 0, 164, 9);
      const at: Record<string, number[]> = {};
      for (let i = 0; i < data.length; i += 4) {
        const colour = ((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!).toString(16).padStart(6, '0');
        (at[colour] ??= []).push(89 + ((i / 4) % 164));
      }
      const gold = at['ffe380'] ?? [];
      const mint = at['84e8b6'] ?? [];
      const ice = at['a1e3f5'] ?? [];
      const red = at['ff7a63'] ?? [];
      return {
        label: Math.max(-1, ...gold, ...mint),
        level: mint.length > 0,
        pips: Math.min(999, ...ice),
        from: Math.min(999, ...gold, ...ice),
        to: Math.max(-1, ...red),
      };
    };
    const lines = [read()];
    const end = performance.now() + time;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      lines.push(read());
    }
    return lines;
  }, ms);
}

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));
  const shop = menus.shopFullSlots;

  // --- 1 and 2: layers and taps outside -----------------------------------------------------------

  scenario('each tap outside closes one layer and presses nothing below', { run: shop() }, async (p) => {
    const inside: [open: Spot[], empty: Spot, depth: number][] = [
      [[TABLE.pause], [70, 100], 1],
      [[TABLE.pause, PAUSE.hands], [30, 160], 2],
      [[TABLE.pause, HELP], [160, 160], 2],
      [[TABLE.pause, PAUSE.options], [90, 125], 2],
      [[SWAP_OFFER], [60, 130], 1],
    ];
    for (const [open, empty, depth] of inside) {
      await p.reload({ run: shop() });
      for (const spot of open) await p.tap(spot, 300);
      await p.tap(empty, 300);
      const before = await p.run();
      expect([open.length, await layersOpen(p)]).toEqual([open.length, depth]);
      expect((await p.run()).gold).toBe(before.gold);
    }
    await p.reload({ run: shop() });
    await p.key('b');
    await p.tap([200, 153], 300);
    expect(await layersOpen(p)).toBe(1);
  });

  scenario('a tap outside Options does not press QUICK RESTART under it', { run: shop() }, async (p) => {
    const before = await p.run();
    await p.tap(TABLE.pause);
    await p.tap(PAUSE.options);
    // The last two columns of that button are all of Pause's buttons that Options leaves in sight.
    await p.tap([254, 137], 500);
    // The first press only asks SURE?. Had the tap done that, this one would restart.
    await p.tap(PAUSE.restart, 700);
    expect((await p.run()).seed).toBe(before.seed);
    expect(await layersOpen(p)).toBe(1);
  });

  scenario('a slider let go of outside Options changes the volume and closes nothing', { run: shop() }, async (p) => {
    await p.tap(TABLE.pause);
    await p.tap(PAUSE.options);
    await p.drag([190, 65], [300, 100]);
    expect(await sfx(p)).toBe(1);
    await p.drag([300, 100], [190, 100]);
    await p.drag([90, 125], [300, 125]);
    expect(await layersOpen(p)).toBe(2);
  });

  scenario('the layer below answers at once after closing the one above', { run: shop() }, async (p) => {
    await p.tap(TABLE.pause);
    await p.tap(PAUSE.options);
    await p.tap(OPTIONS.done, 50);
    await p.tap(PAUSE.hands, 50);
    await p.tap([160, 160], 50);
    await p.tap(PAUSE.resume, 50);
    const before = (await p.run()).gold;
    await p.tap(REROLL);
    expect((await p.run()).gold).toBeLessThan(before);
  });

  scenario('Forge over the shop: H, B and F do nothing, and Bag works right after', { run: shop() }, async (p) => {
    await p.tap(SHOP.forge);
    for (const key of ['h', 'b', 'f']) await p.key(key, 150);
    await p.key('Escape');
    await p.key('b');
    expect(await layersOpen(p)).toBe(1);
  });

  scenario('Escape steps back once per press through Options, Pause, swap and relic pop-up', { run: shop() }, async (p) => {
    await p.tap(TABLE.pause);
    await p.tap(PAUSE.options);
    await p.key('Escape');
    expect(await layersOpen(p)).toBe(1);
    for (const spot of [SWAP_OFFER, relic(1)]) {
      await p.reload({ run: shop() });
      await p.tap(spot);
      await p.key('Escape');
      expect(await layersOpen(p)).toBe(0);
    }
  });

  scenario('Escape drops an unfinished choice of every Forge tool', { run: shop() }, async (p) => {
    const choices: Spot[][] = [[FORGE.value6], [face(0)], [FORGE.clone, face(1)], [FORGE.stamp, FORGE.mint], [FORGE.weight, face(2)]];
    for (const choice of choices) {
      await p.reload({ run: shop() });
      const before = await p.run();
      await p.tap(SHOP.forge);
      for (const spot of choice) await p.tap(spot, 150);
      if (device.touch) await p.key('Escape');
      else await p.inspect([160, 100]);
      await p.tap(FORGE.pay, 200);
      await p.tap(EDGE, 350);
      expect([await phase(p), (await p.run()).gold]).toEqual(['shop', before.gold]);
      await p.key('Escape');
      expect(await layersOpen(p)).toBe(0);
    }
  });

  scenario('Escape on the Vial drops only the cheat', { run: qa.cheatsTable(['mercury_vial']) }, async (p) => {
    const before = await p.run();
    await p.tap(cheatSlot(0));
    await p.tap(die(2));
    await p.tap(TABLE.keep);
    expect((await p.run()).stats.handsPlayed).toBe(0);
    await p.tap(cheatSlot(0));
    await p.tap(die(2));
    await p.key('Escape');
    await p.tap(die(0));
    const after = await p.run();
    expect([after.dice[0]!.locked, after.cheats]).toEqual([true, before.cheats]);
  });

  scenario('Stash and payout: nothing below answers, Pause goes over them', { run: qa.auditedClearTable(false) }, async (p) => {
    await p.reload({ run: applyAction(qa.auditedClearTable(false), { type: 'KEEP' }).state });
    const before = await p.run();
    for (const spot of [TABLE.pause, relic(0), TABLE.felt, [160, 170] as Spot]) await p.tap(spot, 150);
    expect(await p.run()).toEqual(before);
    await p.key('Escape');
    await p.tap(PAUSE.hands);
    await p.tap(EDGE);
    await p.tap(EDGE);
    expect(await p.run()).toEqual(before);
    await p.tap(STASH_GOLD, 500);
    const paid = await p.until((r) => r.stash === null);
    await p.key('h');
    await p.tap(EDGE);
    await p.wait(1000);
    await p.tap(collectButton(paid.payout), 700);
    expect(await phase(p)).toBe('shop');
  });

  scenario('a toast on top lets taps through', { run: shop() }, async (p) => {
    // The first accepted action with a full shelf unlocks a relic, and its toast covers the gear.
    const g = (await p.run()).gold;
    await p.tap(REROLL, 500);
    expect((await p.run()).gold).toBeLessThan(g);
    await p.shot('toast');
    await p.tap(TABLE.pause);
    expect(await layersOpen(p)).toBe(1);
  });

  if (!device.touch) {
    scenario('a press on one layer let go of on another does nothing', { run: shop() }, async (p) => {
      const before = await p.run();
      await pressWhile(p, REROLL, () => p.key('h'), REROLL);
      await pressWhile(p, REROLL, () => p.key('Escape'), REROLL);
      await pressWhile(p, EDGE, () => p.key('b'), EDGE);
      await pressWhile(p, EDGE, () => p.key('Escape'), EDGE);
      expect(await p.run()).toEqual(before);
      expect(await layersOpen(p)).toBe(0);
    });

    scenario('a drag ends when a layer opens over it', { run: qa.dragTable() }, async (p) => {
      const before = await p.run();
      for (const [from, to] of [[relic(0), relic(3)], [die(0), die(3)]] as const) {
        await p.hover(from);
        await p.page.mouse.down();
        await p.wait(60);
        await p.hover([(from[0] + to[0]) / 2, from[1]]);
        await p.hover(to);
        await p.key('h');
        await p.page.mouse.up();
        await p.wait(150);
        await p.key('Escape');
        expect(await p.run()).toEqual(before);
      }
      await p.drag(relic(0), relic(3));
      expect(uids(await p.run())).toEqual([2, 3, 4, 1, 5]);
    });

    scenario('hover under a layer shows no tooltip', { run: shop() }, async (p) => {
      await p.key('h');
      await p.hover([309, 100]);
      await p.wait(500);
      await p.shot('no_tip');
    });

    scenario('a right click puts a dragged relic back', { run: qa.dragTable() }, async (p) => {
      await p.hover(relic(0));
      await p.page.mouse.down();
      await p.wait(60);
      await p.hover(relic(1));
      await p.hover(relic(3));
      await p.page.mouse.down({ button: 'right' });
      await p.page.mouse.up({ button: 'right' });
      await p.wait(100);
      await p.page.mouse.up();
      await p.wait(200);
      expect(uids(await p.run())).toEqual([1, 2, 3, 4, 5]);
    });
  }

  // --- Layers, focus and pop-ups: what was broken once -------------------------------------------------------

  scenario('a quick drag picks up what was pressed, not what lies under the pointer a frame later', { run: qa.dragTable() }, async (p) => {
    // The first step of this drag already leaves the relic, often before a frame has seen the press.
    for (let i = 0; i < 6; i++) {
      const before = uids(await p.run());
      await p.drag(relic(4), relic(0));
      expect(uids(await p.run())).toEqual([before[4], ...before.slice(0, 4)]);
    }
  });
  scenario('a second tap on the right arrow of the relic pop-up does not sell the relic', { run: shop() }, async (p) => {
    await p.tap(relic(1));
    await p.tap([176, 48]);
    expect(uids(await p.run())).toEqual([1, 3, 2, 4, 5]);
    await p.tap([176, 48]);
    // The pop-up stays put, so the same spot moves the relic again.
    expect(uids(await p.run())).toEqual([1, 3, 4, 2, 5]);
  });

  /** Opens Options from Pause with keys alone, then sets the volume to prove that it is open. */
  const optionsByKeyboard = async (p: Player): Promise<void> => {
    await p.key('Escape');
    // From RESUME to HANDS, HELP and OPTIONS.
    for (let i = 0; i < 3; i++) await p.key('Tab', 100);
    await p.key('Enter');
    await p.drag([190, 65], [230, 65]);
    expect(await sfx(p)).toBe(1);
  };
  scenario('the keyboard works in Pause in the shop', { run: shop() }, optionsByKeyboard);
  scenario('the keyboard works in Pause on the table', { run: qa.dragTable() }, optionsByKeyboard);

  /** Goes once round the boss preview, PLAY, SKIP, BAG and HANDS, then presses Enter on PLAY. */
  const playByKeyboard = async (p: Player, between: () => Promise<void>): Promise<void> => {
    for (let i = 0; i < 5; i++) await p.key('Tab', 100);
    await between();
    await p.key('Enter', 700);
    expect(await phase(p)).toBe('playing');
  };
  scenario('Enter on PLAY starts the round', { run: qa.stageOf(1) }, (p) => playByKeyboard(p, async () => {}));
  scenario('Pause opened by keyboard starts on RESUME', { run: qa.stageOf(1) }, (p) =>
    playByKeyboard(p, async () => {
      await p.key('Escape');
      await p.key('Enter');
    }),
  );
  scenario('the focus is back on PLAY after Pause closes', { run: qa.stageOf(1) }, (p) =>
    playByKeyboard(p, async () => {
      await p.key('Escape');
      await p.key('Escape');
    }),
  );

  scenario('a tap between the two faces of the Vial does not close it', { run: qa.cheatsTable(['mercury_vial']) }, async (p) => {
    await p.tap(cheatSlot(0));
    await p.tap(die(2));
    await p.tap([200, 43]);
    await p.tap([216, 43], 500);
    expect((await p.run()).cheats).toEqual([]);
  });
  scenario('a tap on a face of the Vial uses it', { run: qa.cheatsTable(['mercury_vial']) }, async (p) => {
    await p.tap(cheatSlot(0));
    await p.tap(die(2));
    await p.tap([216, 43], 500);
    expect((await p.run()).cheats).toEqual([]);
  });

  if (device.touch) {
    scenario('a tap on the black area around the game closes a pop-up', { run: shop() }, async (p) => {
      await p.tap(TABLE.pause);
      await p.tap([160, -60]);
      expect(await layersOpen(p)).toBe(0);
    });
  }

  // --- 4: the line above the dice -----------------------------------------------------------------

  const pairs: HandRank[][] = [
    ['high_die', 'pair'],
    ['two_pair', 'three_kind'],
    ['small_straight', 'full_house'],
    ['large_straight', 'four_kind'],
    ['five_kind', 'house_break'],
  ];
  for (const ranks of pairs) {
    scenario(`the line fits for ${ranks.join(' and ')}`, { run: qa.stageOf(1) }, async (p) => {
      for (const rank of ranks) {
        for (const level of device.touch ? [9, 99] : [1, 2, 5, 9, 10, 15, 20, 99]) {
          await p.reload({ run: qa.handRankTable(rank, level) });
          const [now] = await readLine(p);
          await p.shot(`line_${rank}_${level}`);
          expect(now!.label, `${rank} ${level}`).toBeGreaterThan(100);
          expect(now!.pips - now!.label, `${rank} ${level}`).toBeGreaterThanOrEqual(4);
          expect(now!.from).toBeGreaterThanOrEqual(94);
          expect(now!.to).toBeLessThanOrEqual(248);
        }
      }
    });
  }

  scenario('label and numbers never touch in a cascade beyond 1e15', { run: qa.stageOf(1) }, async (p) => {
    const run = qa.handRankTable('five_kind', 99);
    run.round = 26;
    run.goal = 1e60;
    run.relics = relics('lucky_penny', 'loaded_sleeve', 'blood_ledger', 'boxcars_bell:paradox');
    run.relics[0]!.value = 3.4e12;
    run.relics[1]!.value = 5.6e9;
    run.relics[2]!.value = 7.8e8;
    await p.reload({ run, speed: 1 });
    await p.tap(TABLE.keep, 0);
    const watch = readLine(p, 6500);
    for (let i = 0; i < 9; i++) {
      await p.wait(600);
      await p.shot(`huge_${i}`);
    }
    const lines = (await watch).filter((l) => l.pips < 999 && l.to > 0);
    expect(lines.length).toBeGreaterThan(50);
    for (const l of lines) {
      // Shake moves the whole table by up to 6 px.
      expect(l.from).toBeGreaterThanOrEqual(88);
      expect(l.to).toBeLessThanOrEqual(254);
      if (l.label > 0) expect(l.pips - l.label).toBeGreaterThanOrEqual(4);
    }
    expect((await p.until((r) => r.stats.handsPlayed === 1)).score).toBeGreaterThan(1e15);
  });

  scenario('Crooked Flush at level 20 shows its level before KEEP', { run: qa.handRankTable('five_kind', 20) }, async (p) => {
    expect((await readLine(p))[0]!.level).toBe(true);
  });

  // --- 5: confiscated relics and watched cheats ---------------------------------------------------

  scenario('a confiscated relic can be moved, stays taken after a reload and gives nothing', { run: qa.dragTable() }, async (p) => {
    const run = qa.dragTable();
    run.heat = { ...run.heat, audit: 'confiscated_relic' };
    run.relics[2]!.confiscated = true;
    await p.reload({ run });
    await p.drag(relic(2), relic(0));
    expect(uids(await p.run())).toEqual([3, 1, 2, 4, 5]);
    await p.drag(relic(4), relic(0));
    expect(uids(await p.run())).toEqual([5, 3, 1, 2, 4]);
    await p.reload();
    await p.shot('confiscated_moved');
    const before = await p.run();
    expect(before.relics.map((r) => r.confiscated)).toEqual([false, true, false, false, false]);
    if (!device.touch) {
      await p.hover(relic(1));
      await p.page.mouse.down();
      await p.wait(60);
      await p.hover([150, 21]);
      await p.hover([172, 22]);
      await p.wait(300);
      await p.shot('confiscated_dragged');
      await p.page.mouse.up();
      await p.wait(200);
    }
    const now = await p.run();
    const expected = applyAction(now, { type: 'KEEP' }).state.score;
    await p.tap(TABLE.keep);
    expect((await p.until((r) => r.stats.handsPlayed === 1)).score).toBe(expected);
  });

  scenario('watched cheats answer neither taps nor keys, and all is normal in the shop', { run: qa.auditedClearTable(false) }, async (p) => {
    const run = qa.auditedClearTable(false);
    run.cheats = ['rigged_coupon', 'paradox_chip'];
    run.relics[1]!.confiscated = true;
    await p.reload({ run });
    for (const slot of [0, 0, 1, 1]) await p.tap(cheatSlot(slot), 150);
    for (const key of ['z', 'z', 'x', 'x']) await p.key(key, 150);
    await p.shot('watched');
    const before = await p.run();
    expect([before.cheats, before.gold]).toEqual([run.cheats, run.gold]);
    await p.reload({ run: applyAction(before, { type: 'KEEP' }).state });
    await p.shot('after_audit');
    await p.tap(STASH_GOLD, 500);
    const paid = await p.until((r) => r.stash === null);
    await p.wait(1000);
    await p.tap(collectButton(paid.payout), 700);
    await p.tap([108, 131]);
    const after = await p.run();
    await p.shot('after_audit_shop');
    expect([after.phase, after.shop!.couponArmed, after.relics.some((r) => r.confiscated)]).toEqual(['shop', true, false]);
  });

  // --- 6: the bag ---------------------------------------------------------------------------------

  scenario('the bag of a crowded die on screen', { run: menus.annotatedDieTable() }, async (p) => {
    await p.inspect(die(0));
    await p.shot('bag_full');
    await p.tap(EDGE);
    await p.tap(die(1));
    expect((await p.run()).dice[1]!.locked).toBe(true);
  });
});

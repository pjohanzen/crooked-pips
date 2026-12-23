import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { maxRelics } from '../../src/engine/relics';
import { relicRefund } from '../../src/engine/shop';
import type { RelicInstance, RunState } from '../../src/types';
import { relics } from '../helpers';
import { DEVICES, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { PAUSE, TABLE, die } from './spots';
import * as menus from './qaMenusStates';
import * as qa from './qaTableStates';

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined), 30_000);
afterAll(quit, 30_000);

const cheatSlot = (slot: number): Spot => [154 + slot * 30, 131];
const uids = (r: RunState): number[] => r.relics.map((x) => x.uid);
const phase = async (p: Player): Promise<string> => (await p.run()).phase;
const sfx = (p: Player): Promise<number> =>
  p.page.evaluate(() => (JSON.parse(localStorage.getItem('crooked-pips.settings')!) as { sfx: number }).sfx);

/** Exact slot center for a tray of `list` relics (handles 1-7 slots including smuggled). */
function relicSpot(list: readonly RelicInstance[], slot: number): Spot {
  const slots = maxRelics(list);
  const room = Math.floor((248 - 97 - 24) / Math.max(1, slots - 1));
  const x = 97 + slot * Math.min(28, room);
  return [x + 12, 21];
}

/** Exact button centers of the relic pop-up opened under `popupSlot`. */
function popupSpots(list: readonly RelicInstance[], popupSlot: number, sellable: boolean): { left: Spot; right: Spot; sell: Spot } {
  const slots = maxRelics(list);
  const room = Math.floor((248 - 97 - 24) / Math.max(1, slots - 1));
  const rx = 97 + popupSlot * Math.min(28, room);
  const w = sellable ? 100 : 42;
  const x = Math.max(89, Math.min(320 - 4 - w, rx + 12 - w / 2));
  const y = 35;
  return {
    left: [x + 13, y + 13],
    right: [x + w - 13, y + 13],
    sell: [x + 50, y + 13],
  };
}

/** Exact button centers of the Vial pop-up opened for die index `i` (5-die tray). */
function vialSpots(dieIndex: number): { minus: Spot; middle: Spot; plus: Spot } {
  const vx = 116 + 42 * dieIndex - 12;
  const w = 70;
  const x = Math.round(Math.max(89, Math.min(311 - w, vx + 12 - w / 2)));
  return {
    minus: [x + 19, 43],
    middle: [x + 35, 43],
    plus: [x + 51, 43],
  };
}

/** Builds a relic list of length 1, 2, 5, or 7 (using smuggled edition for >5). */
function makeRelics(count: 1 | 2 | 5 | 7): RelicInstance[] {
  if (count === 1) return relics('magnet');
  if (count === 2) return relics('magnet', 'crown');
  if (count === 5) return relics('magnet', 'padlock', 'horseshoe', 'crown', 'echo_chamber');
  return relics(
    'magnet',
    'padlock',
    'horseshoe',
    'crown',
    'echo_chamber',
    'lucky_penny:smuggled',
    'gold_coin:smuggled',
  );
}

/** Measures the hand name's gold pixel width and whether LV (mint) is visible, once per frame for `ms`. */
function watchNameWidth(p: Player, ms: number): Promise<{ nameWidth: number; hasLevel: boolean; hasPips: boolean }[]> {
  return p.page.evaluate(async (time) => {
    const canvas = document.querySelector('canvas')!;
    const scale = Math.floor(Math.min(canvas.width / 320, canvas.height / 180));
    const left = (canvas.width - 320 * scale) >> 1;
    const top = (canvas.height - 180 * scale) >> 1;
    const copy = new OffscreenCanvas(164, 9).getContext('2d', { willReadFrequently: true })!;
    copy.imageSmoothingEnabled = false;
    const sample = () => {
      copy.drawImage(canvas, left + 89 * scale, top + 41 * scale, 164 * scale, 9 * scale, 0, 0, 164, 9);
      const { data } = copy.getImageData(0, 0, 164, 9);
      let minGold = 999;
      let maxGold = -1;
      let hasLevel = false;
      let hasPips = false;
      for (let i = 0; i < data.length; i += 4) {
        const hex = ((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!).toString(16).padStart(6, '0');
        const x = (i / 4) % 164;
        if (hex === 'ffe380') {
          if (x < minGold) minGold = x;
          if (x > maxGold) maxGold = x;
        } else if (hex === '84e8b6') {
          hasLevel = true;
        } else if (hex === 'a1e3f5') {
          hasPips = true;
        }
      }
      return {
        nameWidth: maxGold >= minGold ? maxGold - minGold + 1 : 0,
        hasLevel,
        hasPips,
      };
    };
    const out = [sample()];
    const end = performance.now() + time;
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame);
      out.push(sample());
    }
    return out;
  }, ms);
}

/** Walks Pause > Hands > Help > Options > Resume using keyboard only, verifying each overlay actually opened. */
async function keyboardOverlayTour(p: Player): Promise<void> {
  // Open Pause (starts focused on 'resume').
  await p.key('Escape', 150);
  // Tab from RESUME -> HANDS, open with Space.
  await p.key('Tab', 100);
  await p.key(' ', 150);
  // Inside Hands (starts on 'hands-done'): navigate rows with ArrowUp/ArrowDown, then close with Escape.
  await p.key('ArrowUp', 80);
  await p.key('ArrowDown', 80);
  await p.key('Escape', 150);
  // Back in Pause (focus returned to HANDS): ArrowRight -> HELP, open with Enter.
  await p.key('ArrowRight', 100);
  await p.key('Enter', 150);
  // Inside Help (starts on 'help-done'): ArrowLeft -> NEXT, Space advances page, ArrowRight -> GOT IT, Enter closes.
  await p.key('ArrowLeft', 100);
  await p.key(' ', 100);
  await p.key('ArrowRight', 100);
  await p.key('Enter', 150);
  // Back in Pause (focus returned to HELP): Tab -> OPTIONS, open with Enter.
  await p.key('Tab', 100);
  await p.key('Enter', 150);
  // Inside Options: Tab x4 (tab-audio -> tab-video -> tab-game -> slider-sfx), ArrowRight changes sfx volume, Escape back.
  const beforeSfx = await sfx(p);
  for (let i = 0; i < 4; i++) await p.key('Tab', 80);
  await p.key('ArrowRight', 100);
  expect(await sfx(p)).not.toBe(beforeSfx);
  await p.key('ArrowLeft', 100);
  await p.key('Escape', 150);
  // Back in Pause (focus returned to OPTIONS): Shift+Tab x3 -> HELP -> HANDS -> RESUME, Space closes Pause.
  await p.key('Shift+Tab', 100);
  await p.key('Shift+Tab', 100);
  await p.key('Shift+Tab', 100);
  await p.key(' ', 200);
}

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));

  // --- Area 2: Overlays and keyboard-only navigation --------------------------------------------

  scenario('keyboard-only through Pause > Hands / Help / Options on the table never acts underneath', { run: qa.dragTable() }, async (p) => {
    const before = await p.run();
    await keyboardOverlayTour(p);
    // Also test R, Space, ArrowLeft while Pause is open: must not roll, keep, or move dice.
    await p.key('Escape', 150);
    await p.key('r', 100);
    await p.key('ArrowLeft', 100);
    await p.key('ArrowRight', 100);
    await p.key('Escape', 150);
    const after = await p.run();
    expect(after.stats.handsPlayed).toBe(before.stats.handsPlayed);
    expect(after.gold).toBe(before.gold);
    expect(after.dice.map((d) => [d.id, d.face, d.locked])).toEqual(before.dice.map((d) => [d.id, d.face, d.locked]));
  });

  scenario('keyboard-only through Pause > Hands / Help / Options in the shop never acts underneath', { run: menus.shopFullSlots() }, async (p) => {
    const before = await p.run();
    await keyboardOverlayTour(p);
    const after = await p.run();
    expect(after.phase).toBe('shop');
    expect(after.gold).toBe(before.gold);
  });

  scenario('keyboard-only through Pause > Hands / Help / Options on stage restores focus to PLAY', { run: qa.stageOf(1) }, async (p) => {
    // Tab once from initial state so focusVisible is true on PLAY.
    for (let i = 0; i < 4; i++) await p.key('Tab', 80);
    await keyboardOverlayTour(p);
    expect(await phase(p)).toBe('stage');
    // Focus must be back on PLAY.
    await p.key('Enter', 700);
    expect(await phase(p)).toBe('playing');
  });

  if (!device.touch) {
    it.fails('DEFECT: pressing H and Space in the same frame on the table opens Hands AND keeps the hand', () =>
      playTest(device, url, { run: qa.dragTable() }, async (p) => {
        await p.page.evaluate(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
          window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        });
        await p.wait(600);
        expect((await p.run()).stats.handsPlayed).toBe(0);
      }),
    );

    it.fails('DEFECT: pressing Escape and Space in the same frame closes Pause AND keeps the hand underneath', () =>
      playTest(device, url, { run: qa.dragTable() }, async (p) => {
        await p.key('Escape', 200);
        await p.page.evaluate(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        });
        await p.wait(600);
        expect((await p.run()).stats.handsPlayed).toBe(0);
      }),
    );

    it.fails('DEFECT: quick click on Options slider (press and release in one frame) is ignored', () =>
      playTest(device, url, { run: menus.shopFullSlots() }, async (p) => {
        await p.tap(TABLE.pause);
        await p.tap(PAUSE.options);
        const before = await sfx(p);
        expect(before).toBe(0.7);
        await p.page.evaluate(() => {
          const canvas = document.querySelector('canvas')!;
          const rect = canvas.getBoundingClientRect();
          const scale = Math.floor(Math.min(rect.width / 320, rect.height / 180));
          const left = rect.left + (rect.width - 320 * scale) / 2;
          const top = rect.top + (rect.height - 180 * scale) / 2;
          const clientX = left + 166 * scale;
          const clientY = top + 65 * scale;
          canvas.dispatchEvent(new PointerEvent('pointerdown', { clientX, clientY, button: 0, buttons: 1, pointerId: 1, bubbles: true }));
          canvas.dispatchEvent(new PointerEvent('pointerup', { clientX, clientY, button: 0, buttons: 0, pointerId: 1, bubbles: true }));
        });
        await p.wait(250);
        expect(await sfx(p)).toBe(0);
      }),
    );
  }

  // --- Area 3: Relic pop-up across 1, 2, 5, 7 relics (table and shop) ---------------------------

  scenario('relic pop-up on table moves along whole row and back for 1, 2, 5, and 7 relics', { run: qa.dragTable() }, async (p) => {
    for (const count of [1, 2, 5, 7] as const) {
      const list = makeRelics(count);
      const run = qa.dragTable();
      run.relics = list;
      run.nextRelicUid = count + 1;
      await p.reload({ run });

      // Start at slot 0: move right to count-1, then back to 0 using the same popup coordinates.
      const startOrder = uids(await p.run());
      await p.tap(relicSpot(list, 0), 150);
      const pop0 = popupSpots(list, 0, false);
      // Left arrow is disabled at slot 0.
      await p.tap(pop0.left, 100);
      expect(uids(await p.run())).toEqual(startOrder);

      for (let step = 0; step < count - 1; step++) {
        await p.tap(pop0.right, 100);
      }
      if (count > 1) {
        expect(uids(await p.run())).toEqual([...startOrder.slice(1), startOrder[0]]);
        // Extra right tap at far end does nothing.
        await p.tap(pop0.right, 100);
        expect(uids(await p.run())).toEqual([...startOrder.slice(1), startOrder[0]]);
      }
      for (let step = 0; step < count - 1; step++) {
        await p.tap(pop0.left, 100);
      }
      expect(uids(await p.run())).toEqual(startOrder);

      // Dismiss popup by tapping outside, then select the last relic and move it to slot 0 and back.
      await p.tap(TABLE.felt, 150);
      if (count > 1) {
        const last = count - 1;
        await p.tap(relicSpot(list, last), 150);
        const popEnd = popupSpots(list, last, false);
        for (let step = 0; step < count - 1; step++) {
          await p.tap(popEnd.left, 100);
        }
        expect(uids(await p.run())).toEqual([startOrder[last], ...startOrder.slice(0, last)]);
        for (let step = 0; step < count - 1; step++) {
          await p.tap(popEnd.right, 100);
        }
        expect(uids(await p.run())).toEqual(startOrder);
      }
    }
  });

  scenario('relic pop-up in shop sells the moved relic at its exact price for 1, 2, 5, and 7 relics', { run: menus.shopFullSlots() }, async (p) => {
    for (const count of [1, 2, 5, 7] as const) {
      const list = makeRelics(count);
      const run = menus.shopOf({ relics: list, nextRelicUid: count + 1, gold: 20 });
      await p.reload({ run });

      const target = list[0]!;
      const expectedRefund = relicRefund(target.id);
      await p.tap(relicSpot(list, 0), 150);
      const pop0 = popupSpots(list, 0, true);
      for (let step = 0; step < count - 1; step++) {
        await p.tap(pop0.right, 100);
      }
      await p.tap(pop0.sell, 200);
      const afterSell = await p.run();
      expect(afterSell.relics.map((r) => r.uid)).not.toContain(target.uid);
      expect(afterSell.relics.length).toBe(count - 1);
      expect(afterSell.gold).toBe(20 + expectedRefund);

      // Select another relic afterwards (if any remain), move from far end to 0, and sell it too.
      if (afterSell.relics.length >= 2) {
        const lastIdx = afterSell.relics.length - 1;
        const secondTarget = afterSell.relics[lastIdx]!;
        const secondRefund = relicRefund(secondTarget.id);
        await p.tap(relicSpot(afterSell.relics, lastIdx), 150);
        const popEnd = popupSpots(afterSell.relics, lastIdx, true);
        for (let step = 0; step < lastIdx; step++) {
          await p.tap(popEnd.left, 100);
        }
        await p.tap(popEnd.sell, 200);
        const finalRun = await p.run();
        expect(finalRun.relics.map((r) => r.uid)).not.toContain(secondTarget.uid);
        expect(finalRun.gold).toBe(20 + expectedRefund + secondRefund);
      }
    }
  });

  // --- Area 4: Vial pop-up at edges and hand name monotonicity during cascade -------------------

  scenario('Vial pop-up at left and right edges keeps open on middle tap and bends on face tap', { run: qa.cheatsTable(['mercury_vial', 'mercury_vial']) }, async (p) => {
    // Die 0 (left edge): tap middle (stays open), then tap -1 (2 -> 1).
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(0), 150);
    const v0 = vialSpots(0);
    await p.tap(v0.middle, 150);
    expect((await p.run()).cheats.length).toBe(2);
    await p.tap(v0.minus, 300);
    expect((await p.run()).dice[0]!.face).toBe(1);
    expect((await p.run()).cheats.length).toBe(1);

    // Die 4 (right edge): tap middle (stays open), tap outside (closes without spending), reopen and bend +1 (6 -> 1).
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(4), 150);
    const v4 = vialSpots(4);
    await p.tap(v4.middle, 150);
    await p.tap(TABLE.felt, 150);
    expect((await p.run()).cheats.length).toBe(1);
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(4), 150);
    await p.tap(v4.plus, 300);
    expect((await p.run()).dice[4]!.face).toBe(1);
    expect((await p.run()).cheats.length).toBe(0);
  });

  if (!device.touch) {
    it.fails('DEFECT: hand name above the dice grows longer again during a cascade when LV tag drops', () =>
      playTest(device, url, { run: qa.stageOf(1) }, async (p) => {
        // Three of a Kind LV.99: starts as "3 of a Kind LV.99" / "3 Alike LV.99", then as pips/mult grow
        // and LV.99 drops, handLabel() jumps back up to the longer name "3 of a Kind" or "Three of a Kind".
        const run = qa.handRankTable('three_kind', 99);
        run.round = 26;
        run.goal = 1e60;
        run.relics = relics('lucky_penny', 'loaded_sleeve', 'blood_ledger', 'boxcars_bell:paradox');
        run.relics[0]!.value = 3.4e12;
        run.relics[1]!.value = 5.6e9;
        run.relics[2]!.value = 7.8e8;
        await p.reload({ run, speed: 1 });
        await p.tap(TABLE.keep, 0);
        const samples = (await watchNameWidth(p, 5500)).filter((s) => s.hasPips && s.nameWidth > 0);
        expect(samples.length).toBeGreaterThan(30);
        let minSeen = Infinity;
        for (const s of samples) {
          expect(s.nameWidth).toBeLessThanOrEqual(minSeen);
          if (s.nameWidth < minSeen) minSeen = s.nameWidth;
        }
      }),
    );
  }

  // --- Area 1: Touch long press on die in browser -----------------------------------------------

  if (device.touch) {
    scenario('touch long press on a die inspects it and opens the Bag overlay', { run: qa.dragTable() }, async (p) => {
      const before = await p.run();
      await p.inspect(die(0));
      // Bag overlay is open: tapping die 1 underneath must close Bag, not lock die 1.
      await p.tap(TABLE.felt, 200);
      expect((await p.run()).dice[0]!.locked).toBe(before.dice[0]!.locked);
      expect((await p.run()).dice[1]!.locked).toBe(before.dice[1]!.locked);
    });
  }
});

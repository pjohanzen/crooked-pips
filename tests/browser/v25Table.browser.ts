import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { BOSS_ORDER } from '../../src/engine/catalog';
import { applyAction } from '../../src/engine/runMachine';
import type { BossRuleId, RunState } from '../../src/types';
import { DEVICES, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { see } from './screenText';
import { MENU, OPTIONS, SHOP, STAGE, START_RUN, TABLE, collectButton, die } from './spots';
import * as v25 from './v25TableStates';

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined), 120_000);
afterAll(quit, 120_000);

const ROLL: Spot = [164, 163];
const FELT: Spot = [5, 90];
const BOSS_SKULL: Spot = [69, 22];
const PREVIEW: Spot = [171, 45];
const SEED_FIELD: Spot = [107, 165];
const TEST_SFX: Spot = [160, 126];
const MUTE: Spot = [214, 101];
const AUDIO_TAB: Spot = [104, 44];
const RESET_HINTS: Spot = [160, 122];
const TRAY = { x: 89, y: 56, w: 222, h: 51 };
/** Where die `i` of five has its top left corner, at rest. */
const dieCorner = (i: number): Spot => [104 + 42 * i, 70];

const RGB = {
  gold: [0xe8, 0xb5, 0x4a],
  goldHi: [0xff, 0xe3, 0x80],
  blood: [0x59, 0x15, 0x18],
  redHi: [0xff, 0x7a, 0x63],
  red: [0xd8, 0x47, 0x35],
  red700: [0x9e, 0x26, 0x20],
  amber700: [0xba, 0x7d, 0x24],
} as const;
type Colour = keyof typeof RGB;

async function count(p: Player, colour: Colour, x: number, y: number, w: number, h: number): Promise<number> {
  return amount((await watch(p, 0, [[x, y, w, h]]))[0]!.pixels[0]!, colour);
}

/** Waits for the stage screen to be ready before its PLAY ROUND button is tapped. */
async function stageReady(p: Player): Promise<void> {
  await see(p, 'PLAY ROUND');
}

/** How wide the first-run hint is: its gold frame runs along the top row of the screen. 0 when none shows. */
const hintWidth = (p: Player): Promise<number> => count(p, 'gold', 60, 0, 264, 1);

/**
 * The boss banner: a gold frame as wide as the tray, with the rule's name in red. The stage has the name in red there too,
 * but no frame, and the tray's own frame is grey.
 */
const bannerUp = async (p: Player): Promise<boolean> => {
  const [now] = await watch(p, 0, [[TRAY.x + 2, TRAY.y + 16, 1, 20], [TRAY.x + 20, TRAY.y, TRAY.w - 40, 20]]);
  return amount(now!.pixels[0]!, 'gold') === 20 && amount(now!.pixels[1]!, 'redHi') > 4;
};

/** Waits for the boss banner, and then until a press may take it away. */
async function awaitBanner(p: Player): Promise<void> {
  for (let i = 0; i < 40 && !(await bannerUp(p)); i++) await p.wait(50);
  expect(await bannerUp(p)).toBe(true);
  await p.wait(450);
}

interface Sample {
  /** The colours of these pixels of the game, as rrggbb. */
  pixels: string[][];
}

/** Reads parts of the game once per frame for `ms`, all of them from the same frame. */
function watch(p: Player, ms: number, parts: [x: number, y: number, w: number, h: number][]): Promise<Sample[]> {
  return p.page.evaluate(
    async ([time, rects]) => {
      const c = document.querySelector('canvas')!;
      const scale = Math.floor(Math.min(c.width / 320, c.height / 180));
      const left = (c.width - 320 * scale) >> 1;
      const top = (c.height - 180 * scale) >> 1;
      const copy = new OffscreenCanvas(320, 180).getContext('2d', { willReadFrequently: true })!;
      copy.imageSmoothingEnabled = false;
      const out: { pixels: string[][] }[] = [];
      const end = performance.now() + time;
      do {
        copy.drawImage(c, left, top, 320 * scale, 180 * scale, 0, 0, 320, 180);
        out.push({
          pixels: rects.map(([x, y, w, h]) => {
            const { data } = copy.getImageData(x, y, w, h);
            const colours: string[] = [];
            for (let i = 0; i < data.length; i += 4) {
              colours.push(((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!).toString(16).padStart(6, '0'));
            }
            return colours;
          }),
        });
        await new Promise(requestAnimationFrame);
      } while (performance.now() < end);
      return out;
    },
    [ms, parts] as const,
  );
}

const hex = (colour: Colour): string => RGB[colour].map((v) => v.toString(16).padStart(2, '0')).join('');
const amount = (pixels: string[], ...colours: Colour[]): number => {
  const wanted = colours.map(hex);
  return pixels.filter((c) => wanted.includes(c)).length;
};

/** Shows a tooltip: hovering with a mouse, a finger held down on touch. */
async function peek(p: Player, touch: boolean, spot: Spot, name: string): Promise<void> {
  if (!touch) {
    await p.hover(spot);
    await p.wait(400);
    await p.shot(name);
    return;
  }
  const pressing = p.tap(spot, 100, 800);
  await p.wait(600);
  await p.shot(name);
  await pressing;
}

/** Keeps the hand and checks that the game scored exactly what the engine says. */
async function keepLikeEngine(p: Player): Promise<RunState> {
  const before = await p.run();
  const expected = applyAction(before, { type: 'KEEP' }).state;
  await p.tap(TABLE.keep, 200);
  const after = await p.until((r) => r.stats.handsPlayed === before.stats.handsPlayed + 1);
  expect([after.score, after.gold, after.heat.value, after.phase, after.handsLeft]).toEqual([
    expected.score,
    expected.gold,
    expected.heat.value,
    expected.phase,
    expected.handsLeft,
  ]);
  return after;
}

// --- Gamepad ---------------------------------------------------------------------------------------

const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;
type PadButton = keyof typeof PAD;
interface StubPad {
  buttons: { pressed: boolean; touched: boolean; value: number }[];
}

/** Resolves after the page has drawn two frames, so the game has polled the pad while it was in this state. */
const nextFrames = (p: Player): Promise<void> =>
  p.page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

/** Plugs in a standard gamepad, with nothing pressed. */
async function plugPad(p: Player): Promise<void> {
  await p.page.evaluate(() => {
    const pad = {
      id: 'stub',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    (window as unknown as { pad: StubPad }).pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad], configurable: true });
  });
  await p.wait(150);
  await nextFrames(p);
}

async function press(p: Player, button: PadButton, settle = 200): Promise<void> {
  const set = (down: boolean): Promise<void> =>
    p.page.evaluate(
      ([i, d]) => {
        const b = (window as unknown as { pad: StubPad }).pad.buttons[i]!;
        b.pressed = d;
        b.value = d ? 1 : 0;
      },
      [PAD[button], down] as const,
    );
  await set(true);
  await nextFrames(p);
  await set(false);
  await p.wait(settle);
}

async function presses(p: Player, buttons: PadButton[], settle = 150): Promise<void> {
  for (const b of buttons) await press(p, b, settle);
}

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));

  describe('boss rules', () => {
    // Each rule from the stage: banner, roll, marks and tooltip, and a Keep the engine agrees with.
    it.each(BOSS_ORDER)('%s from the stage to the first Keep', (rule: BossRuleId) =>
      playTest(device, url, { run: v25.bossStage(rule) }, async (p) => {
        await stageReady(p);
        await p.tap(STAGE.play, 100);
        await awaitBanner(p);
        await p.shot(`boss_${rule}_banner`);
        const stage = await p.run();
        expect(stage.phase).toBe('playing');
        // The tap that skips the banner does nothing else.
        await p.tap(FELT, 120);
        expect(await bannerUp(p)).toBe(false);
        await p.wait(1200);
        const dealt = await p.run();
        expect(dealt.rolled).toBe(false);

        await p.tap(ROLL, 100);
        const rolled = await p.until((r) => r.rolled);
        const expected = applyAction(dealt, { type: 'ROLL' }).state;
        expect(rolled.dice).toEqual(expected.dice);
        expect([rolled.gold, rolled.heat.value, rolled.rerollsLeft]).toEqual([expected.gold, expected.heat.value, expected.rerollsLeft]);
        await p.wait(1200);
        await p.shot(`boss_${rule}_table`);
        if (!device.touch) {
          await peek(p, false, die(0), `boss_${rule}_die_tip`);
          await peek(p, false, BOSS_SKULL, `boss_${rule}_skull_tip`);
        }
        // A reroll, where the rule allows one, and then the Keep.
        const rerolled = applyAction(rolled, { type: 'ROLL' });
        if (rerolled.events[0]?.type !== 'denied') {
          await p.tap(ROLL, 100);
          const after = await p.until((r) => r.rerollsLeft !== rolled.rerollsLeft || r.gold !== rolled.gold);
          expect([after.gold, after.heat.value]).toEqual([rerolled.state.gold, rerolled.state.heat.value]);
          await p.wait(1200);
        }
        await keepLikeEngine(p);
        await p.wait(2500);
        await p.shot(`boss_${rule}_kept`);
      }),
    );

    scenario('the boss banner goes by itself after a while', { run: v25.bossStage('boss_even_ban') }, async (p) => {
      await stageReady(p);
      await p.tap(STAGE.play, 100);
      await awaitBanner(p);
      expect((await p.run()).rolled).toBe(false);
      // It leaves on its own, even while the frame loop is busy.
      for (let i = 0; i < 80 && (await bannerUp(p)); i++) await p.wait(100);
      expect(await bannerUp(p)).toBe(false);
      expect((await p.run()).rolled).toBe(false);
    });

    scenario('a double-click on PLAY leaves the boss banner up', { run: v25.bossStage('boss_even_ban') }, async (p) => {
      await stageReady(p);
      // The second click comes while the table opens. Real input events are too slow for that on a busy computer.
      await p.page.evaluate(async ([x, y]) => {
        const c = document.querySelector('canvas')!;
        const ratio = c.width / c.getBoundingClientRect().width;
        const scale = Math.floor(Math.min(c.width / 320, c.height / 180));
        const clientX = (((c.width - 320 * scale) >> 1) + x * scale) / ratio;
        const clientY = (((c.height - 180 * scale) >> 1) + y * scale) / ratio;
        const click = (): void => {
          const at = { clientX, clientY, button: 0, pointerId: 1, bubbles: true };
          c.setPointerCapture = () => {};
          c.dispatchEvent(new PointerEvent('pointerdown', { ...at, buttons: 1 }));
          c.dispatchEvent(new PointerEvent('pointerup', { ...at, buttons: 0 }));
        };
        click();
        for (let i = 0; i < 3; i++) {
          await new Promise((done) => setTimeout(done, i === 0 ? 240 : 60));
          click();
        }
      }, STAGE.play);
      await p.wait(400);
      expect((await p.run()).phase).toBe('playing');
      await awaitBanner(p);
    });

    scenario('a tap on the banner does not press the die under it', { run: v25.bossStage('boss_even_ban') }, async (p) => {
      await stageReady(p);
      await p.tap(STAGE.play, 100);
      await awaitBanner(p);
      await p.tap(die(2), 150);
      expect(await bannerUp(p)).toBe(false);
      // A refused press says why, in red, where the hand's name stands.
      expect(await count(p, 'redHi', 92, 40, 158, 10)).toBe(0);
    });

    scenario('a tap that skips the banner does not hurry the curse after it', { run: v25.bossStage('boss_croupier_curse') }, async (p) => {
      await p.reload({ speed: 1 });
      await stageReady(p);
      await p.tap(STAGE.play, 100);
      await awaitBanner(p);
      await p.tap(FELT, 250);
      expect(await bannerUp(p)).toBe(false);
      // ROLL is dim until the curse has been shown, for three quarters of a second.
      const roll = async (): Promise<number> => count(p, 'red', 139, 155, 50, 16);
      expect(await roll()).toBe(0);
      await p.wait(900);
      expect(await roll()).toBeGreaterThan(100);
    });

    scenario('Even Ban marks 2, 4 and 6, and never while the dice roll', { run: v25.bossTable('boss_even_ban', ['ivory:2', 'ivory:1', 'ivory:4', 'ivory:3', 'ivory:6']) }, async (p) => {
      await p.reload({ speed: 1 });
      const corners = [0, 1, 2, 3, 4].map((i): [number, number, number, number] => [...dieCorner(i), 8, 8]);
      const marks = (sample: Sample): string => sample.pixels.map((part) => (amount(part, 'blood') > 10 ? 'x' : '.')).join('');
      expect(marks((await watch(p, 0, corners))[0]!)).toBe('x.x.x');
      await p.shot('even_ban_marks');
      const frames = watch(p, 3000, corners);
      await p.tap(ROLL, 0);
      const seen = (await frames).map(marks);
      const { dice } = await p.run();
      const after = dice.map((d) => (d.face !== 'special' && d.face % 2 === 0 ? 'x' : '.')).join('');
      // Marked, then bare while they roll, then marked by the new faces. Nothing in between.
      const steps = seen.filter((m, i) => m !== seen[i - 1]);
      expect(steps).toEqual(after === '.....' ? ['x.x.x', '.....'] : ['x.x.x', '.....', after]);
      await keepLikeEngine(p);
    });

    scenario('Odd Ban marks 1, 3 and 5', { run: v25.bossTable('boss_odd_ban', ['ivory:2', 'ivory:1', 'ivory:5', 'ivory:3', 'ivory:6']) }, async (p) => {
      const marked = await Promise.all([0, 1, 2, 3, 4].map(async (i) => (await count(p, 'blood', ...dieCorner(i), 8, 8)) > 10));
      expect(marked).toEqual([false, true, true, true, false]);
      if (!device.touch) await peek(p, false, die(2), 'odd_ban_tip');
      await keepLikeEngine(p);
    });

    scenario('Silenced High mutes the leftmost highest die', { run: v25.bossTable('boss_silenced_high', ['ivory:2', 'ivory:6', 'ivory:3', 'ivory:6', 'ivory:1']) }, async (p) => {
      const muted = await Promise.all(
        [0, 1, 2, 3, 4].map(async (i) => {
          const [x, y] = dieCorner(i);
          return (await count(p, 'redHi', x - 1, y - 1, 13, 10)) > 2;
        }),
      );
      expect(muted).toEqual([false, true, false, false, false]);
      await p.shot('silenced_marks');
      if (!device.touch) await peek(p, false, die(1), 'silenced_tip');
      // Moved to the right of its twin, the other 6 is silenced.
      await p.drag(die(1), die(4));
      const moved = await p.run();
      const ids = moved.dice.map((d) => d.id);
      expect(ids.indexOf(2)).toBe(4);
      await p.wait(400);
      const after = await Promise.all(
        [0, 1, 2, 3, 4].map(async (i) => {
          const [x, y] = dieCorner(i);
          return (await count(p, 'redHi', x - 1, y - 1, 13, 10)) > 2;
        }),
      );
      expect(after.indexOf(true)).toBe(ids.indexOf(4));
      await keepLikeEngine(p);
    });

    scenario('SILENCED comes up over the die it is about', { run: v25.bossTable('boss_silenced_high', ['ivory:6', 'ivory:6', 'ivory:2', 'ivory:3', 'ivory:1']) }, async (p) => {
      await p.reload({ speed: 1 });
      // The label is the only grey one. It is wider than a die, so look on both sides of the first and the third.
      const frames = watch(p, 2500, [[91, 60, 50, 9], [175, 60, 50, 9]]);
      await p.tap(TABLE.keep, 700);
      await p.shot('silenced_label');
      const seen = await frames;
      const most = (part: number): number => Math.max(...seen.map((f) => f.pixels[part]!.filter((c) => c === '28324a').length));
      expect(most(0)).toBeGreaterThan(50);
      expect(most(1)).toBe(0);
    });

    scenario('No Repeats tags a hand kept before and scores it like the engine', { run: v25.repeatTable() }, async (p) => {
      expect(await count(p, 'redHi', 150, 38, 100, 10)).toBeGreaterThan(5);
      await p.shot('no_repeats_preview');
      if (!device.touch) await peek(p, false, PREVIEW, 'no_repeats_tip');
      const kept = await keepLikeEngine(p);
      expect(kept.phase).toBe('playing');
    });

    scenario('No Repeats: a hand the halving keeps under the goal does not break it', { run: v25.repeatTable({ score: 0 }) }, async (p) => {
      const run = await p.run();
      const { state } = applyAction(run, { type: 'KEEP' });
      // Set the goal between the halved and the whole score of this hand.
      const goal = state.score + 1;
      await p.reload({ run: { ...run, goal } });
      // The score bar never fills up on the way: green is the colour of a goal reached.
      const bar = watch(p, 3000, [[14, 69, 58, 4]]);
      const after = await keepLikeEngine(p);
      expect(after.phase).toBe('playing');
      const green = (await bar).map((f) => f.pixels[0]!.filter((c) => ['48b884', '84e8b6', '267d58'].includes(c)).length);
      expect(Math.max(...green)).toBe(0);
      await p.shot('no_repeats_short');
    });

    scenario('Cold Start: relics sleep on the first hand only', { run: v25.bossTable('boss_cold_start', ['ivory:6', 'ivory:6', 'ivory:1', 'ivory:3', 'ivory:4']) }, async (p) => {
      await p.shot('cold_start_asleep');
      if (!device.touch) await peek(p, false, [109, 21], 'cold_start_relic_tip');
      await keepLikeEngine(p);
      await p.wait(2500);
      await p.shot('cold_start_awake');
    });
  });

  describe('first run', () => {
    scenario('three hints in a first run from an empty profile, once', { profile: {} }, async (p) => {
      await p.tap(MENU.play, 700);
      await p.tap(SEED_FIELD, 200);
      await p.page.keyboard.type('HINT0000');
      await p.tap(START_RUN, 900);
      await stageReady(p);
      await p.tap(STAGE.play, 900);
      // The help no longer opens by itself, and nothing is hinted before the first roll.
      expect(await hintWidth(p)).toBe(0);
      await p.shot('hint_none_yet');
      await p.tap(ROLL, 900);
      const rollHint = await hintWidth(p);
      expect(rollHint).toBeGreaterThan(100);
      await p.shot('hint_roll');
      await p.tap(TABLE.keep, 300);
      const keepHint = await hintWidth(p);
      expect(keepHint).toBeGreaterThan(80);
      expect(keepHint).not.toBe(rollHint);
      await p.shot('hint_keep');
      await p.until((r) => r.stats.handsPlayed === 1);
      // The hint lasts three seconds; sample it while there is room for a slow frame.
      await p.wait(1000);
      expect(await hintWidth(p)).toBe(keepHint);
      await p.tap(ROLL, 300);
      expect(await hintWidth(p)).toBe(keepHint);
      await p.wait(3500);
      expect(await hintWidth(p)).toBe(0);
      await p.tap(TABLE.keep, 300);
      const cleared = await p.until((r) => r.phase === 'round_clear');
      await p.wait(1500);
      expect(await hintWidth(p)).toBe(0);
      await p.tap(collectButton(cleared.payout), 900);
      await p.until((r) => r.phase === 'shop');
      const shopHint = await hintWidth(p);
      expect(shopHint).toBeGreaterThan(80);
      expect([rollHint, keepHint]).not.toContain(shopHint);
      await p.shot('hint_shop');
      expect((await p.profile()).onboardingDone).toBe(false);
      await p.tap(SHOP.next, 900);
      await p.until((r) => r.phase === 'stage');
      expect((await p.profile()).onboardingDone).toBe(true);
      await stageReady(p);
      await p.tap(STAGE.play, 900);
      await p.tap(ROLL, 900);
      expect(await hintWidth(p)).toBe(0);
    });

    scenario('a returning player sees no hints', { run: v25.clearingTable(), profile: { runs: 4 } }, async (p) => {
      expect(await hintWidth(p)).toBe(0);
      await p.tap(TABLE.keep, 300);
      expect(await hintWidth(p)).toBe(0);
    });

    scenario('RESET HINTS brings the hints and the rotate hint back', { profile: { runs: 4 } }, async (p) => {
      await p.tap(MENU.options, 500);
      await p.tap(OPTIONS.game, 300);
      await p.tap(RESET_HINTS, 300);
      await p.shot('options_reset_hints');
      expect((await p.profile()).onboardingDone).toBe(false);
      const settings = await p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.settings') ?? '{}'));
      expect(settings.rotateHint).toBe(true);
    });
  });

  describe('options', () => {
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

    scenario('TEST SFX plays on the first tap that opened the sound, and not when muted', { profile: { runs: 4 } }, async (p) => {
      await listen(p);
      await p.tap(MENU.options, 500);
      await p.shot('options_audio');
      const before = await started(p);
      await p.tap(TEST_SFX, 900);
      expect((await started(p)) - before).toBeGreaterThanOrEqual(6);
      await p.tap(MUTE, 300);
      const muted = await started(p);
      await p.tap(TEST_SFX, 900);
      expect(await started(p)).toBe(muted);
      await p.shot('options_audio_muted');
      await p.tap([156, 44], 300);
      await p.shot('options_video');
      await p.tap(OPTIONS.game, 300);
      await p.shot('options_game');
    });
  });

  describe('living table', () => {
    scenario('a hot and a blazing table', { run: v25.heatTable(62) }, async (p) => {
      // The border breathes between two colours of the tier.
      const border = async (a: Colour, b: Colour): Promise<number> =>
        amount((await watch(p, 0, [[0, 179, 320, 1]]))[0]!.pixels[0]!, a, b);
      expect(await border('gold', 'amber700')).toBe(320);
      await p.shot('table_hot');
      await p.reload({ run: v25.heatTable(90) });
      await p.shot('table_blazing');
      expect(await border('red', 'red700')).toBe(320);
    });
  });

  describe('gamepad', () => {
    scenario('a round from the menu without a mouse', { profile: { runs: 4 } }, async (p) => {
      await plugPad(p);
      await press(p, 'A', 200);
      await see(p, 'START RUN');
      await p.shot('pad_new_run');
      // Below the first deck is the way back. START RUN is at the other end of that row, after the seed.
      await presses(p, ['DOWN', 'RIGHT', 'RIGHT']);
      await p.shot('pad_new_run_start');
      await press(p, 'A', 200);
      const stage = await p.until((r) => r.phase === 'stage');
      expect(stage.phase).toBe('stage');
      await p.shot('pad_stage');
      await see(p, 'PLAY ROUND');
      await press(p, 'A', 300);
      await p.until((r) => r.phase === 'playing');
      await press(p, 'X', 1200);
      const rolled = await p.until((r) => r.rolled);
      await p.shot('pad_table_die');
      await press(p, 'A', 300);
      const locked = await p.run();
      expect(locked.dice.filter((d) => d.locked)).toHaveLength(1);
      await press(p, 'RIGHT');
      await press(p, 'A', 300);
      expect((await p.run()).dice.filter((d) => d.locked)).toHaveLength(2);
      // A hand that clears the round opens the payout card instead of the next hand; reroll until Keep leaves the table open.
      for (let i = 0; i <= 3; i++) {
        const current = await p.run();
        if (current.rerollsLeft <= 0 || applyAction(current, { type: 'KEEP' }).state.phase === 'playing') break;
        await press(p, 'X', 500);
      }
      expect(applyAction(await p.run(), { type: 'KEEP' }).state.phase).toBe('playing');
      await presses(p, ['UP', 'UP']);
      await p.shot('pad_table_relic_row');
      await presses(p, ['DOWN', 'DOWN', 'DOWN']);
      await p.shot('pad_table_cheat_row');
      await presses(p, ['DOWN']);
      await p.shot('pad_table_buttons');
      await press(p, 'Y', 300);
      await p.until((r) => r.stats.handsPlayed === rolled.stats.handsPlayed + 1);
      // Start pauses and resumes.
      await p.wait(2500);
      await press(p, 'START', 400);
      await p.shot('pad_pause');
      await press(p, 'START', 400);
      // The hand before it may still be counting; a press rushes that and the next one rolls.
      for (let i = 0; i < 20 && !(await p.run()).rolled; i++) await press(p, 'X', 300);
      expect((await p.run()).rolled).toBe(true);
    });

    scenario('a cheat that needs a die', { run: v25.cheatTable('mercury_vial') }, async (p) => {
      await plugPad(p);
      // The first press only shows where the pad is: on the first die.
      await presses(p, ['DOWN', 'DOWN', 'RIGHT']);
      await p.shot('pad_cheat');
      await press(p, 'A', 300);
      await p.shot('pad_cheat_target');
      await press(p, 'A', 400);
      await p.shot('pad_cheat_bend');
      await press(p, 'A', 600);
      const run = await p.run();
      expect(run.cheats).toEqual([]);
      expect(run.dice[0]!.face).not.toBe(2);
    });

    scenario('payout card, shop, Forge and the next stage', { run: v25.clearingTable() }, async (p) => {
      await plugPad(p);
      await press(p, 'Y', 300);
      await p.until((r) => r.phase === 'round_clear');
      await p.wait(2500);
      await p.shot('pad_payout');
      await press(p, 'A', 900);
      await p.until((r) => r.phase === 'shop');
      await p.shot('pad_shop');
      // X and Y do nothing here.
      await press(p, 'X');
      await press(p, 'Y');
      expect((await p.run()).phase).toBe('shop');
      await presses(p, ['DOWN', 'DOWN', 'DOWN', 'RIGHT']);
      await p.shot('pad_shop_forge');
      await press(p, 'A', 600);
      await p.shot('pad_forge');
      await press(p, 'B', 600);
      await presses(p, ['RIGHT']);
      await press(p, 'A', 900);
      await p.until((r) => r.phase === 'stage');
    });

    scenario('a bust to the summary and back to the menu', { run: v25.bustTable() }, async (p) => {
      await plugPad(p);
      await press(p, 'Y', 300);
      for (let i = 0; i < 60 && (await p.hasRun()); i++) await p.wait(100);
      expect(await p.hasRun()).toBe(false);
      await p.wait(2500);
      await p.shot('pad_summary');
      await press(p, 'RIGHT');
      await press(p, 'A', 900);
      await p.shot('pad_menu_after');
    });

    scenario('mouse and keyboard take over from the pad and back', { run: v25.cheatTable('mercury_vial') }, async (p) => {
      await plugPad(p);
      await press(p, 'RIGHT');
      await p.shot('pad_focus');
      await p.hover([200, 120]);
      await p.wait(200);
      await p.shot('pad_mouse_took_over');
      await p.key('2', 300);
      const keyed = await p.run();
      expect(keyed.dice[1]!.locked).toBe(true);
      expect(keyed.dice.filter((d) => d.locked)).toHaveLength(1);
      await press(p, 'A', 300);
      // The pad comes back on the die the keyboard last used, and its first A only shows where that is.
      expect(await p.run()).toEqual(keyed);
      await press(p, 'A', 300);
      const unlocked = await p.run();
      expect(unlocked.dice[1]!.locked).toBe(false);
      expect(unlocked.dice.filter((d) => d.locked)).toHaveLength(0);
    });
  });

  if (device.touch) {
    describe('portrait hint', () => {
      /** The bar's box on the window canvas in CSS pixels, or null. */
      const bar = (p: Player): Promise<{ x: number; y: number; w: number; h: number; gameTop: number; gameBottom: number } | null> =>
        p.page.evaluate(() => {
          const c = document.querySelector('canvas')!;
          const scale = Math.floor(Math.min(c.width / 320, c.height / 180));
          const top = (c.height - 180 * scale) >> 1;
          const bottom = top + 180 * scale;
          const copy = new OffscreenCanvas(c.width, c.height).getContext('2d', { willReadFrequently: true })!;
          copy.drawImage(c, 0, 0);
          const data = copy.getImageData(0, 0, c.width, c.height).data;
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -1;
          let maxY = -1;
          for (let y = 0; y < c.height; y++) {
            if (y >= top && y < bottom) continue;
            for (let x = 0; x < c.width; x++) {
              const i = (y * c.width + x) * 4;
              if (data[i] === 0xe8 && data[i + 1] === 0xb5 && data[i + 2] === 0x4a) {
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
                minY = Math.min(minY, y);
                maxY = Math.max(maxY, y);
              }
            }
          }
          if (maxX < 0) return null;
          const k = c.getBoundingClientRect().width / c.width;
          return { x: minX * k, y: minY * k, w: (maxX - minX + 1) * k, h: (maxY - minY + 1) * k, gameTop: top * k, gameBottom: bottom * k };
        });

      scenario('shows below the game, and a tap on it hides it for good and does nothing else', { profile: { runs: 4 } }, async (p) => {
        const box = await bar(p);
        expect(box).not.toBeNull();
        expect(box!.y).toBeGreaterThanOrEqual(box!.gameBottom);
        await p.shot('portrait_hint');
        // Over an open pop-up, which a tap outside it would close.
        await p.tap(MENU.options, 500);
        await p.tap(AUDIO_TAB, 200);
        const finger = await p.page.context().newCDPSession(p.page);
        const at = { x: box!.x + box!.w / 2, y: box!.y + box!.h / 2 };
        await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
        await p.wait(50);
        await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await p.wait(400);
        expect(await bar(p)).toBeNull();
        // Still in the options: the mute switch is there to press.
        await p.tap(MUTE, 300);
        const settings = await p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.settings') ?? '{}'));
        expect([settings.rotateHint, settings.muted]).toEqual([false, true]);
        await p.page.reload({ waitUntil: 'networkidle' });
        await p.wait(1200);
        expect(await bar(p)).toBeNull();
      });

      it('never shows on a phone held sideways', async () => {
        const sideways = { ...device, options: { ...device.options, viewport: { width: 915, height: 412 } } };
        await playTest(sideways, url, { profile: { runs: 4 } }, async (p) => {
          expect(await bar(p)).toBeNull();
          await p.shot('landscape_no_hint');
        });
      });
    });
  }
});

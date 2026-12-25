import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CDPSession, Dialog, Frame, Page } from 'playwright-core';
import { DECK_ORDER } from '../../src/engine/catalog';
import { decodeSave, encodeSave } from '../../src/platform/saveCodec';
import { defaultProfile, type Profile } from '../../src/save/storage';
import type { RunState } from '../../src/types';
import { startItchServers, type ItchServers } from './itchServer';
import { DEVICES, launch, quit, type Device, type Spot } from './player';
import { MENU, OPTIONS, STAGE, START_RUN, TABLE } from './spots';

const RUN_KEY = 'crooked-pips.run';
const SETTINGS_KEY = 'crooked-pips.settings';
const PROFILE_KEY = 'crooked-pips.profile';
const CONTINUE: Spot = [160, 108];
const ROLL: Spot = [164, 163];
const EXPORT_SAVE: Spot = [117, 136];
const IMPORT_SAVE: Spot = [203, 136];
const IMPORT_PASTE: Spot = [88, 133];
const IMPORT_BOX: Spot = [160, 108];
const IMPORT_APPLY: Spot = [160, 133];
const IMPORT_CANCEL: Spot = [232, 133];
const MENU_MS = 1200;
/** The wipe to the table and the deal. Nothing can be rolled before, and some players here have no saved 4X. */
const DEAL_MS = 1300;
const FAST_SETTINGS = { sfx: 0.7, music: 0.5, muted: false, crt: false, integerScale: true, speed: 4, shake: true };

const seededProfile = JSON.stringify({
  runs: 5,
  wins: 2,
  bestRound: 6,
  bestScore: 12_000,
  bestRank: 'full_house',
  dice: ['ivory', 'steel'],
  relics: ['magnet'],
  cheats: [],
  meta: { feats: ['first_hand'], unlockAll: false },
  onboardingDone: true,
});

function importedProfile(): Profile {
  const cleared = Object.fromEntries(
    DECK_ORDER.map((deck) => [
      deck,
      deck === 'street_hustler' ? ['ivory', 'mint'] : deck === 'high_roller' ? ['gold', 'cursed'] : [],
    ]),
  ) as unknown as Profile['cleared'];
  return {
    ...defaultProfile(),
    dice: ['ivory', 'mint', 'cursed'],
    relics: ['magnet', 'crown', 'blood_ledger'],
    cheats: ['mercury_vial', 'rigged_coupon'],
    runs: 17,
    wins: 4,
    bestRound: 7,
    bestScore: 88_888,
    bestRank: 'four_kind',
    cleared,
    meta: { feats: ['big_hand', 'win_mint'], unlockAll: true },
    onboardingDone: true,
    daily: {
      records: [{ date: '2026-12-25', bestScore: 54_321, cleared: true, roundReached: 8, attempts: 1 }],
      dailyStreak: 2,
      lastPlayed: '2026-12-25',
    },
  };
}

let servers: ItchServers;

beforeAll(async () => {
  servers = await startItchServers();
  await launch();
});

afterAll(async () => {
  await quit();
  await servers?.close();
});

interface Session {
  page: Page;
  finger: CDPSession | null;
  problems: string[];
  toClient: (spot: Spot) => { x: number; y: number };
  close(): Promise<void>;
}

async function openSession(device: Device): Promise<Session> {
  const context = await (await launch()).newContext(device.options);
  const page = await context.newPage();
  const { width, height } = device.options.viewport!;
  const ratio = device.options.deviceScaleFactor ?? 1;
  const scale = Math.floor(Math.min((width * ratio) / 320, (height * ratio) / 180)) / ratio;
  const left = (width - 320 * scale) / 2;
  const top = (height - 180 * scale) / 2;
  const finger = device.touch ? await context.newCDPSession(page) : null;
  const problems: string[] = [];

  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`failed: ${r.url()}`));
  page.on('response', (r) => {
    if (r.status() === 404) problems.push(`404: ${r.url()}`);
    if (r.url().startsWith(new URL(servers.gameBaseUrl).origin) && !r.url().startsWith(servers.gameBaseUrl)) {
      problems.push(`outside mount: ${r.url()}`);
    }
  });

  return {
    page,
    finger,
    problems,
    toClient: ([x, y]) => ({ x: left + x * scale, y: top + y * scale }),
    close: () => context.close(),
  };
}

async function tap(session: Session, device: Device, spot: Spot, settle = 350): Promise<void> {
  const point = session.toClient(spot);
  if (device.touch) {
    await session.finger?.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await session.page.waitForTimeout(40);
    await session.finger?.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await session.page.mouse.move(point.x, point.y);
    await session.page.waitForTimeout(40);
    await session.page.mouse.down();
    await session.page.waitForTimeout(40);
    await session.page.mouse.up();
  }
  await session.page.waitForTimeout(settle);
}

async function sampleViewport(page: Page): Promise<number[]> {
  const png = await page.screenshot({ type: 'png' });
  return page.evaluate(async (base64) => {
    const res = await fetch(`data:image/png;base64,${base64}`);
    const bmp = await createImageBitmap(await res.blob());
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Missing 2d context');
    ctx.drawImage(bmp, 0, 0);
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const sample: number[] = [];
    const stepX = Math.max(1, Math.floor(width / 32));
    const stepY = Math.max(1, Math.floor(height / 24));
    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        const i = (y * width + x) * 4;
        sample.push((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      }
    }
    bmp.close();
    return sample;
  }, png.toString('base64'));
}

function countDistinct(pixels: number[]): number {
  return new Set(pixels).size;
}

function countDiff(a: number[], b: number[]): number {
  let diff = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) diff++;
  }
  return diff;
}

async function readRun(target: Page | Frame): Promise<RunState | null> {
  return target.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as RunState) : null;
  }, RUN_KEY);
}

async function untilRun(target: Page | Frame, page: Page, test: (run: RunState) => boolean): Promise<RunState> {
  for (let i = 0; i < 90; i++) {
    const run = await readRun(target);
    if (run && test(run)) return run;
    await page.waitForTimeout(100);
  }
  throw new Error(`Run did not reach expected state. Phase: ${(await readRun(target))?.phase ?? 'none'}`);
}

async function waitForGameFrame(page: Page, gameBaseUrl: string): Promise<Frame> {
  for (let i = 0; i < 100; i++) {
    const frame = page.frames().find((f) => f.url().startsWith(gameBaseUrl));
    if (frame) return frame;
    await page.waitForTimeout(50);
  }
  throw new Error('Game iframe did not load.');
}

const CELL = { w: 6, h: 8 };
const EXTRA = ["'", '"', '×', '·', '=', '#', '<', '>', '_'];

interface FrameGlyph {
  cell: number;
  x: number;
  y: number;
}

type SpyWindow = Window & { glyphs?: FrameGlyph[] };

/** Notes every letter drawn in one frame, inside the game iframe. */
function spyGlyphs({ w, h }: { w: number; h: number }): void {
  const page = window as SpyWindow;
  if (page.glyphs) return;
  page.glyphs = [];
  let frame: FrameGlyph[] = [];
  const draw = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void;
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
    const [source, sx, sy, sw, sh, x, y] = args as [HTMLCanvasElement, ...number[]];
    if (args.length === 9 && sw === w && sh === h) {
      frame.push({ cell: (sy! / h) * (source.width / w) + sx! / w, x: x!, y: y! });
    }
    draw.apply(this, args);
  };
  const next = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (run) =>
    next((now) => {
      frame = [];
      run(now);
      page.glyphs = frame;
    });
}

async function readFrameScreen(page: Page, frame: Frame): Promise<string[]> {
  await frame.evaluate(spyGlyphs, CELL);
  await page.waitForTimeout(80);
  const [glyphs, order] = await frame.evaluate(async () => {
    const response = await fetch('assets/crooked_pips/sprites/ui/font/bitmap_font_6x8.json');
    const font = (await response.json()) as { order: string[] };
    return [(window as SpyWindow).glyphs ?? [], font.order] as const;
  });
  const chars = [...order, ...EXTRA];
  const rows = new Map<number, Map<number, string>>();
  for (const { cell, x, y } of glyphs) {
    if (!rows.has(y)) rows.set(y, new Map());
    rows.get(y)!.set(x, chars[cell] ?? '?');
  }
  const lines: string[] = [];
  for (const [, row] of rows) {
    for (const start of [...row.keys()].sort((a, b) => a - b)) {
      if (row.has(start - CELL.w) || row.has(start - 2 * CELL.w)) continue;
      let text = '';
      for (let x = start; row.has(x) || row.has(x + CELL.w); x += CELL.w) text += row.get(x) ?? ' ';
      lines.push(text);
    }
  }
  return [...new Set(lines)];
}

async function seeInFrame(page: Page, frame: Frame, text: string, ms = 2000): Promise<string[]> {
  const end = Date.now() + ms;
  let lines: string[] = [];
  while (Date.now() < end) {
    lines = await readFrameScreen(page, frame);
    if (lines.some((line) => line.toUpperCase().includes(text.toUpperCase()))) return lines;
    await page.waitForTimeout(60);
  }
  throw new Error(`Never saw "${text}". On screen: ${lines.join(' | ')}`);
}

describe.concurrent.each(DEVICES)('$name', (device) => {
  it('starts from /nested/game/ and /nested/game/index.html without errors or stray requests', async () => {
    for (const url of [servers.gameBaseUrl, `${servers.gameBaseUrl}index.html`]) {
      const session = await openSession(device);
      try {
        await session.page.goto(url, { waitUntil: 'networkidle' });
        await session.page.waitForTimeout(MENU_MS);
        expect(session.problems).toEqual([]);
        const pixels = await sampleViewport(session.page);
        expect(countDistinct(pixels)).toBeGreaterThan(8);
      } finally {
        await session.close();
      }
    }
  });

  it('plays a round from a new run, rolls, keeps, reloads and continues', async () => {
    const session = await openSession(device);
    try {
      await session.page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [SETTINGS_KEY, JSON.stringify(FAST_SETTINGS)] as const,
      );
      await session.page.goto(servers.gameBaseUrl, { waitUntil: 'networkidle' });
      await session.page.waitForTimeout(MENU_MS);

      await tap(session, device, MENU.play, 700);
      await tap(session, device, START_RUN, 900);
      expect((await readRun(session.page))?.phase).toBe('stage');

      await tap(session, device, STAGE.play, DEAL_MS);
      const playing = await readRun(session.page);
      expect(playing?.phase).toBe('playing');

      await tap(session, device, ROLL, 700);
      const rolled = await readRun(session.page);
      expect(rolled?.rolled).toBe(true);

      await tap(session, device, TABLE.keep, 400);
      const kept = await untilRun(session.page, session.page, (r) => r.stats.handsPlayed >= 1 || r.phase !== 'playing');
      expect(kept.score).toBeGreaterThan(0);

      await session.page.reload({ waitUntil: 'networkidle' });
      await session.page.waitForTimeout(MENU_MS);
      await tap(session, device, CONTINUE, 900);
      const continued = await readRun(session.page);
      expect(continued?.seed).toBe(kept.seed);
      expect(continued?.score).toBe(kept.score);
      expect(session.problems).toEqual([]);
    } finally {
      await session.close();
    }
  });

  it('runs inside a cross-origin iframe and reacts to clicks and keys', async () => {
    const session = await openSession(device);
    try {
      const embedUrl = `${servers.parentOrigin}/embed?src=${encodeURIComponent(servers.gameBaseUrl)}`;
      await session.page.goto(embedUrl, { waitUntil: 'networkidle' });
      const frame = await waitForGameFrame(session.page, servers.gameBaseUrl);
      await frame.waitForLoadState('networkidle');
      await session.page.waitForTimeout(MENU_MS);

      const menuPixels = await sampleViewport(session.page);
      expect(countDistinct(menuPixels)).toBeGreaterThan(8);

      await tap(session, device, MENU.play, 700);
      await tap(session, device, START_RUN, 900);
      expect((await readRun(frame))?.phase).toBe('stage');
      await tap(session, device, STAGE.play, DEAL_MS);
      expect((await readRun(frame))?.phase).toBe('playing');

      await session.page.keyboard.press('r');
      await session.page.waitForTimeout(1800);
      expect((await readRun(frame))?.rolled).toBe(true);

      await session.page.keyboard.press(' ');
      const scored = await untilRun(frame, session.page, (r) => r.stats.handsPlayed >= 1 || r.phase !== 'playing');
      expect(scored.score).toBeGreaterThan(0);
      expect(session.problems).toEqual([]);
    } finally {
      await session.close();
    }
  });

  it('starts and plays inside a sandboxed iframe with storage blocked', async () => {
    const session = await openSession(device);
    try {
      const sandboxUrl = `${servers.parentOrigin}/sandbox?src=${encodeURIComponent(servers.gameBaseUrl)}`;
      await session.page.goto(sandboxUrl, { waitUntil: 'networkidle' });
      const frame = await waitForGameFrame(session.page, servers.gameBaseUrl);
      await frame.waitForLoadState('networkidle');
      await session.page.waitForTimeout(MENU_MS);

      const storageBlocked = await frame.evaluate(() => {
        try {
          window.localStorage.setItem('probe', '1');
          return false;
        } catch {
          return true;
        }
      });
      expect(storageBlocked).toBe(true);

      const menuPixels = await sampleViewport(session.page);
      expect(countDistinct(menuPixels)).toBeGreaterThan(8);

      await tap(session, device, MENU.play, 700);
      const newRunPixels = await sampleViewport(session.page);
      expect(countDiff(menuPixels, newRunPixels)).toBeGreaterThan(10);

      await tap(session, device, START_RUN, 900);
      await tap(session, device, STAGE.play, DEAL_MS);
      const tablePixels = await sampleViewport(session.page);
      expect(countDiff(newRunPixels, tablePixels)).toBeGreaterThan(10);

      await tap(session, device, ROLL, 1800);
      const rolledPixels = await sampleViewport(session.page);
      expect(countDiff(tablePixels, rolledPixels)).toBeGreaterThan(10);

      await tap(session, device, TABLE.keep, 2000);
      const keptPixels = await sampleViewport(session.page);
      expect(countDiff(rolledPixels, keptPixels)).toBeGreaterThan(5);
      expect(session.problems).toEqual([]);
    } finally {
      await session.close();
    }
  });
});

describe.concurrent.each(DEVICES)('cross-origin iframe without clipboard permissions: $name', (device) => {
  it('exports through selection fallback, imports via prompt, and shows the blocked line when dismissed', async () => {
    const session = await openSession(device);
    try {
      const gameOrigin = new URL(servers.gameBaseUrl).origin;
      await session.page.addInitScript(
        ([origin, settings, profile]) => {
          if (location.origin !== origin) return;
          localStorage.setItem('crooked-pips.settings', settings);
          localStorage.setItem('crooked-pips.profile', profile);
        },
        [gameOrigin, JSON.stringify(FAST_SETTINGS), seededProfile] as const,
      );
      const embedUrl = `${servers.parentOrigin}/embed?src=${encodeURIComponent(servers.gameBaseUrl)}`;
      await session.page.goto(embedUrl, { waitUntil: 'networkidle' });
      expect(await session.page.locator('iframe').getAttribute('allow')).toBe('autoplay; fullscreen; gamepad');
      const frame = await waitForGameFrame(session.page, servers.gameBaseUrl);
      await frame.waitForLoadState('networkidle');
      await session.page.waitForTimeout(MENU_MS);
      const policyAllows = await frame.evaluate(() => {
        const doc = document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } };
        return doc.featurePolicy?.allowsFeature('clipboard-read');
      });
      expect(policyAllows).not.toBe(true);

      await tap(session, device, MENU.options, 500);
      await tap(session, device, OPTIONS.game, 400);
      await tap(session, device, EXPORT_SAVE, 450);
      const exported = await seeInFrame(session.page, frame, 'SAVE COPIED');
      expect(exported.some((line) => line.includes('SAVE COPIED'))).toBe(true);
      expect(session.problems).toEqual([]);
      await session.page.waitForTimeout(2400);

      await tap(session, device, IMPORT_SAVE, 500);
      const target = importedProfile();
      const validCode = encodeSave(target);
      let promptText: string | null = null;
      let prompts = 0;
      const onDialog = (dialog: Dialog): void => {
        prompts++;
        if (promptText === null) void dialog.dismiss();
        else void dialog.accept(promptText);
      };
      session.page.on('dialog', onDialog);

      await tap(session, device, IMPORT_PASTE, 450);
      expect(prompts).toBe(1);
      const blocked = await seeInFrame(session.page, frame, device.touch ? 'TAP BOX TO PASTE' : 'PASTE BLOCKED');
      if (device.touch) {
        const touchLine = blocked.find((line) => line.includes('TAP BOX TO PASTE')) ?? '';
        expect(touchLine).toBe('TAP BOX TO PASTE');
        expect(blocked.some((line) => line.includes('LONG-PRESS'))).toBe(false);
        expect(blocked.some((line) => line.includes('PASTE CP1:... CODE'))).toBe(true);
        expect(blocked.some((line) => line.includes('CTRL+V'))).toBe(false);
        expect(await frame.locator('textarea#paste-box').count()).toBe(1);
      } else {
        const blockedLine = blocked.find((line) => line.includes('PASTE BLOCKED')) ?? '';
        expect(blockedLine).not.toBe('');
        expect(blockedLine).toContain('CTRL+V');
        expect(blocked.some((line) => line.includes('PASTE CP1:... CODE (CTRL+V)'))).toBe(true);
        expect(await frame.locator('textarea#paste-box').count()).toBe(0);
      }
      if (process.env.SHOTS) {
        await session.page.screenshot({
          path: `${process.env.SHOTS}/${device.touch ? 'touch' : 'desktop'}_itch_blocked.png`,
        });
      }
      expect(session.problems).toEqual([]);

      promptText = validCode;
      await tap(session, device, IMPORT_PASTE, 450);
      expect(prompts).toBe(2);
      expect(await frame.locator('textarea#paste-box').count()).toBe(0);
      await tap(session, device, IMPORT_APPLY, 700);
      expect(
        await frame.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown, PROFILE_KEY),
      ).toEqual(target);
      expect(await frame.locator('textarea#paste-box').count()).toBe(0);
      expect(session.problems).toEqual([]);
      session.page.off('dialog', onDialog);
    } finally {
      await session.close();
    }
  });
});

describe.concurrent.each(DEVICES.filter((device) => device.touch))('cross-origin iframe touch paste box: $name', (device) => {
  it('imports through the invisible textarea, removes it on import and cancel, and keeps taps off the game', async () => {
    const session = await openSession(device);
    try {
      const gameOrigin = new URL(servers.gameBaseUrl).origin;
      await session.page.addInitScript(
        ([origin, settings, profile]) => {
          if (location.origin !== origin) return;
          localStorage.setItem('crooked-pips.settings', settings);
          localStorage.setItem('crooked-pips.profile', profile);
        },
        [gameOrigin, JSON.stringify(FAST_SETTINGS), seededProfile] as const,
      );
      const embedUrl = `${servers.parentOrigin}/embed?src=${encodeURIComponent(servers.gameBaseUrl)}`;
      await session.page.goto(embedUrl, { waitUntil: 'networkidle' });
      const frame = await waitForGameFrame(session.page, servers.gameBaseUrl);
      await frame.waitForLoadState('networkidle');
      await session.page.waitForTimeout(MENU_MS);

      let prompts = 0;
      const onDialog = (dialog: Dialog): void => {
        prompts++;
        void dialog.dismiss();
      };
      session.page.on('dialog', onDialog);

      await tap(session, device, MENU.options, 500);
      await tap(session, device, OPTIONS.game, 400);
      await tap(session, device, IMPORT_SAVE, 500);
      await tap(session, device, IMPORT_PASTE, 450);
      expect(prompts).toBe(1);
      const lines = await seeInFrame(session.page, frame, 'TAP BOX TO PASTE');
      expect(lines.find((line) => line.includes('TAP BOX TO PASTE'))).toBe('TAP BOX TO PASTE');
      expect(lines.some((line) => line.includes('LONG-PRESS'))).toBe(false);
      expect(await frame.locator('textarea#paste-box').count()).toBe(1);

      const box = await frame.evaluate(() => {
        const area = document.querySelector<HTMLTextAreaElement>('textarea#paste-box');
        const canvas = document.querySelector<HTMLCanvasElement>('#game');
        if (!area || !canvas) return null;
        const style = getComputedStyle(area);
        const r = area.getBoundingClientRect();
        const bounds = canvas.getBoundingClientRect();
        const logical = { x: 58, y: 95, w: 204, h: 26 };
        const width = canvas.width;
        const height = canvas.height;
        const fit = Math.min(width / 320, height / 180);
        const scale = fit >= 1 ? Math.floor(fit) : fit;
        const w = Math.round(320 * scale);
        const h = Math.round(180 * scale);
        const ox = (width - w) >> 1;
        const oy = (height - h) >> 1;
        const sx = bounds.width / width;
        const sy = bounds.height / height;
        const expected = {
          x: bounds.left + (ox + (logical.x / 320) * w) * sx,
          y: bounds.top + (oy + (logical.y / 180) * h) * sy,
          w: (logical.w / 320) * w * sx,
          h: (logical.h / 180) * h * sy,
        };
        return {
          rect: { x: r.x, y: r.y, w: r.width, h: r.height },
          expected,
          viewport: { w: innerWidth, h: innerHeight },
          display: style.display,
          visibility: style.visibility,
          pointerEvents: style.pointerEvents,
          background: style.backgroundColor,
          color: style.color,
          caret: style.caretColor,
          borderWidth: style.borderTopWidth,
          outlineStyle: style.outlineStyle,
          fontSize: style.fontSize,
          resize: style.resize,
          aria: area.getAttribute('aria-label'),
          autocapitalize: area.getAttribute('autocapitalize'),
          autocomplete: area.getAttribute('autocomplete'),
          autocorrect: area.getAttribute('autocorrect'),
          spellcheck: area.getAttribute('spellcheck'),
        };
      });
      expect(box).not.toBeNull();
      if (!box) return;
      expect(box.rect.x).toBeCloseTo(box.expected.x, 0);
      expect(box.rect.y).toBeCloseTo(box.expected.y, 0);
      expect(box.rect.w).toBeCloseTo(box.expected.w, 0);
      expect(box.rect.h).toBeCloseTo(box.expected.h, 0);
      expect(box.rect.x).toBeGreaterThanOrEqual(0);
      expect(box.rect.y).toBeGreaterThanOrEqual(0);
      expect(box.rect.x + box.rect.w).toBeLessThanOrEqual(box.viewport.w + 0.5);
      expect(box.rect.y + box.rect.h).toBeLessThanOrEqual(box.viewport.h + 0.5);
      expect(box.display).not.toBe('none');
      expect(box.visibility).not.toBe('hidden');
      expect(box.pointerEvents).not.toBe('none');
      expect(box.background).toBe('rgba(0, 0, 0, 0)');
      expect(box.color).toBe('rgba(0, 0, 0, 0)');
      expect(box.caret).toBe('rgba(0, 0, 0, 0)');
      expect(box.borderWidth).toBe('0px');
      expect(box.outlineStyle).toBe('none');
      expect(box.fontSize).toBe('16px');
      expect(box.resize).toBe('none');
      expect(box.aria).toBe('Paste save code');
      expect(box.autocapitalize).toBe('off');
      expect(box.autocomplete).toBe('off');
      expect(box.autocorrect).toBe('off');
      expect(box.spellcheck).toBe('false');

      // A tap on the box reaches the textarea only: nothing bubbles to the game and the panel stays open.
      await frame.evaluate(() => {
        const w = window as unknown as { leaked: string[] };
        w.leaked = [];
        for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click'] as const) {
          window.addEventListener(type, () => w.leaked.push(type));
        }
      });
      await tap(session, device, IMPORT_BOX, 400);
      expect(await frame.evaluate(() => (window as unknown as { leaked: string[] }).leaked)).toEqual([]);
      expect(await frame.locator('textarea#paste-box').count()).toBe(1);
      await seeInFrame(session.page, frame, 'TAP BOX TO PASTE');

      // Typing "b" in the box (phone keyboards, save codes) must not cancel: only Escape closes it.
      await frame.evaluate(() => {
        const area = document.querySelector<HTMLTextAreaElement>('textarea#paste-box');
        if (!area) throw new Error('Missing paste box');
        area.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true, cancelable: true }));
        area.dispatchEvent(new KeyboardEvent('keydown', { key: 'B', bubbles: true, cancelable: true }));
      });
      await session.page.waitForTimeout(250);
      expect(await frame.locator('textarea#paste-box').count()).toBe(1);
      await seeInFrame(session.page, frame, 'TAP BOX TO PASTE');

      const target = importedProfile();
      const validCode = encodeSave(target);
      await frame.evaluate((code) => {
        const area = document.querySelector<HTMLTextAreaElement>('textarea#paste-box');
        if (!area) throw new Error('Missing paste box');
        const data = new DataTransfer();
        data.setData('text/plain', code);
        area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, validCode);
      await session.page.waitForTimeout(250);
      expect(await frame.locator('textarea#paste-box').count()).toBe(0);
      await seeInFrame(session.page, frame, 'CHARS');
      await tap(session, device, IMPORT_APPLY, 700);
      expect(
        await frame.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown, PROFILE_KEY),
      ).toEqual(target);
      expect(await frame.locator('textarea#paste-box').count()).toBe(0);

      // CANCEL drops the box with the panel.
      await tap(session, device, IMPORT_SAVE, 500);
      await tap(session, device, IMPORT_PASTE, 450);
      expect(prompts).toBe(2);
      await seeInFrame(session.page, frame, 'TAP BOX TO PASTE');
      expect(await frame.locator('textarea#paste-box').count()).toBe(1);
      await tap(session, device, IMPORT_CANCEL, 500);
      expect(await frame.locator('textarea#paste-box').count()).toBe(0);

      // Tapping outside the panel also closes it and removes the box.
      await tap(session, device, IMPORT_SAVE, 500);
      await tap(session, device, IMPORT_PASTE, 450);
      expect(prompts).toBe(3);
      await seeInFrame(session.page, frame, 'TAP BOX TO PASTE');
      expect(await frame.locator('textarea#paste-box').count()).toBe(1);
      await tap(session, device, [10, 10], 500);
      expect(await frame.locator('textarea#paste-box').count()).toBe(0);
      expect(session.problems).toEqual([]);
      session.page.off('dialog', onDialog);
    } finally {
      await session.close();
    }
  });
});

describe.concurrent.each(DEVICES)('nested iframe embed: $name', (device) => {
  it('focuses, blocks parent scroll, opens HOW TO PLAY, and exports/imports backup codes', async () => {
    const session = await openSession(device);
    let nestedServer: Server | null = null;
    try {
      const hostHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Nested Host</title>
    <style>
      html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }
      iframe { display: block; width: 100%; height: 100%; border: 0; }
    </style>
  </head>
  <body>
    <iframe id="embed-frame" src="/nested/embed/index.html" allow="autoplay; fullscreen; gamepad; clipboard-write; clipboard-read"></iframe>
  </body>
</html>`;
      const embedHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Tall Wrapper</title>
    <style>
      html, body { margin: 0; padding: 0; background: #111; }
      body { min-height: 2400px; }
      iframe { display: block; width: 100vw; height: 100vh; border: 0; }
    </style>
  </head>
  <body>
    <iframe id="game-frame" src="${servers.gameBaseUrl}" allow="autoplay; fullscreen; gamepad; clipboard-write; clipboard-read"></iframe>
    <div style="height: 1600px"></div>
  </body>
</html>`;
      nestedServer = createServer((req, res) => {
        const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
        const body =
          path === '/nested/embed/index.html' ? embedHtml : path === '/nested/host.html' ? hostHtml : null;
        if (body === null) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
      });
      await new Promise<void>((resolve, reject) => {
        nestedServer!.once('error', reject);
        nestedServer!.listen(0, '127.0.0.1', () => resolve());
      });
      const port = (nestedServer.address() as AddressInfo).port;
      const nestedOrigin = `http://127.0.0.1:${port}`;
      const hostUrl = `${nestedOrigin}/nested/host.html`;
      const embedUrl = `${nestedOrigin}/nested/embed/index.html`;
      const gameOrigin = new URL(servers.gameBaseUrl).origin;
      await session.page.addInitScript(
        ([origin, settings, profile]) => {
          if (location.origin !== origin) return;
          localStorage.setItem('crooked-pips.settings', settings);
          localStorage.setItem('crooked-pips.profile', profile);
        },
        [gameOrigin, JSON.stringify(FAST_SETTINGS), seededProfile] as const,
      );

      await session.page.goto(hostUrl, { waitUntil: 'networkidle' });
      const frame = await waitForGameFrame(session.page, servers.gameBaseUrl);
      await frame.waitForLoadState('networkidle');
      await session.page.waitForTimeout(MENU_MS);
      const wrapper = session.page.frames().find((f) => f.url() === embedUrl);
      if (!wrapper) throw new Error('Nested wrapper iframe did not load.');
      expect(session.problems).toEqual([]);

      // A tap on the canvas focuses the game inside both frames.
      await tap(session, device, [24, 152], 300);
      expect(await frame.evaluate(() => document.activeElement?.id)).toBe('game');
      expect(await wrapper.evaluate(() => window.scrollY)).toBe(0);
      await session.page.keyboard.press(' ');
      await session.page.waitForTimeout(250);
      await session.page.keyboard.press('ArrowDown');
      await session.page.waitForTimeout(250);
      expect(await wrapper.evaluate(() => window.scrollY)).toBe(0);
      expect(await session.page.evaluate(() => window.scrollY)).toBe(0);

      // Row 5 is HOW TO PLAY, not a dead QUIT; GOT IT and Escape both return to the menu.
      const menuPixels = await sampleViewport(session.page);
      await tap(session, device, MENU.quit, 600);
      const helpPixels = await sampleViewport(session.page);
      expect(countDiff(menuPixels, helpPixels)).toBeGreaterThan(20);
      await tap(session, device, [214, 157], 600);
      const afterGotIt = await sampleViewport(session.page);
      expect(countDiff(helpPixels, afterGotIt)).toBeGreaterThan(20);
      await tap(session, device, MENU.quit, 600);
      const helpAgain = await sampleViewport(session.page);
      expect(countDiff(afterGotIt, helpAgain)).toBeGreaterThan(20);
      await session.page.keyboard.press('Escape');
      await session.page.waitForTimeout(500);
      const afterEsc = await sampleViewport(session.page);
      expect(countDiff(helpAgain, afterEsc)).toBeGreaterThan(20);

      // Options -> GAME backup UI, with the clipboard stubbed inside the game frame.
      await frame.evaluate(() => {
        const w = window as unknown as { copied: string[]; pasted: string };
        w.copied = [];
        w.pasted = '';
        try {
          Object.defineProperty(document, 'featurePolicy', {
            value: { allowsFeature: () => true },
            configurable: true,
          });
        } catch {
          // Real policy already allows it.
        }
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (text: string) => {
              w.copied.push(text);
            },
            readText: async () => w.pasted,
          },
          configurable: true,
        });
      });
      await tap(session, device, MENU.options, 500);
      await tap(session, device, OPTIONS.game, 400);
      const optionsPixels = await sampleViewport(session.page);
      await tap(session, device, EXPORT_SAVE, 650);
      const copied = await frame.evaluate(() => (window as unknown as { copied: string[] }).copied);
      expect(copied).toHaveLength(1);
      expect(copied[0]!.startsWith('CP1:')).toBe(true);
      const baseline = decodeSave(copied[0]!);
      expect(baseline.ok).toBe(true);
      const baselineCode = copied[0]!;
      const exportedPixels = await sampleViewport(session.page);
      expect(countDiff(optionsPixels, exportedPixels)).toBeGreaterThan(5);
      await session.page.waitForTimeout(2400);

      // A malformed paste is rejected without touching the saved or live profile.
      await tap(session, device, IMPORT_SAVE, 500);
      await frame.evaluate(() => {
        (window as unknown as { pasted: string }).pasted = 'definitely not a CP1 save';
      });
      await tap(session, device, IMPORT_PASTE, 450);
      await tap(session, device, IMPORT_APPLY, 500);
      expect(await frame.evaluate((key) => localStorage.getItem(key), PROFILE_KEY)).toBe(seededProfile);
      await tap(session, device, IMPORT_CANCEL, 500);
      await tap(session, device, EXPORT_SAVE, 600);
      const afterBad = await frame.evaluate(() => (window as unknown as { copied: string[] }).copied);
      expect(afterBad).toEqual([baselineCode, baselineCode]);
      await session.page.waitForTimeout(2400);

      // A valid pasted code replaces the profile, persists it, and exports back identically.
      const target = importedProfile();
      const validCode = encodeSave(target);
      const check = decodeSave(validCode);
      expect(check.ok).toBe(true);
      await frame.evaluate((code) => {
        (window as unknown as { pasted: string }).pasted = code;
      }, validCode);
      await tap(session, device, IMPORT_SAVE, 500);
      await tap(session, device, IMPORT_PASTE, 450);
      await tap(session, device, IMPORT_APPLY, 700);
      const saved = await frame.evaluate(
        (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown,
        PROFILE_KEY,
      );
      expect(saved).toEqual(target);
      await tap(session, device, EXPORT_SAVE, 600);
      const finalCopied = await frame.evaluate(() => (window as unknown as { copied: string[] }).copied);
      expect(finalCopied.at(-1)).toBe(validCode);

      // A window paste event (Ctrl+V/Cmd+V) feeds input.pasted straight into the overlay.
      const second: Profile = { ...target, runs: 23, wins: 9, bestScore: 99_999, bestRank: 'five_kind' };
      const secondCode = encodeSave(second);
      await tap(session, device, IMPORT_SAVE, 500);
      await frame.evaluate((code) => {
        const data = new DataTransfer();
        data.setData('text/plain', code);
        window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
      }, secondCode);
      await session.page.waitForTimeout(400);
      await tap(session, device, IMPORT_APPLY, 700);
      const savedSecond = await frame.evaluate(
        (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown,
        PROFILE_KEY,
      );
      expect(savedSecond).toEqual(second);
      expect(session.problems).toEqual([]);
    } finally {
      await session.close();
      if (nestedServer) await new Promise<void>((done) => nestedServer!.close(() => done()));
    }
  });
});

describe('itch server records', () => {
  it('recorded zero out-of-scope or missing requests', () => {
    expect(servers.outOfScope).toEqual([]);
    expect(servers.notFound).toEqual([]);
  });
});

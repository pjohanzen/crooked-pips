import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CDPSession, Frame, Page } from 'playwright-core';
import type { RunState } from '../../src/types';
import { startItchServers, type ItchServers } from './itchServer';
import { DEVICES, launch, quit, type Device, type Spot } from './player';
import { MENU, STAGE, START_RUN, TABLE } from './spots';

const RUN_KEY = 'crooked-pips.run';
const SETTINGS_KEY = 'crooked-pips.settings';
const CONTINUE: Spot = [160, 108];
const HELP_DONE: Spot = [214, 157];
const ROLL: Spot = [164, 163];
const MENU_MS = 1200;
const FAST_SETTINGS = { sfx: 0.7, music: 0.5, muted: false, crt: false, integerScale: true, speed: 4, shake: true };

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

describe.concurrent.each(DEVICES)('$name', (device) => {
  it('starts from /nested/game/ and /nested/game/index.html without errors or stray requests', async () => {
    for (const url of [servers.gameBaseUrl, `${servers.gameBaseUrl}index.html`]) {
      const session = await openSession(device);
      try {
        await session.page.goto(url, { waitUntil: 'networkidle' });
        await session.page.waitForTimeout(MENU_MS);
        const pixels = await sampleViewport(session.page);
        expect(countDistinct(pixels)).toBeGreaterThan(8);
        expect(session.problems).toEqual([]);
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

      await tap(session, device, STAGE.play, 900);
      const playing = await readRun(session.page);
      expect(playing?.phase).toBe('playing');
      // A fresh profile opens the How to Play overlay on the first table.
      await tap(session, device, HELP_DONE, 400);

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
      await tap(session, device, STAGE.play, 900);
      expect((await readRun(frame))?.phase).toBe('playing');
      await tap(session, device, HELP_DONE, 400);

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
      await tap(session, device, STAGE.play, 900);
      await tap(session, device, HELP_DONE, 400);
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

describe('itch server records', () => {
  it('recorded zero out-of-scope or missing requests', () => {
    expect(servers.outOfScope).toEqual([]);
    expect(servers.notFound).toEqual([]);
  });
});

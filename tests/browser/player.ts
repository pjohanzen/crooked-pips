import { expect } from 'vitest';
import { chromium, type Browser, type BrowserContextOptions, type CDPSession, type Page } from 'playwright-core';
import type { MetaProfile, RunState } from '../../src/types';

/** A place on the 320x180 game screen. */
export type Spot = readonly [x: number, y: number];

export interface Device {
  name: string;
  touch: boolean;
  options: BrowserContextOptions;
}

export const DEVICES: Device[] = [
  { name: 'desktop 1280x720', touch: false, options: { viewport: { width: 1280, height: 720 } } },
  {
    name: 'touch 412x915',
    touch: true,
    options: { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 },
  },
];

interface SavedProfile {
  wins: number;
  onboardingDone: boolean;
  meta: MetaProfile;
}
export interface Saves {
  run?: RunState | object;
  profile?: { runs?: number; meta?: MetaProfile };
}

const RUN_KEY = 'crooked-pips.run';
const SETTINGS_KEY = 'crooked-pips.settings';
const PROFILE_KEY = 'crooked-pips.profile';
const CONTINUE: Spot = [160, 108];
/** Loading, the wipe and the menu's entrance. A tap that comes earlier is lost when many pages load at once. */
const MENU_MS = 1200;
/** 4X, so the scoring cascade does not hold the scenarios up. */
const SETTINGS = { sfx: 0.7, music: 0.5, muted: false, crt: false, integerScale: true, speed: 4, shake: true };

let browser: Promise<Browser> | null = null;

export function launch(): Promise<Browser> {
  browser ??= chromium.launch();
  return browser;
}
export async function quit(): Promise<void> {
  await (await browser)?.close();
  browser = null;
}

/** One player at one screen: real input events in, saved game and console out. */
export class Player {
  /** Console errors, warnings, crashes and failed requests. Must stay empty. */
  readonly problems: string[] = [];

  private constructor(
    readonly page: Page,
    private readonly device: Device,
    private readonly finger: CDPSession | null,
    private readonly toClient: (spot: Spot) => { x: number; y: number },
  ) {}

  /** Opens the game with these saves. A saved run is continued straight away. */
  static async open(device: Device, url: string, saves: Saves = {}): Promise<Player> {
    const context = await (await launch()).newContext(device.options);
    const page = await context.newPage();
    const { width, height } = device.options.viewport!;
    const ratio = device.options.deviceScaleFactor ?? 1;
    // The same whole-pixel fit as CanvasHost.
    const scale = Math.floor(Math.min((width * ratio) / 320, (height * ratio) / 180)) / ratio;
    const left = (width - 320 * scale) / 2;
    const top = (height - 180 * scale) / 2;
    const finger = device.touch ? await context.newCDPSession(page) : null;
    const player = new Player(page, device, finger, ([x, y]) => ({ x: left + x * scale, y: top + y * scale }));
    player.listen();

    const storage: Record<string, string> = {
      [SETTINGS_KEY]: JSON.stringify(SETTINGS),
      [PROFILE_KEY]: JSON.stringify(saves.profile ?? { runs: 3 }),
    };
    if (saves.run) storage[RUN_KEY] = JSON.stringify(saves.run);
    await page.addInitScript((entries) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      for (const [key, value] of entries) localStorage.setItem(key, value);
    }, Object.entries(storage));
    await page.goto(url, { waitUntil: 'networkidle' });
    await player.wait(MENU_MS);
    if (saves.run) await player.tap(CONTINUE, 900);
    return player;
  }

  /** Reloads the page and continues the saved run, after swapping in another run or speed when given. */
  async reload(saves: { run?: RunState; speed?: 1 | 2 | 4 } = {}): Promise<void> {
    if (saves.speed) await this.setSpeed(saves.speed);
    if (saves.run) await this.write(RUN_KEY, saves.run);
    await this.page.reload({ waitUntil: 'networkidle' });
    await this.wait(MENU_MS);
    await this.tap(CONTINUE, 900);
  }

  /** Changes the saved speed. The game reads it on the next reload. */
  setSpeed(speed: 1 | 2 | 4): Promise<void> {
    return this.write(SETTINGS_KEY, { ...SETTINGS, speed });
  }

  private listen(): void {
    this.page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') this.problems.push(m.text());
    });
    this.page.on('pageerror', (e) => this.problems.push(e.message));
    this.page.on('requestfailed', (r) => this.problems.push(`failed: ${r.url()}`));
  }

  wait(ms: number): Promise<void> {
    return this.page.waitForTimeout(ms);
  }

  private async touch(type: 'touchStart' | 'touchMove' | 'touchEnd', spot?: Spot): Promise<void> {
    await this.finger?.send('Input.dispatchTouchEvent', { type, touchPoints: spot ? [this.toClient(spot)] : [] });
  }

  async hover(spot: Spot): Promise<void> {
    const { x, y } = this.toClient(spot);
    await this.page.mouse.move(x, y);
    await this.wait(60);
  }

  /** A click, or a tap on a touch screen. `hold` is how long the button or finger stays down. */
  async tap(spot: Spot, settle = 300, hold = 40): Promise<void> {
    if (this.device.touch) {
      await this.touch('touchStart', spot);
      await this.wait(hold);
      await this.touch('touchEnd');
    } else {
      await this.hover(spot);
      await this.page.mouse.down();
      await this.wait(hold);
      await this.page.mouse.up();
    }
    await this.wait(settle);
  }

  /** A right click, or a long press on a touch screen. */
  async inspect(spot: Spot): Promise<void> {
    if (this.device.touch) {
      await this.touch('touchStart', spot);
      await this.wait(650);
      await this.touch('touchEnd');
    } else {
      await this.hover(spot);
      const { x, y } = this.toClient(spot);
      await this.page.mouse.click(x, y, { button: 'right' });
    }
    await this.wait(300);
  }

  async drag(from: Spot, to: Spot): Promise<void> {
    const along = (i: number): Spot => [from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8];
    if (this.device.touch) await this.touch('touchStart', from);
    else {
      await this.hover(from);
      await this.page.mouse.down();
    }
    for (let i = 1; i <= 8; i++) {
      if (this.device.touch) await this.touch('touchMove', along(i));
      else {
        const { x, y } = this.toClient(along(i));
        await this.page.mouse.move(x, y);
      }
      await this.wait(20);
    }
    if (this.device.touch) await this.touch('touchEnd');
    else await this.page.mouse.up();
    await this.wait(300);
  }

  async key(key: string, settle = 250): Promise<void> {
    await this.page.keyboard.press(key);
    await this.wait(settle);
  }

  async hold(key: string, ms: number): Promise<void> {
    await this.page.keyboard.down(key);
    await this.wait(ms);
    await this.page.keyboard.up(key);
    await this.wait(200);
  }

  private read<T>(key: string): Promise<T | null> {
    return this.page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
  }

  private write(key: string, value: object): Promise<void> {
    return this.page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify(value)] as const);
  }

  /** The saved run. Throws when there is none, because then the scenario went wrong. */
  async run(): Promise<RunState> {
    const run = await this.read<RunState>(RUN_KEY);
    if (!run) throw new Error('No saved run.');
    return run;
  }
  hasRun(): Promise<boolean> {
    return this.read(RUN_KEY).then((run) => run !== null);
  }
  async profile(): Promise<SavedProfile> {
    const profile = await this.read<SavedProfile>(PROFILE_KEY);
    if (!profile) throw new Error('No saved profile.');
    return profile;
  }

  /** Waits until the saved run satisfies `test`. */
  async until(test: (run: RunState) => boolean): Promise<RunState> {
    for (let i = 0; i < 90; i++) {
      const run = await this.read<RunState>(RUN_KEY);
      if (run && test(run)) return run;
      await this.wait(100);
    }
    throw new Error(`The run never got there. Phase: ${(await this.read<RunState>(RUN_KEY))?.phase ?? 'none'}`);
  }

  /** Saves a screenshot when SHOTS names a folder, for looking at by hand. */
  async shot(name: string): Promise<void> {
    if (!process.env.SHOTS) return;
    const file = `${process.env.SHOTS}/${this.device.touch ? 'touch' : 'desktop'}_${name}.png`;
    await this.page.screenshot({ path: file });
  }

  close(): Promise<void> {
    return this.page.context().close();
  }
}

/** Plays one scenario and fails it on any console error, warning, crash or missing file. */
export async function playTest(device: Device, url: string, saves: Saves, play: (p: Player) => Promise<void>): Promise<void> {
  const player = await Player.open(device, url, saves);
  try {
    await play(player);
    expect(player.problems).toEqual([]);
  } finally {
    await player.close();
  }
}

/**
 * Captures the four 1280x720 itch.io store screenshots from the built itch bundle.
 *
 * Serves dist-itch/ on an ephemeral local HTTP server, opens headless Chromium at
 * 1280x720 (deviceScaleFactor 1, an exact 4x integer scale of the 320x180 canvas),
 * seeds deterministic saved states built by the real engine, and writes PNGs to
 * release-kit/itch/screenshots/. Fails on any console error, warning, page error or
 * failed request, and verifies every capture is exactly 1280x720.
 *
 * Usage: node scripts/captureItchScreenshots.mjs
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer as createViteServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.ITCH_DIST ? resolve(process.env.ITCH_DIST) : join(ROOT, 'dist-itch');
const OUT_DIR = join(ROOT, 'release-kit', 'itch', 'screenshots');
const VIEW = { width: 1280, height: 720 };
const SCALE = 4;
const CONTINUE = [160, 108];
/** Every wait for a screen state has a hard time limit. */
const SCENE_TIMEOUT_MS = 15_000;
/**
 * The scene wipe is 190 ms of canvas animation and is not exposed through the DOM or
 * localStorage. This short settle runs only after the destination screen has drawn its
 * text, so the wipe can finish; it is not a state wait.
 */
const WIPE_SETTLE_MS = 250;
/** The characters the font file lacks, in the order BitmapFont adds them. */
const EXTRA_GLYPHS = ["'", '"', '×', '·', '=', '#', '<', '>', '_'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

const SHOTS = [
  { file: '01_main_menu.png', state: 'menu' },
  { file: '02_active_combo_heat.png', state: 'hot' },
  { file: '03_broker_shop_forge.png', state: 'shop' },
  { file: '04_boss_encounter.png', state: 'boss' },
];

const SETTINGS = {
  sfx: 0.7,
  music: 0.5,
  muted: false,
  crt: false,
  integerScale: true,
  speed: 1,
  shake: true,
  rotateHint: false,
};

/**
 * Records every bitmap-font glyph the game draws, so the capture script can wait for
 * the exact screen it is about to photograph instead of sleeping a guessed time.
 * Installed before the game boots, the same way tests/browser/screenText.ts does it.
 */
function installTextSpy({ cellW, cellH, chars }) {
  if (window.__glyphSpy) return;
  const spy = { frame: [], glyphs: [] };
  window.__glyphSpy = spy;
  window.__screenLines = () => {
    const rows = new Map();
    for (const { cell, x, y } of spy.glyphs) {
      let row = rows.get(y);
      if (!row) {
        row = new Map();
        rows.set(y, row);
      }
      row.set(x, chars[cell] ?? '?');
    }
    const lines = [];
    for (const [y, row] of rows) {
      const starts = [...row.keys()].sort((a, b) => a - b);
      for (const start of starts) {
        if (row.has(start - cellW) || row.has(start - cellW * 2)) continue;
        let text = '';
        for (let x = start; row.has(x) || row.has(x + cellW); x += cellW) {
          text += row.get(x) ?? ' ';
        }
        lines.push({ text, x: start, y });
      }
    }
    return lines.map((line) => line.text);
  };
  const drawImage = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (...args) {
    if (args.length === 9) {
      const [source, sx, sy, sw, sh, x, y] = args;
      if (sw === cellW && sh === cellH && source && typeof source.width === 'number') {
        const columns = source.width / cellW;
        const cell = Math.floor(sy / cellH) * columns + Math.floor(sx / cellW);
        if (Number.isInteger(cell)) spy.frame.push({ cell, x, y });
      }
    }
    return drawImage.apply(this, args);
  };
  const requestFrame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (run) =>
    requestFrame((now) => {
      spy.frame = [];
      run(now);
      spy.glyphs = spy.frame;
    });
}

/** Waits until the game has drawn `text` on its canvas, with a time limit. */
async function waitForText(page, text, timeoutMs = SCENE_TIMEOUT_MS) {
  try {
    await page.waitForFunction(
      (needle) => (window.__screenLines?.() ?? []).some((line) => line.includes(needle)),
      text.toUpperCase(),
      { timeout: timeoutMs, polling: 50 },
    );
  } catch {
    const saw = await page.evaluate(() => window.__screenLines?.() ?? []).catch(() => []);
    throw new Error(
      `Timed out after ${timeoutMs} ms waiting for "${text}" on screen. Saw: ${saw.join(' | ') || '(nothing)'}`,
    );
  }
}

/** Builds the saved profile and run states with the real engine modules through Vite's SSR loader. */
async function buildStates() {
  const vite = await createViteServer({
    root: ROOT,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const states = await vite.ssrLoadModule('/tests/browser/states.ts');
    const helpers = await vite.ssrLoadModule('/tests/helpers.ts');
    const runMachine = await vite.ssrLoadModule('/src/engine/runMachine.ts');
    const storage = await vite.ssrLoadModule('/src/save/storage.ts');

    const profile = storage.defaultProfile();
    profile.runs = 14;
    profile.wins = 4;
    profile.bestRound = 8;
    profile.bestScore = 48250;
    profile.onboardingDone = true;
    profile.dice = ['ivory', 'glass', 'gold', 'mint', 'cursed', 'steel'];
    profile.relics = ['lucky_penny', 'loaded_sleeve', 'crown', 'boxcars_bell', 'echo_chamber'];
    profile.cheats = ['mercury_vial', 'the_splitter', 'paradox_chip', 'wax_seal'];
    profile.cleared.street_hustler = ['ivory', 'mint'];
    profile.cleared.high_roller = ['ivory'];

    // 02: mid-round table, five relics with editions, mixed/sculpted dice, Blazing Heat.
    const hot = states.hotTable();
    hot.heat = { ...hot.heat, value: 86 };
    hot.dice[0].faces[0] = { value: 6, weight: 2 }; // a weighted, sculpted side on the glass die
    hot.dice[0].slot = 0;
    hot.dice[0].face = 6;

    // 03: the Broker's Shop after a swept round, with gold to spend and offers on the tray.
    const shop = states.shop();

    // 04: Round 8 boss table. Skull Curse is forced as the round's rule and the host is the Croupier Skull.
    const start = runMachine.createRun({ seed: 'ITCHSHOT', deck: 'street_hustler', stake: 'ivory' });
    const payout = { base: 0, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 0 };
    const full = {
      gold: 27,
      relics: helpers.relics('lucky_penny', 'loaded_sleeve:gilded', 'crown:paradox', 'boxcars_bell:brass', 'echo_chamber'),
      nextRelicUid: 6,
      cheats: ['mercury_vial', 'the_splitter', 'paradox_chip', 'wax_seal'],
    };
    const cleared = { ...start, ...full, phase: 'round_clear', round: 7, stage: null, payout };
    const shopBeforeBoss = runMachine.applyAction(cleared, { type: 'COLLECT' }).state;
    const stage8 = runMachine.applyAction(shopBeforeBoss, { type: 'NEXT_ROUND' }).state;
    const bossStage = helpers.withBoss(stage8, 'boss_croupier_curse', 8);
    const bossTable = {
      ...bossStage,
      phase: 'playing',
      stage: null,
      dice: helpers.dice('glass:6', 'gold:6', 'mint:6', 'cursed:6', 'steel:3!'),
      nextDieId: 6,
      rolled: false,
      heat: { value: 38, audit: null, bribed: false, sinkUsed: false, cheatsThisHand: 0 },
    };

    return {
      profile,
      runs: { hot, shop, boss: bossTable },
    };
  } finally {
    await vite.close();
  }
}

function startStaticServer(rootDir) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let rel;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad path');
      return;
    }
    if (rel === '/' || rel === '') rel = '/index.html';
    const target = normalize(join(rootDir, rel));
    if (target !== rootDir && !target.startsWith(rootDir + sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!existsSync(target)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Not found: ${rel}`);
      return;
    }
    const body = readFileSync(target);
    res.writeHead(200, {
      'Content-Type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(body);
  });
  return new Promise((resolvePort, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') reject(new Error('Static server did not bind a port.'));
      else resolvePort({ server, port: address.port });
    });
  });
}

function closeServer(server) {
  return new Promise((done) => server.close(() => done()));
}

function pngSize(buffer) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < signature.length; i++) {
    if (buffer[i] !== signature[i]) throw new Error('Capture is not a PNG.');
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function capture(browser, url, state, profile, run, file, spyConfig) {
  const context = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      problems.push(`console.${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => problems.push(`requestfailed: ${request.url()}`));

  try {
    await page.addInitScript(installTextSpy, spyConfig);
    const storage = {
      'crooked-pips.settings': JSON.stringify(SETTINGS),
      'crooked-pips.profile': JSON.stringify(profile),
    };
    if (run) storage['crooked-pips.run'] = JSON.stringify(run);
    await page.addInitScript((entries) => {
      for (const [key, value] of entries) localStorage.setItem(key, value);
    }, Object.entries(storage));

    await page.goto(url, { waitUntil: 'networkidle' });
    await waitForText(page, 'DAILY');
    await page.waitForTimeout(WIPE_SETTLE_MS);

    if (run) {
      const [x, y] = CONTINUE;
      await page.mouse.click(x * SCALE, y * SCALE);
      // Park the pointer on an empty corner so no hover tooltip covers the capture.
      await page.mouse.move(2 * SCALE, 2 * SCALE);
      const expected = state === 'boss' ? 'SKULL CURSE' : state === 'shop' ? 'BROKER' : 'ROUND';
      // 04 waits for the boss rule banner text; the banner stays up for 2.2 s.
      await waitForText(page, expected);
      await page.waitForTimeout(WIPE_SETTLE_MS);
    }

    if (problems.length > 0) {
      throw new Error(`${file}: console problems while capturing:\n  ${problems.join('\n  ')}`);
    }
    const png = await page.screenshot({ type: 'png' });
    const { width, height } = pngSize(png);
    if (width !== VIEW.width || height !== VIEW.height) {
      throw new Error(`${file}: captured ${width}x${height}, expected ${VIEW.width}x${VIEW.height}.`);
    }
    if (problems.length > 0) {
      throw new Error(`${file}: console problems while capturing:\n  ${problems.join('\n  ')}`);
    }
    writeFileSync(join(OUT_DIR, file), png);
    return { file, width, height, bytes: png.length };
  } finally {
    await context.close();
  }
}

async function main() {
  if (!existsSync(join(DIST, 'index.html'))) {
    throw new Error(`Missing ${join(DIST, 'index.html')}. Run "npm run build:itch" before capturing screenshots.`);
  }
  const fontFile = join(DIST, 'assets', 'crooked_pips', 'sprites', 'ui', 'font', 'bitmap_font_6x8.json');
  if (!existsSync(fontFile)) throw new Error(`Missing ${fontFile}.`);
  const font = JSON.parse(readFileSync(fontFile, 'utf8'));
  const spyConfig = {
    cellW: font.cellWidth,
    cellH: font.cellHeight,
    chars: [...font.order, ...EXTRA_GLYPHS],
  };
  mkdirSync(OUT_DIR, { recursive: true });

  const { profile, runs } = await buildStates();
  const { server, port } = await startStaticServer(DIST);
  const url = `http://127.0.0.1:${port}/`;
  let browser = null;
  try {
    browser = await chromium.launch();
    for (const shot of SHOTS) {
      const run = shot.state === 'menu' ? null : runs[shot.state];
      if (shot.state !== 'menu' && !run) throw new Error(`Missing seeded run for ${shot.state}.`);
      const result = await capture(browser, url, shot.state, profile, run, shot.file, spyConfig);
      process.stdout.write(
        `itch shot: ${result.file} ${result.width}x${result.height} ${result.bytes} bytes -> ${join(OUT_DIR, result.file)}\n`,
      );
    }
  } finally {
    try {
      if (browser) await browser.close();
    } catch {
      // Keep the original failure, and still close the HTTP server below.
    } finally {
      await closeServer(server);
    }
  }
}

main().catch((error) => {
  process.stderr.write(`captureItchScreenshots: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Assets, isRuntimeSprite, spriteKey } from '../../src/assets/assetLoader';
import type { BitmapFont } from '../../src/assets/bitmapFont';
import type { Ctx } from '../../src/assets/spriteAnim';
import {
  CHEAT_ORDER,
  DECK_ORDER,
  HAND_ORDER,
  HANDS,
  MATERIAL_ORDER,
  RELIC_ORDER,
  RELICS,
  STAKE_ORDER,
} from '../../src/engine/catalog';
import { FEAT_ORDER, FEATS } from '../../src/engine/metaProfile';
import { createRun, deserializeRun, serializeRun } from '../../src/engine/runMachine';
import { cascadeDelay } from '../../src/render/cascade';
import { EditionSprites, relicArt } from '../../src/render/editionSprites';
import { Odometer, formatCompact } from '../../src/render/numberFormat';
import { C } from '../../src/render/palette';
import { ToastOverlay } from '../../src/render/toastOverlay';
import type { Ui } from '../../src/render/ui';
import { VfxManager } from '../../src/render/vfxManager';
import { type KeyValueStore, SaveStore, defaultProfile, defaultSettings } from '../../src/save/storage';
import type { Game } from '../../src/scenes/game';
import { HoldRestart } from '../../src/scenes/holdRestart';
import type { DieEdition, Edition, Face, RunState } from '../../src/types';

// -----------------------------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------------------------

const ROOT = process.cwd();

function loadPaletteHex(): Set<string> {
  const text = readFileSync(
    resolve(ROOT, 'public/assets/crooked_pips/palette/ink_gambler_34.hex'),
    'utf8',
  );
  return new Set(
    text
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean)
      .map((hex) => `#${hex}`),
  );
}

function loadManifestSprites(): Set<string> {
  const raw = JSON.parse(
    readFileSync(resolve(ROOT, 'public/assets/crooked_pips/data/manifest.json'), 'utf8'),
  ) as { files: { path: string }[] };
  return new Set(raw.files.map((f) => f.path).filter(isRuntimeSprite).map(spriteKey));
}

function loadAnimationDefs(): Record<string, { file: string }> {
  const raw = JSON.parse(
    readFileSync(resolve(ROOT, 'public/assets/crooked_pips/data/animations.json'), 'utf8'),
  ) as { animations: Record<string, { file: string }> };
  return raw.animations;
}

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (full.endsWith('.ts')) out.push(full);
  }
  return out;
}

function parseCompactValue(formatted: string): number {
  const clean = formatted.replaceAll(',', '');
  if (clean.includes('E')) return Number(clean);
  if (clean.endsWith('K')) return Number(clean.slice(0, -1)) * 1e3;
  if (clean.endsWith('M')) return Number(clean.slice(0, -1)) * 1e6;
  if (clean.endsWith('B')) return Number(clean.slice(0, -1)) * 1e9;
  return Number(clean);
}

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
    255,
  ];
}

function rgbaToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toLowerCase()
  );
}

interface FakePixelCanvas {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  ctx: FakePixelCtx;
  getContext(type: '2d'): FakePixelCtx;
}

interface FakePixelCtx {
  imageSmoothingEnabled: boolean;
  fillStyle: string;
  drawnImages: FakePixelCanvas[];
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage(img: FakePixelCanvas, dx: number, dy: number): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): { data: Uint8ClampedArray };
}

function createFakeCanvas(width = 24, height = 24): FakePixelCanvas {
  const canvas: FakePixelCanvas = {
    width,
    height,
    pixels: new Uint8ClampedArray(width * height * 4),
    ctx: null as unknown as FakePixelCtx,
    getContext() {
      return canvas.ctx;
    },
  };

  let curW = width;
  let curH = height;
  const ensureSize = (): void => {
    if (canvas.width !== curW || canvas.height !== curH) {
      curW = canvas.width;
      curH = canvas.height;
      canvas.pixels = new Uint8ClampedArray(curW * curH * 4);
    }
  };

  const ctx: FakePixelCtx = {
    imageSmoothingEnabled: true,
    fillStyle: '#000000',
    drawnImages: [],
    fillRect(x: number, y: number, w: number, h: number) {
      ensureSize();
      const [r, g, b, a] = hexToRgba(ctx.fillStyle);
      const x0 = Math.max(0, Math.floor(x));
      const y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(canvas.width, Math.floor(x + w));
      const y1 = Math.min(canvas.height, Math.floor(y + h));
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const i = (py * canvas.width + px) * 4;
          canvas.pixels[i] = r;
          canvas.pixels[i + 1] = g;
          canvas.pixels[i + 2] = b;
          canvas.pixels[i + 3] = a;
        }
      }
    },
    drawImage(img: FakePixelCanvas, dx: number, dy: number) {
      ensureSize();
      ctx.drawnImages.push(img);
      const ox = Math.round(dx);
      const oy = Math.round(dy);
      for (let sy = 0; sy < img.height; sy++) {
        const ty = oy + sy;
        if (ty < 0 || ty >= canvas.height) continue;
        for (let sx = 0; sx < img.width; sx++) {
          const tx = ox + sx;
          if (tx < 0 || tx >= canvas.width) continue;
          const si = (sy * img.width + sx) * 4;
          const sa = img.pixels[si + 3]!;
          if (sa === 0) continue;
          const di = (ty * canvas.width + tx) * 4;
          canvas.pixels[di] = img.pixels[si]!;
          canvas.pixels[di + 1] = img.pixels[si + 1]!;
          canvas.pixels[di + 2] = img.pixels[si + 2]!;
          canvas.pixels[di + 3] = sa;
        }
      }
    },
    getImageData(sx: number, sy: number, sw: number, sh: number) {
      ensureSize();
      const data = new Uint8ClampedArray(sw * sh * 4);
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          const si = ((sy + y) * canvas.width + (sx + x)) * 4;
          const di = (y * sw + x) * 4;
          data[di] = canvas.pixels[si] ?? 0;
          data[di + 1] = canvas.pixels[si + 1] ?? 0;
          data[di + 2] = canvas.pixels[si + 2] ?? 0;
          data[di + 3] = canvas.pixels[si + 3] ?? 0;
        }
      }
      return { data };
    },
  };
  canvas.ctx = ctx;
  return canvas;
}

function makeSpriteCanvas(w: number, h: number, fillBox: [number, number, number, number]): FakePixelCanvas {
  const c = createFakeCanvas(w, h);
  c.ctx.fillStyle = C.bone100;
  c.ctx.fillRect(fillBox[0], fillBox[1], fillBox[2], fillBox[3]);
  return c;
}

function makeMemoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

// -----------------------------------------------------------------------------------------------
// 1. numberFormat
// -----------------------------------------------------------------------------------------------

describe('QA 1: numberFormat (formatCompact)', () => {
  it('matches spec examples exactly', () => {
    expect(formatCompact(12_400)).toBe('12.4K');
    expect(formatCompact(1_850_000)).toBe('1.85M');
    expect(formatCompact(4_200_000_000)).toBe('4.20B');
    expect(formatCompact(1.2e12)).toBe('1.2E12');
  });

  it('handles every power of ten from 1 to 1e24 within 7 chars, no 1000K, no NaN', () => {
    const expectedPowers: [number, string][] = [
      [1, '1'],
      [10, '10'],
      [100, '100'],
      [1_000, '1,000'],
      [10_000, '10.0K'],
      [100_000, '100K'],
      [1_000_000, '1.00M'],
      [10_000_000, '10.0M'],
      [100_000_000, '100M'],
      [1_000_000_000, '1.00B'],
      [10_000_000_000, '10.0B'],
      [100_000_000_000, '100B'],
      [1e12, '1.0E12'],
      [1e15, '1.0E15'],
      [1e18, '1.0E18'],
      [1e21, '1.0E21'],
      [1e24, '1.0E24'],
    ];

    for (let exp = 0; exp <= 24; exp++) {
      const value = 10 ** exp;
      const out = formatCompact(value);
      expect(out.length, `1e${exp} -> "${out}"`).toBeLessThanOrEqual(7);
      expect(out).not.toContain('NaN');
      expect(out).not.toBe('1000K');
      expect(out).not.toBe('1000M');
      expect(out).not.toBe('1000B');
    }

    for (const [value, expected] of expectedPowers) {
      expect(formatCompact(value)).toBe(expected);
    }
  });

  it('handles unit borders, negatives, 0, non-finite values and fractions safely', () => {
    const borders = [
      0,
      0.1,
      0.49,
      0.5,
      1,
      999,
      1_000,
      1_001,
      9_999,
      10_000,
      10_001,
      99_949,
      99_950,
      99_999,
      100_000,
      999_499,
      999_500,
      999_949,
      999_950,
      999_999,
      1_000_000,
      1_000_001,
      1e9 - 1,
      1e9,
      1e9 + 1,
      1e12 - 1,
      1e12,
      1e12 + 1,
    ];

    let prevParsed = -1;
    for (const n of borders) {
      const out = formatCompact(n);
      expect(out.length, `${n} -> "${out}"`).toBeLessThanOrEqual(7);
      expect(out).not.toContain('NaN');
      expect(out).not.toContain('1000K');
      expect(out).not.toContain('1000M');
      expect(out).not.toContain('1000B');
      const parsed = parseCompactValue(out);
      expect(Number.isFinite(parsed), `unparseable "${out}" for ${n}`).toBe(true);
      expect(parsed, `order inverted at ${n}: "${out}"`).toBeGreaterThanOrEqual(prevParsed);
      prevParsed = parsed;
    }

    for (const bad of [-1, -0.5, -1e12, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const out = formatCompact(bad);
      expect(out).toBe('0');
      expect(out).not.toContain('NaN');
    }
  });

  it.fails('DEFECT: formatCompact rounds up scores strictly below a goal so they appear reached', () => {
    // Round 9 Endless goal is 45,000 (45.0K); Round 12 Endless goal is 1,200,000 (1.20M).
    // A score strictly below the goal must never format identically to the goal.
    expect(formatCompact(999_999)).not.toBe(formatCompact(1_000_000));
    expect(formatCompact(999_950)).not.toBe(formatCompact(1_000_000));
    expect(formatCompact(999_949)).not.toBe(formatCompact(1_000_000));
    expect(formatCompact(44_950)).not.toBe(formatCompact(45_000));
    expect(formatCompact(1_195_000)).not.toBe(formatCompact(1_200_000));
    expect(formatCompact(1e9 - 1)).not.toBe(formatCompact(1e9));
    expect(formatCompact(1e12 - 1)).not.toBe(formatCompact(1e12));
  });
});

// -----------------------------------------------------------------------------------------------
// 2. editionSprites
// -----------------------------------------------------------------------------------------------

describe('QA 2: editionSprites', () => {
  const origDocument = globalThis.document;

  afterEach(() => {
    if (origDocument === undefined) {
      delete (globalThis as { document?: Document }).document;
    } else {
      globalThis.document = origDocument;
    }
  });

  function setupEditionSprites() {
    globalThis.document = {
      createElement: () => createFakeCanvas(24, 24),
    } as unknown as Document;

    const sprites = new Map<string, FakePixelCanvas>();
    for (const id of RELIC_ORDER) {
      const art = relicArt(id);
      if (!sprites.has(art.sprite)) {
        sprites.set(art.sprite, makeSpriteCanvas(24, 24, [4, 4, 16, 16]));
      }
      if (art.badge && !sprites.has(art.badge)) {
        sprites.set(art.badge, makeSpriteCanvas(12, 12, [2, 2, 8, 8]));
      }
    }
    sprites.set('die_ivory_6', makeSpriteCanvas(24, 24, [3, 3, 18, 18]));
    sprites.set('die_gold_6', makeSpriteCanvas(24, 24, [5, 5, 14, 14]));

    const fakeAssets = {
      images: sprites,
      sprite: (name: string) => {
        const s = sprites.get(name);
        if (!s) throw new Error(`Missing fake sprite: ${name}`);
        return s;
      },
    } as unknown as Assets;

    return { sprites, editions: new EditionSprites(fakeAssets), fakeAssets };
  }

  it('matches ink_gambler_34.hex completely in palette.ts', () => {
    const filePalette = loadPaletteHex();
    const codePalette = new Set<string>(Object.values(C).map((v) => v.toLowerCase()));
    expect(filePalette.size).toBe(34);
    expect(codePalette.size).toBe(34);
    for (const hex of codePalette) {
      expect(filePalette.has(hex), `palette.ts has unknown hex ${hex}`).toBe(true);
    }
  });

  it('outputs only palette colours and alpha 0 or 255 across all 4 editions, frames, badges, silhouettes and weightPip', () => {
    const palette = loadPaletteHex();
    const { editions } = setupEditionSprites();

    const editionColors = new Map<Edition, Set<string>>();
    const allEditions: Edition[] = ['brass', 'gilded', 'paradox', 'smuggled'];
    const sampleTimes = [0, 70, 140, 280, 550, 2199, 2500];

    for (const edition of allEditions) {
      const seen = new Set<string>();
      for (const time of sampleTimes) {
        const target = createFakeCanvas(24, 24);
        editions.dieEdition(target.ctx as unknown as Ctx, 'die_ivory_6', edition as DieEdition, 0, 0, time);
        for (let i = 0; i < target.pixels.length; i += 4) {
          const a = target.pixels[i + 3]!;
          expect(a === 0 || a === 255, `non-binary alpha ${a} for ${edition}`).toBe(true);
          if (a === 255) {
            const hex = rgbaToHex(target.pixels[i]!, target.pixels[i + 1]!, target.pixels[i + 2]!);
            expect(palette.has(hex), `off-palette colour ${hex} in ${edition}`).toBe(true);
            seen.add(hex);
          }
        }
      }
      editionColors.set(edition, seen);
    }

    // Spec edition signature colours: #E8B54A, #FFE380, #9D5CE0, #58A8C9
    expect(editionColors.get('brass')!.has('#e8b54a')).toBe(true);
    expect(editionColors.get('gilded')!.has('#ffe380')).toBe(true);
    expect(editionColors.get('paradox')!.has('#9d5ce0')).toBe(true);
    expect(editionColors.get('smuggled')!.has('#58a8c9')).toBe(true);

    // Check every relic (frames + badges + silhouette + weightPip)
    for (const id of RELIC_ORDER) {
      const target = createFakeCanvas(24, 24);
      editions.relic(target.ctx as unknown as Ctx, id, 'smuggled', 0, 0, 0);
      editions.silhouette(target.ctx as unknown as Ctx, id, C.slate700, 0, 0);
      editions.weightPip(target.ctx as unknown as Ctx, 0, 0);
      for (let i = 0; i < target.pixels.length; i += 4) {
        const a = target.pixels[i + 3]!;
        expect(a === 0 || a === 255).toBe(true);
        if (a === 255) {
          const hex = rgbaToHex(target.pixels[i]!, target.pixels[i + 1]!, target.pixels[i + 2]!);
          expect(palette.has(hex), `off-palette colour ${hex} in relic ${id}`).toBe(true);
        }
      }
    }
  });

  it('caches edition layers by key and isolates state across sprites and instances', () => {
    const { editions, fakeAssets } = setupEditionSprites();
    const otherInstance = new EditionSprites(fakeAssets);

    const g1 = createFakeCanvas(24, 24).ctx;
    const g2 = createFakeCanvas(24, 24).ctx;
    const gOtherSprite = createFakeCanvas(24, 24).ctx;
    const gOtherInst = createFakeCanvas(24, 24).ctx;

    editions.dieEdition(g1 as unknown as Ctx, 'die_ivory_6', 'paradox', 0, 0, 0);
    editions.dieEdition(g2 as unknown as Ctx, 'die_ivory_6', 'paradox', 0, 0, 100); // same phase 0
    editions.dieEdition(gOtherSprite as unknown as Ctx, 'die_gold_6', 'paradox', 0, 0, 0);
    otherInstance.dieEdition(gOtherInst as unknown as Ctx, 'die_ivory_6', 'paradox', 0, 0, 0);

    // Same key returns exact same canvas object.
    expect(g1.drawnImages[0]).toBe(g2.drawnImages[0]);
    // Different sprite gets its own distinct canvas object.
    expect(g1.drawnImages[0]).not.toBe(gOtherSprite.drawnImages[0]);
    // Separate EditionSprites instances do not share mutable caches.
    expect(g1.drawnImages[0]).not.toBe(gOtherInst.drawnImages[0]);
  });
});

// -----------------------------------------------------------------------------------------------
// 3. cascade
// -----------------------------------------------------------------------------------------------

describe('QA 3: cascade timing, hitstop and odometer precision', () => {
  it('matches hand-calculated first 20 steps with 8% decay and 75ms floor across 1x/2x/4x speeds', () => {
    // Hand-calculated 280 * 0.92^i, floored at 75ms (floor hits at i = 16: 280 * 0.92^16 = 73.7502...)
    const expected20 = [
      280.0,
      257.6,
      236.992,
      218.03264,
      200.5900288,
      184.542826496,
      169.77940037632,
      156.1970483462144,
      143.70128447851725,
      132.20518172023587,
      121.628767182617,
      111.89846580800764,
      102.94658854336703,
      94.71086145989767,
      87.13399254310585,
      80.16327313965739,
      75,
      75,
      75,
      75,
    ];

    for (let hit = 0; hit < expected20.length; hit++) {
      expect(cascadeDelay(hit)).toBeCloseTo(expected20[hit]!, 9);
      for (const speed of [1, 2, 4] as const) {
        expect(cascadeDelay(hit) / speed).toBeCloseTo(expected20[hit]! / speed, 9);
      }
    }
  });

  it('completes a 60-hit chain in a sensible total time at 1x, 2x, 4x', () => {
    let totalMs = 0;
    for (let hit = 0; hit < 60; hit++) totalMs += cascadeDelay(hit);
    // Exact analytic sum: 280*(1-0.92^16)/0.08 + 44*75 = 2578.122359 + 3300 = 5878.122359 ms
    expect(totalMs).toBeCloseTo(5878.122359, 3);
    expect(totalMs).toBeGreaterThan(2000);
    expect(totalMs).toBeLessThan(10000);
    expect(totalMs / 2).toBeCloseTo(2939.06118, 3);
    expect(totalMs / 4).toBeCloseTo(1469.53059, 3);
  });

  it('VfxManager.hitstop(45) freezes live scene time for exactly 45ms', () => {
    const fakeAssets = {} as unknown as Assets;
    const fakeFont = { measure: () => 10 } as unknown as BitmapFont;
    const vfx = new VfxManager(fakeAssets, fakeFont);

    vfx.hitstop(45);
    expect(vfx.update(20)).toBe(0);
    expect(vfx.update(25)).toBe(0);
    expect(vfx.update(16)).toBe(16);

    vfx.hitstop(45);
    expect(vfx.update(60)).toBe(15);
  });

  it('Odometer lands exactly on engine totals for tiny and 1e15 numbers including mid-cascade updates', () => {
    const targets = [0, 1, 0.5, 1.5, 2.25, 42, 999_999, 1e15, 1e15 + 123, 9_007_199_254_740_991];
    for (const target of targets) {
      const odo = new Odometer(0);
      odo.set(target);
      for (let t = 0; t < 700; t += 16) odo.update(16);
      expect(odo.settled).toBe(true);
      expect(odo.value).toBe(target);
    }

    // Simulated 60-hit cascade updating Odometer each step up to 1e15
    const odo = new Odometer(10);
    let total = 10;
    for (let i = 1; i <= 60; i++) {
      total = i === 60 ? 1e15 : Math.floor(total * 1.65);
      odo.set(total);
      odo.update(cascadeDelay(i - 1));
    }
    for (let t = 0; t < 700; t += 16) odo.update(16);
    expect(odo.settled).toBe(true);
    expect(odo.value).toBe(1e15);
  });
});

// -----------------------------------------------------------------------------------------------
// 5. toastOverlay
// -----------------------------------------------------------------------------------------------

describe('QA 5: toastOverlay', () => {
  function makeMockUi() {
    const panels: { x: number; y: number; w: number; h: number }[] = [];
    const texts: { text: string; x: number; y: number }[] = [];
    const images = new Map<string, { width: number; height: number }>();
    for (const id of RELIC_ORDER) {
      images.set(relicArt(id).sprite, { width: 24, height: 24 });
    }
    const measure = (text: string): number => Math.max(0, text.replace(/\^[a-z0]/g, '').length * 6 - 1);
    const ui = {
      assets: {
        images,
        sprite: (name: string) => images.get(name)!,
      },
      font: {
        measure,
        wrap: (text: string, maxWidth: number) => {
          const lines: string[] = [];
          let line = '';
          for (const word of text.split(' ')) {
            const next = line ? `${line} ${word}` : word;
            if (line && measure(next) > maxWidth) {
              lines.push(line);
              line = word;
            } else {
              line = next;
            }
          }
          lines.push(line);
          return lines;
        },
      },
      g: { drawImage: vi.fn() },
      panel: (_sprite: string, x: number, y: number, w: number, h: number) => {
        panels.push({ x, y, w, h });
      },
      text: (text: string, x: number, y: number) => {
        texts.push({ text, x, y });
      },
    } as unknown as Ui;
    return { ui, panels, texts };
  }

  it('queues multiple toasts in FIFO order without losing any', () => {
    const overlay = new ToastOverlay();
    for (let i = 1; i <= 5; i++) {
      overlay.push({ title: `TOAST ${i}`, text: `Body ${i}`, tone: 'good' });
    }

    const shown: string[] = [];
    for (let i = 0; i < 5; i++) {
      const { ui, texts } = makeMockUi();
      overlay.update(250); // past slide-in, in hold window
      overlay.draw(ui);
      shown.push(texts[0]!.text);
      overlay.update(2400); // finish this toast (total 2650 >= 2600)
    }

    expect(shown).toEqual(['TOAST 1', 'TOAST 2', 'TOAST 3', 'TOAST 4', 'TOAST 5']);
    expect(overlay.active).toBe(false);
  });

  it('delays unstarted toasts while held is true and shows them once released', () => {
    const overlay = new ToastOverlay();
    overlay.held = true;
    overlay.push({ title: 'UNLOCKED: HEAT SINK', text: 'Clean Books', tone: 'unlock' });
    overlay.push({ title: 'UNLOCKED: PAIR ENGINE', text: 'By the Book', tone: 'unlock' });

    const { ui, panels, texts } = makeMockUi();
    overlay.update(5000);
    overlay.draw(ui);
    expect(panels).toHaveLength(0);
    expect(texts).toHaveLength(0);
    expect(overlay.active).toBe(true);

    overlay.held = false;
    overlay.update(250);
    overlay.draw(ui);
    expect(texts[0]!.text).toBe('UNLOCKED: HEAT SINK');

    // Re-holding mid-toast lets the active toast finish, then holds the second toast.
    overlay.held = true;
    overlay.update(2400);
    const secondCheck = makeMockUi();
    overlay.update(5000);
    overlay.draw(secondCheck.ui);
    expect(secondCheck.texts).toHaveLength(0);

    overlay.held = false;
    overlay.update(250);
    overlay.draw(secondCheck.ui);
    expect(secondCheck.texts[0]!.text).toBe('UNLOCKED: PAIR ENGINE');
  });

  it('fits the longest relic name and every unlock toast inside 320px width', () => {
    for (const id of RELIC_ORDER) {
      const overlay = new ToastOverlay();
      overlay.push({
        title: `UNLOCKED: ${RELICS[id].name.toUpperCase()}`,
        text: RELICS[id].name,
        tone: 'unlock',
        icon: relicArt(id).sprite,
      });
      overlay.update(300); // resting position
      const { ui, panels, texts } = makeMockUi();
      overlay.draw(ui);
      expect(panels).toHaveLength(1);
      const panel = panels[0]!;
      expect(panel.x, `panel left out of bounds for ${id}`).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.w, `panel right overflows 320px for ${id}`).toBeLessThanOrEqual(320);
      expect(texts.length).toBeGreaterThanOrEqual(1);
    }

    // All 14 feat-unlocked relics fit without any title truncation.
    for (const featId of FEAT_ORDER) {
      const feat = FEATS[featId];
      const expectedTitle = `UNLOCKED: ${RELICS[feat.relic].name.toUpperCase()}`;
      const overlay = new ToastOverlay();
      overlay.push({
        title: expectedTitle,
        text: feat.name,
        tone: 'unlock',
        icon: relicArt(feat.relic).sprite,
      });
      overlay.update(300);
      const { ui, texts } = makeMockUi();
      overlay.draw(ui);
      expect(texts[0]!.text).toBe(expectedTitle);
    }
  });
});

// -----------------------------------------------------------------------------------------------
// 6. storage
// -----------------------------------------------------------------------------------------------

describe('QA 6: storage resilience and validation', () => {
  it('handles broken JSON, null, wrong types and v1 runs without throwing', () => {
    const corruptValues = ['{broken', 'null', '42', '"hello"', '[]', 'true', ''];
    for (const raw of corruptValues) {
      const save = new SaveStore(
        makeMemoryStore({
          'crooked-pips.run': raw,
          'crooked-pips.settings': raw,
          'crooked-pips.profile': raw,
        }),
      );
      expect(() => save.loadRun()).not.toThrow();
      expect(save.loadRun()).toBeNull();
      expect(save.loadSettings(false)).toEqual(defaultSettings(false));
      expect(save.loadProfile()).toEqual(defaultProfile());
    }

    // v1 run (schemaVersion: 1) is safely discarded
    const v2Run = createRun({ seed: 'QA1', deck: 'street_hustler', stake: 'ivory' });
    const v1Json = JSON.stringify({ ...v2Run, schemaVersion: 1 });
    const saveV1 = new SaveStore(makeMemoryStore({ 'crooked-pips.run': v1Json }));
    expect(saveV1.loadRun()).toBeNull();

    // v2 run missing checked top-level fields is discarded
    const checkedFields: (keyof RunState)[] = [
      'seed',
      'deck',
      'stake',
      'round',
      'goal',
      'score',
      'gold',
      'dice',
      'relics',
      'cheats',
      'rng',
      'stats',
      'heat',
      'handLevels',
      'relicPool',
      'tags',
      'stage',
    ];
    for (const field of checkedFields) {
      const copy = JSON.parse(serializeRun(v2Run)) as Record<string, unknown>;
      delete copy[field];
      expect(deserializeRun(JSON.stringify(copy)), `missing ${field}`).toBeNull();
    }
  });

  it('handles profile without meta and filters unknown feat/relic/cheat/die ids', () => {
    const store = makeMemoryStore({
      'crooked-pips.profile': JSON.stringify({
        dice: ['gold', 'made_up_die'],
        relics: ['magnet', 'ghost_relic'],
        cheats: ['wax_seal', 'fake_cheat'],
        runs: 7,
        wins: -3,
        bestRound: 'nope',
        bestScore: 12345,
        cleared: { street_hustler: ['ivory', 'bogus_stake'] },
      }),
    });
    const profile = new SaveStore(store).loadProfile();
    expect(profile.meta).toEqual({ feats: [], unlockAll: false });
    expect(profile.dice).toEqual(['ivory', 'gold']);
    expect(profile.relics).toEqual(['magnet']);
    expect(profile.cheats).toEqual(['wax_seal']);
    expect(profile.runs).toBe(7);
    expect(profile.wins).toBe(0);
    expect(profile.bestRound).toBe(0);
    expect(profile.bestScore).toBe(12345);
    expect(profile.cleared.street_hustler).toEqual(['ivory']);

    // Profile with unknown feat ids + duplicate valid feat ids
    const store2 = makeMemoryStore({
      'crooked-pips.profile': JSON.stringify({
        meta: {
          feats: ['big_hand', 'unknown_feat', 'big_hand', 123, null],
          unlockAll: 'yes',
        },
      }),
    });
    const profile2 = new SaveStore(store2).loadProfile();
    expect(profile2.meta).toEqual({ feats: ['big_hand'], unlockAll: false });
  });

  it('falls back per-field for out-of-range settings while preserving valid sibling fields', () => {
    const store = makeMemoryStore({
      'crooked-pips.settings': JSON.stringify({
        sfx: 1.5,
        music: -0.2,
        muted: 'true',
        crt: true,
        shake: 1,
        integerScale: false,
        speed: 3,
      }),
    });
    const settings = new SaveStore(store).loadSettings(true);
    expect(settings).toEqual({
      sfx: 0.75,
      music: 0.5,
      muted: false,
      crt: true,
      shake: false, // reducedMotion=true default
      integerScale: false,
      speed: 1,
    });
  });

  it('never throws when localStorage is null or throws on getItem/setItem/removeItem', () => {
    const throwingStore: KeyValueStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const run = createRun({ seed: 'THROW', deck: 'street_hustler', stake: 'ivory' });

    for (const save of [new SaveStore(null), new SaveStore(throwingStore)]) {
      expect(() => save.loadRun()).not.toThrow();
      expect(save.loadRun()).toBeNull();
      expect(() => save.saveRun(run)).not.toThrow();
      expect(() => save.clearRun()).not.toThrow();
      expect(() => save.loadSettings(false)).not.toThrow();
      expect(() => save.saveSettings(defaultSettings())).not.toThrow();
      expect(() => save.loadProfile()).not.toThrow();
      expect(() => save.saveProfile(defaultProfile())).not.toThrow();
    }
  });

  it.fails('DEFECT: loadProfile accepts an unknown bestRank string that crashes HANDS[bestRank] lookup', () => {
    const store = makeMemoryStore({
      'crooked-pips.profile': JSON.stringify({ bestRank: 'not_a_real_hand_rank' }),
    });
    const profile = new SaveStore(store).loadProfile();
    expect(profile.bestRank === null || HAND_ORDER.includes(profile.bestRank)).toBe(true);
    if (profile.bestRank) {
      expect(HANDS[profile.bestRank]).toBeDefined();
    }
  });

  it.fails('DEFECT: deserializeRun accepts a v2 run missing required fields such as handPlays or heat.value', () => {
    const run = createRun({ seed: 'MISSING', deck: 'street_hustler', stake: 'ivory' });
    const missingHandPlays = JSON.parse(serializeRun(run)) as Record<string, unknown>;
    delete missingHandPlays.handPlays;
    expect(deserializeRun(JSON.stringify(missingHandPlays))).toBeNull();

    const emptyHeat = JSON.parse(serializeRun(run)) as Record<string, unknown>;
    emptyHeat.heat = {};
    expect(deserializeRun(JSON.stringify(emptyHeat))).toBeNull();

    const protoDeck = JSON.parse(serializeRun(run)) as Record<string, unknown>;
    protoDeck.deck = 'toString';
    expect(deserializeRun(JSON.stringify(protoDeck))).toBeNull();
  });
});

// -----------------------------------------------------------------------------------------------
// 7. holdRestart
// -----------------------------------------------------------------------------------------------

describe('QA 7: holdRestart', () => {
  function makeMockGame(state: { held: boolean; hasOverlay: boolean }) {
    const play = vi.fn();
    const go = vi.fn();
    const commit = vi.fn();
    const game = {
      input: { isHeld: (key: string) => key === 'r' && state.held },
      scenes: {
        get hasOverlay() {
          return state.hasOverlay;
        },
        go,
      },
      audio: { play },
      profile: defaultProfile(),
      commit,
    } as unknown as Game;
    return { game, play, go, commit };
  }

  it('fires once at 600ms, never at 599ms, and does not fire again while still held', () => {
    const state = { held: true, hasOverlay: false };
    const { game, go, play } = makeMockGame(state);
    const hr = new HoldRestart(game);
    const run = createRun({ seed: 'HR1', deck: 'street_hustler', stake: 'ivory' });

    hr.update(599, run);
    expect(go).not.toHaveBeenCalled();

    hr.update(1, run);
    expect(go).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith('skip');

    // Continuing to hold must not fire again.
    hr.update(600, run);
    hr.update(1000, run);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('resets progress on release and when an overlay is open', () => {
    const state = { held: true, hasOverlay: false };
    const { game, go } = makeMockGame(state);
    const hr = new HoldRestart(game);
    const run = createRun({ seed: 'HR2', deck: 'street_hustler', stake: 'ivory' });

    hr.update(500, run);
    state.held = false;
    hr.update(16, run); // release resets timer
    state.held = true;
    hr.update(500, run);
    expect(go).not.toHaveBeenCalled();

    // Overlay resets timer too
    state.hasOverlay = true;
    hr.update(16, run);
    state.hasOverlay = false;
    hr.update(599, run);
    expect(go).not.toHaveBeenCalled();

    hr.update(1, run);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('works with arbitrary frame lengths (1ms, 16.67ms, 50ms, 600ms, 1200ms)', () => {
    const run = createRun({ seed: 'HR3', deck: 'street_hustler', stake: 'ivory' });
    for (const dt of [1, 16.67, 50, 300, 600, 1200]) {
      const state = { held: true, hasOverlay: false };
      const { game, go } = makeMockGame(state);
      const hr = new HoldRestart(game);
      let elapsed = 0;
      while (elapsed < 600) {
        hr.update(dt, run);
        elapsed += dt;
        if (elapsed < 600) expect(go).not.toHaveBeenCalled();
      }
      expect(go).toHaveBeenCalledTimes(1);
    }
  });
});

// -----------------------------------------------------------------------------------------------
// 8. Repository rules
// -----------------------------------------------------------------------------------------------

describe('QA 8: repository rules', () => {
  const srcFiles = walkTs(resolve(ROOT, 'src'));

  it('contains no explicit any types and no @ts-ignore / @ts-expect-error in src/', () => {
    const violations: string[] = [];
    const anyPattern = /(?::\s*any\b|\bas\s+any\b|<any>|Array<any>|\bany\[\])/;
    const tsIgnorePattern = /@ts-ignore|@ts-expect-error/;

    for (const file of srcFiles) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (anyPattern.test(line)) {
          violations.push(`${relative(ROOT, file)}:${idx + 1} uses any`);
        }
        if (tsIgnorePattern.test(line)) {
          violations.push(`${relative(ROOT, file)}:${idx + 1} uses ts-ignore`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it.fails('DEFECT: src/ contains a console call (src/main.ts:85 console.error)', () => {
    const violations: string[] = [];
    for (const file of srcFiles) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\bconsole\.(log|warn|error|info|debug|trace)\b/.test(line)) {
          violations.push(`${relative(ROOT, file)}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it.fails('DEFECT: every 2D canvas context creation sets imageSmoothingEnabled = false', () => {
    const violations: string[] = [];
    for (const file of srcFiles) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (!line.includes("getContext('2d'") && !line.includes('getContext("2d"')) return;
        // Check within the surrounding method/block (next 40 lines) for imageSmoothingEnabled = false.
        const windowText = lines.slice(idx, Math.min(lines.length, idx + 40)).join('\n');
        if (!windowText.includes('imageSmoothingEnabled = false')) {
          violations.push(`${relative(ROOT, file)}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(violations).toEqual([]);
  });

  it('every static and dynamic sprite key used in src/ exists in manifest.json', () => {
    const validSprites = loadManifestSprites();
    const animDefs = loadAnimationDefs();
    const validAnims = new Set(Object.keys(animDefs));
    const missing: string[] = [];

    // 1. Static literal references in src/**/*.ts
    for (const file of srcFiles) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const rel = `${relative(ROOT, file)}:${idx + 1}`;
        for (const m of line.matchAll(/(?:\.sprite|\.panel)\(\s*'([^']+)'/g)) {
          if (!validSprites.has(m[1]!)) missing.push(`${rel} sprite/panel "${m[1]!}"`);
        }
        for (const m of line.matchAll(/(?:\.anim|vfx\.play)\(\s*'([^']+)'/g)) {
          if (!validAnims.has(m[1]!)) missing.push(`${rel} anim "${m[1]!}"`);
        }
        for (const m of line.matchAll(/icon:\s*'([^']+)'/g)) {
          if (!validSprites.has(m[1]!)) missing.push(`${rel} icon "${m[1]!}"`);
        }
      });
    }

    // 2. Dynamic catalog-derived sprite keys
    const faces: readonly Face[] = [1, 2, 3, 4, 5, 6, 'special'];
    for (const mat of MATERIAL_ORDER) {
      for (const face of faces) {
        const key = `die_${mat}_${face}`;
        if (!validSprites.has(key)) missing.push(`dynamic ${key}`);
      }
      for (const anim of ['roll', 'lock', 'pop']) {
        const key = `die_${mat}_${anim}`;
        if (!validAnims.has(key)) missing.push(`dynamic anim ${key}`);
      }
    }
    for (const id of STAKE_ORDER) {
      if (!validSprites.has(`stake_${id}`)) missing.push(`dynamic stake_${id}`);
    }
    for (const id of CHEAT_ORDER) {
      if (!validSprites.has(`cheat_${id}`)) missing.push(`dynamic cheat_${id}`);
    }
    for (const id of RELIC_ORDER) {
      const art = relicArt(id);
      if (!validSprites.has(art.sprite)) missing.push(`relicArt ${id} sprite ${art.sprite}`);
      if (art.badge && !validSprites.has(art.badge)) missing.push(`relicArt ${id} badge ${art.badge}`);
    }
    for (const id of DECK_ORDER) {
      // Deck cards use mode_card_normal / mode_card_selected
      expect(id).toBeTruthy();
    }
    for (const skin of ['vermilion', 'mint', 'gold', 'slate']) {
      for (const state of ['normal', 'hover', 'pressed']) {
        const key = `btn_${skin}_${state}`;
        if (!validSprites.has(key)) missing.push(`dynamic ${key}`);
      }
    }
    for (const state of ['normal', 'hover', 'pressed']) {
      const key = `menu_btn_blank_dark_${state}`;
      if (!validSprites.has(key)) missing.push(`dynamic ${key}`);
    }
    for (const [animName, def] of Object.entries(animDefs)) {
      const key = spriteKey(def.file);
      if (!validSprites.has(key)) missing.push(`animations.json ${animName} -> ${key}`);
    }

    expect(missing).toEqual([]);
  });

  it('contains no hex colour anywhere in src/ outside ink_gambler_34.hex', () => {
    const palette = loadPaletteHex();
    const violations: string[] = [];

    for (const file of srcFiles) {
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        for (const m of line.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
          const hex = m[0].toLowerCase();
          if (!palette.has(hex)) {
            violations.push(`${relative(ROOT, file)}:${idx + 1}: ${m[0]}`);
          }
        }
      });
    }
    expect(violations).toEqual([]);
  });
});

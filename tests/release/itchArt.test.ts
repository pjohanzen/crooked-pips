import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface PngImage {
  width: number;
  height: number;
  data: Uint8Array;
}

interface BuiltArt {
  file: string;
  path: string;
  width: number;
  height: number;
  bytes: number;
}

interface ArtModule {
  buildItchArt(outDir?: string): BuiltArt[];
  decodePng(buffer: Buffer): PngImage;
  encodePng(image: PngImage): Buffer;
}

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts', 'buildItchArt.mjs');
const PALETTE_FILE = join(ROOT, 'public', 'assets', 'crooked_pips', 'palette', 'ink_gambler_34.hex');
const ICON_512 = join(ROOT, 'public', 'assets', 'crooked_pips', 'sprites', 'logo', 'logo_crooked_pips_icon_512x512.png');

const EXPECTED = [
  { file: 'itch_cover_630x500.png', width: 630, height: 500 },
  { file: 'itch_banner_960x320.png', width: 960, height: 320 },
  { file: 'itch_icon_256x256.png', width: 256, height: 256 },
] as const;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const paletteKeys = (): Set<number> => {
  const keys = new Set<number>();
  for (const line of readFileSync(PALETTE_FILE, 'utf8').split(/\r?\n/)) {
    const hex = line.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) continue;
    keys.add(parseInt(hex, 16));
  }
  return keys;
};

const rgbKey = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

let art: ArtModule;
let dirA = '';
let dirB = '';
let builtA: BuiltArt[] = [];
const bytesA = new Map<string, Buffer>();
const bytesB = new Map<string, Buffer>();

beforeAll(async () => {
  art = (await import(pathToFileURL(SCRIPT).href)) as ArtModule;
  dirA = mkdtempSync(join(tmpdir(), 'crooked-pips-art-a-'));
  dirB = mkdtempSync(join(tmpdir(), 'crooked-pips-art-b-'));
  builtA = art.buildItchArt(dirA);
  art.buildItchArt(dirB);
  for (const { file } of EXPECTED) {
    bytesA.set(file, readFileSync(join(dirA, file)));
    bytesB.set(file, readFileSync(join(dirB, file)));
  }
});

afterAll(() => {
  if (dirA) rmSync(dirA, { recursive: true, force: true });
  if (dirB) rmSync(dirB, { recursive: true, force: true });
});

describe('itch.io storefront art kit', () => {
  it('builds exactly the three expected files', () => {
    const expectedNames = EXPECTED.map((entry) => entry.file);
    expect(builtA.map((entry) => entry.file)).toEqual(expectedNames);
    expect(readdirSync(dirA).sort()).toEqual([...expectedNames].sort());
    for (const { file } of EXPECTED) {
      expect(existsSync(join(dirA, file))).toBe(true);
    }
  });

  it.each(EXPECTED)('$file is a valid 8-bit RGBA PNG with exact IHDR dimensions', ({ file, width, height }) => {
    const png = bytesA.get(file)!;
    expect(png).toBeDefined();
    expect([...png.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    expect(png.toString('latin1', 12, 16)).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(width);
    expect(png.readUInt32BE(20)).toBe(height);
    expect(png[24]).toBe(8); // bit depth
    expect(png[25]).toBe(6); // color type RGBA
    expect(png[26]).toBe(0); // compression
    expect(png[27]).toBe(0); // filter
    expect(png[28]).toBe(0); // interlace
    expect(png.toString('latin1', png.length - 8, png.length - 4)).toBe('IEND');
  });

  it('is byte-for-byte deterministic across consecutive runs', () => {
    for (const { file } of EXPECTED) {
      const a = bytesA.get(file)!;
      const b = bytesB.get(file)!;
      expect(a.length).toBeGreaterThan(0);
      expect(a.equals(b)).toBe(true);
    }
  });

  it.each(EXPECTED)('$file is non-blank and every pixel is opaque Ink Gambler 34', ({ file, width, height }) => {
    const palette = paletteKeys();
    expect(palette.size).toBe(34);
    const image = art.decodePng(bytesA.get(file)!);
    expect(image.width).toBe(width);
    expect(image.height).toBe(height);
    expect(image.data.length).toBe(width * height * 4);

    const seen = new Set<number>();
    let transparent = 0;
    let offPalette = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      const r = image.data[i]!;
      const g = image.data[i + 1]!;
      const b = image.data[i + 2]!;
      const a = image.data[i + 3]!;
      if (a !== 255) transparent++;
      const key = rgbKey(r, g, b);
      if (!palette.has(key)) offPalette++;
      seen.add(key);
    }
    expect(transparent).toBe(0);
    expect(offPalette).toBe(0);
    expect(seen.size).toBeGreaterThanOrEqual(8);
  });

  it('uses the core palette anchors on the cover and banner', () => {
    const gold = 0xe8b54a;
    const ink = 0x0f131e;
    const night = 0x171c2c;
    const cover = art.decodePng(bytesA.get('itch_cover_630x500.png')!);
    const banner = art.decodePng(bytesA.get('itch_banner_960x320.png')!);
    const colorsOf = (image: PngImage): Set<number> => {
      const set = new Set<number>();
      for (let i = 0; i < image.data.length; i += 4) {
        set.add(rgbKey(image.data[i]!, image.data[i + 1]!, image.data[i + 2]!));
      }
      return set;
    };
    const coverColors = colorsOf(cover);
    const bannerColors = colorsOf(banner);
    expect(coverColors.has(gold)).toBe(true);
    expect(coverColors.has(ink)).toBe(true);
    expect(coverColors.has(night)).toBe(true);
    expect(bannerColors.has(gold)).toBe(true);
    expect(bannerColors.has(ink)).toBe(true);
    expect(bannerColors.has(night)).toBe(true);
  });

  it('samples the 256x256 icon exactly 2:1 from the 512x512 master', () => {
    const source = art.decodePng(readFileSync(ICON_512));
    const icon = art.decodePng(bytesA.get('itch_icon_256x256.png')!);
    expect([source.width, source.height]).toEqual([512, 512]);
    expect([icon.width, icon.height]).toEqual([256, 256]);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const so = ((y * 2) * 512 + x * 2) * 4;
        const o = (y * 256 + x) * 4;
        expect(icon.data[o + 3]).toBe(255);
        if (source.data[so + 3] === 255) {
          expect(icon.data[o]).toBe(source.data[so]);
          expect(icon.data[o + 1]).toBe(source.data[so + 1]);
          expect(icon.data[o + 2]).toBe(source.data[so + 2]);
        } else {
          // Transparent master pixels (the rounded corners) sit on the ink base.
          expect([icon.data[o], icon.data[o + 1], icon.data[o + 2]]).toEqual([15, 19, 30]);
        }
      }
    }
  });

  it('round-trips its own PNG encoder through the decoder', () => {
    const image: PngImage = {
      width: 2,
      height: 2,
      data: new Uint8Array([15, 19, 30, 255, 232, 181, 74, 255, 247, 243, 226, 255, 216, 71, 53, 255]),
    };
    const decoded = art.decodePng(art.encodePng(image));
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect([...decoded.data]).toEqual([...image.data]);
  });
});

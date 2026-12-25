/**
 * Builds the itch.io storefront art kit from the existing Crooked Pips sprites.
 *
 * Pure Node, zero external dependencies: a small deterministic PNG decoder/encoder,
 * nearest-neighbor scaler, alpha-over blitter and palette-locked pixel ops. Every
 * opaque output pixel is guaranteed to be one of the 34 colors of Ink Gambler 34.
 *
 * Usage: node scripts/buildItchArt.mjs [outDir]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSET_ROOT = join(ROOT, 'public', 'assets', 'crooked_pips');
const SPRITE_ROOT = join(ASSET_ROOT, 'sprites');
const PALETTE_FILE = join(ASSET_ROOT, 'palette', 'ink_gambler_34.hex');
const DEFAULT_OUT = join(ROOT, 'release-kit', 'itch');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// --- Palette -----------------------------------------------------------------------------------

/** Ink Gambler 34, in the same order as public/assets/crooked_pips/palette/ink_gambler_34.hex. */
const PALETTE_HEX = {
  ink: '0f131e',
  night: '171c2c',
  navy: '1f273b',
  slate900: '28324a',
  slate700: '353e54',
  slate500: '525f7a',
  slate300: '7d8ca6',
  slate100: 'b0bdce',
  bone700: 'baa98a',
  bone500: 'e5d9bd',
  bone100: 'f7f3e2',
  amber900: '7a4b16',
  amber700: 'ba7d24',
  gold: 'e8b54a',
  goldHi: 'ffe380',
  blood: '591518',
  red700: '9e2620',
  red: 'd84735',
  redHi: 'ff7a63',
  green900: '164734',
  green700: '267d58',
  mint: '48b884',
  mintHi: '84e8b6',
  blue700: '2f6380',
  blue: '58a8c9',
  ice: 'a1e3f5',
  iceHi: 'e6fbff',
  violet900: '321557',
  violet700: '5e2c96',
  violet: '9d5ce0',
  violetHi: 'e2a8ff',
  wood900: '4d2f24',
  wood700: '804f36',
  wood: 'b0764f',
};

function hexToRgb(hex) {
  const clean = hex.trim().replace(/^#/, '').toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(clean)) throw new Error(`Invalid palette hex: ${hex}`);
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

const PALETTE_RGB = Object.values(PALETTE_HEX).map(hexToRgb);
const PALETTE_KEYS = new Set(PALETTE_RGB.map(([r, g, b]) => (r << 16) | (g << 8) | b));
const PALETTE_BY_HEX = new Map(Object.entries(PALETTE_HEX).map(([name, hex]) => [`#${hex}`, PALETTE_RGB[Object.keys(PALETTE_HEX).indexOf(name)]]));
const COLOR = Object.fromEntries(Object.entries(PALETTE_HEX).map(([name, hex]) => [name, hexToRgb(hex)]));

/** Verifies the palette file matches the colors this script draws with. */
function readPaletteFile() {
  const entries = readFileSync(PALETTE_FILE, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(hexToRgb);
  if (entries.length !== PALETTE_RGB.length || entries.some((rgb, i) => rgb.some((v, c) => v !== PALETTE_RGB[i][c]))) {
    throw new Error(`Palette file ${PALETTE_FILE} does not match the frozen Ink Gambler 34 table.`);
  }
  return entries;
}

const nearestCache = new Map();
/** Nearest Ink Gambler 34 color for any RGB; ties resolve in palette order so results are deterministic. */
function snapToPalette(r, g, b) {
  const key = (r << 16) | (g << 8) | b;
  const cached = nearestCache.get(key);
  if (cached) return cached;
  let best = PALETTE_RGB[0];
  let bestDist = Infinity;
  for (const rgb of PALETTE_RGB) {
    const dr = rgb[0] - r;
    const dg = rgb[1] - g;
    const db = rgb[2] - b;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = rgb;
      if (dist === 0) break;
    }
  }
  nearestCache.set(key, best);
  return best;
}

function paletteKey(rgb) {
  return (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

// --- PNG decode --------------------------------------------------------------------------------

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterRows(raw, width, height, bytesPerPixel) {
  const stride = width * bytesPerPixel;
  if (raw.length < (stride + 1) * height) throw new Error('PNG IDAT is shorter than its IHDR requires.');
  const out = new Uint8Array(stride * height);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const rowStart = y * stride;
    const prevStart = rowStart - stride;
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[src++];
      const a = x >= bytesPerPixel ? out[rowStart + x - bytesPerPixel] : 0;
      const b = y > 0 ? out[prevStart + x] : 0;
      const c = x >= bytesPerPixel && y > 0 ? out[prevStart + x - bytesPerPixel] : 0;
      let value;
      switch (filter) {
        case 0:
          value = rawByte;
          break;
        case 1:
          value = rawByte + a;
          break;
        case 2:
          value = rawByte + b;
          break;
        case 3:
          value = rawByte + ((a + b) >> 1);
          break;
        case 4:
          value = rawByte + paethPredictor(a, b, c);
          break;
        default:
          throw new Error(`Unsupported PNG scanline filter: ${filter}`);
      }
      out[rowStart + x] = value & 0xff;
    }
  }
  return out;
}

/**
 * Decodes a standard non-interlaced 8-bit PNG (gray, RGB, indexed PLTE+tRNS, gray+alpha, RGBA)
 * into `{ width, height, data }` with straight 8-bit RGBA pixels.
 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Not a PNG file (bad signature).');
  }
  let pos = 8;
  let ihdr = null;
  let plte = null;
  let trns = null;
  const idatParts = [];
  let ended = false;

  while (pos + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString('latin1', pos + 4, pos + 8);
    const dataStart = pos + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) throw new Error(`Truncated PNG chunk: ${type}`);
    const data = buffer.subarray(dataStart, dataEnd);
    const expectedCrc = buffer.readUInt32BE(dataEnd) >>> 0;
    const actualCrc = crc32(buffer.subarray(pos + 4, dataEnd)) >>> 0;
    if (expectedCrc !== actualCrc) throw new Error(`PNG chunk CRC mismatch: ${type}`);
    pos = dataEnd + 4;

    if (type === 'IHDR') {
      if (length !== 13) throw new Error('Invalid IHDR length.');
      ihdr = {
        width: data.readUInt32BE(0),
        height: data.readUInt32BE(4),
        bitDepth: data[8],
        colorType: data[9],
        compression: data[10],
        filter: data[11],
        interlace: data[12],
      };
    } else if (type === 'PLTE') {
      if (length % 3 !== 0) throw new Error('Invalid PLTE length.');
      plte = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      ended = true;
      break;
    }
  }

  if (!ihdr) throw new Error('PNG is missing IHDR.');
  if (!ended) throw new Error('PNG is missing IEND.');
  if (idatParts.length === 0) throw new Error('PNG has no IDAT data.');
  if (ihdr.width === 0 || ihdr.height === 0) throw new Error('PNG has zero dimensions.');
  if (ihdr.bitDepth !== 8) throw new Error(`Unsupported PNG bit depth: ${ihdr.bitDepth}`);
  if (ihdr.compression !== 0 || ihdr.filter !== 0) throw new Error('Unsupported PNG compression/filter method.');
  if (ihdr.interlace !== 0) throw new Error('Interlaced PNGs are not supported.');

  const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const channels = channelsByType[ihdr.colorType];
  if (!channels) throw new Error(`Unsupported PNG color type: ${ihdr.colorType}`);
  if (ihdr.colorType === 3 && !plte) throw new Error('Indexed PNG is missing PLTE.');

  const inflated = inflateSync(Buffer.concat(idatParts));
  const pixels = unfilterRows(inflated, ihdr.width, ihdr.height, channels);
  const { width, height } = ihdr;
  const out = new Uint8Array(width * height * 4);
  const trnsGray = ihdr.colorType === 0 && trns && trns.length >= 2 ? trns.readUInt16BE(0) : -1;
  const trnsRgb =
    ihdr.colorType === 2 && trns && trns.length >= 6
      ? [trns.readUInt16BE(0), trns.readUInt16BE(2), trns.readUInt16BE(4)]
      : null;

  for (let i = 0, p = 0; i < width * height; i++, p += channels) {
    const o = i * 4;
    let alpha = 255;
    switch (ihdr.colorType) {
      case 0: {
        const gray = pixels[p];
        out[o] = gray;
        out[o + 1] = gray;
        out[o + 2] = gray;
        if (trnsGray >= 0 && gray === trnsGray) alpha = 0;
        break;
      }
      case 2: {
        const r = pixels[p];
        const g = pixels[p + 1];
        const b = pixels[p + 2];
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        if (trnsRgb && r === trnsRgb[0] && g === trnsRgb[1] && b === trnsRgb[2]) alpha = 0;
        break;
      }
      case 3: {
        const index = pixels[p];
        if (index * 3 + 2 >= plte.length) throw new Error(`PNG palette index out of range: ${index}`);
        out[o] = plte[index * 3];
        out[o + 1] = plte[index * 3 + 1];
        out[o + 2] = plte[index * 3 + 2];
        if (trns && index < trns.length) alpha = trns[index];
        break;
      }
      case 4: {
        const gray = pixels[p];
        out[o] = gray;
        out[o + 1] = gray;
        out[o + 2] = gray;
        alpha = pixels[p + 1];
        break;
      }
      case 6: {
        out[o] = pixels[p];
        out[o + 1] = pixels[p + 1];
        out[o + 2] = pixels[p + 2];
        alpha = pixels[p + 3];
        break;
      }
      default:
        throw new Error(`Unsupported PNG color type: ${ihdr.colorType}`);
    }
    out[o + 3] = alpha;
  }

  return { width, height, data: out };
}

// --- PNG encode --------------------------------------------------------------------------------

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'latin1');
  const body = Buffer.concat([typeBytes, data]);
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body) >>> 0, 8 + data.length);
  return chunk;
}

/** Encodes `{ width, height, data }` RGBA pixels as a deterministic 8-bit RGBA PNG. */
export function encodePng(image) {
  const { width, height, data } = image;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
  }
  if (data.length !== width * height * 4) throw new Error('RGBA buffer length does not match dimensions.');

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- Pixel ops ---------------------------------------------------------------------------------

function createImage(width, height, fill = COLOR.ink) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;
  }
  return { width, height, data };
}

function resolveColor(color) {
  if (Array.isArray(color)) return color;
  if (typeof color === 'string') {
    if (PALETTE_BY_HEX.has(color.toLowerCase())) return PALETTE_BY_HEX.get(color.toLowerCase());
    if (COLOR[color]) return COLOR[color];
  }
  throw new Error(`Unknown palette color: ${String(color)}`);
}

function setPixel(image, x, y, rgb) {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
  const snapped = PALETTE_KEYS.has(paletteKey(rgb)) ? rgb : snapToPalette(rgb[0], rgb[1], rgb[2]);
  const o = (y * image.width + x) * 4;
  image.data[o] = snapped[0];
  image.data[o + 1] = snapped[1];
  image.data[o + 2] = snapped[2];
  image.data[o + 3] = 255;
}

/** Fills an axis-aligned rectangle with a palette color, clipped to the image. */
function fillRect(image, x, y, w, h, color) {
  const rgb = resolveColor(color);
  if (!PALETTE_KEYS.has(paletteKey(rgb))) throw new Error('fillRect requires an exact palette color.');
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(image.width, Math.floor(x + w));
  const y1 = Math.min(image.height, Math.floor(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const o = (py * image.width + px) * 4;
      image.data[o] = rgb[0];
      image.data[o + 1] = rgb[1];
      image.data[o + 2] = rgb[2];
      image.data[o + 3] = 255;
    }
  }
}

/** Draws a crisp, square-cornered border of `thickness` pixels inside the given rect. */
function strokeRect(image, x, y, w, h, thickness, color) {
  fillRect(image, x, y, w, thickness, color);
  fillRect(image, x, y + h - thickness, w, thickness, color);
  fillRect(image, x, y, thickness, h, color);
  fillRect(image, x + w - thickness, y, thickness, h, color);
}

/** Alpha-over blit at integer coordinates. Low-alpha pixels are dropped and blends snap to the palette. */
function blit(dst, src, dx, dy) {
  for (let sy = 0; sy < src.height; sy++) {
    const ty = dy + sy;
    if (ty < 0 || ty >= dst.height) continue;
    for (let sx = 0; sx < src.width; sx++) {
      const tx = dx + sx;
      if (tx < 0 || tx >= dst.width) continue;
      const so = (sy * src.width + sx) * 4;
      const a = src.data[so + 3];
      if (a === 0) continue;
      const sr = src.data[so];
      const sg = src.data[so + 1];
      const sb = src.data[so + 2];
      if (a === 255) {
        const key = (sr << 16) | (sg << 8) | sb;
        const rgb = PALETTE_KEYS.has(key) ? [sr, sg, sb] : snapToPalette(sr, sg, sb);
        const o = (ty * dst.width + tx) * 4;
        dst.data[o] = rgb[0];
        dst.data[o + 1] = rgb[1];
        dst.data[o + 2] = rgb[2];
        dst.data[o + 3] = 255;
        continue;
      }
      if (a < 128) continue;
      const o = (ty * dst.width + tx) * 4;
      const inv = 255 - a;
      const r = Math.round((sr * a + dst.data[o] * inv) / 255);
      const g = Math.round((sg * a + dst.data[o + 1] * inv) / 255);
      const b = Math.round((sb * a + dst.data[o + 2] * inv) / 255);
      const rgb = PALETTE_KEYS.has((r << 16) | (g << 8) | b) ? [r, g, b] : snapToPalette(r, g, b);
      dst.data[o] = rgb[0];
      dst.data[o + 1] = rgb[1];
      dst.data[o + 2] = rgb[2];
      dst.data[o + 3] = 255;
    }
  }
}

/** Nearest-neighbor integer upscale, preserving hard pixel edges. */
function scaleNearest(src, factor) {
  if (!Number.isInteger(factor) || factor < 1) throw new Error(`Scale factor must be a positive integer, got ${factor}`);
  if (factor === 1) return src;
  const width = src.width * factor;
  const height = src.height * factor;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.floor(y / factor);
    for (let x = 0; x < width; x++) {
      const sx = Math.floor(x / factor);
      const so = (sy * src.width + sx) * 4;
      const o = (y * width + x) * 4;
      data[o] = src.data[so];
      data[o + 1] = src.data[so + 1];
      data[o + 2] = src.data[so + 2];
      data[o + 3] = src.data[so + 3];
    }
  }
  return { width, height, data };
}

/** Exact integer decimation: samples the top-left pixel of every `factor`x`factor` block. */
function downscaleNearest(src, factor) {
  if (!Number.isInteger(factor) || factor < 1) throw new Error(`Scale factor must be a positive integer, got ${factor}`);
  if (src.width % factor !== 0 || src.height % factor !== 0) {
    throw new Error(`Image ${src.width}x${src.height} is not divisible by ${factor}.`);
  }
  const width = src.width / factor;
  const height = src.height / factor;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const so = ((y * factor) * src.width + x * factor) * 4;
      const o = (y * width + x) * 4;
      data[o] = src.data[so];
      data[o + 1] = src.data[so + 1];
      data[o + 2] = src.data[so + 2];
      data[o + 3] = src.data[so + 3];
    }
  }
  return { width, height, data };
}

// --- Assets ------------------------------------------------------------------------------------

const spriteCache = new Map();
function sprite(relPath) {
  let image = spriteCache.get(relPath);
  if (!image) {
    const fullPath = join(SPRITE_ROOT, `${relPath}.png`);
    if (!existsSync(fullPath)) throw new Error(`Missing sprite: ${fullPath}`);
    image = decodePng(readFileSync(fullPath));
    spriteCache.set(relPath, image);
  }
  return image;
}

function scaledSprite(relPath, factor) {
  return scaleNearest(sprite(relPath), factor);
}

/** Tiles the background over the whole image starting at (0, 0), aligned to the tile grid. */
function tileBackground(image, relPath, scale) {
  const tile = scaledSprite(relPath, scale);
  for (let y = 0; y < image.height; y += tile.height) {
    for (let x = 0; x < image.width; x += tile.width) {
      blit(image, tile, x, y);
    }
  }
}

// --- Art kit -----------------------------------------------------------------------------------

const TILE = 'backgrounds/tiles/bg_navy_diamond_tile';
const LOGO = 'logo/logo_crooked_pips_main';
const ICON_512 = 'logo/logo_crooked_pips_icon_512x512';
const DIVIDER = 'menu/cursors/menu_divider_96x5';
const RELIC_BAR = [
  'relics_and_cheats/relics/relic_crown',
  'relics_and_cheats/relics/relic_gold_coin',
  'relics_and_cheats/relics/relic_loaded_heart',
  'relics_and_cheats/relics/relic_lightning_charm',
  'relics_and_cheats/relics/relic_skull_token',
];

const OUTPUTS = {
  cover: { file: 'itch_cover_630x500.png', width: 630, height: 500 },
  banner: { file: 'itch_banner_960x320.png', width: 960, height: 320 },
  icon: { file: 'itch_icon_256x256.png', width: 256, height: 256 },
};

/** 630x500 itch.io cover: logo, divider, dealer vs skull, hero dice diamond, relic bar. */
function buildCover() {
  const { width: W, height: H } = OUTPUTS.cover;
  const img = createImage(W, H, COLOR.ink);

  // Full tiled ink-navy diamond field with subtle night bands top and bottom.
  tileBackground(img, TILE, 2);
  fillRect(img, 0, 0, W, 14, COLOR.night);
  fillRect(img, 0, H - 14, W, 14, COLOR.night);
  fillRect(img, 0, 14, W, 1, COLOR.slate700);
  fillRect(img, 0, H - 15, W, 1, COLOR.slate700);
  // A quiet inner navy hairline keeps the bands from reading as plain bars.
  fillRect(img, 0, 9, W, 1, COLOR.slate900);
  fillRect(img, 0, H - 10, W, 1, COLOR.slate900);

  // Crisp gold + slate double-pixel frame around everything.
  strokeRect(img, 0, 0, W, H, 2, COLOR.gold);
  strokeRect(img, 2, 2, W - 4, H - 4, 2, COLOR.slate700);

  // Hero logo 3x (600x216) centered near the top.
  blit(img, scaledSprite(LOGO, 3), 15, 18);

  // Divider 3x (288x15) beneath the logo.
  blit(img, scaledSprite(DIVIDER, 3), 171, 240);

  // Flanking portraits 3x (144x144).
  blit(img, scaledSprite('characters/the_dealer/the_dealer_portrait', 3), 24, 260);
  blit(img, scaledSprite('characters/the_croupier_skull/the_croupier_skull_portrait', 3), 462, 260);

  // Hero dice diamond: 3x (72x72) each, staggered height, between the portraits.
  blit(img, scaledSprite('dice/static/die_gold_special', 3), 279, 250);
  blit(img, scaledSprite('dice/static/die_ivory_special', 3), 195, 292);
  blit(img, scaledSprite('dice/static/die_cursed_special', 3), 363, 292);
  blit(img, scaledSprite('dice/static/die_glass_6', 3), 279, 334);

  // Bottom relic bar: 7 slots at 2x (48x48), centered at y = 432.
  // [gold chips] [crown] [gold coin] [loaded heart] [lightning] [skull token] [vermilion chips]
  const slot = 48;
  const gap = 6;
  const slotCount = 7;
  const barW = slotCount * slot + (slotCount - 1) * gap;
  const barX = Math.round((W - barW) / 2);
  const barY = 432;
  for (let i = 0; i < slotCount; i++) {
    const x = barX + i * (slot + gap);
    const hasRelic = i >= 1 && i <= 5;
    blit(img, scaledSprite(`ui/panels/${hasRelic ? 'panel_slot_active' : 'panel_slot_empty'}`, 2), x, barY);
    if (hasRelic) {
      blit(img, scaledSprite(RELIC_BAR[i - 1], 2), x, barY);
    } else {
      const chip = scaledSprite(`ui/chips/${i === 0 ? 'chip_gold_stack' : 'chip_vermilion_stack'}`, 2);
      blit(img, chip, x + (slot - chip.width) / 2, barY + (slot - chip.height) / 2);
    }
  }

  return img;
}

/** 960x320 itch.io banner: tiled center band, framed ink bands, 3x logo flanked by hustler and skull. */
function buildBanner() {
  const { width: W, height: H } = OUTPUTS.banner;
  const img = createImage(W, H, COLOR.night);

  // Tiled 2x band across the center, with ink bands and slate rules above and below.
  tileBackground(img, TILE, 2);
  fillRect(img, 0, 0, W, 40, COLOR.ink);
  fillRect(img, 0, 0, W, 1, COLOR.slate900);
  fillRect(img, 0, H - 40, W, 40, COLOR.ink);
  fillRect(img, 0, H - 1, W, 1, COLOR.slate900);
  fillRect(img, 0, 40, W, 2, COLOR.slate700);
  fillRect(img, 0, H - 42, W, 2, COLOR.slate700);

  // Gold + slate double-pixel frame.
  strokeRect(img, 0, 0, W, H, 2, COLOR.gold);
  strokeRect(img, 2, 2, W - 4, H - 4, 2, COLOR.slate700);
  // Slim gold pinstripes just inside the ink bands.
  fillRect(img, 4, 6, W - 8, 1, COLOR.amber700);
  fillRect(img, 4, H - 7, W - 8, 1, COLOR.amber700);

  // Centered logo 3x (600x216), with even breathing room inside the 320px height.
  blit(img, scaledSprite(LOGO, 3), 180, 52);

  // Left flank: hustler 3x (144x144), mint + ivory dice 2x (48x48), gold chips 2x (32x32).
  blit(img, scaledSprite('characters/the_hustler/the_hustler_portrait', 3), 16, 58);
  blit(img, scaledSprite('dice/static/die_mint_special', 2), 16, 208);
  blit(img, scaledSprite('dice/static/die_ivory_6', 2), 70, 208);
  blit(img, scaledSprite('ui/chips/chip_gold_stack', 2), 126, 216);

  // Right flank: croupier skull 3x, cursed + glass dice 2x, vermilion chips 2x (mirrored).
  blit(img, scaledSprite('characters/the_croupier_skull/the_croupier_skull_portrait', 3), 800, 58);
  blit(img, scaledSprite('dice/static/die_cursed_special', 2), 896, 208);
  blit(img, scaledSprite('dice/static/die_glass_6', 2), 842, 208);
  blit(img, scaledSprite('ui/chips/chip_vermilion_stack', 2), 802, 216);

  return img;
}

/** 256x256 itch.io icon: exact 2:1 nearest-neighbor sample of the 512x512 master icon. */
function buildIcon() {
  const { width: W, height: H } = OUTPUTS.icon;
  const source = sprite(ICON_512);
  if (source.width !== W * 2 || source.height !== H * 2) {
    throw new Error(`Expected ${ICON_512}.png to be 512x512, got ${source.width}x${source.height}.`);
  }
  const sampled = downscaleNearest(source, 2);
  // The master icon is opaque, but composite over ink so the result is guaranteed opaque palette.
  const img = createImage(W, H, COLOR.ink);
  blit(img, sampled, 0, 0);
  return img;
}

/**
 * Builds the three PNG files into `outDir` (defaults to release-kit/itch/).
 * Returns per-file metadata; the same inputs always produce byte-identical files.
 */
export function buildItchArt(outDir = DEFAULT_OUT) {
  readPaletteFile();
  spriteCache.clear();
  mkdirSync(outDir, { recursive: true });

  const built = [
    { ...OUTPUTS.cover, image: buildCover() },
    { ...OUTPUTS.banner, image: buildBanner() },
    { ...OUTPUTS.icon, image: buildIcon() },
  ];

  return built.map(({ file, width, height, image }) => {
    if (image.width !== width || image.height !== height) {
      throw new Error(`${file}: built ${image.width}x${image.height}, expected ${width}x${height}.`);
    }
    const png = encodePng(image);
    const path = join(outDir, file);
    writeFileSync(path, png);
    return { file, path, width, height, bytes: png.length };
  });
}

function main() {
  const outDir = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_OUT;
  const results = buildItchArt(outDir);
  for (const result of results) {
    process.stdout.write(`itch art: ${result.file} ${result.width}x${result.height} ${result.bytes} bytes -> ${result.path}\n`);
  }
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();

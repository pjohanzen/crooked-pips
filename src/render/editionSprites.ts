import type { Assets } from '../assets/assetLoader';
import type { Ctx } from '../assets/spriteAnim';
import type { DieEdition, Edition, RelicId } from '../types';
import { C, type PaletteColor } from './palette';

export type RelicArt = {
  sprite: string;
  frame: PaletteColor | null;
  badge: string | null;
};

const ART_SIZE = 24;
const BRASS_CYCLE_MS = 2200;
const BRASS_STEP_MS = 70;
const BRASS_STEPS = 6;
const GILDED_STEP_MS = 110;
const GILDED_PHASES = 8;
const PARADOX_STEP_MS = 280;

/**
 * The 12 original relics use their own art; the 18 new ones each pair a unique existing 24x24
 * sprite with a distinct frame colour and corner badge so all 30 read differently at a glance.
 */
const RELIC_ART: Record<RelicId, RelicArt> = {
  magnet: { sprite: 'relic_magnet', frame: null, badge: null },
  gold_coin: { sprite: 'relic_gold_coin', frame: null, badge: null },
  hourglass: { sprite: 'relic_hourglass', frame: null, badge: null },
  padlock: { sprite: 'relic_padlock', frame: null, badge: null },
  horseshoe: { sprite: 'relic_horseshoe', frame: null, badge: null },
  clover: { sprite: 'relic_clover', frame: null, badge: null },
  crown: { sprite: 'relic_crown', frame: null, badge: null },
  loaded_heart: { sprite: 'relic_loaded_heart', frame: null, badge: null },
  lightning_charm: { sprite: 'relic_lightning_charm', frame: null, badge: null },
  eye_amulet: { sprite: 'relic_eye_amulet', frame: null, badge: null },
  skull_token: { sprite: 'relic_skull_token', frame: null, badge: null },
  scales: { sprite: 'relic_scales', frame: null, badge: null },
  blood_ledger: { sprite: 'relic_loaded_heart', frame: C.red, badge: 'icon_skull' },
  loaded_sleeve: { sprite: 'cheat_wax_seal', frame: C.violetHi, badge: 'icon_arrow_up' },
  compound_interest: { sprite: 'relic_gold_coin', frame: C.mint, badge: 'icon_arrow_up' },
  echo_chamber: { sprite: 'cheat_the_splitter', frame: C.ice, badge: 'icon_sound_on' },
  double_down_coin: { sprite: 'cheat_rigged_coupon', frame: C.goldHi, badge: 'icon_bolt' },
  heat_sink: { sprite: 'relic_hourglass', frame: C.red, badge: 'icon_bolt' },
  rigged_magnet: { sprite: 'relic_magnet', frame: C.gold, badge: 'icon_gear' },
  pair_engine: { sprite: 'relic_padlock', frame: C.blue, badge: 'icon_gear' },
  straight_shooter: { sprite: 'relic_lightning_charm', frame: C.ice, badge: 'icon_arrow_up' },
  boxcars_bell: { sprite: 'relic_horseshoe', frame: C.gold, badge: 'icon_star' },
  snake_eyes_charm: { sprite: 'relic_eye_amulet', frame: C.redHi, badge: 'icon_die_mini' },
  bribe_pouch: { sprite: 'relic_crown', frame: C.amber700, badge: 'icon_coin' },
  glass_foundry: { sprite: 'cheat_mercury_vial', frame: C.iceHi, badge: 'icon_heart_full' },
  steel_press: { sprite: 'cheat_fixer_clamp', frame: C.slate100, badge: 'icon_lock_closed' },
  lucky_penny: { sprite: 'relic_clover', frame: C.gold, badge: 'icon_coin' },
  tax_haven: { sprite: 'relic_scales', frame: C.mint, badge: 'icon_coin' },
  croupiers_cut: { sprite: 'relic_skull_token', frame: C.violet, badge: 'icon_cross' },
  chaos_die_charm: { sprite: 'cheat_paradox_chip', frame: C.violetHi, badge: 'icon_die_mini' },
};

/** Crisp 5x5 pixel glyphs for corner badges, avoiding blurry half-size downscaling of 12x12 icons. */
const BADGE_GLYPHS: Record<string, readonly string[]> = {
  icon_skull: ['.###.', '#.#.#', '#####', '.###.', '.#.#.'],
  icon_arrow_up: ['..#..', '.###.', '#.#.#', '..#..', '..#..'],
  icon_sound_on: ['#..#.', '##..#', '##.#.', '##..#', '#..#.'],
  icon_bolt: ['..##.', '.##..', '#####', '..##.', '.##..'],
  icon_gear: ['.#.#.', '.###.', '#.#.#', '.###.', '.#.#.'],
  icon_star: ['..#..', '.###.', '#####', '.###.', '..#..'],
  icon_die_mini: ['#####', '#.#.#', '##.##', '#.#.#', '#####'],
  icon_coin: ['.###.', '#.#..', '.###.', '..#.#', '.###.'],
  icon_heart_full: ['.#.#.', '#####', '#####', '.###.', '..#..'],
  icon_lock_closed: ['.###.', '.#.#.', '#####', '##.##', '#####'],
  icon_cross: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
};

export function relicArt(id: RelicId): RelicArt {
  return RELIC_ART[id];
}

/** Transparent pixels inside the grid that share a 4-connected edge with a solid pixel. */
export function outlinePixels(solid: boolean[][]): [number, number][] {
  const h = solid.length;
  const w = h > 0 ? solid[0]!.length : 0;
  const result: [number, number][] = [];
  for (let y = 0; y < h; y++) {
    const row = solid[y]!;
    for (let x = 0; x < w; x++) {
      if (row[x]) continue;
      if (
        (y > 0 && solid[y - 1]![x]) ||
        (y + 1 < h && solid[y + 1]![x]) ||
        (x > 0 && row[x - 1]) ||
        (x + 1 < w && row[x + 1])
      ) {
        result.push([x, y]);
      }
    }
  }
  return result;
}

/** Solid pixels that sit on the outer boundary of the shape (adjacent to empty or grid edge). */
export function rimPixels(solid: boolean[][]): [number, number][] {
  const h = solid.length;
  const w = h > 0 ? solid[0]!.length : 0;
  const result: [number, number][] = [];
  for (let y = 0; y < h; y++) {
    const row = solid[y]!;
    for (let x = 0; x < w; x++) {
      if (!row[x]) continue;
      if (
        y === 0 ||
        y === h - 1 ||
        x === 0 ||
        x === w - 1 ||
        !solid[y - 1]![x] ||
        !solid[y + 1]![x] ||
        !row[x - 1] ||
        !row[x + 1]
      ) {
        result.push([x, y]);
      }
    }
  }
  return result;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function touchesEdge(solid: boolean[][]): boolean {
  const h = solid.length;
  const w = h > 0 ? solid[0]!.length : 0;
  for (let x = 0; x < w; x++) {
    if (solid[0]![x] || solid[h - 1]![x]) return true;
  }
  for (let y = 0; y < h; y++) {
    if (solid[y]![0] || solid[y]![w - 1]) return true;
  }
  return false;
}

export class EditionSprites {
  private readonly solids = new Map<string, boolean[][]>();
  private readonly outlines = new Map<string, [number, number][]>();
  private readonly rims = new Map<string, [number, number][]>();
  private readonly cache = new Map<string, HTMLCanvasElement>();

  constructor(private readonly assets: Assets) {}

  /** Draws a relic icon (24x24) with its frame tint, badge and edition. */
  relic(g: Ctx, id: RelicId, edition: Edition | null, x: number, y: number, time: number): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const art = relicArt(id);
    if (art.frame) {
      g.drawImage(this.frameLayer(art.sprite, art.frame), rx, ry);
    }
    g.drawImage(this.assets.sprite(art.sprite), rx, ry);
    if (art.badge) {
      g.drawImage(this.badgeLayer(art.badge, art.frame ?? C.bone100), rx + ART_SIZE - 7, ry + ART_SIZE - 7);
    }
    if (edition) {
      this.drawEdition(g, art.sprite, edition, rx, ry, time);
    }
  }

  /** The same icon as a flat silhouette in one palette colour, for locked entries. */
  silhouette(g: Ctx, id: RelicId, color: PaletteColor, x: number, y: number): void {
    const { sprite } = relicArt(id);
    const key = `sil:${sprite}:${color}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      const solid = this.solidOf(sprite);
      const [c, ctx] = makeCanvas(ART_SIZE, ART_SIZE);
      ctx.fillStyle = color;
      for (let py = 0; py < solid.length; py++) {
        const row = solid[py]!;
        for (let px = 0; px < row.length; px++) {
          if (row[px]) ctx.fillRect(px, py, 1, 1);
        }
      }
      canvas = c;
      this.cache.set(key, canvas);
    }
    g.drawImage(canvas, Math.round(x), Math.round(y));
  }

  /** Draws only the edition effect for a 24x24 die sprite called `sprite`, over a die already drawn there. */
  dieEdition(g: Ctx, sprite: string, edition: DieEdition, x: number, y: number, time: number): void {
    this.drawEdition(g, sprite, edition, Math.round(x), Math.round(y), time);
  }

  /** 2x2 gold pip in a corner that marks a weighted face. Corner is of a 24x24 die at x, y. */
  weightPip(g: Ctx, x: number, y: number): void {
    const rx = Math.round(x);
    const ry = Math.round(y);
    g.fillStyle = C.ink;
    g.fillRect(rx + 18, ry + 2, 4, 4);
    g.fillStyle = C.goldHi;
    g.fillRect(rx + 19, ry + 3, 2, 2);
  }

  private drawEdition(g: Ctx, sprite: string, edition: Edition, rx: number, ry: number, time: number): void {
    const t = Math.max(0, time);
    switch (edition) {
      case 'brass': {
        const cycle = t % BRASS_CYCLE_MS;
        const phase = cycle < BRASS_STEPS * BRASS_STEP_MS ? Math.floor(cycle / BRASS_STEP_MS) : -1;
        g.drawImage(this.brassLayer(sprite, phase), rx, ry);
        break;
      }
      case 'gilded': {
        const phase = Math.floor(t / GILDED_STEP_MS) % GILDED_PHASES;
        g.drawImage(this.gildedLayer(sprite, phase), rx, ry);
        break;
      }
      case 'paradox': {
        const phase = Math.floor(t / PARADOX_STEP_MS) % 2;
        g.drawImage(this.paradoxLayer(sprite, phase), rx, ry);
        break;
      }
      case 'smuggled': {
        g.drawImage(this.smuggledLayer(sprite), rx, ry);
        break;
      }
    }
  }

  private frameLayer(sprite: string, color: PaletteColor): HTMLCanvasElement {
    const key = `frame:${sprite}:${color}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      const solid = this.solidOf(sprite);
      const outline = this.outlineOf(sprite);
      const [c, ctx] = makeCanvas(ART_SIZE, ART_SIZE);
      ctx.fillStyle = color;
      for (const [px, py] of outline) ctx.fillRect(px, py, 1, 1);
      // If the sprite touches the 24x24 boundary, add a corner-cut tag line underneath.
      if (touchesEdge(solid)) {
        ctx.fillRect(4, ART_SIZE - 1, ART_SIZE - 8, 1);
      }
      canvas = c;
      this.cache.set(key, canvas);
    }
    return canvas;
  }

  private badgeLayer(badge: string, color: PaletteColor): HTMLCanvasElement {
    const key = `badge:${badge}:${color}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      const [c, ctx] = makeCanvas(7, 7);
      // Corner-cut ink backing so the 5x5 glyph stays legible over any relic.
      ctx.fillStyle = C.ink;
      ctx.fillRect(1, 0, 5, 7);
      ctx.fillRect(0, 1, 7, 5);
      ctx.fillStyle = color;
      const glyph = BADGE_GLYPHS[badge];
      if (glyph) {
        for (let gy = 0; gy < glyph.length; gy++) {
          const row = glyph[gy]!;
          for (let gx = 0; gx < row.length; gx++) {
            if (row[gx] === '#') ctx.fillRect(1 + gx, 1 + gy, 1, 1);
          }
        }
      } else {
        // Fallback: sample the 12x12 icon's opaque pixels at 2px stride into 5x5.
        const solid = this.solidOf(badge);
        for (let gy = 0; gy < 5; gy++) {
          for (let gx = 0; gx < 5; gx++) {
            if (solid[gy * 2 + 1]?.[gx * 2 + 1]) ctx.fillRect(1 + gx, 1 + gy, 1, 1);
          }
        }
      }
      canvas = c;
      this.cache.set(key, canvas);
    }
    return canvas;
  }

  private brassLayer(sprite: string, phase: number): HTMLCanvasElement {
    const key = `brass:${sprite}:${phase}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      const solid = this.solidOf(sprite);
      const rim = this.rimOf(sprite);
      const [c, ctx] = makeCanvas(ART_SIZE, ART_SIZE);
      // Permanent top-left corner glint on the nearest rim pixels.
      ctx.fillStyle = C.gold;
      let minSum = Infinity;
      for (const [px, py] of rim) {
        const s = px + py;
        if (s < minSum) minSum = s;
      }
      for (const [px, py] of rim) {
        if (px + py <= minSum + 2) ctx.fillRect(px, py, 1, 1);
      }
      // Sweeping diagonal glint across the top-left corner during active phases.
      if (phase >= 0) {
        const diag = minSum + phase * 2;
        for (let py = 0; py < ART_SIZE; py++) {
          const row = solid[py]!;
          for (let px = 0; px < ART_SIZE; px++) {
            if (!row[px] || px > 14 || py > 14) continue;
            const d = px + py - diag;
            if (d === 0 || d === 1) {
              ctx.fillStyle = d === 0 ? C.goldHi : C.gold;
              ctx.fillRect(px, py, 1, 1);
            }
          }
        }
      }
      canvas = c;
      this.cache.set(key, canvas);
    }
    return canvas;
  }

  private gildedLayer(sprite: string, phase: number): HTMLCanvasElement {
    const key = `gilded:${sprite}:${phase}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      const rim = this.rimOf(sprite);
      const [c, ctx] = makeCanvas(ART_SIZE, ART_SIZE);
      for (const [px, py] of rim) {
        const wave = (px + py + phase * 2) % 16;
        ctx.fillStyle = wave < 5 ? C.goldHi : C.gold;
        ctx.fillRect(px, py, 1, 1);
      }
      canvas = c;
      this.cache.set(key, canvas);
    }
    return canvas;
  }

  private paradoxLayer(sprite: string, phase: number): HTMLCanvasElement {
    const key = `paradox:${sprite}:${phase}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      const outline = this.outlineOf(sprite);
      const [c, ctx] = makeCanvas(ART_SIZE, ART_SIZE);
      ctx.fillStyle = C.violet;
      for (const [px, py] of outline) {
        if (((px + py) & 1) === phase) ctx.fillRect(px, py, 1, 1);
      }
      canvas = c;
      this.cache.set(key, canvas);
    }
    return canvas;
  }

  private smuggledLayer(sprite: string): HTMLCanvasElement {
    const key = `smuggled:${sprite}`;
    let canvas = this.cache.get(key);
    if (!canvas) {
      const outline = this.outlineOf(sprite);
      const pixels = outline.length > 0 ? outline : this.rimOf(sprite);
      const [c, ctx] = makeCanvas(ART_SIZE, ART_SIZE);
      ctx.fillStyle = C.blue;
      for (const [px, py] of pixels) ctx.fillRect(px, py, 1, 1);
      canvas = c;
      this.cache.set(key, canvas);
    }
    return canvas;
  }

  private solidOf(sprite: string): boolean[][] {
    let solid = this.solids.get(sprite);
    if (!solid) {
      const img = this.assets.sprite(sprite);
      const w = img.width || ART_SIZE;
      const h = img.height || ART_SIZE;
      const [, ctx] = makeCanvas(w, h);
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      solid = [];
      for (let y = 0; y < h; y++) {
        const row: boolean[] = [];
        for (let x = 0; x < w; x++) {
          row.push(data[(y * w + x) * 4 + 3]! >= 128);
        }
        solid.push(row);
      }
      this.solids.set(sprite, solid);
    }
    return solid;
  }

  private outlineOf(sprite: string): [number, number][] {
    let outline = this.outlines.get(sprite);
    if (!outline) {
      outline = outlinePixels(this.solidOf(sprite));
      this.outlines.set(sprite, outline);
    }
    return outline;
  }

  private rimOf(sprite: string): [number, number][] {
    let rim = this.rims.get(sprite);
    if (!rim) {
      rim = rimPixels(this.solidOf(sprite));
      this.rims.set(sprite, rim);
    }
    return rim;
  }
}

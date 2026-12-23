import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isRuntimeSprite, spriteKey } from '../../src/assets/assetLoader';
import { RELIC_ORDER } from '../../src/engine/catalog';
import { outlinePixels, relicArt, rimPixels } from '../../src/render/editionSprites';
import { C } from '../../src/render/palette';
import type { RelicId } from '../../src/types';

const ORIGINAL_RELICS: readonly RelicId[] = [
  'magnet',
  'gold_coin',
  'hourglass',
  'padlock',
  'horseshoe',
  'clover',
  'crown',
  'loaded_heart',
  'lightning_charm',
  'eye_amulet',
  'skull_token',
  'scales',
];

function loadManifestSprites(): Set<string> {
  const manifestPath = resolve(process.cwd(), 'public/assets/crooked_pips/data/manifest.json');
  const raw = JSON.parse(readFileSync(manifestPath, 'utf8')) as { files: { path: string }[] };
  return new Set(raw.files.map((f) => f.path).filter(isRuntimeSprite).map(spriteKey));
}

function makeGrid(rows: string[]): boolean[][] {
  return rows.map((row) => [...row].map((ch) => ch === '#'));
}

describe('relicArt', () => {
  it('returns unframed own sprites for the 12 original relics', () => {
    for (const id of ORIGINAL_RELICS) {
      expect(relicArt(id)).toEqual({
        sprite: `relic_${id}`,
        frame: null,
        badge: null,
      });
    }
  });

  it('gives all 18 new relics a palette frame and icon badge', () => {
    const paletteValues = new Set<string>(Object.values(C));
    const originals = new Set<RelicId>(ORIGINAL_RELICS);
    const newer = RELIC_ORDER.filter((id) => !originals.has(id));
    expect(newer).toHaveLength(18);

    for (const id of newer) {
      const art = relicArt(id);
      expect(art.frame).not.toBeNull();
      expect(paletteValues.has(art.frame!)).toBe(true);
      expect(art.badge).not.toBeNull();
      expect(art.badge!.startsWith('icon_')).toBe(true);
    }
  });

  it('gives every relic a unique (sprite, frame, badge) tuple', () => {
    const seen = new Set<string>();
    for (const id of RELIC_ORDER) {
      const art = relicArt(id);
      const key = `${art.sprite}|${art.frame ?? ''}|${art.badge ?? ''}`;
      expect(seen.has(key), `duplicate art tuple for ${id}: ${key}`).toBe(false);
      seen.add(key);
    }
    expect(seen.size).toBe(30);
  });

  it('references only runtime sprites present in manifest.json', () => {
    const sprites = loadManifestSprites();
    for (const id of RELIC_ORDER) {
      const art = relicArt(id);
      expect(sprites.has(art.sprite), `missing sprite ${art.sprite} for ${id}`).toBe(true);
      if (art.badge) {
        expect(sprites.has(art.badge), `missing badge ${art.badge} for ${id}`).toBe(true);
      }
    }
  });
});

describe('outlinePixels', () => {
  it('returns empty for an empty or all-solid grid', () => {
    expect(outlinePixels([])).toEqual([]);
    expect(outlinePixels(makeGrid(['##', '##']))).toEqual([]);
  });

  it('finds the 4 cardinal neighbors of a single interior pixel', () => {
    const solid = makeGrid(['...', '.#.', '...']);
    expect(outlinePixels(solid)).toEqual([
      [1, 0],
      [0, 1],
      [2, 1],
      [1, 2],
    ]);
  });

  it('stays inside grid bounds when a solid pixel sits on a corner', () => {
    const solid = makeGrid(['#..', '...', '...']);
    expect(outlinePixels(solid)).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  it('outlines a 2x2 block without diagonals or interior pixels', () => {
    const solid = makeGrid(['....', '.##.', '.##.', '....']);
    expect(outlinePixels(solid)).toEqual([
      [1, 0],
      [2, 0],
      [0, 1],
      [3, 1],
      [0, 2],
      [3, 2],
      [1, 3],
      [2, 3],
    ]);
  });
});

describe('rimPixels', () => {
  it('returns empty for an empty or all-transparent grid', () => {
    expect(rimPixels([])).toEqual([]);
    expect(rimPixels(makeGrid(['...', '...']))).toEqual([]);
  });

  it('returns the single pixel for a 1x1 shape', () => {
    const solid = makeGrid(['...', '.#.', '...']);
    expect(rimPixels(solid)).toEqual([[1, 1]]);
  });

  it('excludes interior pixels of a 3x3 block', () => {
    const solid = makeGrid(['.....', '.###.', '.###.', '.###.', '.....']);
    const rim = rimPixels(solid);
    expect(rim).toHaveLength(8);
    expect(rim).not.toContainEqual([2, 2]);
  });

  it('treats grid edges as outer boundary for a full 3x3 solid block', () => {
    const solid = makeGrid(['###', '###', '###']);
    const rim = rimPixels(solid);
    expect(rim).toHaveLength(8);
    expect(rim).not.toContainEqual([1, 1]);
  });
});

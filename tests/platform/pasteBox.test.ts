import { describe, expect, it } from 'vitest';
import { pasteBoxCssRect } from '../../src/render/pasteBox';

const BOX = { x: 58, y: 95, w: 204, h: 26 };

describe('paste box viewport mapping', () => {
  it('matches the whole-pixel fit and centring of the 320x180 canvas on a phone', () => {
    // 412x915 at 2.625x: canvas backing store 1082x2402, 3x whole-pixel scale, centred.
    const rect = pasteBoxCssRect(BOX, {
      canvasWidth: 1082,
      canvasHeight: 2402,
      left: 0,
      top: 0,
      cssWidth: 412,
      cssHeight: 915,
      integerScale: true,
    });
    const w = 320 * 3;
    const h = 180 * 3;
    const ox = (1082 - w) >> 1;
    const oy = (2402 - h) >> 1;
    const sx = 412 / 1082;
    const sy = 915 / 2402;
    expect(rect.x).toBeCloseTo((ox + (58 / 320) * w) * sx, 10);
    expect(rect.y).toBeCloseTo((oy + (95 / 180) * h) * sy, 10);
    expect(rect.w).toBeCloseTo((204 / 320) * w * sx, 10);
    expect(rect.h).toBeCloseTo((26 / 180) * h * sy, 10);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.w).toBeLessThanOrEqual(412);
    expect(rect.y + rect.h).toBeLessThanOrEqual(915);
  });

  it('stretches to the window when whole pixels do not fit', () => {
    // Narrow window: fit below 1 uses the fractional scale, even with integer scale enabled.
    const view = {
      canvasWidth: 240,
      canvasHeight: 180,
      left: 0,
      top: 0,
      cssWidth: 240,
      cssHeight: 180,
      integerScale: true,
    };
    const rect = pasteBoxCssRect(BOX, view);
    const scale = 240 / 320;
    const w = Math.round(320 * scale);
    const h = Math.round(180 * scale);
    const oy = (180 - h) >> 1;
    expect(rect.x).toBeCloseTo((58 / 320) * w, 10);
    expect(rect.y).toBeCloseTo(oy + (95 / 180) * h, 10);
    expect(rect.w).toBeCloseTo((204 / 320) * w, 10);
    expect(rect.h).toBeCloseTo((26 / 180) * h, 10);
  });

  it('follows a canvas offset inside the page and fractional scaling', () => {
    const view = {
      canvasWidth: 1600,
      canvasHeight: 900,
      left: 12,
      top: 34,
      cssWidth: 800,
      cssHeight: 450,
      integerScale: false,
    };
    const rect = pasteBoxCssRect(BOX, view);
    expect(rect.x).toBeCloseTo(12 + (58 / 320) * 800, 10);
    expect(rect.y).toBeCloseTo(34 + (95 / 180) * 450, 10);
    expect(rect.w).toBeCloseTo((204 / 320) * 800, 10);
    expect(rect.h).toBeCloseTo((26 / 180) * 450, 10);
  });

  it('returns an empty rect before the canvas has a size', () => {
    expect(
      pasteBoxCssRect(BOX, {
        canvasWidth: 0,
        canvasHeight: 0,
        left: 0,
        top: 0,
        cssWidth: 0,
        cssHeight: 0,
        integerScale: true,
      }),
    ).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });
});

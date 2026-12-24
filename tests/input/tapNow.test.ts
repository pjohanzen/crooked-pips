import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';

type Listener = (event: object) => void;
const listeners = new Map<string, Listener>();
const canvas = { addEventListener: (type: string, fn: Listener) => listeners.set(type, fn), setPointerCapture: () => {} };
const emit = (type: string, x: number, y: number, button = 0): void =>
  listeners.get(type)!({ clientX: x, clientY: y, button, buttons: 1, pointerId: 1, preventDefault() {} });

let input: Input;
let ran: number;
beforeEach(() => {
  vi.stubGlobal('window', { addEventListener: () => {} });
  const host = { canvas, toLogical: (x: number, y: number) => ({ x, y }) } as unknown as CanvasHost;
  input = new Input(host, () => {});
  ran = 0;
  input.tapNow = { rect: { x: 10, y: 10, w: 20, h: 10 }, run: () => ran++ };
});
afterEach(() => vi.unstubAllGlobals());

it('runs during the release itself, before any frame', () => {
  emit('pointerdown', 12, 12);
  expect(ran).toBe(0);
  emit('pointerup', 25, 18);
  expect(ran).toBe(1);
  // The frame still sees an ordinary tap.
  expect(input.pressed && input.released).toBe(true);
});

it('ignores a press that began or ended outside, another button, and a scene without it', () => {
  emit('pointerdown', 5, 12);
  emit('pointerup', 12, 12);
  emit('pointerdown', 12, 12);
  emit('pointerup', 30, 12);
  emit('pointerdown', 12, 12, 2);
  emit('pointerup', 12, 12, 2);
  input.tapNow = null;
  emit('pointerdown', 12, 12);
  emit('pointerup', 12, 12);
  expect(ran).toBe(0);
});

it('counts the second of two quick taps too', () => {
  for (let i = 0; i < 2; i++) {
    emit('pointerdown', 12, 12);
    emit('pointerup', 12, 12);
  }
  expect(ran).toBe(2);
});

it('ignores a press that began before there was anything to tap', () => {
  const { tapNow } = input;
  input.tapNow = null;
  emit('pointerdown', 12, 12);
  input.tapNow = tapNow;
  emit('pointerup', 12, 12);
  expect(ran).toBe(0);
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gamepads } from '../../src/input/gamepad';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';
import type { Game } from '../../src/scenes/game';
import { HoldRestart } from '../../src/scenes/holdRestart';
import { type Scene, SceneManager } from '../../src/scenes/sceneManager';
import type { RunState } from '../../src/types';

const FRAME = 16;

/** The real poller, input and scene manager, in the order of the frame loop in main.ts. */
function table() {
  const held = new Set<number>();
  const pads = new Gamepads(() => [
    { index: 0, connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.has(i) })) },
  ] as unknown as Gamepad[]);
  const canvas = { addEventListener: () => {} };
  const input = new Input({ canvas } as unknown as CanvasHost, () => {});
  const ui = {
    focusId: null,
    begin: () => {},
    end: () => {},
    dim: () => {},
    reset: () => {},
    cancelDrag: () => false,
    inspectAtPointer: () => false,
    modal: (draw: () => void) => draw(),
  };
  const played: string[] = [];
  const game = {
    ui,
    input,
    host: { g: { fillRect: () => {} } },
    toasts: { update: () => {}, draw: () => {}, held: false },
    audio: { setMood: () => {}, play: (name: string) => played.push(name) },
  } as unknown as Game;
  const scenes = new SceneManager(game);
  game.scenes = scenes;

  const log: string[] = [];
  const scene = (name: string, onKey: (key: string) => void = () => {}): Scene => ({
    mood: 'table',
    update: () => {},
    back: () => log.push(`${name} back`),
    draw: () => {
      for (const { key } of [...input.keys]) {
        log.push(`${name} ${key}`);
        onKey(key);
      }
    },
  });
  let now = 0;
  const frames = (count: number): void => {
    for (let i = 0; i < count; i++) {
      now += FRAME;
      input.keys.push(...pads.poll(now));
      scenes.frame(FRAME);
      input.endFrame();
    }
  };
  frames(1);
  return { game, scenes, held, log, played, scene, frames };
}

describe('QA: a pad press in the frame loop', () => {
  beforeEach(() => vi.stubGlobal('window', { addEventListener: () => {} }));
  afterEach(() => vi.unstubAllGlobals());

  it('reaches one scene, once, when it changes the scene', () => {
    const { scenes, held, log, scene, frames } = table();
    scenes.go(() => scene('first', () => scenes.go(() => scene('second'))));
    frames(40);
    held.add(0);
    frames(60);
    expect(log).toEqual(['first Enter']);
    held.clear();
    frames(1);
    held.add(0);
    frames(5);
    expect(log).toEqual(['first Enter', 'second Enter']);
  });

  it('does not press in the overlay that it opens, nor in the scene below when it closes', () => {
    const { game, scenes, held, log, scene, frames } = table();
    const overlay = {
      draw: () => {
        for (const { key } of game.input.keys) log.push(`overlay ${key}`);
      },
      back: () => scenes.close(),
    };
    scenes.go(() => scene('table', () => scenes.open(overlay)));
    frames(40);
    held.add(0);
    frames(10);
    expect(log).toEqual(['table Enter']);
    held.clear();
    held.add(1);
    frames(10);
    expect(scenes.hasOverlay).toBe(false);
    expect(log).toEqual(['table Enter']);
  });

  it('never restarts the run when X is held', () => {
    const { game, scenes, held, log, played, scene, frames } = table();
    const restart = new HoldRestart(game);
    scenes.go(() => ({ ...scene('table'), update: (dt: number) => restart.update(dt, {} as RunState) }));
    frames(40);
    held.add(2);
    frames(200);
    expect(log).toEqual(['table r']);
    expect(played).toEqual([]);
  });
});

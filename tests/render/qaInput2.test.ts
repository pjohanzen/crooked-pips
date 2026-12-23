import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assets } from '../../src/assets/assetLoader';
import type { BitmapFont } from '../../src/assets/bitmapFont';
import type { Ctx } from '../../src/assets/spriteAnim';
import { HAND_ORDER, MAX_HAND_LEVEL } from '../../src/engine/catalog';
import { Rng, hashSeed } from '../../src/engine/rng';
import { createRun } from '../../src/engine/runMachine';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';
import { ToastOverlay } from '../../src/render/toastOverlay';
import { Ui } from '../../src/render/ui';
import type { Game } from '../../src/scenes/game';
import { HandLevelsOverlay, LABEL_GAP, handLabel } from '../../src/scenes/handLevelsModal';
import { HoldRestart } from '../../src/scenes/holdRestart';
import { NewRunScene } from '../../src/scenes/newRunScene';
import { OptionsOverlay } from '../../src/scenes/optionsOverlay';
import { PauseOverlay } from '../../src/scenes/pauseOverlay';
import { type Scene, SceneManager } from '../../src/scenes/sceneManager';

type Listener = (event: unknown) => void;

class FakeTarget {
  private readonly listeners = new Map<string, Listener[]>();

  addEventListener(type: string, fn: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  emit(type: string, event: Record<string, unknown> = {}): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn({ preventDefault() {}, ...event });
    }
  }
}

interface PointerInit {
  x: number;
  y: number;
  button?: number;
  buttons?: number;
  pointerId?: number;
}

function makeHarness() {
  const canvasTarget = new FakeTarget();
  const windowTarget = new FakeTarget();

  const fakeCanvas = {
    addEventListener: canvasTarget.addEventListener.bind(canvasTarget),
    setPointerCapture: () => {},
  };

  const fakeCtx = {
    fillStyle: '',
    imageSmoothingEnabled: false,
    fillRect: () => {},
    drawImage: () => {},
  } as unknown as Ctx;

  vi.stubGlobal('window', {
    addEventListener: windowTarget.addEventListener.bind(windowTarget),
  });
  vi.stubGlobal('document', {
    body: { style: { cursor: 'default' } },
    fullscreenElement: null,
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => fakeCtx,
    }),
  });

  const host = {
    canvas: fakeCanvas,
    g: fakeCtx,
    toLogical: (x: number, y: number) => ({ x, y }),
  } as unknown as CanvasHost;

  const input = new Input(host, () => {});
  const spriteImg = { width: 16, height: 16 } as unknown as HTMLCanvasElement;
  const assets = {
    sprite: () => spriteImg,
    anim: () => ({ frames: [spriteImg], fps: 1 }),
  } as unknown as Assets;
  const drawnText: string[] = [];
  const font = {
    draw: (_g: unknown, text: string) => {
      drawnText.push(text);
    },
    measure: (s: string) => Math.max(0, s.length * 6 - 1),
    wrap: (s: string) => [s],
  } as unknown as BitmapFont;

  const ui = new Ui(assets, font, input);

  const pointer = (type: string, init: PointerInit): void => {
    canvasTarget.emit(type, {
      clientX: init.x,
      clientY: init.y,
      button: init.button ?? 0,
      buttons: init.buttons ?? (type === 'pointerdown' ? 1 : 0),
      pointerId: init.pointerId ?? 1,
    });
  };

  const down = (x: number, y: number, button = 0, buttons = button === 2 ? 2 : 1): void =>
    pointer('pointerdown', { x, y, button, buttons });
  const move = (x: number, y: number, button = -1, buttons = 0): void =>
    pointer('pointermove', { x, y, button, buttons });
  const up = (x: number, y: number, button = 0, buttons = 0): void =>
    pointer('pointerup', { x, y, button, buttons });
  const cancel = (): void => canvasTarget.emit('pointercancel');
  const leave = (): void => canvasTarget.emit('pointerleave');
  const blur = (): void => windowTarget.emit('blur');
  const keyDown = (key: string, opts: { shift?: boolean; repeat?: boolean } = {}): void =>
    windowTarget.emit('keydown', {
      key,
      shiftKey: opts.shift ?? false,
      repeat: opts.repeat ?? false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
    });
  const keyUp = (key: string): void => windowTarget.emit('keyup', { key });
  const paste = (text: string): void =>
    windowTarget.emit('paste', {
      clipboardData: { getData: () => text },
    });

  const frame = <T>(draw: () => T, dt = 16): T => {
    ui.begin(fakeCtx, dt);
    const result = draw();
    ui.end();
    input.endFrame();
    return result;
  };

  const makeGame = () => {
    const audio = {
      play: vi.fn(),
      setMood: vi.fn(),
      configure: vi.fn(),
    };
    const save = {
      saveRun: vi.fn(),
      saveSettings: vi.fn(),
      saveProfile: vi.fn(),
    };
    const game = {
      host,
      assets,
      font,
      dice: { static: () => {} },
      editions: { relic: () => {} },
      input,
      ui,
      audio,
      save,
      settings: { sfx: 0.5, music: 0.5, muted: false, crt: false, integerScale: false, speed: 1, shake: true },
      profile: {
        runs: 1,
        cleared: { street_hustler: [], high_roller: [], card_shark: [], crooked_house: [] },
        meta: { feats: [], unlockAll: false },
      },
      toasts: new ToastOverlay(),
      applySettings: vi.fn(),
      commit: vi.fn(),
      toggleFullscreen: vi.fn(),
    } as unknown as Game;
    game.scenes = new SceneManager(game);
    return game;
  };

  return {
    input,
    ui,
    host,
    fakeCtx,
    drawnText,
    down,
    move,
    up,
    cancel,
    leave,
    blur,
    keyDown,
    keyUp,
    paste,
    frame,
    makeGame,
  };
}

const BTN_A = { x: 10, y: 10, w: 40, h: 20 };
const BTN_B = { x: 70, y: 10, w: 40, h: 20 };

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('1. Input pointer queue (src/render/input.ts)', () => {
  it('drains 50 rapid taps bundled across frames in exact order without growing or sticking', () => {
    const h = makeHarness();
    const draw = () =>
      (h.ui.region('a', BTN_A).clicked ? 'A' : '') + (h.ui.region('b', BTN_B).clicked ? 'B' : '');
    h.frame(draw);

    let expected = '';
    let got = '';
    for (let i = 0; i < 50; i++) {
      const isA = i % 2 === 0;
      const x = isA ? 25 : 90;
      expected += isA ? 'A' : 'B';
      h.down(x, 20);
      h.up(x, 20);
      if (i % 5 === 4) got += h.frame(draw);
    }
    for (let i = 0; i < 60; i++) got += h.frame(draw);

    expect(got).toBe(expected);
    expect(h.input.down).toBe(false);
    expect(h.input.pressed).toBe(false);
    expect(h.input.released).toBe(false);
    expect(h.frame(draw)).toBe('');
  });

  it('a drag that begins in the frame another tap ends clicks the first and drags the second', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B, { draggable: true }),
      dragB: h.ui.drag('b'),
    });
    h.frame(draw);

    // Tap A, then start dragging B in the same frame.
    h.down(25, 20);
    h.up(25, 20);
    h.down(90, 20);
    h.move(115, 20, -1, 1);

    const f1 = h.frame(draw);
    expect(f1.a.clicked).toBe(true);
    expect(f1.dragB).toBeNull();

    const f2 = h.frame(draw);
    expect(f2.a.clicked).toBe(false);
    expect(f2.dragB).toBe('dragging');

    h.up(115, 20);
    const f3 = h.frame(draw);
    expect(f3.dragB).toBe('dropped');
    expect(h.input.down).toBe(false);
  });

  it('right click while a second left press is waiting stays ordered after the waiting press', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B),
      cancelled: h.input.cancelled,
    });
    h.frame(draw);

    // Tap A, then left-press B (waits), then right-press while left is held (waits behind B).
    h.down(25, 20, 0, 1);
    h.up(25, 20, 0, 0);
    h.down(90, 20, 0, 1);
    h.move(90, 20, 2, 3);

    const f1 = h.frame(draw);
    expect(f1.a.clicked).toBe(true);
    expect(f1.b.held).toBe(false);
    expect(f1.cancelled).toBe(false);

    const f2 = h.frame(draw);
    expect(f2.b.held).toBe(true);
    expect(f2.cancelled).toBe(true);

    h.move(90, 20, 2, 1);
    h.up(90, 20, 0, 0);
    const f3 = h.frame(draw);
    expect(f3.b.clicked).toBe(true);
    expect(h.input.down).toBe(false);
  });

  it('touch tap + leave + second tap in one frame keeps away/left/down accurate', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A).clicked,
      b: h.ui.region('b', BTN_B).clicked,
      away: h.input.away,
    });
    h.frame(draw);

    // Touch tap A (down, up, leave), then touch tap B (down, up, leave) in the same frame.
    h.down(25, 20);
    h.up(25, 20);
    h.leave();
    h.down(90, 20);
    h.up(90, 20);
    h.leave();

    const f1 = h.frame(draw);
    expect(f1).toEqual({ a: true, b: false, away: false });
    const f2 = h.frame(draw);
    expect(f2).toEqual({ a: false, b: true, away: false });
    const f3 = h.frame(draw);
    expect(f3).toEqual({ a: false, b: false, away: true });
    expect(h.input.down).toBe(false);
  });

  it('down + cancel + leave in one frame leaves nothing held and sets away on endFrame', () => {
    const h = makeHarness();
    const draw = () => h.ui.region('a', BTN_A);
    h.frame(draw);

    h.down(25, 20);
    h.cancel();
    h.leave();

    const f1 = h.frame(draw);
    expect(f1.held).toBe(false);
    expect(f1.clicked).toBe(false);
    expect(h.input.down).toBe(false);
    expect(h.input.away).toBe(true);
  });

  it('fuzz: bundled events with drags, sliders, right clicks, cancels, blurs and drops never leave stuck state', () => {
    type Ev = (h: ReturnType<typeof makeHarness>) => void;
    const rng = new Rng(hashSeed('QA_FUZZ_2'));
    const spots = [
      [25, 20],
      [90, 20],
      [190, 65],
      [224, 65],
      [10, 170],
    ] as const;

    for (let trial = 0; trial < 400; trial++) {
      let leftDown = false;
      let rightDown = false;
      const events: Ev[] = [];
      for (let i = 0; i < 30; i++) {
        const [x, y] = rng.pick(spots);
        const r = rng.int(16);
        if (r === 0) {
          leftDown = false;
          rightDown = false;
          events.push((h) => h.cancel());
        } else if (r === 1) {
          leftDown = false;
          rightDown = false;
          events.push((h) => h.blur());
        } else if (r === 2) {
          events.push((h) => h.leave());
        } else if (r === 3) {
          events.push((h) => h.input.drop());
        } else if (r === 4) {
          // Right button toggle
          rightDown = !rightDown;
          const bs = (leftDown ? 1 : 0) | (rightDown ? 2 : 0);
          if (rightDown) {
            events.push(leftDown ? (h) => h.move(x, y, 2, bs) : (h) => h.down(x, y, 2, bs));
          } else {
            events.push(leftDown ? (h) => h.move(x, y, 2, bs) : (h) => h.up(x, y, 2, bs));
          }
        } else if (r < 9) {
          const bs = (leftDown ? 1 : 0) | (rightDown ? 2 : 0);
          events.push((h) => h.move(x, y, -1, bs));
        } else {
          leftDown = !leftDown;
          const bs = (leftDown ? 1 : 0) | (rightDown ? 2 : 0);
          if (leftDown) {
            events.push(rightDown ? (h) => h.move(x, y, 0, bs) : (h) => h.down(x, y, 0, bs));
          } else {
            events.push(rightDown ? (h) => h.move(x, y, 0, bs) : (h) => h.up(x, y, 0, bs));
          }
        }
      }
      // End with all buttons released so final state must be completely clean.
      if (leftDown) {
        const bs = rightDown ? 2 : 0;
        events.push(rightDown ? (h) => h.move(25, 20, 0, bs) : (h) => h.up(25, 20, 0, bs));
      }
      if (rightDown) events.push((h) => h.up(25, 20, 2, 0));

      const h = makeHarness();
      let sliderVal = 0.5;
      const draw = () => {
        const a = h.ui.region('a', BTN_A, { draggable: true, inspectable: true });
        const b = h.ui.region('b', BTN_B);
        sliderVal = h.ui.slider('slider-sfx', sliderVal, 'slider_fill_gold', 163, 61);
        return { a, b, dragA: h.ui.drag('a') };
      };
      h.frame(draw);
      for (let i = 0; i < events.length; ) {
        const count = 1 + rng.int(6);
        for (const end = Math.min(events.length, i + count); i < end; i++) events[i]!(h);
        h.frame(draw);
      }
      // Drain any queued taps.
      for (let i = 0; i < events.length; i++) h.frame(draw);

      const final = h.frame(draw);
      expect(h.input.down, `trial ${trial}`).toBe(false);
      expect(final.a.held, `trial ${trial}`).toBe(false);
      expect(final.b.held, `trial ${trial}`).toBe(false);
      expect(final.dragA, `trial ${trial}`).toBeNull();
      expect(sliderVal, `trial ${trial}`).toBeGreaterThanOrEqual(0);
      expect(sliderVal, `trial ${trial}`).toBeLessThanOrEqual(1);
    }
  });
});

describe('2. Ui held, drag, slider, and long press (src/render/ui.ts)', () => {
  it(
    'clicking a draggable die and moving the mouse away in the same frame is a click, not a drag',
    () => {
      const h = makeHarness();
      const draw = () => ({
        die: h.ui.region('tray0', BTN_A, { draggable: true, inspectable: true }),
        drag: h.ui.drag('tray0'),
      });
      h.frame(draw);

      // Player clicks die at (25, 20) and immediately moves mouse away after releasing button.
      h.down(25, 20);
      h.up(25, 20);
      h.move(60, 20, -1, 0);

      const r = h.frame(draw);
      expect(r.die.clicked).toBe(true);
      expect(r.drag).toBeNull();
    },
  );

  it(
    'holding a draggable die, then releasing it and moving away in one frame, is a click, not a drag',
    () => {
      const h = makeHarness();
      const draw = () => ({
        die: h.ui.region('tray0', BTN_A, { draggable: true, inspectable: true }),
        drag: h.ui.drag('tray0'),
      });
      h.frame(draw);

      // Frame 1: press die without dragging.
      h.down(25, 20);
      const f1 = h.frame(draw);
      expect(f1.die.held).toBe(true);
      expect(f1.drag).toBeNull();

      // Frame 2: release at press spot, then move mouse away with button up.
      h.up(25, 20);
      h.move(60, 20, -1, 0);
      const f2 = h.frame(draw);
      expect(f2.die.clicked).toBe(true);
      expect(f2.drag).toBeNull();
    },
  );

  it('drops what a relic was let go over, not where the pointer went next', () => {
    const h = makeHarness();
    const draw = () => {
      h.ui.region('relic0', BTN_A, { draggable: true, inspectable: true });
      return { drag: h.ui.drag('relic0'), x: h.ui.pointer.x };
    };
    h.frame(draw);
    h.down(25, 20);
    h.frame(draw);
    h.move(90, 20, -1, 1);
    expect(h.frame(draw)).toEqual({ drag: 'dragging', x: 90 });
    h.up(100, 20);
    h.move(200, 20, -1, 0);
    expect(h.frame(draw)).toEqual({ drag: 'dropped', x: 100 });
    expect(h.frame(draw)).toEqual({ drag: null, x: 200 });
  });

  it('a press that began on a disabled button does not click it once it comes alive', () => {
    const h = makeHarness();
    const draw = (disabled: boolean, eager = false) => () => h.ui.region('roll', BTN_A, { disabled, eager });
    h.frame(draw(true));
    h.down(25, 20);
    h.frame(draw(true));
    expect(h.frame(draw(false)).held).toBe(false);
    h.up(25, 20);
    expect(h.frame(draw(false)).clicked).toBe(false);

    // The next press is an ordinary one.
    h.down(25, 20);
    h.up(25, 20);
    expect(h.frame(draw(false)).clicked).toBe(true);

    // A die may be pressed just before it lands.
    h.frame(draw(true, true));
    h.down(25, 20);
    h.frame(draw(true, true));
    h.frame(draw(false, true));
    h.up(25, 20);
    expect(h.frame(draw(false, true)).clicked).toBe(true);
  });

  it('slider does not jump when pointer moves away after release or leaves on touch', () => {
    const h = makeHarness();
    let val = 0.5;
    const draw = () => {
      val = h.ui.slider('slider-sfx', val, 'slider_fill_gold', 163, 61);
    };
    h.frame(draw);

    // Drag to ~50% (x = 195), release at 195, then pointer immediately moves to x = 5 in same frame.
    h.down(195, 65);
    h.frame(draw);
    const heldVal = val;
    h.up(195, 65);
    h.move(5, 65, -1, 0);
    h.frame(draw);
    expect(val).toBe(heldVal);

    // Touch tap at 100% (x = 224) + immediate pointerleave does not jump to 0.
    h.down(224, 65);
    h.up(224, 65);
    h.leave();
    h.frame(draw);
    expect(val).toBe(1);
    h.frame(draw);
    expect(val).toBe(1);
  });

  it('slider clamps cleanly when dragged and released far outside its bounds', () => {
    const h = makeHarness();
    let val = 0.5;
    const draw = () => {
      val = h.ui.slider('slider-sfx', val, 'slider_fill_gold', 163, 61);
    };
    h.frame(draw);

    // Drag far left and release outside.
    h.down(195, 65);
    h.frame(draw);
    h.move(0, 170, -1, 1);
    h.up(0, 170);
    h.frame(draw);
    expect(val).toBe(0);

    // Drag far right and release outside.
    h.down(195, 65);
    h.frame(draw);
    h.move(319, 0, -1, 1);
    h.up(319, 0);
    h.frame(draw);
    expect(val).toBe(1);

    // Drag vertically far outside while keeping x at middle (x = 195) keeps middle value.
    h.down(195, 65);
    h.frame(draw);
    h.move(195, 175, -1, 1);
    h.up(195, 175);
    h.frame(draw);
    expect(val).toBe(0.5);
  });

  it('fuzz: slider final value matches between one-event-per-frame and bundled frames', () => {
    type Ev = (h: ReturnType<typeof makeHarness>) => void;
    const rng = new Rng(hashSeed('SLIDER_FUZZ'));
    const xs = [10, 166, 180, 195, 210, 224, 300] as const;

    const runStory = (events: Ev[], perFrame: () => number): number => {
      const h = makeHarness();
      let val = 0.5;
      const draw = () => {
        val = h.ui.slider('slider-sfx', val, 'slider_fill_gold', 163, 61);
      };
      h.frame(draw);
      for (let i = 0; i < events.length; ) {
        for (const end = Math.min(events.length, i + perFrame()); i < end; i++) events[i]!(h);
        h.frame(draw);
      }
      for (let i = 0; i < events.length; i++) h.frame(draw);
      return val;
    };

    for (let trial = 0; trial < 300; trial++) {
      let isDown = false;
      const events: Ev[] = [];
      for (let i = 0; i < 20; i++) {
        const x = rng.pick(xs);
        const y = rng.int(4) === 0 ? 150 : 65;
        const r = rng.int(8);
        if (r === 0) {
          events.push((h) => h.leave());
        } else if (r < 4) {
          const bs = isDown ? 1 : 0;
          events.push((h) => h.move(x, y, -1, bs));
        } else {
          isDown = !isDown;
          events.push(isDown ? (h) => h.down(x, y) : (h) => h.up(x, y));
        }
      }
      if (isDown) events.push((h) => h.up(195, 65));

      const slow = runStory(events, () => 1);
      const fast = runStory(events, () => 1 + rng.int(6));
      expect(fast, `slider trial ${trial}`).toBe(slow);
    }
  });

  it('long press on touch: inspects dice when still on target, cancels on pointercancel, never inspects relics', () => {
    const h = makeHarness();
    const draw = () => ({
      die: h.ui.region('tray0', BTN_A, { draggable: true, inspectable: true }),
      relic: h.ui.region('relic0', BTN_B, { draggable: true }),
    });
    h.frame(draw);

    // Touch down on die, cancel before 420ms -> no inspect.
    h.down(25, 20);
    h.frame(draw, 300);
    h.cancel();
    expect(h.frame(draw, 200).die.inspected).toBe(false);

    // Touch down on relic (draggable, not inspectable) for 600ms -> never inspects.
    h.down(90, 20);
    h.frame(draw, 16);
    expect(h.frame(draw, 600).relic.inspected).toBe(false);
    h.up(90, 20);
    h.leave();
    expect(h.frame(draw, 16).relic.clicked).toBe(true);
  });
});

describe('3. SceneManager key dropping and scene transitions (src/scenes/sceneManager.ts)', () => {
  it('typing a seed in NewRunScene keeps all typed characters and pasted text', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const scene = new NewRunScene(game);
    const draw = () => scene.draw(h.ui);
    h.frame(draw);

    // Click the seed field (x: 74, y: 156, w: 66, h: 18).
    h.down(100, 165);
    h.up(100, 165);
    h.frame(draw);

    // Type multiple keys in one frame, then backspace, then another key.
    h.keyDown('a');
    h.keyDown('b');
    h.keyDown('c');
    h.frame(draw);
    h.keyDown('Backspace');
    h.keyDown('9');
    h.drawnText.length = 0;
    h.frame(draw);
    expect(h.drawnText.some((t) => t.startsWith('AB9'))).toBe(true);

    // Clear button ('seed-clear') only renders when seed is non-empty.
    h.down(150, 165);
    h.up(150, 165);
    h.frame(draw);
    h.drawnText.length = 0;
    h.frame(draw);
    expect(h.drawnText).toContain('RANDOM');

    // Paste works too.
    h.down(100, 165);
    h.up(100, 165);
    h.frame(draw);
    h.paste('CROOKED');
    h.drawnText.length = 0;
    h.frame(draw);
    expect(h.drawnText.some((t) => t.startsWith('CROOKED'))).toBe(true);

    // Verify editing exits cleanly on Enter.
    h.keyDown('Enter');
    h.frame(draw);
    h.frame(draw);
    expect(h.ui.navEnabled).toBe(true);
  });

  it('holding R to restart still works across frames and survives overlay open/close', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'HOLD001', deck: 'street_hustler', stake: 'ivory' });
    const hold = new HoldRestart(game);

    // Hold R, open and close an overlay, keep holding R -> still held.
    h.keyDown('r');
    game.scenes.open(new PauseOverlay(game, run));
    expect(h.input.keys).toEqual([]);
    expect(h.input.isHeld('r')).toBe(true);
    game.scenes.close();
    expect(h.input.isHeld('r')).toBe(true);

    // Advance 600ms while holding R -> triggers quickRestart (starts scene wipe).
    const goSpy = vi.spyOn(game.scenes, 'go');
    hold.update(300, run);
    expect(goSpy).not.toHaveBeenCalled();
    hold.update(350, run);
    expect(goSpy).toHaveBeenCalledTimes(1);
    h.keyUp('r');
    expect(h.input.isHeld('r')).toBe(false);
  });

  it('holding an arrow key drops only the overlay-open frame and keeps repeating afterward', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'ARROW01', deck: 'street_hustler', stake: 'ivory' });
    const baseScene: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        ui.button('base-btn', 'BASE', 10, 10, 60, 'mint');
      },
      back: () => {},
    };
    game.scenes.go(() => baseScene);
    // Finish wipe out + wipe in.
    for (let i = 0; i < 30; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    // Open PauseOverlay while ArrowDown is pressed in the same frame -> ArrowDown is dropped.
    h.keyDown('ArrowDown');
    game.scenes.open(new PauseOverlay(game, run));
    game.scenes.frame(16);
    h.input.endFrame();
    expect(h.ui.focusId).toBe('resume');

    // Subsequent repeated ArrowDown moves focus inside PauseOverlay.
    h.keyDown('ArrowDown', { repeat: true });
    game.scenes.frame(16);
    h.input.endFrame();
    expect(h.ui.focusId).not.toBe('resume');
  });

  it('overlays opened from overlays drop keys on open and close without leaking to the layer below', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'STACK01', deck: 'street_hustler', stake: 'ivory' });
    let baseSawKey = false;
    const baseScene: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        if (ui.input.keys.length > 0) baseSawKey = true;
      },
      back: () => {},
    };
    game.scenes.go(() => baseScene);
    for (let i = 0; i < 30; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    const pause = new PauseOverlay(game, run);
    game.scenes.open(pause);
    game.scenes.frame(16);
    h.input.endFrame();

    // Open OptionsOverlay on top of PauseOverlay with an extra key in the same frame.
    h.keyDown('r');
    game.scenes.open(new OptionsOverlay(game));
    expect(h.input.keys).toEqual([]);
    expect(h.ui.focusId).toBe('tab-audio');
    game.scenes.frame(16);
    h.input.endFrame();

    // Open HandLevelsOverlay on top, then close it with 'h' + extra key 'r' in same frame.
    game.scenes.open(new HandLevelsOverlay(game, run));
    game.scenes.frame(16);
    h.input.endFrame();
    h.keyDown('h');
    h.keyDown('r');
    game.scenes.frame(16);
    expect(h.input.keys).toEqual([]);
    h.input.endFrame();
    expect(h.ui.focusId).toBe('tab-audio');

    // Close OptionsOverlay and PauseOverlay via Escape + extra key 'r' -> base scene never sees 'r'.
    h.keyDown('Escape');
    h.keyDown('r');
    game.scenes.frame(16);
    h.input.endFrame();
    expect(h.ui.focusId).toBe('resume');

    h.keyDown('Escape');
    h.keyDown('r');
    game.scenes.frame(16);
    h.input.endFrame();
    expect(game.scenes.hasOverlay).toBe(false);
    expect(baseSawKey).toBe(false);
  });

  it(
    'a key arriving in the last frame of a wipe does not reach the new scene',
    () => {
      const h = makeHarness();
      const game = h.makeGame();
      let newSceneBackCalled = false;

      const sceneA: Scene = {
        mood: 'menu',
        update: () => {},
        draw: () => {},
        back: () => {},
      };
      const sceneB: Scene = {
        mood: 'menu',
        update: () => {},
        draw: () => {},
        back: () => {
          newSceneBackCalled = true;
        },
      };

      // Boot into sceneA.
      game.scenes.go(() => sceneA);
      for (let i = 0; i < 30; i++) {
        game.scenes.frame(20);
        h.input.endFrame();
      }

      // Start wiping out to sceneB (WIPE_MS = 190). Advance 180ms (still wiping out).
      game.scenes.go(() => sceneB);
      for (let i = 0; i < 9; i++) {
        game.scenes.frame(20);
        h.input.endFrame();
      }

      // Player presses Escape while screen is still black (final 10ms of wipe-out).
      h.keyDown('Escape');
      game.scenes.frame(20);
      h.input.endFrame();

      expect(newSceneBackCalled).toBe(false);
    },
  );
});

describe('4. handLabel monotonicity (src/scenes/handLevelsModal.ts)', () => {
  it('never grows longer, never exceeds room, and never restores tag at every hand and every level 1..99', () => {
    const measure = (s: string): number => Math.max(0, s.length * 6 - 1);
    for (const rank of HAND_ORDER) {
      for (let level = 1; level <= MAX_HAND_LEVEL; level++) {
        let prevNameWidth = Infinity;
        let tagDropped = false;
        for (let room = 200; room >= -10; room--) {
          const { name, tag } = handLabel(rank, level, room, measure);
          const nameWidth = measure(name);
          expect(
            nameWidth,
            `${rank} LV.${level} room=${room}: name "${name}" grew from ${prevNameWidth}px to ${nameWidth}px`,
          ).toBeLessThanOrEqual(prevNameWidth);
          prevNameWidth = nameWidth;

          if (tag === '') tagDropped = true;
          else {
            expect(tagDropped, `${rank} LV.${level} room=${room}: tag reappeared after dropping`).toBe(false);
            expect(
              nameWidth + LABEL_GAP + measure(tag),
              `${rank} LV.${level} room=${room}: "${name} ${tag}" exceeds room`,
            ).toBeLessThanOrEqual(room);
          }

          if (name !== '') {
            expect(nameWidth, `${rank} LV.${level} room=${room}: "${name}" exceeds room`).toBeLessThanOrEqual(room);
          }
        }
      }
    }
  });
});


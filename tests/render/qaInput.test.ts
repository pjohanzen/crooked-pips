import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assets } from '../../src/assets/assetLoader';
import type { BitmapFont } from '../../src/assets/bitmapFont';
import type { Ctx } from '../../src/assets/spriteAnim';
import { HAND_ORDER } from '../../src/engine/catalog';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';
import { Ui } from '../../src/render/ui';
import type { Game } from '../../src/scenes/game';
import { HandLevelsOverlay, handLabel } from '../../src/scenes/handLevelsModal';
import { HelpOverlay } from '../../src/scenes/helpOverlay';
import { OptionsOverlay } from '../../src/scenes/optionsOverlay';
import { PauseOverlay } from '../../src/scenes/pauseOverlay';
import { SceneManager } from '../../src/scenes/sceneManager';
import { Rng, hashSeed } from '../../src/engine/rng';
import { createRun } from '../../src/engine/runMachine';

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
  const captured: number[] = [];

  const fakeCanvas = {
    addEventListener: canvasTarget.addEventListener.bind(canvasTarget),
    setPointerCapture: (id: number) => {
      captured.push(id);
    },
  };

  vi.stubGlobal('window', {
    addEventListener: windowTarget.addEventListener.bind(windowTarget),
  });
  vi.stubGlobal('document', {
    body: { style: { cursor: 'default' } },
  });

  const host = {
    canvas: fakeCanvas,
    toLogical: (x: number, y: number) => ({ x, y }),
  } as unknown as CanvasHost;

  const gestures = vi.fn();
  const input = new Input(host, gestures);

  const spriteImg = { width: 16, height: 16 } as unknown as HTMLCanvasElement;
  const assets = {
    sprite: () => spriteImg,
    anim: () => ({ frames: [spriteImg], fps: 1 }),
  } as unknown as Assets;
  const font = {
    draw: () => {},
    measure: (s: string) => s.length * 6,
  } as unknown as BitmapFont;
  const g = {
    fillStyle: '',
    fillRect: () => {},
    drawImage: () => {},
  } as unknown as Ctx;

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

  const frame = <T>(draw: () => T, dt = 16): T => {
    ui.begin(g, dt);
    const result = draw();
    ui.end();
    input.endFrame();
    return result;
  };

  return { input, ui, down, move, up, cancel, leave, blur, frame, captured, gestures };
}

const BTN_A = { x: 10, y: 10, w: 40, h: 20 };
const BTN_B = { x: 70, y: 10, w: 40, h: 20 };

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Input and Ui.begin', () => {
  it('press and release within one frame clicks the button and leaves nothing stuck', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    h.up(25, 20);
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(true);
    expect(r.a.held).toBe(false);
    expect(r.b.clicked).toBe(false);

    // Next frame: no phantom click or stuck hold.
    const next = h.frame(draw);
    expect(next.a.clicked).toBe(false);
    expect(next.a.held).toBe(false);
  });

  it('press and release within one frame followed by fast pointer move still clicks where tapped', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    h.up(25, 20);
    h.move(90, 20);
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(true);
    expect(r.b.clicked).toBe(false);
    expect(r.b.hot).toBe(true);
  });

  it('press, fast move, and release on another button within one frame clicks neither', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    h.move(90, 20, -1, 1);
    h.up(90, 20);
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(false);
    expect(r.b.clicked).toBe(false);
    expect(r.a.held).toBe(false);
    expect(r.b.held).toBe(false);
  });

  it('press, fast move, and release on a draggable within one frame drops it cleanly', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { draggable: true }),
      drag: h.ui.drag('a'),
    });
    h.frame(draw);

    h.down(25, 20);
    h.move(90, 20, -1, 1);
    h.up(90, 20);
    const r = h.frame(draw);
    expect(r.drag).toBe('dropped');
    expect(r.a.clicked).toBe(false);

    // Drag does not survive its release.
    const next = h.frame(draw);
    expect(next.drag).toBeNull();
  });

  it('press on A, move across frames, and release on B clicks neither', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    const f1 = h.frame(draw);
    expect(f1.a.held).toBe(true);

    h.move(90, 20, -1, 1);
    h.up(90, 20);
    const f2 = h.frame(draw);
    expect(f2.a.clicked).toBe(false);
    expect(f2.b.clicked).toBe(false);
    expect(f2.a.held).toBe(false);
    expect(f2.b.held).toBe(false);
  });

  it('a tap on A and a press on B in one frame both count, one frame after the other', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    h.up(25, 20);
    h.down(90, 20);
    const f1 = h.frame(draw);
    expect([f1.a.clicked, f1.b.held]).toEqual([true, false]);
    const f2 = h.frame(draw);
    expect([f2.a.clicked, f2.b.held]).toEqual([false, true]);

    h.up(90, 20);
    expect(h.frame(draw).b.clicked).toBe(true);
  });

  it('two whole taps in one frame click both, and none is left over', () => {
    const h = makeHarness();
    const draw = () => [h.ui.region('a', BTN_A).clicked, h.ui.region('b', BTN_B).clicked];
    h.frame(draw);
    h.down(25, 20);
    h.up(25, 20);
    h.down(90, 20);
    h.up(90, 20);
    expect([h.frame(draw), h.frame(draw), h.frame(draw)]).toEqual([[true, false], [false, true], [false, false]]);
    expect(h.input.down).toBe(false);
  });

  it('gives the same clicks however the events fall into frames', () => {
    type Event = (h: ReturnType<typeof makeHarness>) => void;
    const rng = new Rng(hashSeed('FRAMES'));
    const spots = [[25, 20], [90, 20], [60, 20], [300, 170]] as const;
    /** A pointer that does what real ones can: the left button is down before it is up. */
    const story = (): Event[] => {
      let down = false;
      return Array.from({ length: 24 }, () => {
        const [x, y] = rng.pick(spots);
        const what = rng.int(12);
        if (what === 0) {
          down = false;
          return (h) => h.cancel();
        }
        if (what === 1) {
          down = false;
          return (h) => h.blur();
        }
        if (what === 2) return (h) => h.leave();
        if (what < 5) {
          const buttons = down ? 1 : 0;
          return (h) => h.move(x, y, -1, buttons);
        }
        down = !down;
        return down ? (h) => h.down(x, y) : (h) => h.up(x, y);
      });
    };
    const play = (events: Event[], perFrame: () => number): string => {
      const h = makeHarness();
      const draw = (): string => ['a', 'b'].filter((id) => h.ui.region(id, id === 'a' ? BTN_A : BTN_B).clicked).join('');
      let clicks = h.frame(draw);
      for (let i = 0; i < events.length; ) {
        for (const end = Math.min(events.length, i + perFrame()); i < end; i++) events[i]!(h);
        clicks += h.frame(draw);
      }
      for (let i = 0; i < events.length; i++) clicks += h.frame(draw);
      return clicks;
    };
    let clicked = 0;
    for (let i = 0; i < 2000; i++) {
      const events = story();
      const slow = play(events, () => 1);
      expect(play(events, () => 1 + rng.int(8)), `story ${i}`).toBe(slow);
      clicked += slow.length;
    }
    expect(clicked).toBeGreaterThan(1000);
  });

  it('a screen change drops the taps that were waiting', () => {
    const h = makeHarness();
    const draw = () => h.ui.region('a', BTN_A).clicked;
    h.frame(draw);
    for (let i = 0; i < 3; i++) {
      h.down(25, 20);
      h.up(25, 20);
    }
    h.input.drop();
    expect([h.frame(draw), h.frame(draw), h.frame(draw)]).toEqual([false, false, false]);
    expect(h.input.down).toBe(false);
  });

  it('right button held while left button is pressed and released in all 4 orders leaves nothing stuck', () => {
    const draw = (ui: Ui) => ({
      a: ui.region('a', BTN_A, { draggable: true }),
      drag: ui.drag('a'),
    });

    // Order 1: R down -> L down (move b=0 bs=3) -> L up (move b=0 bs=2) -> R up (up b=2 bs=0)
    {
      const h = makeHarness();
      h.frame(() => draw(h.ui));
      h.down(25, 20, 2, 2);
      h.frame(() => draw(h.ui));
      h.move(25, 20, 0, 3);
      expect(h.frame(() => draw(h.ui)).a.held).toBe(true);
      h.move(25, 20, 0, 2);
      expect(h.frame(() => draw(h.ui)).a.clicked).toBe(true);
      h.up(25, 20, 2, 0);
      const end = h.frame(() => draw(h.ui));
      expect(end.a.held).toBe(false);
      expect(end.drag).toBeNull();
      expect(h.input.down).toBe(false);
    }

    // Order 2: R down -> L down (move b=0 bs=3) -> R up (move b=2 bs=1) -> L up (up b=0 bs=0)
    {
      const h = makeHarness();
      h.frame(() => draw(h.ui));
      h.down(25, 20, 2, 2);
      h.frame(() => draw(h.ui));
      h.move(25, 20, 0, 3);
      expect(h.frame(() => draw(h.ui)).a.held).toBe(true);
      h.move(25, 20, 2, 1);
      expect(h.frame(() => draw(h.ui)).a.held).toBe(true);
      h.up(25, 20, 0, 0);
      const end = h.frame(() => draw(h.ui));
      expect(end.a.clicked).toBe(true);
      expect(end.a.held).toBe(false);
      expect(h.input.down).toBe(false);
    }

    // Order 3: L down -> drag -> R down (move b=2 bs=3) cancels drag -> R up -> L up
    {
      const h = makeHarness();
      h.frame(() => draw(h.ui));
      h.down(25, 20, 0, 1);
      h.move(60, 20, -1, 1);
      expect(h.frame(() => draw(h.ui)).drag).toBe('dragging');
      h.move(60, 20, 2, 3);
      expect(h.input.cancelled).toBe(true);
      expect(h.ui.cancelDrag()).toBe(true);
      h.frame(() => draw(h.ui));
      h.move(60, 20, 2, 1);
      h.up(60, 20, 0, 0);
      const end = h.frame(() => draw(h.ui));
      expect(end.drag).toBeNull();
      expect(end.a.clicked).toBe(false);
      expect(h.input.down).toBe(false);
    }

    // Order 4: L down -> drag -> R down (move b=2 bs=3) -> L up (move b=0 bs=2) -> R up (up b=2 bs=0)
    {
      const h = makeHarness();
      h.frame(() => draw(h.ui));
      h.down(25, 20, 0, 1);
      h.move(60, 20, -1, 1);
      expect(h.frame(() => draw(h.ui)).drag).toBe('dragging');
      h.move(60, 20, 2, 3);
      expect(h.input.cancelled).toBe(true);
      expect(h.ui.cancelDrag()).toBe(true);
      h.frame(() => draw(h.ui));
      h.move(60, 20, 0, 2);
      const afterLeftUp = h.frame(() => draw(h.ui));
      expect(afterLeftUp.drag).toBeNull();
      expect(h.input.down).toBe(false);
      h.up(60, 20, 2, 0);
      const end = h.frame(() => draw(h.ui));
      expect(end.drag).toBeNull();
      expect(end.a.clicked).toBe(false);
    }
  });

  it('pointer leaving canvas during a drag and coming back keeps the drag alive until release', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { draggable: true }),
      drag: h.ui.drag('a'),
    });
    h.frame(draw);

    h.down(25, 20);
    h.move(40, 20, -1, 1);
    expect(h.frame(draw).drag).toBe('dragging');

    h.leave();
    expect(h.frame(draw).drag).toBe('dragging');
    expect(h.input.away).toBe(false);

    h.move(90, 20, -1, 1);
    expect(h.frame(draw).drag).toBe('dragging');

    h.up(90, 20);
    expect(h.frame(draw).drag).toBe('dropped');
    expect(h.frame(draw).drag).toBeNull();
  });

  it('pointer leaving canvas when not pressed sets away on endFrame and clears hot', () => {
    const h = makeHarness();
    const draw = () => h.ui.region('a', BTN_A);
    h.frame(draw);

    h.move(25, 20);
    expect(h.frame(draw).hot).toBe(true);

    h.leave();
    h.frame(draw);
    expect(h.input.away).toBe(true);
    expect(h.frame(draw).hot).toBe(false);
  });

  it('touch cancelled (pointercancel) and blur while actively dragging cancel the drag cleanly', () => {
    for (const trigger of ['cancel', 'blur'] as const) {
      const h = makeHarness();
      const draw = () => ({
        a: h.ui.region('a', BTN_A, { draggable: true }),
        drag: h.ui.drag('a'),
      });
      h.frame(draw);

      h.down(25, 20);
      h.move(60, 20, -1, 1);
      expect(h.frame(draw).drag).toBe('dragging');

      if (trigger === 'cancel') h.cancel();
      else h.blur();
      const after = h.frame(draw);
      expect(after.drag).toBeNull();
      expect(after.a.held).toBe(false);
    }
  });

  it('a cancelled touch lets go of a button or slider', () => {
    const h = makeHarness();
    let sliderVal = 0.5;
    const draw = () => {
      const a = h.ui.region('a', BTN_A);
      sliderVal = h.ui.slider('slider-sfx', sliderVal, 'slider_fill_gold', 163, 61);
      return a;
    };
    h.frame(draw);

    // Hold button A, then touch is cancelled.
    h.down(25, 20);
    expect(h.frame(draw).held).toBe(true);
    h.cancel();
    expect(h.frame(draw).held).toBe(false);

    // Hold slider, then touch is cancelled; subsequent hover must not move slider.
    h.down(190, 65);
    h.frame(draw);
    const before = sliderVal;
    h.cancel();
    h.move(220, 65);
    h.frame(draw);
    expect(sliderVal).toBe(before);
  });

  it('a window that loses focus lets go of a draggable that has not moved yet', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { draggable: true }),
      drag: h.ui.drag('a'),
    });
    h.frame(draw);

    // Press on draggable A without moving past DRAG_SLOP, then blur.
    h.down(25, 20);
    expect(h.frame(draw).a.held).toBe(true);
    h.blur();
    // Hovering away with no button down must not show held or start a phantom drag.
    h.move(60, 20);
    const after = h.frame(draw);
    expect(after.a.held).toBe(false);
    expect(after.drag).toBeNull();
  });

  it('a click on a slider within one frame sets it', () => {
    const h = makeHarness();
    let val = 0.5;
    const draw = () => {
      val = h.ui.slider('slider-sfx', val, 'slider_fill_gold', 163, 61);
    };
    h.frame(draw);

    // Quick click on the right end of the slider (press + release in one frame).
    h.down(224, 65);
    h.up(224, 65);
    h.frame(draw);
    expect(val).toBe(1);
  });

  it('a slider follows the pointer up to the release', () => {
    const h = makeHarness();
    let val = 0.5;
    const draw = () => {
      val = h.ui.slider('slider-sfx', val, 'slider_fill_gold', 163, 61);
    };
    h.frame(draw);

    // Frame 1: press near 0%.
    h.down(166, 65);
    h.frame(draw);
    expect(val).toBe(0);

    // Frame 2: quick drag to 100% and release in the same frame.
    h.move(224, 65, -1, 1);
    h.up(224, 65);
    h.frame(draw);
    expect(val).toBe(1);
  });

  it('long press on touch inspects an inspectable region and does not click on release', () => {
    const h = makeHarness();
    const draw = () => h.ui.region('die0', BTN_A, { draggable: true, inspectable: true });
    h.frame(draw);

    h.down(25, 20);
    expect(h.frame(draw, 16).inspected).toBe(false);
    expect(h.frame(draw, 200).inspected).toBe(false);
    expect(h.frame(draw, 250).inspected).toBe(true);

    h.up(25, 20);
    h.leave();
    const onRelease = h.frame(draw, 16);
    expect(onRelease.clicked).toBe(false);
    expect(onRelease.inspected).toBe(false);
  });

  it('dragging an inspectable draggable cancels long press', () => {
    const h = makeHarness();
    const draw = () => ({
      r: h.ui.region('die0', BTN_A, { draggable: true, inspectable: true }),
      drag: h.ui.drag('die0'),
    });
    h.frame(draw);

    h.down(25, 20);
    h.frame(draw, 16);
    h.move(40, 20, -1, 1);
    const f2 = h.frame(draw, 500);
    expect(f2.drag).toBe('dragging');
    expect(f2.r.inspected).toBe(false);
  });

  it('a long press does not fire after the finger slid off', () => {
    const h = makeHarness();
    const draw = () => h.ui.region('bag0', BTN_A, { inspectable: true });
    h.frame(draw);

    h.down(25, 20);
    h.frame(draw, 16);
    // Finger slides far off the region before 420ms elapses.
    h.move(200, 150, -1, 1);
    const f2 = h.frame(draw, 500);
    expect(f2.inspected).toBe(false);
  });
});

describe('handLabel monotonicity', () => {
  it("the hand's name never gets longer as its room shrinks", () => {
    const measure = (s: string): number => s.length * 5;
    for (const rank of HAND_ORDER) {
      for (const level of [1, 9, 20, 99]) {
        let prevWidth = Infinity;
        let prevName = '';
        for (let room = 160; room >= 0; room--) {
          const { name } = handLabel(rank, level, room, measure);
          const width = measure(name);
          expect(
            width,
            `${rank} LV.${level} at room=${room}: "${name}" (${width}px) is longer than previous "${prevName}" (${prevWidth}px)`,
          ).toBeLessThanOrEqual(prevWidth);
          prevWidth = width;
          prevName = name;
        }
      }
    }
  });
});

describe('Overlay starting focus', () => {
  it('every overlay starts the keyboard on one of its controls', () => {
    const h = makeHarness();
    const game = { ui: h.ui, input: h.input } as unknown as Game;
    const scenes = new SceneManager(game);
    const run = createRun({ seed: 'FOCUS01', deck: 'street_hustler', stake: 'ivory' });

    const pause = new PauseOverlay(game, run);
    const hands = new HandLevelsOverlay(game, run);
    const help = new HelpOverlay(game);
    const options = new OptionsOverlay(game);

    scenes.open(pause);
    expect(h.ui.focusId).toBe('resume');
    scenes.open(hands);
    expect(h.ui.focusId).toBe('hands-done');
    scenes.close();
    expect(h.ui.focusId).toBe('resume');
    scenes.open(help);
    expect(h.ui.focusId).toBe('help-done');
    scenes.close();
    expect(h.ui.focusId).toBe('resume');

    scenes.open(options);
    expect(h.ui.focusId).not.toBeNull();
  });
});

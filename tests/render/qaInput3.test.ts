import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assets } from '../../src/assets/assetLoader';
import type { BitmapFont } from '../../src/assets/bitmapFont';
import type { Ctx } from '../../src/assets/spriteAnim';
import { createRelic } from '../../src/engine/relics';
import { Rng, hashSeed } from '../../src/engine/rng';
import { createRun } from '../../src/engine/runMachine';
import { openShop } from '../../src/engine/shop';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';
import { ToastOverlay } from '../../src/render/toastOverlay';
import { Ui, type UiSound } from '../../src/render/ui';
import type { Game } from '../../src/scenes/game';
import { PauseOverlay } from '../../src/scenes/pauseOverlay';
import { RelicTray, drawCheatDock } from '../../src/scenes/pieces';
import { type Scene, SceneManager } from '../../src/scenes/sceneManager';
import { ShopScene } from '../../src/scenes/shopScene';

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

  const drawImageCalls: Array<{ x: number; y: number }> = [];
  const fakeCtx = {
    fillStyle: '',
    imageSmoothingEnabled: false,
    fillRect: () => {},
    drawImage: (_img: unknown, ...rest: number[]) => {
      if (rest.length >= 8) {
        drawImageCalls.push({ x: rest[4]!, y: rest[5]! });
      } else if (rest.length >= 2) {
        drawImageCalls.push({ x: rest[0]!, y: rest[1]! });
      }
    },
    save: () => {},
    restore: () => {},
    translate: () => {},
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
  const font = {
    draw: () => {},
    measure: (s: string) => Math.max(0, s.length * 6 - 1),
    wrap: (s: string) => [s],
  } as unknown as BitmapFont;

  const ui = new Ui(assets, font, input);
  const sounds: UiSound[] = [];
  ui.playSound = (sound) => sounds.push(sound);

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
  const keyDown = (key: string, opts: { shift?: boolean; repeat?: boolean } = {}): void =>
    windowTarget.emit('keydown', {
      key,
      shiftKey: opts.shift ?? false,
      repeat: opts.repeat ?? false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
    });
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
      editions: { relic: () => {}, dieEdition: () => {} },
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
    sounds,
    drawImageCalls,
    down,
    move,
    up,
    cancel,
    leave,
    keyDown,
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

describe('1. Ui.pointer after release (565aa64)', () => {
  it('single-frame drag, release, and move-back starts drag and drops at the release point', () => {
    const h = makeHarness();
    const draw = () => {
      const r = h.ui.region('die0', BTN_A, { draggable: true });
      return { clicked: r.clicked, drag: h.ui.drag('die0'), pointer: { ...h.ui.pointer } };
    };
    h.frame(draw);

    // Press at (25, 20), drag to (90, 20), release at (90, 20), then move back to (25, 20) in one frame.
    h.down(25, 20);
    h.move(90, 20, -1, 1);
    h.up(90, 20);
    h.move(25, 20, -1, 0);

    const res = h.frame(draw);
    expect(res.clicked).toBe(false);
    expect(res.drag).toBe('dropped');
    expect(res.pointer).toEqual({ x: 90, y: 20 });
  });

  it('RelicTray drops onto the slot under releasedAt and draws the held sprite there, not where the mouse moved next', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'RELIC01', deck: 'street_hustler', stake: 'ivory' });
    run.relics = [
      createRelic(1, 'gold_coin'),
      createRelic(2, 'loaded_heart'),
      createRelic(3, 'lightning_charm'),
    ];
    const tray = new RelicTray(game, false);
    const draw = () => tray.draw(h.ui, run, true);
    h.frame(draw);

    // Slot 0 is at x = 97..121, y = 9..33. Slot 1 is at x = 125..149. Slot 2 is at x = 153..177.
    h.down(109, 21);
    h.frame(draw);
    h.move(137, 21, -1, 1);
    expect(h.frame(draw)).toBeNull();

    // Release over slot 1 (x = 137), then immediately whip mouse far right (x = 280) in the same frame.
    h.drawImageCalls.length = 0;
    h.up(137, 21);
    h.move(280, 21, -1, 0);
    const action = h.frame(draw);
    expect(action).toEqual({ type: 'move', slot: 0, to: 1 });
    // Held relic sprite is drawn at x = Math.round(pointer.x - 12) = 125, never near 268.
    expect(h.drawImageCalls.some((c) => c.x === 125)).toBe(true);
    expect(h.drawImageCalls.some((c) => c.x >= 250)).toBe(false);
  });

  it('slider uses releasedAt on single-frame press-drag-release followed by pointer move away', () => {
    const h = makeHarness();
    let val = 0.2;
    const draw = () => {
      val = h.ui.slider('slider-sfx', val, 'slider_fill_gold', 163, 61);
    };
    h.frame(draw);

    // Press at x = 195 (~50%), move while down to x = 224 (100%), release at 224, move away to x = 5.
    h.down(195, 65);
    h.move(224, 65, -1, 1);
    h.up(224, 65);
    h.move(5, 65, -1, 0);
    h.frame(draw);
    expect(val).toBe(1);
  });
});

describe('2. SceneManager.frame drops input before wipe advances (565aa64)', () => {
  it('drops clicks, right-clicks, keys, paste, and queued taps in the final wipe-out frame, then accepts input during wipe-in', () => {
    const h = makeHarness();
    const game = h.makeGame();
    let bBack = 0;
    let bClicks = 0;
    let bKeys: string[] = [];
    let bPasted = '';

    const sceneA: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        ui.region('btn', BTN_A);
      },
      back: () => {},
    };
    const sceneB: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        if (ui.input.keys.length > 0) bKeys.push(...ui.input.keys.map((k) => k.key));
        if (ui.input.pasted) bPasted += ui.input.pasted;
        if (ui.region('btn', BTN_A).clicked) bClicks++;
      },
      back: () => {
        bBack++;
      },
    };

    // Boot sceneA completely.
    game.scenes.go(() => sceneA);
    for (let i = 0; i < 30; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    // Begin wipe-out to sceneB (WIPE_MS = 190). Advance 180ms so the next frame swaps scenes.
    game.scenes.go(() => sceneB);
    for (let i = 0; i < 9; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    // Flood the final wipe-out frame with key, paste, right-click, and two bundled taps.
    h.keyDown('Escape');
    h.keyDown('r');
    h.paste('LEAK');
    h.down(25, 20);
    h.up(25, 20);
    h.down(25, 20);
    h.up(25, 20);
    h.down(25, 20, 2, 2);

    game.scenes.frame(20);
    h.input.endFrame();

    // Also run the next frame to ensure no queued second tap leaked out of input.waiting.
    game.scenes.frame(20);
    h.input.endFrame();

    expect(bBack).toBe(0);
    expect(bClicks).toBe(0);
    expect(bKeys).toEqual([]);
    expect(bPasted).toBe('');

    // Now during wipe-in (sceneB is live and has drawn its regions), normal input works.
    h.down(25, 20);
    h.up(25, 20);
    game.scenes.frame(20);
    h.input.endFrame();
    expect(bClicks).toBe(1);
  });

  it('holding mouse down across a wipe-out and releasing on the new scene does not click a button at that spot', () => {
    const h = makeHarness();
    const game = h.makeGame();
    let bClicks = 0;

    const sceneA: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        ui.region('btn', BTN_A);
      },
      back: () => {},
    };
    const sceneB: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        if (ui.region('btn', BTN_A).clicked) bClicks++;
      },
      back: () => {},
    };

    game.scenes.go(() => sceneA);
    for (let i = 0; i < 30; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    h.down(25, 20);
    game.scenes.frame(16);
    h.input.endFrame();

    game.scenes.go(() => sceneB);
    for (let i = 0; i < 12; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    h.up(25, 20);
    game.scenes.frame(20);
    h.input.endFrame();
    expect(bClicks).toBe(0);
  });
});

describe('3. tooEarly, refused, eager in Ui (74ecea7)', () => {
  it('keyboard Enter or Space while a refused press is still held down still clicks the focused button', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { disabled: true }),
      b: h.ui.region('b', BTN_B, { disabled: false }),
    });
    h.frame(draw);

    // Press and hold on disabled region A -> tooEarly = true.
    h.down(25, 20);
    h.frame(draw);

    // Navigate with Tab while mouse is still down -> focusVisible = true, focusId = 'b'.
    h.keyDown('Tab');
    h.frame(draw);
    expect(h.ui.focusId).toBe('b');

    // Press Enter while mouse is still down on A -> B clicks cleanly.
    h.sounds.length = 0;
    h.keyDown('Enter');
    const r1 = h.frame(draw);
    expect(r1.b.clicked).toBe(true);
    expect(h.sounds).toContain('click');

    // Press Space while mouse is still down on A -> B clicks cleanly.
    h.sounds.length = 0;
    h.keyDown(' ');
    const r2 = h.frame(draw);
    expect(r2.b.clicked).toBe(true);
    expect(h.sounds).toContain('click');
  });

  it(
    'Enter in the frame a refused mouse press is let go still clicks the focused button',
    () => {
      const h = makeHarness();
      const draw = () => ({
        a: h.ui.region('a', BTN_A, { disabled: true }),
        b: h.ui.region('b', BTN_B, { disabled: false }),
      });
      h.frame(draw);

      // Player holds mouse on disabled region A (e.g. popup panel background or dimmed button).
      h.down(25, 20);
      h.frame(draw);

      // Player tabs to enabled button B while mouse is down.
      h.keyDown('Tab');
      h.frame(draw);
      expect(h.ui.focusId).toBe('b');

      // Player releases mouse on A and presses Enter in the same frame.
      h.sounds.length = 0;
      h.up(25, 20);
      h.keyDown('Enter');
      const r = h.frame(draw);
      expect(r.b.clicked).toBe(true);
      expect(h.sounds).toEqual(['click']);
    },
  );

  it('region disabled for one frame: press while enabled survives 1-frame disable, press while disabled is refused', () => {
    const h = makeHarness();
    let disabled = false;
    const draw = () => h.ui.region('btn', BTN_A, { disabled });
    h.frame(draw);

    // Press while enabled, disabled for 1 frame, released once enabled again -> clicks.
    h.down(25, 20);
    h.frame(draw);
    disabled = true;
    expect(h.frame(draw).held).toBe(false);
    disabled = false;
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(true);

    // Disabled for 1 frame: press arrives while disabled, released after enabled -> refused.
    disabled = true;
    h.frame(draw);
    h.down(25, 20);
    disabled = false;
    h.frame(draw);
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(false);

    // Next press works normally.
    h.down(25, 20);
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(true);
  });

  it('first press after a scene reset or overlay open/close works even after a refused press', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'OVER01', deck: 'street_hustler', stake: 'ivory' });
    let baseClicks = 0;

    const scene: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        ui.region('dimmed', BTN_A, { disabled: true });
        if (ui.region('live', BTN_B).clicked) baseClicks++;
      },
      back: () => {},
    };

    game.scenes.go(() => scene);
    for (let i = 0; i < 30; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    // Start a refused press on dimmed region, then open PauseOverlay.
    h.down(25, 20);
    game.scenes.frame(16);
    h.input.endFrame();
    h.up(25, 20);
    game.scenes.open(new PauseOverlay(game, run));
    game.scenes.frame(16);
    h.input.endFrame();

    // Close PauseOverlay; first press on live button clicks cleanly.
    game.scenes.close();
    game.scenes.frame(16);
    h.input.endFrame();

    h.down(90, 20);
    h.up(90, 20);
    game.scenes.frame(16);
    h.input.endFrame();
    expect(baseClicks).toBe(1);

    // After ui.reset(), first press on an enabled button once drawn clicks cleanly.
    h.down(25, 20);
    game.scenes.frame(16);
    h.input.endFrame();
    h.ui.reset();
    h.up(25, 20);
    game.scenes.frame(16);
    h.input.endFrame();

    h.down(90, 20);
    h.up(90, 20);
    game.scenes.frame(16);
    h.input.endFrame();
    expect(baseClicks).toBe(2);
  });

  it('press on a disabled region followed by a slide to another button does not click or deny, and next click works', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { disabled: true }),
      b: h.ui.region('b', BTN_B, { disabled: false }),
    });
    h.frame(draw);

    h.sounds.length = 0;
    h.down(25, 20);
    h.frame(draw);
    h.move(90, 20, -1, 1);
    h.up(90, 20);
    const r1 = h.frame(draw);
    expect(r1.a.clicked).toBe(false);
    expect(r1.b.clicked).toBe(false);
    expect(h.sounds).not.toContain('denied');
    expect(h.sounds).not.toContain('click');

    // Subsequent click on B succeeds cleanly.
    h.sounds.length = 0;
    h.down(90, 20);
    h.up(90, 20);
    const r2 = h.frame(draw);
    expect(r2.b.clicked).toBe(true);
    expect(h.sounds).toEqual(['click']);
  });

  it('regions with the same id on two layers only evaluate the top layer for disabled/tooEarly', () => {
    const h = makeHarness();
    let lowerDisabled = true;
    let upperDisabled = false;
    const draw = () => {
      const lower = h.ui.region('same', BTN_A, { disabled: lowerDisabled });
      let upper = { hot: false, held: false, clicked: false, inspected: false };
      h.ui.modal(() => {
        upper = h.ui.region('same', BTN_A, { disabled: upperDisabled });
      });
      return { lower, upper };
    };
    h.frame(draw);

    // Lower is disabled, upper is enabled -> clicking upper succeeds without denied sound.
    h.sounds.length = 0;
    h.down(25, 20);
    h.up(25, 20);
    const r1 = h.frame(draw);
    expect(r1.upper.clicked).toBe(true);
    expect(r1.lower.clicked).toBe(false);
    expect(h.sounds).toContain('click');
    expect(h.sounds).not.toContain('denied');

    // Lower is enabled, upper is disabled -> pressing upper and enabling it before release is refused.
    lowerDisabled = false;
    upperDisabled = true;
    h.frame(draw);
    h.down(25, 20);
    h.frame(draw);
    upperDisabled = false;
    h.up(25, 20);
    h.sounds.length = 0;
    const r2 = h.frame(draw);
    expect(r2.upper.clicked).toBe(false);
    expect(r2.lower.clicked).toBe(false);
    expect(h.sounds).toEqual(['denied']);
  });

  it('popup() outside closes, panel background does not, sliding between them does not, and inner buttons click', () => {
    const h = makeHarness();
    const panelRect = { x: 40, y: 20, w: 120, h: 80 };
    const innerBtn = { x: 60, y: 40, w: 40, h: 20 };
    const draw = () => {
      let closed = false;
      let innerClicked = false;
      h.ui.modal(() => {
        closed = h.ui.popup('test', panelRect);
        if (!closed) innerClicked = h.ui.region('inner', innerBtn).clicked;
      });
      return { closed, innerClicked };
    };
    h.frame(draw);

    // Click inner button on top of disabled panel -> works.
    h.down(75, 50);
    h.up(75, 50);
    expect(h.frame(draw)).toEqual({ closed: false, innerClicked: true });

    // Click panel background -> does not close.
    h.down(140, 80);
    h.up(140, 80);
    expect(h.frame(draw)).toEqual({ closed: false, innerClicked: false });

    // Press panel background, slide outside, release -> does not close.
    h.down(140, 80);
    h.frame(draw);
    h.move(10, 10, -1, 1);
    h.up(10, 10);
    expect(h.frame(draw)).toEqual({ closed: false, innerClicked: false });

    // Press outside, slide inside panel, release -> does not close.
    h.down(10, 10);
    h.frame(draw);
    h.move(140, 80, -1, 1);
    h.up(140, 80);
    expect(h.frame(draw)).toEqual({ closed: false, innerClicked: false });

    // Click outside -> closes.
    h.down(10, 10);
    h.up(10, 10);
    expect(h.frame(draw)).toEqual({ closed: true, innerClicked: false });
  });

  it('relics and cheats pressed at the end of an animation refuse clicks, while eager dice still click', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'ANIM01', deck: 'street_hustler', stake: 'ivory' });
    run.relics = [createRelic(1, 'gold_coin')];
    run.cheats = ['paradox_chip'];
    const tray = new RelicTray(game, false);

    let interactive = false;
    const draw = () => {
      tray.draw(h.ui, run, interactive);
      const cheat = drawCheatDock(h.ui, run.cheats, 135, 115, { active: null, interactive });
      const die = h.ui.region('tray0', { x: 100, y: 60, w: 30, h: 34 }, { disabled: !interactive, eager: true });
      return { relicSelected: tray.selected, cheatClicked: cheat !== null, dieClicked: die.clicked };
    };
    h.frame(draw);

    // Press relic0 (x=100, y=16) while animation is busy, release once interactive -> refused.
    h.down(100, 16);
    h.frame(draw);
    interactive = true;
    h.up(100, 16);
    expect(h.frame(draw).relicSelected).toBeNull();

    // Press cheat0 (x=150, y=125) while animation is busy, release once interactive -> refused.
    interactive = false;
    h.frame(draw);
    h.down(150, 125);
    h.frame(draw);
    interactive = true;
    h.up(150, 125);
    expect(h.frame(draw).cheatClicked).toBe(false);

    // Press eager die tray0 (x=115, y=75) while busy, release once interactive -> clicks!
    interactive = false;
    h.frame(draw);
    h.down(115, 75);
    h.frame(draw);
    interactive = true;
    h.up(115, 75);
    expect(h.frame(draw).dieClicked).toBe(true);
  });

  // Reported as a defect, kept on purpose: a drag is a deliberate move, it shows, and it can be undone.
  it(
    'a relic pressed during an animation can be dragged once the animation ends',
    () => {
      const h = makeHarness();
      const game = h.makeGame();
      const run = createRun({ seed: 'DRAG01', deck: 'street_hustler', stake: 'ivory' });
      run.relics = [
        createRelic(1, 'gold_coin'),
        createRelic(2, 'loaded_heart'),
      ];
      const tray = new RelicTray(game, false);

      let interactive = false;
      const draw = () => tray.draw(h.ui, run, interactive);
      h.frame(draw);

      // Player presses relic0 while animation is still busy (disabled: true, not eager).
      h.down(100, 16);
      h.frame(draw);

      // Animation ends; player moves pointer across to slot 1 and releases.
      interactive = true;
      h.frame(draw);
      h.move(129, 16, -1, 1);
      h.frame(draw);
      expect(h.ui.drag('relic0')).toBe('dragging');

      h.up(129, 16);
      expect(h.frame(draw)).toEqual({ type: 'move', slot: 0, to: 1 });
    },
  );

  it(
    'a second press in the very frame after a button went dim does not click it later',
    () => {
      const h = makeHarness();
      let busy = false;
      let rolls = 0;
      const draw = () => {
        const r = h.ui.region('roll', BTN_A, { disabled: busy });
        if (r.clicked) {
          rolls++;
          busy = true;
        }
        return r;
      };
      h.frame(draw);

      // Double-tap ROLL: Tap 1 clicks ROLL (setting busy = true), Tap 2 presses in the same frame (queued to frame 2).
      h.down(25, 20);
      h.up(25, 20);
      h.down(25, 20);

      // Frame 1: Tap 1 executes and disables ROLL.
      h.frame(draw);
      expect(rolls).toBe(1);
      expect(busy).toBe(true);

      // Frame 2: Tap 2's press arrives while ROLL is already disabled.
      h.frame(draw);

      // Frame 3: Animation ends, ROLL re-enables, player lets go of Tap 2 -> must NOT spend a second roll.
      busy = false;
      h.up(25, 20);
      h.frame(draw);
      expect(rolls).toBe(1);
    },
  );

  it('shop REROLL, FORGE and SELL buttons work cleanly after gold changes, and unaffordable REROLL is refused', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'SHOP01', deck: 'street_hustler', stake: 'ivory' });
    run.phase = 'shop';
    run.gold = 0;
    run.relics = [createRelic(1, 'gold_coin')];
    run.shop = openShop(run, new Rng(hashSeed('SHOP01')));
    run.shop.rerollCost = 2;

    let latest = run;
    game.commit = vi.fn((state) => {
      latest = state;
    });

    const shop = new ShopScene(game, run);
    game.scenes.go(() => shop);
    for (let i = 0; i < 30; i++) {
      game.scenes.frame(20);
      h.input.endFrame();
    }

    // REROLL button is at (89, 154, 76, 18) and disabled (gold 0 < rerollCost 2).
    // Press REROLL while unaffordable -> refused.
    h.down(120, 162);
    h.up(120, 162);
    game.scenes.frame(16);
    h.input.endFrame();
    expect(latest.shop?.rerollCost).toBe(2);

    // Click relic0 (x=109, y=21) to open the sell popup.
    h.down(109, 21);
    h.up(109, 21);
    game.scenes.frame(16);
    h.input.endFrame();

    // Popup is at x = 89, y = 35, w = 100, h = 26; SELL button is at x = 112..166, y = 39..57.
    h.down(135, 47);
    h.up(135, 47);
    game.scenes.frame(16);
    h.input.endFrame();
    expect(latest.relics.length).toBe(0);
    expect(latest.gold).toBeGreaterThanOrEqual(2);

    // Advance one frame so liveLayer drops from popup layer 1 back to layer 0 with REROLL enabled.
    game.scenes.frame(16);
    h.input.endFrame();

    // Now REROLL works!
    const goldBeforeReroll = latest.gold;
    h.down(120, 162);
    h.up(120, 162);
    game.scenes.frame(16);
    h.input.endFrame();
    expect(latest.gold).toBe(goldBeforeReroll - 2);
    expect(latest.shop?.rerollCost).toBe(3);

    // FORGE button is at (169, 154, 60, 18) -> opens ForgeOverlay.
    h.down(195, 162);
    h.up(195, 162);
    game.scenes.frame(16);
    h.input.endFrame();
    expect(game.scenes.hasOverlay).toBe(true);
  });
});

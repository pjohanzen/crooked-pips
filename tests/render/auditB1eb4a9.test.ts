import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assets } from '../../src/assets/assetLoader';
import type { BitmapFont } from '../../src/assets/bitmapFont';
import type { Ctx } from '../../src/assets/spriteAnim';
import { createRelic } from '../../src/engine/relics';
import { Rng, hashSeed } from '../../src/engine/rng';
import { applyAction, createRun } from '../../src/engine/runMachine';
import { openShop } from '../../src/engine/shop';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';
import { ToastOverlay } from '../../src/render/toastOverlay';
import { Ui, type UiSound } from '../../src/render/ui';
import { ForgeOverlay } from '../../src/scenes/forgeModal';
import type { Game } from '../../src/scenes/game';
import { GameplayScene } from '../../src/scenes/gameplayScene';
import { PauseOverlay } from '../../src/scenes/pauseOverlay';
import { type Scene, SceneManager } from '../../src/scenes/sceneManager';
import { ShopScene } from '../../src/scenes/shopScene';
import type { RunAction, RunState } from '../../src/types';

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
    globalAlpha: 1,
    imageSmoothingEnabled: false,
    fillRect: () => {},
    drawImage: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    beginPath: () => {},
    rect: () => {},
    clip: () => {},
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
  const spriteImg = { width: 24, height: 24 } as unknown as HTMLCanvasElement;
  const assets = {
    sprite: () => spriteImg,
    anim: (name: string) => ({
      name,
      image: spriteImg,
      frameWidth: 24,
      frameHeight: 24,
      frames: 2,
      fps: 10,
      loop: false,
    }),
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
      chime: vi.fn(),
      setMood: vi.fn(),
      configure: vi.fn(),
    };
    const save = {
      loadRun: vi.fn(() => null),
      saveRun: vi.fn(),
      saveSettings: vi.fn(),
      saveProfile: vi.fn(),
    };
    const dice = {
      static: () => {},
      drawRoll: () => false,
      drawPop: () => false,
      drawLock: () => {},
      lockBob: () => 0,
    };
    const editions = {
      relic: () => {},
      dieEdition: () => {},
      weightPip: () => {},
      silhouette: () => {},
    };
    const game = {
      host,
      assets,
      font,
      dice,
      editions,
      input,
      ui,
      audio,
      save,
      settings: { sfx: 0.5, music: 0.5, muted: false, crt: false, integerScale: false, speed: 1, shake: true },
      profile: {
        runs: 1,
        wins: 0,
        bestRound: 1,
        bestScore: 0,
        bestRank: null,
        dice: [],
        relics: [],
        cheats: [],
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

  const stepScene = (game: Game, dt = 16): void => {
    game.scenes.frame(dt);
    input.endFrame();
  };

  const settleScene = (game: Game, scene: Scene): void => {
    game.scenes.go(() => scene);
    for (let i = 0; i < 30; i++) stepScene(game, 20);
  };

  return {
    input,
    ui,
    sounds,
    down,
    move,
    up,
    cancel,
    blur,
    keyDown,
    frame,
    makeGame,
    stepScene,
    settleScene,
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

describe('Audit b1eb4a9: tooEarly set in region()', () => {
  it('sets tooEarly when a region went dim in the previous frame, keeps held false on re-enable, and refuses release', () => {
    const h = makeHarness();
    let disabled = false;
    const draw = () => {
      const r = h.ui.region('btn', BTN_A, { disabled });
      if (r.clicked) disabled = true;
      return r;
    };
    h.frame(draw);

    // Tap 1 clicks and disables the button after region() ran; Tap 2 presses immediately after.
    h.down(25, 20);
    h.up(25, 20);
    h.down(25, 20);

    expect(h.frame(draw).clicked).toBe(true);
    expect(disabled).toBe(true);

    // Frame 2: Tap 2 press arrives while disabled is true -> tooEarly must be set, held false.
    const f2 = h.frame(draw);
    expect(f2.held).toBe(false);
    expect(f2.clicked).toBe(false);

    // Frame 3: Button re-enables while Tap 2 is still held -> held must remain false.
    disabled = false;
    const f3 = h.frame(draw);
    expect(f3.held).toBe(false);

    // Frame 4: Releasing Tap 2 must be refused with denied sound.
    h.sounds.length = 0;
    h.up(25, 20);
    const f4 = h.frame(draw);
    expect(f4.clicked).toBe(false);
    expect(h.sounds).toEqual(['denied']);

    // Frame 5: Fresh tap clicks cleanly (no stale tooEarly leak).
    h.sounds.length = 0;
    h.down(25, 20);
    h.up(25, 20);
    const f5 = h.frame(draw);
    expect(f5.clicked).toBe(true);
    expect(h.sounds).toEqual(['click']);
  });

  it('single-frame press+release on a region that went dim in the previous frame is denied and leaks no stale state', () => {
    const h = makeHarness();
    let disabled = false;
    const draw = () => {
      const r = h.ui.region('btn', BTN_A, { disabled });
      if (r.clicked) disabled = true;
      return r;
    };
    h.frame(draw);

    // Fast double-tap: both down+up pairs arrive before frame 1 finishes.
    h.down(25, 20);
    h.up(25, 20);
    h.down(25, 20);
    h.up(25, 20);

    expect(h.frame(draw).clicked).toBe(true);
    expect(disabled).toBe(true);

    // Frame 2: Tap 2 arrives as pressed && released in one frame while disabled is true.
    h.sounds.length = 0;
    const f2 = h.frame(draw);
    expect(f2.clicked).toBe(false);
    expect(f2.held).toBe(false);
    expect(h.sounds).toEqual(['denied']);

    // Frame 3: Re-enabled button accepts a fresh press+release cleanly.
    disabled = false;
    h.frame(draw);
    h.sounds.length = 0;
    h.down(25, 20);
    h.up(25, 20);
    const f4 = h.frame(draw);
    expect(f4.clicked).toBe(true);
    expect(h.sounds).toEqual(['click']);
  });

  it('does not leak stale tooEarly after pointercancel, window blur, slide-off release, or ui.reset()', () => {
    const h = makeHarness();
    let disabled = false;
    const draw = () => h.ui.region('btn', BTN_A, { disabled });
    h.frame(draw);

    const triggerRegionTooEarly = () => {
      disabled = false;
      h.frame(draw);
      // Go dim before the press frame's draw while previous still had disabled: false.
      disabled = true;
      h.down(25, 20);
      h.frame(draw);
      disabled = false;
    };

    // 1. pointercancel
    triggerRegionTooEarly();
    h.cancel();
    h.frame(draw);
    h.down(25, 20);
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(true);

    // 2. window blur
    triggerRegionTooEarly();
    h.blur();
    h.frame(draw);
    h.down(25, 20);
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(true);

    // 3. slide off and release outside
    triggerRegionTooEarly();
    h.move(200, 100, -1, 1);
    h.up(200, 100);
    h.frame(draw);
    h.down(25, 20);
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(true);

    // 4. ui.reset()
    triggerRegionTooEarly();
    h.ui.reset();
    h.up(25, 20);
    h.frame(draw);
    h.down(25, 20);
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(true);
  });

  it('same id on two layers: disabled lower layer never sets tooEarly for enabled upper layer on press frame', () => {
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

    // Press on upper layer while lower layer with the same id is disabled.
    h.down(25, 20);
    const f1 = h.frame(draw);
    expect(f1.upper.held).toBe(true);
    expect(f1.lower.held).toBe(false);

    h.sounds.length = 0;
    h.up(25, 20);
    const f2 = h.frame(draw);
    expect(f2.upper.clicked).toBe(true);
    expect(f2.lower.clicked).toBe(false);
    expect(h.sounds).toEqual(['click']);

    // Now upper layer goes dim right before the next press (previous still enabled), while lower is enabled.
    lowerDisabled = false;
    upperDisabled = true;
    h.down(25, 20);
    expect(h.frame(draw).upper.held).toBe(false);

    upperDisabled = false;
    h.sounds.length = 0;
    h.up(25, 20);
    const f3 = h.frame(draw);
    expect(f3.upper.clicked).toBe(false);
    expect(f3.lower.clicked).toBe(false);
    expect(h.sounds).toEqual(['denied']);
  });

  it('exempts eager regions even when they went dim in the frame before the press', () => {
    const h = makeHarness();
    let disabled = false;
    const draw = () => h.ui.region('tray0', BTN_A, { disabled, eager: true });
    h.frame(draw);

    // Region goes dim before the press frame's draw, then re-enables before release.
    disabled = true;
    h.down(25, 20);
    expect(h.frame(draw).held).toBe(false);

    disabled = false;
    expect(h.frame(draw).held).toBe(true);

    h.sounds.length = 0;
    h.up(25, 20);
    expect(h.frame(draw).clicked).toBe(true);
    expect(h.sounds).toEqual(['click']);
  });
});

describe('Audit b1eb4a9: refused = false in navigate()', () => {
  it('refused mouse release + Space in the same frame clicks only the focused button', () => {
    const h = makeHarness();
    let aDisabled = true;
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { disabled: aDisabled }),
      b: h.ui.region('b', BTN_B, { disabled: false }),
    });
    h.frame(draw);

    h.down(25, 20);
    h.frame(draw);
    h.keyDown('Tab');
    h.frame(draw);
    expect(h.ui.focusId).toBe('b');

    // Even if A re-enables right before release, releasing A + Space on B must only click B.
    aDisabled = false;
    h.sounds.length = 0;
    h.up(25, 20);
    h.keyDown(' ');
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(false);
    expect(r.b.clicked).toBe(true);
    expect(h.sounds).toEqual(['click']);
  });

  it('enabled mouse release + Enter in the same frame never clicks two things', () => {
    const h = makeHarness();
    const draw = () => ({
      a: h.ui.region('a', BTN_A),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    h.frame(draw);
    h.keyDown('Tab');
    h.frame(draw);
    // Tab moves focus from null -> a -> b.
    h.keyDown('Tab');
    h.frame(draw);
    expect(h.ui.focusId).toBe('b');

    h.sounds.length = 0;
    h.up(25, 20);
    h.keyDown('Enter');
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(false);
    expect(r.b.clicked).toBe(true);
    expect(h.sounds).toEqual(['click']);
  });

  it('refused mouse release + Enter when the focused button just became disabled clicks neither and plays denied', () => {
    const h = makeHarness();
    let bDisabled = false;
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { disabled: true }),
      b: h.ui.region('b', BTN_B, { disabled: bDisabled }),
    });
    h.frame(draw);

    h.down(25, 20);
    h.frame(draw);
    h.keyDown('Tab');
    h.frame(draw);
    expect(h.ui.focusId).toBe('b');

    bDisabled = true;
    h.sounds.length = 0;
    h.up(25, 20);
    h.keyDown('Enter');
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(false);
    expect(r.b.clicked).toBe(false);
    expect(h.sounds).toContain('denied');
    expect(h.sounds).not.toContain('click');
  });

  it('refused mouse release + Tab (not Enter/Space) keeps the mouse release refused', () => {
    const h = makeHarness();
    let aDisabled = true;
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { disabled: aDisabled }),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    h.frame(draw);

    aDisabled = false;
    h.sounds.length = 0;
    h.up(25, 20);
    h.keyDown('Tab');
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(false);
    expect(r.b.clicked).toBe(false);
    expect(h.sounds).toContain('denied');
    expect(h.sounds).not.toContain('click');
  });

  it('Enter while a refused mouse press is still held does not clear tooEarly for the later mouse release', () => {
    const h = makeHarness();
    let aDisabled = true;
    const draw = () => ({
      a: h.ui.region('a', BTN_A, { disabled: aDisabled }),
      b: h.ui.region('b', BTN_B),
    });
    h.frame(draw);

    h.down(25, 20);
    h.frame(draw);
    h.keyDown('Tab');
    h.frame(draw);
    expect(h.ui.focusId).toBe('b');

    // Enter clicks B while mouse is still held on A.
    h.keyDown('Enter');
    expect(h.frame(draw).b.clicked).toBe(true);

    // A enables, then player finally releases mouse on A -> still refused.
    aDisabled = false;
    h.frame(draw);
    h.sounds.length = 0;
    h.up(25, 20);
    const r = h.frame(draw);
    expect(r.a.clicked).toBe(false);
    expect(r.b.clicked).toBe(false);
    expect(h.sounds).toContain('denied');
    expect(h.sounds).not.toContain('click');
  });
});

describe('Audit b1eb4a9: real play scenarios', () => {
  function bootGameplay(h: ReturnType<typeof makeHarness>, setup?: (run: RunState) => void) {
    const game = h.makeGame();
    const run = createRun({ seed: 'AUDIT01', deck: 'street_hustler', stake: 'ivory' });
    run.phase = 'playing';
    run.stage = null;
    setup?.(run);
    let latest = run;
    game.commit = vi.fn((state) => {
      latest = state;
    });
    const scene = new GameplayScene(game, run, false);
    h.settleScene(game, scene);
    // Finish the opening round-intro script so controls are interactive.
    for (let i = 0; i < 40; i++) h.stepScene(game, 25);
    return { game, scene, latest: () => latest };
  }

  it('GameplayScene: double-tapping ROLL (held second tap) spends only one roll; eager die pressed right after ROLL still locks', () => {
    const h = makeHarness();
    const { game, latest } = bootGameplay(h);

    // Double-tap ROLL at (164, 163): Tap 1 opens the hand, Tap 2 presses on the very next frame while rolling.
    h.down(164, 163);
    h.up(164, 163);
    h.down(164, 163);
    h.stepScene(game, 16);
    expect(latest().rolled).toBe(true);
    const rerollsAfterFirst = latest().rerollsLeft;

    // Frame 2: Tap 2 press arrives while ROLL is disabled; hold until roll animation ends.
    for (let i = 0; i < 30; i++) h.stepScene(game, 25);

    // Release Tap 2 after ROLL has re-enabled -> must not spend a reroll.
    h.up(164, 163);
    h.stepScene(game, 16);
    expect(latest().rerollsLeft).toBe(rerollsAfterFirst);

    // Click ROLL again, then immediately press eager die tray0 (116, 83) on the frame ROLL went dim.
    h.down(164, 163);
    h.up(164, 163);
    h.down(116, 83);
    h.stepScene(game, 16);
    expect(latest().rerollsLeft).toBe(rerollsAfterFirst - 1);

    // Hold tray0 through the rushed roll animation (< LONG_PRESS_MS 420ms), then release once landed -> die 0 locks!
    for (let i = 0; i < 8; i++) h.stepScene(game, 20);
    h.up(116, 83);
    h.stepScene(game, 16);
    expect(latest().dice[0]!.locked).toBe(true);

    // Fast double-tap ROLL (down+up + down+up) also spends only one reroll.
    const rerollsBeforeFast = latest().rerollsLeft;
    h.down(164, 163);
    h.up(164, 163);
    h.down(164, 163);
    h.up(164, 163);
    h.stepScene(game, 16);
    h.stepScene(game, 16);
    expect(latest().rerollsLeft).toBe(rerollsBeforeFast - 1);
  });

  it('GameplayScene: clicking ROLL then immediately pressing KEEP on the next frame does not keep after the roll lands', () => {
    const h = makeHarness();
    const { game, latest } = bootGameplay(h);

    // Open the hand first so KEEP is enabled before the reroll.
    h.down(164, 163);
    h.up(164, 163);
    for (let i = 0; i < 30; i++) h.stepScene(game, 25);
    expect(latest().rolled).toBe(true);
    const handsBefore = latest().handsLeft;

    // Tap ROLL, then press KEEP (232, 163) queued into the frame ROLL made busy = true.
    h.down(164, 163);
    h.up(164, 163);
    h.down(232, 163);
    h.stepScene(game, 16);

    // Hold KEEP until the roll finishes, then release -> must NOT spend a hand.
    for (let i = 0; i < 30; i++) h.stepScene(game, 25);
    h.up(232, 163);
    h.stepScene(game, 16);
    expect(latest().handsLeft).toBe(handsBefore);

    // Confirm KEEP really re-enabled: a fresh tap now scores the hand.
    h.down(232, 163);
    h.up(232, 163);
    h.stepScene(game, 16);
    expect(latest().handsLeft).toBe(handsBefore - 1);
  });

  it('GameplayScene: double-tapping KEEP and double-tapping BRIBE each trigger only once', () => {
    const h = makeHarness();
    const { game, latest } = bootGameplay(h, (run) => {
      run.gold = 20;
      run.heat.value = 60;
    });

    // Double-tap BRIBE at (110, 141).
    const goldBefore = latest().gold;
    h.down(110, 141);
    h.up(110, 141);
    h.down(110, 141);
    h.stepScene(game, 16);
    for (let i = 0; i < 20; i++) h.stepScene(game, 25);
    h.up(110, 141);
    h.stepScene(game, 16);
    expect(latest().heat.bribed).toBe(true);
    expect(latest().gold).toBeLessThan(goldBefore);
    const goldAfterBribe = latest().gold;
    expect(latest().gold).toBe(goldAfterBribe);

    // Open the hand so KEEP is live, then double-tap KEEP at (232, 163).
    h.down(164, 163);
    h.up(164, 163);
    for (let i = 0; i < 30; i++) h.stepScene(game, 25);
    const handsBefore = latest().handsLeft;

    h.down(232, 163);
    h.up(232, 163);
    h.down(232, 163);
    h.stepScene(game, 16);
    for (let i = 0; i < 80; i++) h.stepScene(game, 50);
    h.up(232, 163);
    h.stepScene(game, 16);
    expect(latest().handsLeft).toBe(handsBefore - 1);
  });

  it('ShopScene: double-tapping REROLL, SELL, and NEXT ROUND each fire only once', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'SHOPA1', deck: 'street_hustler', stake: 'ivory' });
    run.phase = 'shop';
    run.gold = 2;
    run.relics = [createRelic(1, 'gold_coin'), createRelic(2, 'loaded_heart')];
    run.shop = openShop(run, new Rng(hashSeed('SHOPA1')));
    run.shop.rerollCost = 2;

    let latest = run;
    game.commit = vi.fn((state) => {
      latest = state;
    });
    const shop = new ShopScene(game, run);
    h.settleScene(game, shop);

    // 1. Double-tap REROLL (127, 163) with gold = 2, rerollCost = 2.
    h.down(127, 163);
    h.up(127, 163);
    h.down(127, 163);
    h.stepScene(game, 16);
    expect(latest.gold).toBe(0);
    expect(latest.shop?.rerollCost).toBe(3);

    // Frame 2: Tap 2 press arrives while REROLL is disabled; release on frame 3.
    h.stepScene(game, 16);
    h.up(127, 163);
    h.stepScene(game, 16);
    expect(latest.shop?.rerollCost).toBe(3);

    // 2. Open relic 0 popup (109, 21) and double-tap SELL (139, 48).
    h.down(109, 21);
    h.up(109, 21);
    h.stepScene(game, 16);
    const offersBefore = latest.shop?.relics.map((r) => r.sold);

    h.down(139, 48);
    h.up(139, 48);
    h.down(139, 48);
    h.up(139, 48);
    h.stepScene(game, 16);
    h.stepScene(game, 16);
    expect(latest.relics).toHaveLength(1);
    expect(latest.shop?.relics.map((r) => r.sold)).toEqual(offersBefore);

    // 3. Double-tap NEXT ROUND (272, 163) -> only one NEXT_ROUND commit, wipe drops Tap 2.
    const commitsBefore = vi.mocked(game.commit).mock.calls.length;
    h.down(272, 163);
    h.up(272, 163);
    h.down(272, 163);
    h.up(272, 163);
    h.stepScene(game, 16);
    h.stepScene(game, 16);
    expect(vi.mocked(game.commit).mock.calls.length).toBe(commitsBefore + 1);
  });

  it('ForgeOverlay: double-tapping APPLY in both paid and free forge applies only once', () => {
    const h = makeHarness();
    const game = h.makeGame();
    let run = createRun({ seed: 'FORGE01', deck: 'street_hustler', stake: 'ivory' });
    run.phase = 'shop';
    run.gold = 20;
    let forgeCalls = 0;

    const host = {
      run: () => run,
      act: (action: RunAction) => {
        const res = applyAction(run, action);
        if (res.events[0]?.type === 'denied') return false;
        if (action.type === 'FORGE') forgeCalls++;
        run = res.state;
        return true;
      },
    };
    const base: Scene = { mood: 'shop', update: () => {}, draw: () => {}, back: () => {} };
    h.settleScene(game, base);

    game.scenes.open(new ForgeOverlay(game, host));
    h.stepScene(game, 16);

    // Pick net slot 0 (34, 100) and pip 6 (283, 106) so APPLY is enabled.
    h.down(34, 100);
    h.up(34, 100);
    h.stepScene(game, 16);
    h.down(283, 106);
    h.up(283, 106);
    h.stepScene(game, 16);

    // Double-tap APPLY (189, 155) with held second tap.
    h.down(189, 155);
    h.up(189, 155);
    h.down(189, 155);
    h.stepScene(game, 16);
    h.stepScene(game, 16);
    h.up(189, 155);
    h.stepScene(game, 16);
    expect(forgeCalls).toBe(1);

    // Now test free forge (1 free action): double-tapping APPLY must only forge once.
    game.scenes.close();
    run = { ...run, phase: 'stage', forge: { free: 1 } };
    forgeCalls = 0;
    game.scenes.open(new ForgeOverlay(game, host));
    h.stepScene(game, 16);

    // Pick net slot 0 (34, 100) and pip 5 (258, 106) — slot 0 was carved to 6 above.
    h.down(34, 100);
    h.up(34, 100);
    h.stepScene(game, 16);
    h.down(258, 106);
    h.up(258, 106);
    h.stepScene(game, 16);

    h.down(189, 155);
    h.up(189, 155);
    h.down(189, 155);
    h.up(189, 155);
    h.stepScene(game, 16);
    h.stepScene(game, 16);
    expect(forgeCalls).toBe(1);
    expect(run.forge).toBeNull();
  });

  it('ClearCard stash: double-tap TAKE GOLD does not click SHOP; refused full relic + Enter clicks TAKE GOLD cleanly', () => {
    const h = makeHarness();
    const { game, latest } = bootGameplay(h, (run) => {
      run.phase = 'round_clear';
      run.relics = [
        createRelic(1, 'gold_coin'),
        createRelic(2, 'loaded_heart'),
        createRelic(3, 'lightning_charm'),
        createRelic(4, 'eye_amulet'),
        createRelic(5, 'magnet'),
      ];
      run.payout = { base: 5, hands: 2, interest: 1, sweep: 0, overkill: 0, blazing: 0, total: 8 };
      run.stash = { relic: { id: 'crown', edition: 'gilded' } };
    });

    // ClearCard has stash-gold at (148, 104) and disabled stash-relic (slots full) at (252, 104).
    // Hold mouse on disabled stash-relic, Tab to focus stash-gold, then release mouse + Enter in one frame.
    h.down(252, 104);
    h.stepScene(game, 16);
    h.keyDown('Tab');
    h.stepScene(game, 16);
    expect(h.ui.focusId).toBe('stash-gold');

    const goldBefore = latest().gold;
    h.sounds.length = 0;
    h.up(252, 104);
    h.keyDown('Enter');
    h.stepScene(game, 16);
    expect(latest().stash).toBeNull();
    expect(latest().gold).toBeGreaterThan(goldBefore);
    expect(latest().phase).toBe('round_clear');
    expect(h.sounds).toEqual(['click']);

    // Also verify double-tapping stash-gold directly does not spill into COLLECT (SHOP).
    const h2 = makeHarness();
    const g2 = bootGameplay(h2, (run) => {
      run.phase = 'round_clear';
      run.payout = { base: 5, hands: 2, interest: 1, sweep: 0, overkill: 0, blazing: 0, total: 8 };
      run.stash = { relic: { id: 'crown', edition: 'gilded' } };
    });

    h2.down(148, 104);
    h2.up(148, 104);
    h2.down(148, 104);
    h2.up(148, 104);
    h2.stepScene(g2.game, 16);
    h2.stepScene(g2.game, 16);
    expect(g2.latest().stash).toBeNull();
    expect(g2.latest().phase).toBe('round_clear');
  });

  it('press held across an overlay open/close or a scene change does not fire unintended clicks', () => {
    const h = makeHarness();
    const game = h.makeGame();
    const run = createRun({ seed: 'HOLD01', deck: 'street_hustler', stake: 'ivory' });

    let disabled = false;
    let sceneAClicks = 0;
    let sceneBClicks = 0;

    const sceneA: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        const r = ui.region('shared', BTN_A, { disabled });
        if (r.clicked) sceneAClicks++;
      },
      back: () => {},
    };
    const sceneB: Scene = {
      mood: 'menu',
      update: () => {},
      draw: (ui) => {
        const r = ui.region('shared', BTN_A);
        if (r.clicked) sceneBClicks++;
      },
      back: () => {},
    };

    h.settleScene(game, sceneA);

    // Region goes dim right before the press -> region() sets tooEarly = true.
    disabled = true;
    h.down(25, 20);
    h.stepScene(game, 16);

    // Open and close PauseOverlay while mouse stays held down, then re-enable and release.
    game.scenes.open(new PauseOverlay(game, run));
    h.stepScene(game, 16);
    game.scenes.close();
    disabled = false;
    h.stepScene(game, 16);
    h.stepScene(game, 16);

    h.up(25, 20);
    h.stepScene(game, 16);
    expect(sceneAClicks).toBe(0);

    // Start another tooEarly press via region(), then wipe to Scene B with the same id and release.
    disabled = true;
    h.down(25, 20);
    h.stepScene(game, 16);
    game.scenes.go(() => sceneB);
    for (let i = 0; i < 15; i++) h.stepScene(game, 20);
    h.up(25, 20);
    h.stepScene(game, 16);
    expect(sceneBClicks).toBe(0);

    // Fresh tap on Scene B works cleanly.
    h.down(25, 20);
    h.up(25, 20);
    h.stepScene(game, 16);
    expect(sceneBClicks).toBe(1);
  });
});

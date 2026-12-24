import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assets } from '../../src/assets/assetLoader';
import type { BitmapFont } from '../../src/assets/bitmapFont';
import { createRelic } from '../../src/engine/relics';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';
import { ToastOverlay } from '../../src/render/toastOverlay';
import { DRIFT_PIXEL_MS, Ui } from '../../src/render/ui';
import type { Game } from '../../src/scenes/game';
import { GameplayScene } from '../../src/scenes/gameplayScene';
import { OptionsOverlay } from '../../src/scenes/optionsOverlay';
import { SceneManager } from '../../src/scenes/sceneManager';
import type { RunState } from '../../src/types';
import { ivory, relics, rolledRun, run as openingRun, withBoss } from '../helpers';

/** The table on fake sprites, driven by gamepad presses and keys. */
function boot(run: RunState, profile: { onboardingDone: boolean } = { onboardingDone: true }) {
  const g = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? (() => {}),
    set: (target, key: string, value) => ((target[key] = value), true),
  });
  const typed: ((e: unknown) => void)[] = [];
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: (e: unknown) => void) => type === 'keydown' && typed.push(fn),
  });
  vi.stubGlobal('document', {
    body: { style: {} },
    fullscreenElement: null,
    createElement: () => ({ width: 0, height: 0, getContext: () => g }),
  });
  const host = { canvas: { addEventListener: () => {} }, g, toLogical: (x: number, y: number) => ({ x, y }) };
  const input = new Input(host as unknown as CanvasHost, () => {});
  const image = { width: 24, height: 24 };
  const strip = { image, frameWidth: 24, frameHeight: 24, frames: 2, fps: 10, loop: false };
  const assets = { sprite: () => image, anim: () => strip } as unknown as Assets;
  const texts: string[] = [];
  const font = {
    draw: (_: unknown, text: string) => texts.push(text),
    measure: (s: string) => Math.max(0, s.length * 6 - 1),
    wrap: (s: string) => [s],
  } as unknown as BitmapFont;
  const ui = new Ui(assets, font, input);
  const audio = { play: vi.fn(), chime: vi.fn(), setMood: vi.fn(), testSound: vi.fn() };
  const save = { saveProfile: vi.fn() };
  let latest = run;
  const game = {
    host,
    assets,
    font,
    input,
    ui,
    audio,
    save,
    dice: { static: () => {}, drawRoll: () => false, drawPop: () => false, drawLock: () => {}, lockBob: () => 0 },
    editions: { relic: () => {}, dieEdition: () => {}, weightPip: () => {} },
    settings: { sfx: 0.5, music: 0.5, muted: false, crt: false, integerScale: true, speed: 1, shake: true, rotateHint: false },
    profile: { runs: 1, meta: { feats: [], unlockAll: false }, ...profile },
    toasts: new ToastOverlay(),
    applySettings: vi.fn(),
    commit: (state: RunState) => (latest = state),
  } as unknown as Game;
  game.scenes = new SceneManager(game);
  const frames = (count: number, dt = 25): void => {
    for (let i = 0; i < count; i++) {
      texts.length = 0;
      game.scenes.frame(dt);
      input.endFrame();
    }
  };
  const pad = (key: string, settle = 3): void => {
    ui.pad = true;
    input.pushPad([{ key, shift: false }]);
    frames(settle);
  };
  const key = (name: string): void => {
    ui.pad = false;
    for (const fn of typed) fn({ key: name, shiftKey: false, repeat: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {} });
    frames(3);
  };
  game.scenes.go(() => new GameplayScene(game, run));
  frames(30);
  return { game, ui, audio, save, texts, frames, pad, key, latest: () => latest };
}

const table = (patch: Partial<RunState> = {}): RunState =>
  rolledRun(ivory(1, 2, 3, 5, 6), { goal: 1e6, relics: relics('lucky_penny', 'crown', 'scales'), nextRelicUid: 4, ...patch });
const ids = (list: { id: unknown }[]): unknown[] => list.map(({ id }) => id);

beforeEach(() => void vi.unstubAllGlobals());
afterEach(() => void vi.unstubAllGlobals());

describe('the gamepad on the table', () => {
  it('chooses and locks a die, and carries it along', () => {
    const t = boot(table());
    t.pad('Enter');
    expect(t.latest().dice.some((d) => d.locked)).toBe(false);
    expect(t.ui.focusId).toBe('tray0');
    t.pad('ArrowRight');
    t.pad('Enter');
    expect(t.latest().dice.map((d) => d.locked)).toEqual([false, true, false, false, false]);
    expect(t.latest().stats.handsPlayed).toBe(0);
    t.pad(']');
    expect(ids(t.latest().dice)).toEqual([1, 3, 2, 4, 5]);
    expect(t.ui.focusId).toBe('tray2');
    t.pad('Enter');
    expect(t.latest().dice.some((d) => d.locked)).toBe(false);
  });

  it('rolls with X and keeps with Y, once each', () => {
    const t = boot(table());
    const { rerollsLeft } = t.latest();
    t.pad('r', 60);
    expect(t.latest().rerollsLeft).toBe(rerollsLeft - 1);
    t.pad(' ', 10);
    expect(t.latest().stats.handsPlayed).toBe(1);
  });

  it('carries a relic from its row and from its pop-up, and the focus goes with it', () => {
    const t = boot(table());
    t.pad('ArrowUp');
    for (const step of ['ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowLeft']) t.pad(step);
    expect(t.ui.focusId).toBe('relic0');
    t.pad(']');
    expect(ids(t.latest().relics)).toEqual(['crown', 'lucky_penny', 'scales']);
    expect(t.ui.focusId).toBe('relic1');
    t.pad('Enter');
    t.pad(']');
    expect(ids(t.latest().relics)).toEqual(['crown', 'scales', 'lucky_penny']);
    t.pad('Escape');
    expect(t.ui.focusId).toBe('relic2');
    expect(t.latest().dice.map((d) => d.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('reaches every control', () => {
    const t = boot(table({ cheats: ['the_splitter', 'wax_seal'] }));
    const seen = new Set<string>();
    const walk = (key: string, count: number): void => {
      for (let i = 0; i < count; i++) {
        t.pad(key, 1);
        seen.add(t.ui.focusId!);
      }
    };
    for (let row = 0; row < 6; row++) {
      walk('ArrowLeft', 6);
      walk('ArrowRight', 6);
      walk(row === 0 ? 'ArrowUp' : 'ArrowDown', row === 0 ? 4 : 1);
    }
    for (const id of ['relic0', 'relic1', 'relic2', 'pause', 'preview', 'tray0', 'tray4', 'bribe', 'cheat0', 'cheat1', 'bag', 'roll', 'keep']) {
      expect(seen).toContain(id);
    }
  });

  it('aims a cheat at a die, and B puts it away', () => {
    const t = boot(table({ cheats: ['wax_seal'] }));
    t.pad('ArrowDown');
    t.pad('ArrowDown');
    t.pad('ArrowRight');
    expect(t.ui.focusId).toBe('cheat0');
    t.pad('Enter');
    expect(t.ui.focusId).toBe('tray0');
    t.pad('Escape');
    t.pad('Enter');
    expect(t.latest().cheats).toEqual(['wax_seal']);
    expect(t.latest().dice[0]!.locked).toBe(true);
    t.pad('ArrowDown');
    t.pad('ArrowRight');
    t.pad('Enter');
    t.pad('Enter');
    expect(t.latest().cheats).toEqual([]);
    expect(t.latest().dice[0]!.sealed).toBe(true);
  });

  it('never acts through an overlay, and Start opens and closes Pause', () => {
    const t = boot(table());
    const before = t.latest();
    t.pad('Pause');
    expect(t.game.scenes.hasOverlay).toBe(true);
    for (const key of ['r', ' ', '[', ']', 'ArrowUp']) t.pad(key);
    expect(t.latest()).toBe(before);
    t.pad('Pause');
    expect(t.game.scenes.hasOverlay).toBe(false);
  });

  it('leaves the keyboard as it was: arrows move the last die, Enter keeps', () => {
    const t = boot(table());
    t.key('2');
    t.key('ArrowRight');
    expect(ids(t.latest().dice)).toEqual([1, 3, 2, 4, 5]);
    t.key('Enter');
    expect(t.latest().stats.handsPlayed).toBe(1);
  });
});

describe('a boss round', () => {
  it('announces its rule until a key is pressed', () => {
    const run = withBoss({ ...openingRun(), round: 4 }, 'boss_hot_table');
    const t = boot(run);
    expect(t.texts).toContain('Hot Table');
    t.key('q');
    expect(t.texts).not.toContain('Hot Table');
    t.key('r');
    expect(t.latest().rolled).toBe(true);
  });

  it('announces nothing when a round goes on', () => {
    const run = withBoss({ ...openingRun(), round: 4, ranksThisRound: ['pair'], handsLeft: 3 }, 'boss_hot_table');
    expect(boot(run).texts).not.toContain('Hot Table');
  });

  it('marks a repeat before Keep, and only then', () => {
    const run = withBoss(table({ round: 4, ranksThisRound: ['small_straight'], dice: ivory(1, 2, 3, 4, 6) }), 'boss_no_repeats');
    expect(boot(run).texts).toContain('REPEAT');
    expect(boot({ ...run, ranksThisRound: ['pair'] }).texts).not.toContain('REPEAT');
  });
});

describe('Options', () => {
  it('RESET HINTS brings the hints and the portrait bar back and says so', () => {
    const t = boot(table({ relics: [createRelic(1, 'crown', null)] }));
    t.game.scenes.open(new OptionsOverlay(t.game));
    t.frames(2);
    t.ui.press('tab-game');
    const press = (id: string): void => {
      t.ui.pad = true;
      t.ui.focusId = id;
      t.ui.focusVisible = true;
      t.frames(1);
      t.pad('Enter');
    };
    press('tab-game');
    press('reset-hints');
    expect(t.game.profile.onboardingDone).toBe(false);
    expect(t.game.settings.rotateHint).toBe(true);
    expect(t.save.saveProfile).toHaveBeenCalledOnce();
    expect(t.texts).toContain('HINTS WILL SHOW AGAIN');
  });

  it('TEST SFX keeps trying for a moment, until sound has started', () => {
    const t = boot(table());
    t.game.scenes.open(new OptionsOverlay(t.game));
    t.frames(2);
    t.ui.pad = true;
    t.ui.focusId = 'test-sfx';
    t.ui.focusVisible = true;
    t.frames(1);
    t.pad('Enter');
    expect(t.audio.testSound.mock.calls.length).toBeGreaterThan(1);
    t.frames(20);
    const calls = t.audio.testSound.mock.calls.length;
    t.frames(10);
    expect(t.audio.testSound.mock.calls.length).toBe(calls);
  });
});

describe('table drift', () => {
  it('eases to a new speed within about a second and never jumps', () => {
    const t = boot(table());
    let last = t.ui.drift;
    const step = (): number => {
      t.ui.driftTarget = 2.4;
      t.ui.begin(t.game.host.g, 20);
      t.ui.end();
      const moved = (t.ui.drift - last + DRIFT_PIXEL_MS * 32) % (DRIFT_PIXEL_MS * 32);
      last = t.ui.drift;
      return moved;
    };
    const steps = Array.from({ length: 55 }, step);
    steps.reduce((a, b) => (expect(b).toBeGreaterThanOrEqual(a - 1e-6), b));
    expect(steps[0]!).toBeLessThan(21);
    expect(steps.at(-1)!).toBeCloseTo(48, 5);
  });
});

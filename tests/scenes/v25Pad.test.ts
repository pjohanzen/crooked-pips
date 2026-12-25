import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Assets } from '../../src/assets/assetLoader';
import type { BitmapFont } from '../../src/assets/bitmapFont';
import { createRelic } from '../../src/engine/relics';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';
import { ToastOverlay } from '../../src/render/toastOverlay';
import { C } from '../../src/render/palette';
import { DRIFT_PIXEL_MS, Ui } from '../../src/render/ui';
import { defaultProfile } from '../../src/save/storage';
import { CollectionScene } from '../../src/scenes/collectionScene';
import { openRun } from '../../src/scenes/flow';
import { BagOverlay, ForgeOverlay } from '../../src/scenes/forgeModal';
import type { Game } from '../../src/scenes/game';
import { HandLevelsOverlay } from '../../src/scenes/handLevelsModal';
import { HelpOverlay } from '../../src/scenes/helpOverlay';
import { ImportSaveOverlay } from '../../src/scenes/importSaveOverlay';
import { MainMenuScene } from '../../src/scenes/mainMenuScene';
import { NewRunScene } from '../../src/scenes/newRunScene';
import { OptionsOverlay } from '../../src/scenes/optionsOverlay';
import { PauseOverlay } from '../../src/scenes/pauseOverlay';
import { type Overlay, type Scene, SceneManager } from '../../src/scenes/sceneManager';
import type { RunState } from '../../src/types';
import * as states from '../browser/states';
import { ivory, relics, rolledRun, run as openingRun, withBoss } from '../helpers';

/** The game on fake sprites, driven by gamepad presses and keys. It opens on the screen of `run` unless told otherwise. */
function boot(run: RunState, open: (game: Game) => Scene = (game) => openRun(game, run)) {
  const g = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? (() => {}),
    set: (target, key: string, value) => ((target[key] = value), true),
  });
  const typed: ((e: unknown) => void)[] = [];
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: (e: unknown) => void) => type === 'keydown' && typed.push(fn),
  });
  vi.stubGlobal('document', {
    body: { style: {}, append() {} },
    fullscreenElement: null,
    createElement: () => ({ width: 0, height: 0, getContext: () => g, style: {}, select() {}, setSelectionRange() {}, remove() {} }),
    execCommand: () => false,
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
  const save = { saveProfile: vi.fn(), loadRun: () => run };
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
    editions: { relic: () => {}, dieEdition: () => {}, weightPip: () => {}, silhouette: () => {} },
    settings: { sfx: 0.5, music: 0.5, muted: false, crt: false, integerScale: true, speed: 1, shake: true, rotateHint: false },
    profile: { ...defaultProfile(), runs: 1, onboardingDone: true },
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
  game.scenes.go(() => open(game));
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

describe('the gear', () => {
  const smuggled = relics('lucky_penny:smuggled', 'crown:smuggled', 'scales:smuggled', 'magnet', 'echo_chamber', 'loaded_sleeve', 'boxcars_bell', 'heat_sink');
  it.each<[string, RunState]>([
    ['stage', states.stageOne()],
    ['boss stage', states.bossStage()],
    ['table', table({ relics: smuggled, nextRelicUid: 9 })],
    ['boss table', withBoss(table({ round: 4 }), 'boss_cold_start')],
    ['shop', { ...states.shop(), relics: smuggled, nextRelicUid: 9 }],
  ])('takes no press meant for a neighbour: %s', (_, run) => {
    const t = boot(run);
    const { regions } = t.ui as unknown as { regions: { id: string; x: number; y: number; w: number; h: number; disabled: boolean }[] };
    const gear = regions.find((r) => r.id === 'pause')!;
    // Disabled regions only show a tooltip.
    const under = regions.filter(
      (r) => r !== gear && !r.disabled && r.x < gear.x + gear.w && gear.x < r.x + r.w && r.y < gear.y + gear.h && gear.y < r.y + r.h,
    );
    expect(ids(under)).toEqual([]);
    expect(regions.length).toBeGreaterThan(5);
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
  it('tells why TEST SFX does nothing', () => {
    for (const [patch, body] of [
      [{}, 'Dice, chimes and a coin at the SFX volume.'],
      [{ muted: true }, 'Turn the sound on first.'],
      [{ sfx: 0 }, 'Turn the sound on first.'],
    ] as const) {
      const t = boot(table());
      Object.assign(t.game.settings, patch);
      t.game.scenes.open(new OptionsOverlay(t.game));
      Object.assign(t.game.input, { x: 160, y: 126, away: false });
      t.frames(20);
      expect(t.texts).toContain(body);
    }
  });

  it('RESET HINTS brings the hints and the portrait bar back and says so', () => {
    const t = boot(table({ relics: [createRelic(1, 'crown', null)] }));
    t.game.scenes.open(new OptionsOverlay(t.game));
    t.frames(2);
    click(t, 'tab-game');
    click(t, 'reset-hints');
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

/** Presses A on a control. */
function click(t: ReturnType<typeof boot>, id: string): void {
  Object.assign(t.ui, { pad: true, focusId: id, focusVisible: true });
  t.pad('Enter');
}

/** Where the focus can stand now: every control on the topmost layer that can be pressed. */
function stopsOf(ui: Ui): string[] {
  const { regions } = ui as unknown as { regions: { id: string; layer: number; nav: boolean; disabled: boolean }[] };
  const top = Math.max(...regions.map((r) => r.layer));
  return regions.filter((r) => r.layer === top && r.nav && !r.disabled).map((r) => r.id);
}

/** Every control the four directions lead to from where the focus is. */
function reachable(t: ReturnType<typeof boot>): string[] {
  const seen = new Set([t.ui.focusId!]);
  for (const id of seen) {
    for (const arrow of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      t.ui.focusId = id;
      t.pad(arrow, 1);
      seen.add(t.ui.focusId!);
    }
  }
  return [...seen];
}

describe('every screen by gamepad', () => {
  const overlay = (create: (game: Game, run: RunState) => Overlay, run = states.shop()) => (): ReturnType<typeof boot> => {
    const t = boot(run);
    t.game.scenes.open(create(t.game, run));
    return t;
  };
  const after = (t: ReturnType<typeof boot>, id: string): ReturnType<typeof boot> => {
    t.frames(2);
    click(t, id);
    return t;
  };
  const inOptions = (tab: string) => () => after(overlay((game) => new OptionsOverlay(game))(), tab);

  it.each<[string, () => ReturnType<typeof boot>]>([
    ['main menu', () => boot(states.table(), (game) => new MainMenuScene(game))],
    ['New Run', () => boot(states.table(), (game) => new NewRunScene(game))],
    ['New Run, locked deck', () => boot(states.table(), (game) => new NewRunScene(game, 'the_forger'))],
    ['New Run, Daily', () => boot(states.table(), (game) => new NewRunScene(game, 'daily'))],
    ['Collection: dice', () => boot(states.table(), (game) => new CollectionScene(game, 'dice'))],
    ['Collection: relics', () => boot(states.table(), (game) => new CollectionScene(game, 'relics'))],
    ['Collection: cheats', () => boot(states.table(), (game) => new CollectionScene(game, 'cheats'))],
    ['Collection: records', () => boot(states.table(), (game) => new CollectionScene(game, 'records'))],
    ['stage', () => boot(states.stageOne())],
    ['boss stage', () => boot(states.bossStage())],
    ['shop', () => boot(states.shop())],
    ['relic pop-up in the shop', () => after(boot(states.shop()), 'relic1')],
    ['swap a die', () => after(boot(states.shop()), 'offer4')],
    ['Forge', overlay((game, run) => new ForgeOverlay(game, { run: () => run, act: () => false }))],
    ['Bag', overlay((game, run) => new BagOverlay(game, run))],
    ['Hands', overlay((game, run) => new HandLevelsOverlay(game, run))],
    ['Help', overlay((game) => new HelpOverlay(game))],
    ['Pause', overlay((game, run) => new PauseOverlay(game, run))],
    ['Options: audio', inOptions('tab-audio')],
    ['Options: video', inOptions('tab-video')],
    ['Options: game', inOptions('tab-game')],
    ['Import save', overlay((game) => new ImportSaveOverlay(game))],
    ['summary', () => boot({ ...states.winningTable(), phase: 'victory' })],
  ])('%s: the focus gets to every control and is always on one', (_, create) => {
    const t = create();
    t.ui.pad = true;
    t.frames(80);
    const stops = stopsOf(t.ui);
    expect(stops).toContain(t.ui.focusId);
    expect(reachable(t).sort()).toEqual([...stops].sort());
  });

  const walk = (t: ReturnType<typeof boot>, from: string, arrows: string): (string | null)[] => {
    t.frames(2);
    Object.assign(t.ui, { pad: true, focusId: from, focusVisible: true });
    t.frames(1);
    return arrows.split(' ').map((arrow) => {
      t.pad(`Arrow${arrow}`, 1);
      return t.ui.focusId;
    });
  };

  it('goes up and down row by row, past no button and not sideways', () => {
    const pause = overlay((game, run) => new PauseOverlay(game, run));
    expect(walk(pause(), 'resume', 'Down Down Down Up Up Up')).toEqual(['hands', 'options', 'menu', 'options', 'hands', 'resume']);
    expect(walk(pause(), 'resume', 'Down Right Down Down')).toEqual(['hands', 'help', 'quick-restart', 'menu']);
    for (const [tab, first] of [['tab-audio', 'slider-sfx'], ['tab-video', 'crt'], ['tab-game', 'speed+']] as const) {
      expect(walk(inOptions(tab)(), tab, 'Down')).toEqual([first]);
    }
    expect(walk(inOptions('tab-audio')(), 'tab-audio', 'Down Down Down Down Down Up')).toEqual(['slider-sfx', 'slider-music', 'muted', 'test-sfx', 'done', 'test-sfx']);
    expect(walk(inOptions('tab-video')(), 'tab-video', 'Down Down Down Down Up')).toEqual(['crt', 'integer', 'fullscreen', 'done', 'fullscreen']);
    const forge = overlay((game, run) => new ForgeOverlay(game, { run: () => run, act: () => false }));
    expect(walk(forge(), 'forge-net-3', 'Down')).toEqual(['forge-net-5']);
  });

  it('goes left and right along a row before jumping to another', () => {
    const t = inOptions('tab-game')();
    expect(walk(t, 'export-save', 'Right')).toEqual(['import-save']);
    expect(walk(t, 'import-save', 'Right')).not.toContain('unlock-all');
  });

  it('B leads out of every overlay and back to where the focus was', () => {
    const t = boot(states.shop());
    t.ui.focusId = 'forge';
    const run = t.latest();
    for (const create of [
      () => new ForgeOverlay(t.game, { run: () => run, act: () => false }),
      () => new BagOverlay(t.game, run),
      () => new HandLevelsOverlay(t.game, run),
      () => new HelpOverlay(t.game),
      () => new PauseOverlay(t.game, run),
      () => new OptionsOverlay(t.game),
    ]) {
      t.game.scenes.open(create());
      t.frames(3);
      t.pad('Escape');
      expect(t.game.scenes.hasOverlay).toBe(false);
      expect(t.ui.focusId).toBe('forge');
    }
  });

  it('comes back to the relic after its pop-up in the shop, and to a neighbour after a sale', () => {
    const t = boot(states.shop());
    click(t, 'relic1');
    expect(t.ui.focusId).toBe('relic-sell');
    t.pad('Escape', 6);
    expect(t.ui.focusId).toBe('relic1');
    const { length } = t.latest().relics;
    t.pad('Enter');
    t.pad('Enter', 6);
    expect(t.latest().relics).toHaveLength(length - 1);
    expect(t.ui.focusId).toBe('relic1');
  });

  it('comes back to the die for sale after the swap', () => {
    const t = boot(states.shop());
    for (const leave of ['Escape', 'Enter']) {
      click(t, 'offer4');
      expect(stopsOf(t.ui)).toContain('swap-cancel');
      if (leave === 'Enter') t.ui.focusId = 'swap-cancel';
      t.pad(leave, 6);
      expect(t.ui.focusId).toBe('offer4');
    }
  });

  it('starts on the main button of the summary, not on a relic that shows up before it', () => {
    for (const [run, focus] of [
      [{ ...states.winningTable(), phase: 'victory' }, 'endless'],
      [{ ...states.winningTable(), phase: 'bust' }, 'again'],
    ] as [RunState, string][]) {
      const t = boot(run);
      t.ui.pad = true;
      t.frames(80);
      expect(t.ui.focusId).toBe(focus);
    }
  });

  it('leaves the seed field with a direction, and types nothing', () => {
    const t = boot(states.table(), (game) => new NewRunScene(game));
    click(t, 'seed');
    for (const button of ['[', ']', 'r', ' ']) t.pad(button);
    expect(t.texts.some((text) => /^[A-Z0-9_]$/.test(text) && text !== '_')).toBe(false);
    expect(t.ui.focusId).toBe('seed');
    t.pad('ArrowLeft');
    t.pad('ArrowLeft');
    expect(t.ui.focusId).toBe('back');
  });

  it('marks what is chosen in another colour than the focus', () => {
    const t = overlay((game, run) => new ForgeOverlay(game, { run: () => run, act: () => false }))();
    const marks = new Set<unknown>();
    const { g } = t.game.host;
    g.fillRect = (_x, _y, w, h) => void ((w === 3 && h === 1) && marks.add(g.fillStyle));
    t.ui.pad = true;
    t.frames(3);
    // The chosen die, and the tool the focus is on.
    marks.clear();
    t.frames(1);
    expect([...marks].sort()).toEqual([C.slate300, C.goldHi].sort());
    // With a mouse there is no focus, and what is chosen is gold as before.
    t.ui.pad = false;
    t.ui.focusVisible = false;
    marks.clear();
    t.frames(1);
    expect([...marks]).toEqual([C.goldHi]);
  });
});

describe('the seed in Pause', () => {
  const paused = (writeText: () => Promise<void>): ReturnType<typeof boot> => {
    const t = boot(states.shop());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    t.game.scenes.open(new PauseOverlay(t.game, t.latest()));
    t.frames(2);
    return t;
  };
  const settle = async (t: ReturnType<typeof boot>): Promise<void> => {
    await new Promise((done) => setTimeout(done));
    t.frames(1);
  };

  it('says when copying fails', async () => {
    const t = paused(() => Promise.reject(new Error('refused')));
    click(t, 'seed');
    await settle(t);
    expect(t.texts).toContain('COPY FAILED');
  });

  it('copies during the tap itself, once, and not through Options lying over it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    const t = paused(writeText);
    t.game.input.tapNow!.run();
    click(t, 'seed');
    await settle(t);
    expect(t.texts).toContain('COPIED!');
    expect(writeText).toHaveBeenCalledOnce();
    t.game.scenes.open(new OptionsOverlay(t.game));
    t.frames(1);
    expect(t.game.input.tapNow).toBeNull();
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

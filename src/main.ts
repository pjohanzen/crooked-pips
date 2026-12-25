import { Assets } from './assets/assetLoader';
import { BitmapFont } from './assets/bitmapFont';
import { DiceSprites } from './assets/diceSprites';
import { SoundEngine } from './audio/soundEngine';
import { createGamepads } from './input/gamepad';
import { CanvasHost, VIEW_H, VIEW_W } from './render/canvasHost';
import { EditionSprites } from './render/editionSprites';
import { Input } from './render/input';
import { C } from './render/palette';
import { drawBar } from './render/rotateBar';
import { Ui } from './render/ui';
import { type KeyValueStore, SaveStore } from './save/storage';
import { Game } from './scenes/game';
import { MainMenuScene } from './scenes/mainMenuScene';
import { SceneManager } from './scenes/sceneManager';

/** Longest step a frame may simulate, so a stalled tab does not skip whole animations. */
const MAX_FRAME_MS = 50;

function openStorage(): KeyValueStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function drawLoading(host: CanvasHost, ratio: number): void {
  const { g } = host;
  g.fillStyle = C.ink;
  g.fillRect(0, 0, VIEW_W, VIEW_H);
  g.fillStyle = C.slate700;
  g.fillRect(110, 87, 100, 6);
  g.fillStyle = C.gold;
  g.fillRect(111, 88, Math.round(98 * ratio), 4);
  host.present();
}

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  if (!canvas) throw new Error('Missing #game canvas');
  const host = new CanvasHost(canvas);
  drawLoading(host, 0);

  const assets = await Assets.load((done, total) => drawLoading(host, done / total));
  const font = new BitmapFont(assets);
  host.setBar(drawBar(assets, font));
  const audio = new SoundEngine();
  const input = new Input(host, () => audio.unlock());
  const gamepads = createGamepads();
  const ui = new Ui(assets, font, input);
  ui.playSound = (sound) => audio.play(sound);

  const save = new SaveStore(openStorage());
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const game = new Game(
    host,
    assets,
    font,
    new DiceSprites(assets),
    new EditionSprites(assets),
    input,
    ui,
    audio,
    save,
    save.loadSettings(reducedMotion),
    save.loadProfile(),
  );
  game.scenes = new SceneManager(game);
  input.onFullscreen = () => game.toggleFullscreen();
  game.applySettings();
  input.claim = (x, y) => {
    if (!host.onBar(x, y)) return false;
    game.settings.rotateHint = false;
    game.applySettings();
    return true;
  };
  game.scenes.go(() => new MainMenuScene(game));

  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.min(MAX_FRAME_MS, Math.max(0, now - last));
    last = now;
    if (input.moved || input.pressed || input.keys.length > 0) gamepads.idle();
    const padKeys = gamepads.poll(now);
    if (padKeys.length > 0) {
      audio.unlock();
      input.pushPad(padKeys);
    }
    ui.pad = gamepads.active;
    game.scenes.frame(dt);
    host.present();
    input.endFrame();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch((error: unknown) => {
  // The canvas font may be what failed to load, so report in plain HTML.
  const note = document.querySelector('#boot-error');
  if (note) note.textContent = `Crooked Pips could not start. ${String(error)}`;
  console.error(error);
});

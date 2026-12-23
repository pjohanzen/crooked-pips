import type { Assets } from '../assets/assetLoader';
import type { BitmapFont } from '../assets/bitmapFont';
import type { DiceSprites } from '../assets/diceSprites';
import type { SoundEngine } from '../audio/soundEngine';
import type { CanvasHost } from '../render/canvasHost';
import type { Input } from '../render/input';
import type { Ui } from '../render/ui';
import {
  type Profile,
  type SaveStore,
  type Settings,
  discover,
  recordResult,
} from '../save/storage';
import type { RunState } from '../types';
import type { SceneManager } from './sceneManager';

/** Everything a scene may need, wired once in main.ts. */
export class Game {
  scenes!: SceneManager;

  constructor(
    readonly host: CanvasHost,
    readonly assets: Assets,
    readonly font: BitmapFont,
    readonly dice: DiceSprites,
    readonly input: Input,
    readonly ui: Ui,
    readonly audio: SoundEngine,
    readonly save: SaveStore,
    readonly settings: Settings,
    readonly profile: Profile,
  ) {}

  /** Pushes settings to the systems that use them and stores them. */
  applySettings(): void {
    const s = this.settings;
    this.audio.configure(s.sfx, s.music, s.muted);
    this.host.crt = s.crt;
    if (this.host.integerScale !== s.integerScale) {
      this.host.integerScale = s.integerScale;
      this.host.resize();
    }
    this.save.saveSettings(s);
  }

  /** Autosaves a run and updates the codex. Called after every accepted action. */
  commit(run: RunState): void {
    const finished = run.phase === 'victory' || run.phase === 'bust';
    this.save.saveRun(run);
    if (finished) recordResult(this.profile, run);
    if (discover(this.profile, run) || finished) this.save.saveProfile(this.profile);
  }

  toggleFullscreen(): void {
    // Refusal is normal (iframes, some webviews) and leaves the game playable in the window.
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }
}

export const formatNumber = (value: number): string =>
  Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Compact form for tight spots: 1,234,567 becomes 1.23M. */
export function formatShort(value: number): string {
  if (value < 1e6) return formatNumber(value);
  const [unit, suffix] = value < 1e9 ? [1e6, 'M'] : value < 1e12 ? [1e9, 'B'] : [1e12, 'T'];
  return `${(value / unit).toFixed(2)}${suffix}`;
}

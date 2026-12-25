import type { Assets } from '../assets/assetLoader';
import type { BitmapFont } from '../assets/bitmapFont';
import type { DiceSprites } from '../assets/diceSprites';
import type { SoundEngine } from '../audio/soundEngine';
import { DECKS, RELICS } from '../engine/catalog';
import { FEATS, newFeats, unlockedDecks } from '../engine/metaProfile';
import type { CanvasHost } from '../render/canvasHost';
import { type EditionSprites, relicArt } from '../render/editionSprites';
import type { Input } from '../render/input';
import { ToastOverlay } from '../render/toastOverlay';
import type { Ui } from '../render/ui';
import {
  type Profile,
  type SaveStore,
  type Settings,
  discover,
  recordResult,
} from '../save/storage';
import type { GameEvent, RunState } from '../types';
import type { SceneManager } from './sceneManager';

/** Everything a scene may need, wired once in main.ts. */
export class Game {
  scenes!: SceneManager;
  /** Drawn above everything by the scene manager, so any screen may push to it. */
  readonly toasts = new ToastOverlay();

  constructor(
    readonly host: CanvasHost,
    readonly assets: Assets,
    readonly font: BitmapFont,
    readonly dice: DiceSprites,
    readonly editions: EditionSprites,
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
    this.host.rotateHint = s.rotateHint;
    if (this.host.integerScale !== s.integerScale) {
      this.host.integerScale = s.integerScale;
      this.host.resize();
    }
    this.save.saveSettings(s);
  }

  /** Autosaves a run, updates the codex and awards feats. Called after every accepted action. */
  commit(run: RunState, events: readonly GameEvent[] = []): void {
    const finished = events.some((e) => e.type === 'victory' || e.type === 'bust');
    this.save.saveRun(run);
    if (finished) recordResult(this.profile, run);
    const found = discover(this.profile, run);
    const feats = newFeats(this.profile.meta, run, events);
    for (const feat of feats) {
      const { name, relic } = FEATS[feat];
      const open = unlockedDecks(this.profile.meta);
      this.profile.meta.feats.push(feat);
      this.toasts.push({
        title: `UNLOCKED: ${RELICS[relic].name.toUpperCase()}`,
        text: name,
        tone: 'unlock',
        icon: relicArt(relic).sprite,
      });
      for (const deck of unlockedDecks(this.profile.meta)) {
        if (open.includes(deck)) continue;
        this.toasts.push({
          title: `NEW DECK: ${DECKS[deck].name.toUpperCase()}`,
          text: name,
          tone: 'unlock',
          icon: `die_${DECKS[deck].dice[0]!}_special`,
        });
      }
    }
    if (feats.length > 0) this.audio.play('unlock_feat');
    if (found || finished || feats.length > 0) this.save.saveProfile(this.profile);
  }

  toggleFullscreen(): void {
    // Refusal is normal (iframes, some webviews) and leaves the game playable in the window.
    if (document.fullscreenEnabled === false) return;
    try {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      else void document.documentElement.requestFullscreen().catch(() => {});
    } catch {
      // Some frames refuse synchronously, or do not have the API at all.
    }
  }
}

export const formatNumber = (value: number): string =>
  Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

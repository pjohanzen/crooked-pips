import { DECKS, STAKES } from '../engine/catalog';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { HandRank, RunState } from '../types';
import { copyText } from './clipboard';
import { quickRestart } from './flow';
import type { Game } from './game';
import { HandLevelsOverlay } from './handLevelsModal';
import { HelpOverlay } from './helpOverlay';
import { MainMenuScene } from './mainMenuScene';
import { OptionsOverlay } from './optionsOverlay';
import type { Overlay } from './sceneManager';

const COPIED_MS = 1200;

export class PauseOverlay implements Overlay {
  readonly focus = 'resume';
  private copy: { label: string; until: number } | null = null;
  /** The copy a tap has already made. The click that follows in the next frame reports it. */
  private copying: Promise<boolean> | null = null;
  private confirmRestart = false;

  constructor(
    private readonly game: Game,
    private readonly run: RunState,
    private readonly rank: HandRank | null = null,
  ) {}

  back(): void {
    this.game.scenes.close();
  }

  start(): void {
    this.back();
  }

  draw(ui: Ui): void {
    const { game, run } = this;
    if (ui.popup('pause', { x: 56, y: 6, w: 208, h: 168 })) {
      this.back();
      return;
    }
    ui.sprite('logo_crooked_pips_compact', 94, 11);
    ui.text(`${DECKS[run.deck].name} · ${STAKES[run.stake].name.split(' ')[0]}`, 160, 61, {
      align: 'center',
      color: C.slate100,
    });

    const rect = { x: 100, y: 70, w: 120, h: 14 };
    const seed = ui.region('seed', rect);
    const label = this.copy && ui.time < this.copy.until ? this.copy.label : `SEED ${run.seed}`;
    ui.text(label, 160, 74, { align: 'center', color: seed.hot ? C.goldHi : C.gold });
    ui.tip(seed, { anchor: rect, title: 'Copy seed', body: 'Paste it into New Run to replay it.' });
    // Not while Options or Help lies over this: a tap there must not copy anything.
    if (game.scenes.isTop(this)) ui.input.tapNow = { rect, run: () => (this.copying = copyText(run.seed)) };
    if (seed.clicked) {
      const copying = this.copying ?? copyText(run.seed);
      this.copying = null;
      void copying.then((done) => {
        this.copy = { label: done ? 'COPIED!' : 'COPY FAILED', until: ui.time + COPIED_MS };
      });
    }

    if (ui.button('resume', 'RESUME', 110, 88, 100, 'mint').clicked) this.back();
    if (ui.button('hands', 'HANDS', 65, 108, 92, 'slate').clicked) {
      this.confirmRestart = false;
      game.scenes.open(new HandLevelsOverlay(game, run, this.rank));
    }
    if (ui.button('help', 'HELP', 163, 108, 92, 'slate').clicked) {
      this.confirmRestart = false;
      game.scenes.open(new HelpOverlay(game));
    }
    if (ui.button('options', 'OPTIONS', 65, 128, 92, 'slate').clicked) {
      this.confirmRestart = false;
      game.scenes.open(new OptionsOverlay(game));
    }
    const restartLabel = this.confirmRestart ? 'SURE?' : 'QUICK RESTART';
    if (ui.button('quick-restart', restartLabel, 163, 128, 92, 'gold').clicked) {
      if (this.confirmRestart) {
        game.scenes.closeAll();
        quickRestart(game, run);
      } else {
        this.confirmRestart = true;
      }
    }
    const quit = ui.button('menu', 'SAVE & QUIT', 110, 148, 100, 'dark');
    if (quit.clicked) game.scenes.go(() => new MainMenuScene(game));
  }
}

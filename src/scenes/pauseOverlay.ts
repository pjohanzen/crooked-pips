import { DECKS, STAKES } from '../engine/catalog';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { HandRank, RunState } from '../types';
import type { Game } from './game';
import { HandLevelsOverlay } from './handLevelsModal';
import { HelpOverlay } from './helpOverlay';
import { MainMenuScene } from './mainMenuScene';
import { OptionsOverlay } from './optionsOverlay';
import type { Overlay } from './sceneManager';

export class PauseOverlay implements Overlay {
  private copied = 0;

  constructor(
    private readonly game: Game,
    private readonly run: RunState,
    private readonly rank: HandRank | null = null,
  ) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    const { game, run } = this;
    ui.panel('panel_highlight_9s', 60, 6, 200, 168);
    ui.sprite('logo_crooked_pips_compact', 94, 11);
    ui.text(`${DECKS[run.deck].name} · ${STAKES[run.stake].name.split(' ')[0]}`, 160, 61, {
      align: 'center',
      color: C.slate100,
    });

    const rect = { x: 100, y: 70, w: 120, h: 14 };
    const seed = ui.region('seed', rect);
    const label = ui.time < this.copied ? 'COPIED!' : `SEED ${run.seed}`;
    ui.text(label, 160, 74, { align: 'center', color: seed.hot ? C.goldHi : C.gold });
    ui.tip(seed, { anchor: rect, title: 'Copy seed', body: 'Paste it into New Run to replay it.' });
    if (seed.clicked) {
      navigator.clipboard?.writeText(run.seed).then(
        () => (this.copied = ui.time + 1200),
        () => {},
      );
    }

    if (ui.button('resume', 'RESUME', 116, 88, 88, 'mint').clicked) this.back();
    if (ui.button('hands', 'HANDS', 71, 108, 87, 'slate').clicked) {
      game.scenes.open(new HandLevelsOverlay(game, run, this.rank));
    }
    if (ui.button('help', 'HELP', 162, 108, 87, 'slate').clicked) {
      game.scenes.open(new HelpOverlay(game));
    }
    if (ui.button('options', 'OPTIONS', 116, 128, 88, 'gold').clicked) {
      game.scenes.open(new OptionsOverlay(game));
    }
    const quit = ui.button('menu', 'SAVE & QUIT', 116, 148, 88, 'dark');
    if (quit.clicked) game.scenes.go(() => new MainMenuScene(game));
  }
}

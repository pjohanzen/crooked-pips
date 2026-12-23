import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

type Tab = 'audio' | 'video' | 'game';
const TABS: readonly Tab[] = ['audio', 'video', 'game'];
const SPEEDS = [1, 2, 4] as const;
const ROW_Y = (row: number): number => 66 + row * 18;

/** Layout follows sprites/menu/mockups/options_modal_mockup_320x180.png. */
export class OptionsOverlay implements Overlay {
  private tab: Tab = 'audio';

  constructor(private readonly game: Game) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    const { settings } = this.game;
    const before = JSON.stringify(settings);
    ui.panel('panel_highlight_9s', 67, 23, 186, 134);
    ui.text('OPTIONS', 160, 30, { color: C.goldHi, align: 'center' });
    TABS.forEach((tab, i) => {
      if (ui.tab(`tab-${tab}`, tab, this.tab === tab, 80 + i * 52, 42)) this.tab = tab;
    });
    ui.rule(76, 57, 168, C.slate500);

    if (this.tab === 'audio') {
      this.label(ui, 'SFX VOL', 0);
      const sfx = ui.slider('slider-sfx', settings.sfx, 'slider_fill_gold', 163, ROW_Y(0));
      if (sfx !== settings.sfx) {
        settings.sfx = sfx;
        this.game.applySettings();
        this.game.audio.play('hover');
      }
      this.label(ui, 'MUSIC', 1);
      settings.music = ui.slider('slider-music', settings.music, 'slider_fill_mint', 163, ROW_Y(1));
      this.label(ui, 'SOUND', 2);
      if (ui.toggle('muted', !settings.muted, 201, ROW_Y(2) - 2)) settings.muted = !settings.muted;
    } else if (this.tab === 'video') {
      this.label(ui, 'CRT FILTER', 0);
      if (ui.toggle('crt', settings.crt, 201, ROW_Y(0) - 2)) settings.crt = !settings.crt;
      this.label(ui, 'WHOLE PIXELS', 1);
      if (ui.toggle('integer', settings.integerScale, 201, ROW_Y(1) - 2)) {
        settings.integerScale = !settings.integerScale;
      }
      this.label(ui, 'FULLSCREEN', 2);
      if (ui.toggle('fullscreen', document.fullscreenElement !== null, 201, ROW_Y(2) - 2)) {
        this.game.toggleFullscreen();
      }
    } else {
      this.label(ui, 'SPEED', 0);
      const step = ui.stepper('speed', `${settings.speed}×`, 181, ROW_Y(0) - 3, 46);
      if (step) {
        const next = SPEEDS.indexOf(settings.speed) + step;
        settings.speed = SPEEDS[(next + SPEEDS.length) % SPEEDS.length]!;
      }
      this.label(ui, 'SCREEN SHAKE', 1);
      if (ui.checkbox('shake', settings.shake, 208, ROW_Y(1) - 2)) settings.shake = !settings.shake;
      ui.text('Click to rush the scoring.', 160, ROW_Y(2) + 2, {
        color: C.slate300,
        align: 'center',
        shadow: null,
      });
    }

    if (JSON.stringify(settings) !== before) this.game.applySettings();
    if (ui.button('done', 'DONE', 128, 136, 64, 'mint').clicked) this.back();
  }

  private label(ui: Ui, text: string, row: number): void {
    ui.text(text, 80, ROW_Y(row));
  }
}

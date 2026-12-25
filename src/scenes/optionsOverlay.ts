import { encodeSave } from '../platform/saveCodec';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import { copyText } from './clipboard';
import type { Game } from './game';
import { ImportSaveOverlay } from './importSaveOverlay';
import type { Overlay } from './sceneManager';

type Tab = 'audio' | 'video' | 'game';
const TABS: readonly Tab[] = ['audio', 'video', 'game'];
const SPEEDS = [1, 2, 4] as const;
/** A browser may take a moment to start sound after the very first tap. */
const TEST_RETRY_MS = 400;
const DONE_MS = 2500;
const ROW_Y = (row: number): number => 61 + row * 18;

/** Layout follows sprites/menu/mockups/options_modal_mockup_320x180.png. */
export class OptionsOverlay implements Overlay {
  readonly focus = 'tab-audio';
  private tab: Tab = 'audio';
  private testUntil = 0;
  private hintsResetUntil = 0;
  /** The copy a tap has already made. The click that follows in the next frame reports it. */
  private copying: Promise<boolean> | null = null;

  constructor(private readonly game: Game) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    const { settings, profile } = this.game;
    const before = JSON.stringify(settings);
    if (ui.popup('options', { x: 67, y: 16, w: 186, h: 161 })) {
      this.back();
      return;
    }
    ui.text('OPTIONS', 160, 25, { color: C.goldHi, align: 'center' });
    TABS.forEach((tab, i) => {
      if (ui.tab(`tab-${tab}`, tab, this.tab === tab, 80 + i * 52, 37)) this.tab = tab;
    });
    ui.rule(76, 52, 168, C.slate500);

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
      const silent = settings.muted || settings.sfx === 0;
      const test = ui.button('test-sfx', 'TEST SFX', 120, 117, 80, 'gold', { disabled: silent });
      ui.tip(test, {
        anchor: { x: 120, y: 117, w: 80, h: 18 },
        title: 'Test the sound',
        body: silent ? 'Turn the sound on first.' : 'Dice, chimes and a coin at the SFX volume.',
      });
      if (test.clicked) this.testUntil = ui.time + TEST_RETRY_MS;
      // Once it plays, the sound engine ignores the rest of these calls.
      if (ui.time < this.testUntil) this.game.audio.testSound();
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
      this.label(ui, 'UNLOCK ALL', 2);
      const tip = {
        anchor: { x: 80, y: ROW_Y(2) - 2, w: 147, h: 14 },
        title: 'Unlock All',
        body: 'Every relic can appear in new runs. Feats still count.',
      };
      const labelHit = ui.region('unlock-all-label', { x: 80, y: ROW_Y(2) - 2, w: 116, h: 12 }, {
        disabled: true,
        nav: false,
      });
      ui.tip(labelHit, tip);
      const tx = 201;
      const ty = ROW_Y(2) - 2;
      const toggleHit = ui.region('unlock-all', { x: tx - 2, y: ty - 2, w: 30, h: 16 });
      ui.sprite(profile.meta.unlockAll ? 'toggle_on' : 'toggle_off', tx, ty);
      if (toggleHit.hot) ui.focusMark(tx, ty, 26, 12);
      ui.tip(toggleHit, tip);
      if (toggleHit.clicked) {
        profile.meta.unlockAll = !profile.meta.unlockAll;
        this.game.save.saveProfile(profile);
      }
      if (ui.button('reset-hints', 'RESET HINTS', 115, 111, 90, 'slate', { h: 16 }).clicked) {
        profile.onboardingDone = false;
        this.game.save.saveProfile(profile);
        settings.rotateHint = true;
        this.hintsResetUntil = ui.time + DONE_MS;
      }
      const exportRect = { x: 76, y: 128, w: 82, h: 16 };
      const exported = ui.button('export-save', 'EXPORT SAVE', exportRect.x, exportRect.y, exportRect.w, 'gold', {
        h: exportRect.h,
      });
      if (this.game.scenes.isTop(this)) {
        ui.input.tapNow = {
          rect: exportRect,
          run: () => {
            this.copying = copyText(encodeSave(profile));
          },
        };
      }
      if (exported.clicked) {
        const copying = this.copying ?? copyText(encodeSave(profile));
        this.copying = null;
        void copying.then(
          (done) => {
            this.game.toasts.push(
              done
                ? { title: 'SAVE COPIED', text: 'Backup code on clipboard', tone: 'unlock', icon: 'icon_check' }
                : { title: 'COPY FAILED', text: 'Clipboard blocked by frame', tone: 'bad', icon: 'icon_cross' },
            );
          },
          () => {
            this.game.toasts.push({
              title: 'COPY FAILED',
              text: 'Clipboard blocked by frame',
              tone: 'bad',
              icon: 'icon_cross',
            });
          },
        );
      }
      if (ui.button('import-save', 'IMPORT SAVE', 162, 128, 82, 'slate', { h: 16 }).clicked) {
        this.copying = null;
        this.game.scenes.open(new ImportSaveOverlay(this.game));
      }
      const done = ui.time < this.hintsResetUntil;
      ui.text(done ? 'HINTS WILL SHOW AGAIN' : 'Click to rush the scoring.', 160, 165, {
        color: done ? C.mintHi : C.slate300,
        align: 'center',
        shadow: null,
      });
    }

    if (JSON.stringify(settings) !== before) this.game.applySettings();
    if (ui.button('done', 'DONE', 128, 145, 64, 'mint').clicked) this.back();
  }

  private label(ui: Ui, text: string, row: number): void {
    ui.text(text, 80, ROW_Y(row));
  }
}

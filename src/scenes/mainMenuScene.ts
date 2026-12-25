import { Actor, drawAnim } from '../assets/spriteAnim';
import type { Mood } from '../audio/soundEngine';
import { STAKES, STAKE_ORDER } from '../engine/catalog';
import { dailyKey } from '../engine/dailyRun';
import { VIEW_H, VIEW_W } from '../render/canvasHost';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import { CollectionScene } from './collectionScene';
import { dailyStatus } from './dailyText';
import type { Game } from './game';
import { openRun } from './flow';
import { HelpOverlay } from './helpOverlay';
import { NewRunScene } from './newRunScene';
import { OptionsOverlay } from './optionsOverlay';
import { drawBackground, drawFrameBands } from './pieces';
import type { Scene } from './sceneManager';

const MENU_X = 116;
const MENU_Y = 80;
const ROW = 19;
const DAILY_X = 10;
/** A Tauri desktop shell can close its own window; a web page or itch.io iframe cannot. */
const isDesktopShell = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Layout follows sprites/menu/mockups/main_menu_mockup_320x180.png. */
export class MainMenuScene implements Scene {
  readonly mood: Mood = 'menu';
  private readonly hustler: Actor;
  private readonly dealer: Actor;
  private readonly hasRun: boolean;
  private closed = false;
  private nextGesture = 4000;

  constructor(private readonly game: Game) {
    this.hustler = new Actor(game.assets, 'the_hustler');
    this.dealer = new Actor(game.assets, 'the_dealer');
    this.hasRun = game.save.loadRun() !== null;
    game.ui.focusId = this.hasRun ? 'continue' : 'play';
    game.ui.focusVisible = true;
  }

  update(dt: number): void {
    this.hustler.update(dt);
    this.dealer.update(dt);
    this.nextGesture -= dt;
    if (this.nextGesture <= 0) {
      this.nextGesture = 5000 + Math.random() * 4000;
      if (Math.random() < 0.5) this.hustler.play('roll');
      else this.dealer.play('deal');
    }
  }

  back(): void {
    this.closed = false;
  }

  draw(ui: Ui): void {
    if (this.closed) {
      this.drawClosed(ui);
      return;
    }
    const { game } = this;
    const { assets } = ui;
    drawBackground(ui, 'bg_navy_diamond_tile');
    drawFrameBands(ui);
    drawAnim(ui.g, assets.anim('logo_crooked_pips_anim'), ui.time, 60, 3);
    ui.sprite('menu_divider_96x5', 112, 74);

    drawAnim(ui.g, assets.anim('cheat_paradox_chip_spin'), ui.time, 265, 81);
    this.hustler.draw(ui.g, 18, 116);
    this.dealer.draw(ui.g, 254, 116);
    ui.sprite('chip_vermilion_stack', 70, 144);
    ui.sprite('chip_gold_stack', 84, 148);
    ui.text('V2.5', 8, 165, { color: C.slate300 });

    STAKE_ORDER.forEach((stake, i) => {
      const x = 242 + i * 18;
      const won = Object.values(game.profile.cleared).some((list) => list.includes(stake));
      ui.sprite(`stake_${stake}`, x, 157);
      const r = ui.region(`medal-${stake}`, { x, y: 157, w: 16, h: 16 }, { disabled: true, nav: false });
      ui.tip(r, {
        anchor: { x, y: 157, w: 16, h: 16 },
        title: STAKES[stake].name,
        body: `${STAKES[stake].text}\n${won ? '^gBeaten.^0' : '^dNot beaten yet.^0'}`,
      });
    });

    this.drawUtilities(ui);
    this.drawDaily(ui);
    this.drawMenu(ui);
  }

  private drawUtilities(ui: Ui): void {
    const { game } = this;
    const tip = (r: ReturnType<Ui['utilButton']>, x: number, title: string, body: string): void =>
      ui.tip(r, { anchor: { x, y: 8, w: 18, h: 18 }, title, body });

    const help = ui.utilButton('help', 'credits', 236, 8);
    tip(help, 236, 'How to play', 'Rules, hands and controls.');
    if (help.clicked) game.scenes.open(new HelpOverlay(game));

    const muted = game.settings.muted;
    const audio = ui.utilButton('audio', muted ? 'audio_off' : 'audio_on', 256, 8);
    tip(audio, 256, muted ? 'Sound is off' : 'Sound is on', 'Click to switch.');
    if (audio.clicked) {
      game.settings.muted = !muted;
      game.applySettings();
    }
    const trophy = ui.utilButton('trophy', 'trophy', 276, 8);
    tip(trophy, 276, 'Records', 'Best hands and stakes beaten.');
    if (trophy.clicked) game.scenes.go(() => new CollectionScene(game, 'records'));

    const full = ui.utilButton('fullscreen', 'fullscreen', 296, 8);
    tip(full, 296, 'Fullscreen', 'Click to switch.');
    if (full.clicked) game.toggleFullscreen();
  }

  private drawDaily(ui: Ui): void {
    const { game } = this;
    const daily = ui.button('daily', 'DAILY', DAILY_X, MENU_Y, 88, 'gold');
    dailyStatus(game.profile.daily, dailyKey(new Date())).forEach(({ text, color }, i) => {
      ui.text(text, DAILY_X + 44, MENU_Y + 21 + i * 9, { color, align: 'center' });
    });
    if (daily.clicked) game.scenes.go(() => new NewRunScene(game, 'daily'));
  }

  private drawMenu(ui: Ui): void {
    const { game } = this;
    const rows: { id: string; sprite: string; run: () => void; enabled?: boolean }[] = [
      { id: 'play', sprite: 'play', run: () => game.scenes.go(() => new NewRunScene(game)) },
      {
        id: 'continue',
        sprite: 'continue',
        enabled: this.hasRun,
        run: () => {
          const run = game.save.loadRun();
          if (run) game.scenes.go(() => openRun(game, run));
        },
      },
      {
        id: 'collection',
        sprite: 'collection',
        run: () => game.scenes.go(() => new CollectionScene(game, 'dice')),
      },
      { id: 'options', sprite: 'options', run: () => game.scenes.open(new OptionsOverlay(game)) },
      { id: 'quit', sprite: 'quit', run: () => this.quit() },
    ];
    rows.forEach((row, i) => {
      const y = MENU_Y + i * ROW;
      if (row.enabled === false) {
        ui.button(row.id, 'CONTINUE', MENU_X, y, 88, 'dark', { disabled: true });
        return;
      }
      if (row.id === 'quit' && !isDesktopShell()) {
        const howTo = ui.button('how-to-play', 'HOW TO PLAY', MENU_X, y, 88, 'slate');
        if (howTo.hot) ui.menuCursors(MENU_X, y, 88);
        if (howTo.clicked) game.scenes.open(new HelpOverlay(game));
        return;
      }
      const r = ui.menuButton(row.id, row.sprite, MENU_X, y);
      if (r.hot) ui.menuCursors(MENU_X, y, 88);
      if (r.clicked) row.run();
    });
  }

  private quit(): void {
    // A normal browser tab refuses to close itself and logs a warning, so only
    // the desktop shell and script-opened windows are asked to.
    if (window.opener || '__TAURI_INTERNALS__' in window) window.close();
    this.closed = true;
    this.game.audio.setMood('menu');
  }

  private drawClosed(ui: Ui): void {
    ui.g.fillStyle = C.ink;
    ui.g.fillRect(0, 0, VIEW_W, VIEW_H);
    ui.sprite('logo_crooked_pips_compact', 94, 44);
    ui.text('The table is closed.', 160, 104, { align: 'center' });
    ui.text('You can close this window now.', 160, 116, { align: 'center', color: C.slate300 });
    if (ui.button('reopen', 'SIT BACK DOWN', 112, 136, 96, 'slate').clicked) this.closed = false;
  }
}

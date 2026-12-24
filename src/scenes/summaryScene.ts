import { Actor } from '../assets/spriteAnim';
import type { Mood } from '../audio/soundEngine';
import { DECKS, HANDS, STAKES, roundDef } from '../engine/catalog';
import { applyAction } from '../engine/runMachine';
import { summarizeRun } from '../engine/summary';
import { formatCompact } from '../render/numberFormat';
import { C, type PaletteColor } from '../render/palette';
import type { Ui } from '../render/ui';
import { VfxManager } from '../render/vfxManager';
import type { RunState, RunSummaryStats } from '../types';
import { copyText } from './clipboard';
import { longDate } from './dailyText';
import type { Game } from './game';
import { openRun, quickRestart } from './flow';
import { HoldRestart } from './holdRestart';
import { Host } from './host';
import { MainMenuScene } from './mainMenuScene';
import { ACT_TILES, drawBackground, drawFrameBands, drawRelic, relicTip } from './pieces';
import type { Scene } from './sceneManager';

const ROW_MS = 110;
const COPIED_MS = 1000;
const PANEL = { x: 8, y: 46, w: 304, h: 102 };
/** Left edge of the labels, left edge of the hand names, right edge of the values. */
const COLUMNS = { label: 16, name: 116, value: 304 };
const ROW_Y = 53;
const ROW_PITCH = 11;
const RELICS = { x: 16, y: 116, w: 200 };
const BUTTON_Y = 153;

interface Row {
  label: string;
  name?: string;
  value: string;
  color: PaletteColor;
}

export class SummaryScene implements Scene {
  readonly mood: Mood;
  private readonly won: boolean;
  private readonly player: Actor;
  private readonly house: Host;
  private readonly vfx: VfxManager;
  private readonly restart: HoldRestart;
  private t = 0;
  /** The buttons are on screen. Until then a gamepad may have settled on a relic. */
  private buttonsShown = false;
  private confetti = 0;
  private readonly stats: RunSummaryStats;
  private readonly rows: Row[];
  private copy: { label: string; until: number } | null = null;
  /** The copy a tap has already made. The click that follows in the next frame reports it. */
  private copying: Promise<boolean> | null = null;

  constructor(
    private readonly game: Game,
    private readonly run: RunState,
  ) {
    this.won = run.phase === 'victory';
    this.stats = summarizeRun(run);
    this.rows = this.statRows();
    this.mood = this.won ? 'shop' : 'menu';
    this.vfx = new VfxManager(game.assets, game.font);
    this.vfx.shakeEnabled = false;
    this.restart = new HoldRestart(game);
    this.player = new Actor(game.assets, 'the_hustler');
    this.player.play(this.won ? 'win' : 'lose', null);
    this.house = new Host(game.assets, run.round);
    if (this.won) this.house.react('beaten', null);
    else this.house.gloatOverBust();
  }

  update(dt: number): void {
    this.t += dt;
    this.player.update(dt);
    this.house.update(dt);
    this.vfx.update(dt);
    this.restart.update(dt, this.run);
    if (!this.won) return;
    this.confetti -= dt;
    if (this.confetti <= 0) {
      this.confetti = 420;
      const x = 20 + Math.random() * 280;
      const y = 20 + Math.random() * 60;
      this.vfx.play(Math.random() < 0.6 ? 'vfx_sparkle_burst' : 'vfx_coin_fountain', x, y);
      this.vfx.burst(x, y, 8, [C.goldHi, C.mintHi, C.redHi, C.violetHi, C.ice], 70);
    }
  }

  back(): void {
    if (this.revealed) this.game.scenes.go(() => new MainMenuScene(this.game));
    else this.reveal();
  }

  /** The rows, then the relics, then the seed. The buttons follow once all of it is there. */
  private get steps(): number {
    return Math.floor(this.t / ROW_MS);
  }
  private get revealed(): boolean {
    return this.steps > this.rows.length + 2;
  }
  private reveal(): void {
    this.t = (this.rows.length + 3) * ROW_MS;
  }

  draw(ui: Ui): void {
    const { run } = this;
    if (!this.revealed && (ui.input.pressed || ui.input.keys.length > 0)) this.reveal();
    drawBackground(ui, ACT_TILES[roundDef(run.round).act]);
    drawFrameBands(ui);
    // Everything that moves stays behind the numbers.
    this.vfx.drawUnder(ui.g);
    this.player.draw(ui.g, 14, 9);
    this.house.draw(ui.g, 258, 9);
    this.vfx.drawOver(ui.g);
    this.drawHead(ui);

    ui.panel(this.won ? 'panel_highlight_9s' : 'panel_dark_9s', PANEL.x, PANEL.y, PANEL.w, PANEL.h);
    this.rows.slice(0, this.steps).forEach((row, i) => {
      const y = ROW_Y + i * ROW_PITCH;
      ui.text(row.label, COLUMNS.label, y, { color: C.slate100 });
      if (row.name) ui.text(row.name, COLUMNS.name, y, { color: C.mintHi });
      ui.text(row.value, COLUMNS.value, y, { color: row.color, align: 'right' });
    });
    ui.rule(COLUMNS.label, 109, COLUMNS.value - COLUMNS.label, C.slate500);
    if (this.steps > this.rows.length) this.drawRelics(ui);
    if (this.steps > this.rows.length + 1) {
      ui.text(`SEED ${run.seed}`, 265, 114, { align: 'center', color: C.gold });
    }
    if (this.revealed) this.drawButtons(ui);
    this.restart.draw(ui);
  }

  private drawHead(ui: Ui): void {
    const { run } = this;
    const lines: [string, PaletteColor][] = [
      this.won ? ['YOU BROKE THE HOUSE', C.goldHi] : ['THE HOUSE WINS', C.redHi],
      [`${DECKS[run.deck].name} · ${STAKES[run.stake].name.split(' ')[0]}`, C.bone100],
      [
        this.won ? `Round ${run.round}` : `Round ${run.round} · ${formatCompact(run.score)} of ${formatCompact(run.goal)}`,
        C.slate100,
      ],
    ];
    if (run.daily !== null) lines.push([`DAILY · ${longDate(run.daily)}`, C.goldHi]);
    const pitch = lines.length > 3 ? 9 : 11;
    lines.forEach(([text, color], i) => {
      ui.text(text, 160, (lines.length > 3 ? 8 : 10) + i * pitch, { align: 'center', color, outline: true });
    });
  }

  private drawRelics(ui: Ui): void {
    const { relics } = this.stats;
    if (relics.length === 0) {
      ui.text('No relics', RELICS.x, RELICS.y + 9, { color: C.slate300 });
      return;
    }
    // Smuggled relics bring their own slots, so there may be more than fit side by side.
    const pitch = Math.min(28, Math.floor((RELICS.w - 24) / Math.max(1, relics.length - 1)));
    relics.forEach((relic, i) => {
      const rect = { x: RELICS.x + i * pitch, y: RELICS.y, w: 24, h: 24 };
      const r = ui.region(`final-relic${i}`, rect);
      ui.sprite(r.hot ? 'panel_slot_active' : 'panel_slot_empty', rect.x, rect.y);
      drawRelic(this.game, relic.id, relic.edition, rect.x, rect.y);
      ui.tip(r, relicTip(relic, rect));
    });
  }

  private drawButtons(ui: Ui): void {
    const { run, game } = this;
    if (!this.buttonsShown) {
      this.buttonsShown = true;
      ui.focusId = this.won ? 'endless' : 'again';
    }
    const label = this.copy && ui.time < this.copy.until ? this.copy.label : 'COPY SEED';
    // No tooltip: it would cover the seed, which must stay readable when copying fails.
    const rect = { x: 226, y: 124, w: 78, h: 18 };
    const copy = ui.button('seed', label, rect.x, rect.y, rect.w, 'slate');
    ui.input.tapNow = { rect, run: () => (this.copying = copyText(run.seed)) };
    if (copy.clicked) {
      const copying = this.copying ?? copyText(run.seed);
      this.copying = null;
      void copying.then((done) => {
        this.copy = { label: done ? 'COPIED!' : 'COPY FAILED', until: ui.time + COPIED_MS };
      });
    }

    const retry = run.daily === null ? 'QUICK RESTART' : 'RETRY DAILY';
    if (this.won) {
      const endless = ui.button('endless', 'ENTER ENDLESS (ROUND 9)', 8, BUTTON_Y, 148, 'gold');
      if (endless.clicked) {
        const { state, events } = applyAction(run, { type: 'ENTER_ENDLESS' });
        if (events[0]?.type !== 'denied') {
          game.commit(state, events);
          game.scenes.go(() => openRun(game, state));
        }
      }
    }
    const [againX, againW, menuX, menuW] = this.won ? [159, 88, 250, 62] : [8, 150, 162, 150];
    const again = ui.button('again', retry, againX, BUTTON_Y, againW, 'mint');
    const menu = ui.button('menu', 'MAIN MENU', menuX, BUTTON_Y, menuW, 'slate');
    if (again.clicked) quickRestart(game, run);
    if (menu.clicked) this.back();
  }

  private statRows(): Row[] {
    const { bestHand, mostPlayed, forges, auditsSurvived } = this.stats;
    return [
      {
        label: 'Best hand',
        name: bestHand ? HANDS[bestHand.rank].name : undefined,
        value: bestHand ? formatCompact(bestHand.score) : '-',
        color: C.goldHi,
      },
      {
        label: 'Most played',
        name: mostPlayed ? HANDS[mostPlayed.rank].name : undefined,
        value: mostPlayed ? `×${formatCompact(mostPlayed.count)}` : '-',
        color: C.bone100,
      },
      { label: 'Total score', value: formatCompact(this.run.stats.totalScore), color: C.bone100 },
      { label: 'Forges', value: formatCompact(forges), color: C.bone100 },
      { label: 'Audits survived', value: formatCompact(auditsSurvived), color: C.bone100 },
    ];
  }
}

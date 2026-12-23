import { Actor } from '../assets/spriteAnim';
import type { Mood } from '../audio/soundEngine';
import { DECKS, HANDS, STAKES, roundDef } from '../engine/catalog';
import { applyAction } from '../engine/runMachine';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import { VfxManager } from '../render/vfxManager';
import type { RunState } from '../types';
import type { Game } from './game';
import { openRun, quickRestart } from './flow';
import { HoldRestart } from './holdRestart';
import { MainMenuScene } from './mainMenuScene';
import { ACT_TILES, drawBackground, drawFrameBands } from './pieces';
import type { Scene } from './sceneManager';

const ROW_MS = 110;

export class SummaryScene implements Scene {
  readonly mood: Mood;
  private readonly won: boolean;
  private readonly player: Actor;
  private readonly house: Actor;
  private readonly vfx: VfxManager;
  private readonly restart: HoldRestart;
  private t = 0;
  private confetti = 0;
  private copied = 0;

  constructor(
    private readonly game: Game,
    private readonly run: RunState,
  ) {
    this.won = run.phase === 'victory';
    this.mood = this.won ? 'shop' : 'menu';
    this.vfx = new VfxManager(game.assets, game.font);
    this.vfx.shakeEnabled = false;
    this.restart = new HoldRestart(game);
    this.player = new Actor(game.assets, 'the_hustler');
    this.player.play(this.won ? 'win' : 'lose', null);
    const boss = roundDef(run.round).boss === 'the_house';
    this.house = new Actor(game.assets, boss ? 'the_croupier_skull' : 'the_dealer');
    if (this.won) this.house.play('defeated', null);
    else this.house.play(boss ? 'curse' : 'win', boss ? 'idle' : null);
    game.ui.focusId = this.won ? 'endless' : 'again';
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
    this.game.scenes.go(() => new MainMenuScene(this.game));
  }

  draw(ui: Ui): void {
    const { run, game } = this;
    drawBackground(ui, ACT_TILES[roundDef(run.round).act]);
    drawFrameBands(ui);
    this.vfx.drawUnder(ui.g);

    const panelY = this.won ? 6 : 12;
    const panelH = this.won ? 128 : 134;
    ui.panel(this.won ? 'panel_highlight_9s' : 'panel_dark_9s', 70, panelY, 180, panelH);
    ui.text(this.won ? 'YOU BROKE THE HOUSE' : 'THE HOUSE WINS', 160, panelY + 6, {
      align: 'center',
      color: this.won ? C.goldHi : C.redHi,
    });
    const subtitle = this.won
      ? `${DECKS[run.deck].name} · ${STAKES[run.stake].name.split(' ')[0]}`
      : `Round ${run.round} · ${formatCompact(run.score)} of ${formatCompact(run.goal)}`;
    ui.text(subtitle, 160, panelY + 16, { align: 'center', color: C.slate100 });
    ui.rule(80, panelY + 25, 160, C.slate500);

    const rows = this.statRows();
    const rowY0 = panelY + 29;
    const rowPitch = 10;
    rows.slice(0, Math.floor(this.t / ROW_MS)).forEach(([label, value, color], i) => {
      ui.text(label, 82, rowY0 + i * rowPitch, { color: C.slate100 });
      ui.text(value, 238, rowY0 + i * rowPitch, { color, align: 'right' });
    });

    const seedRuleY = panelY + panelH - 19;
    const rect = { x: 82, y: seedRuleY + 1, w: 156, h: 13 };
    const seed = ui.region('seed', rect);
    ui.rule(80, seedRuleY, 160, C.slate700);
    ui.text(ui.time < this.copied ? 'COPIED!' : `SEED ${run.seed}`, 160, seedRuleY + 5, {
      align: 'center',
      color: seed.hot ? C.goldHi : C.gold,
    });
    ui.tip(seed, { anchor: rect, title: 'Copy seed', body: 'Paste it into New Run to replay it.' });
    if (seed.clicked) {
      navigator.clipboard?.writeText(run.seed).then(
        () => (this.copied = ui.time + 1200),
        () => {},
      );
    }

    this.player.draw(ui.g, 14, 106);
    this.house.draw(ui.g, 260, 106);
    if (!this.won) this.vfx.drawBadge(ui.g, 'BUST!', 'bad', 38, 92);
    this.vfx.drawOver(ui.g);

    if (this.won) {
      const endless = ui.button('endless', 'ENTER ENDLESS (ROUND 9)', 70, 136, 180, 'gold');
      if (endless.clicked) {
        const { state, events } = applyAction(run, { type: 'ENTER_ENDLESS' });
        if (events[0]?.type !== 'denied') {
          game.commit(state, events);
          game.scenes.go(() => openRun(game, state));
        }
      }
      const again = ui.button('again', 'QUICK RESTART', 70, 157, 88, 'mint');
      const menu = ui.button('menu', 'MAIN MENU', 162, 157, 88, 'slate');
      if (again.clicked) quickRestart(game, run);
      if (menu.clicked) this.back();
    } else {
      const again = ui.button('again', 'QUICK RESTART', 70, 154, 88, 'mint');
      const menu = ui.button('menu', 'MAIN MENU', 162, 154, 88, 'slate');
      if (again.clicked) quickRestart(game, run);
      if (menu.clicked) this.back();
    }
    this.restart.draw(ui);
  }

  private statRows(): [string, string, string][] {
    const s = this.run.stats;
    const extras: [string, string, string][] = [];
    if (s.auditsSurvived > 0) extras.push(['Audits survived', formatCompact(s.auditsSurvived), C.redHi]);
    if (s.roundsSkipped > 0) extras.push(['Rounds skipped', formatCompact(s.roundsSkipped), C.mintHi]);

    const rows: [string, string, string][] = [
      ['Best hand', formatCompact(s.bestScore), C.goldHi],
      ['', s.bestRank ? HANDS[s.bestRank].name : '-', C.mintHi],
      ['Total score', formatCompact(s.totalScore), C.bone100],
      ['Hands kept', formatCompact(s.handsPlayed), C.bone100],
    ];
    if (extras.length === 0) rows.push(['Rerolls', formatCompact(s.rerolls), C.bone100]);
    rows.push(['Gold earned', `$${formatCompact(s.goldEarned)}`, C.goldHi]);
    rows.push(['Cheats used', formatCompact(s.cheatsUsed), C.violetHi]);
    if (extras.length < 2) rows.push(['Dice shattered', formatCompact(s.diceShattered), C.ice]);
    return [...rows, ...extras].slice(0, 8);
  }
}

import { Actor } from '../assets/spriteAnim';
import type { Mood } from '../audio/soundEngine';
import { DECKS, HANDS, STAKES, roundDef } from '../engine/catalog';
import { makeSeed } from '../engine/rng';
import { createRun } from '../engine/runMachine';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import { VfxManager } from '../render/vfxManager';
import type { RunState } from '../types';
import { type Game, formatNumber, formatShort } from './game';
import { openRun } from './flow';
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
    this.player = new Actor(game.assets, 'the_hustler');
    this.player.play(this.won ? 'win' : 'lose', null);
    const boss = roundDef(run.round).boss === 'the_house';
    this.house = new Actor(game.assets, boss ? 'the_croupier_skull' : 'the_dealer');
    if (this.won) this.house.play('defeated', null);
    else this.house.play(boss ? 'curse' : 'win', boss ? 'idle' : null);
    game.ui.focusId = 'again';
  }

  update(dt: number): void {
    this.t += dt;
    this.player.update(dt);
    this.house.update(dt);
    this.vfx.update(dt);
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
    ui.panel(this.won ? 'panel_highlight_9s' : 'panel_dark_9s', 70, 10, 180, 142);
    ui.text(this.won ? 'YOU BROKE THE HOUSE' : 'THE HOUSE WINS', 160, 18, {
      align: 'center',
      color: this.won ? C.goldHi : C.redHi,
    });
    const subtitle = this.won
      ? `${DECKS[run.deck].name} · ${STAKES[run.stake].name.split(' ')[0]}`
      : `Round ${run.round} · ${formatShort(run.score)} of ${formatShort(run.goal)}`;
    ui.text(subtitle, 160, 29, { align: 'center', color: C.slate100 });
    ui.rule(80, 39, 160, C.slate500);

    const s = run.stats;
    const rows: [string, string, string][] = [
      ['Best hand', formatNumber(s.bestScore), C.goldHi],
      ['', s.bestRank ? HANDS[s.bestRank].name : '-', C.mintHi],
      ['Total score', formatNumber(s.totalScore), C.bone100],
      ['Hands kept', formatNumber(s.handsPlayed), C.bone100],
      ['Rerolls', formatNumber(s.rerolls), C.bone100],
      ['Gold earned', `$${formatNumber(s.goldEarned)}`, C.goldHi],
      ['Cheats used', formatNumber(s.cheatsUsed), C.violetHi],
      ['Dice shattered', formatNumber(s.diceShattered), C.ice],
    ];
    rows.slice(0, Math.floor(this.t / ROW_MS)).forEach(([label, value, color], i) => {
      ui.text(label, 82, 44 + i * 11, { color: C.slate100 });
      ui.text(value, 238, 44 + i * 11, { color, align: 'right' });
    });

    const rect = { x: 82, y: 134, w: 156, h: 13 };
    const seed = ui.region('seed', rect);
    ui.rule(80, 133, 160, C.slate700);
    ui.text(ui.time < this.copied ? 'COPIED!' : `SEED ${run.seed}`, 160, 138, {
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

    const again = ui.button('again', 'PLAY AGAIN', 70, 156, 88, 'mint');
    const menu = ui.button('menu', 'MAIN MENU', 162, 156, 88, 'slate');
    if (again.clicked) {
      const next = createRun({ seed: makeSeed(Math.random), deck: run.deck, stake: run.stake });
      game.commit(next);
      game.scenes.go(() => openRun(game, next));
    }
    if (menu.clicked) this.back();
  }
}

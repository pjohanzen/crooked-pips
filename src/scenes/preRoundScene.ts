import type { Mood } from '../audio/soundEngine';
import { bossFor, nextBoss } from '../engine/bosses';
import {
  BOSSES,
  CHEATS,
  HANDS,
  STAKES,
  TAGS,
  TOTAL_ROUNDS,
  handsPerRound,
  roundDef,
} from '../engine/catalog';
import { heatMult, heatTier } from '../engine/heat';
import { maxRelics } from '../engine/relics';
import { applyAction, rerollsPerHand } from '../engine/runMachine';
import { formatCompact } from '../render/numberFormat';
import { C, type PaletteColor } from '../render/palette';
import type { ToastItem } from '../render/toastOverlay';
import type { Ui } from '../render/ui';
import type { BossRuleId, GameEvent, HeatTier, RunAction, RunState } from '../types';
import { type RunHost, openRun } from './flow';
import { BagOverlay, ForgeOverlay } from './forgeModal';
import type { Game } from './game';
import { HandLevelsOverlay } from './handLevelsModal';
import { HoldRestart } from './holdRestart';
import { PauseOverlay } from './pauseOverlay';
import { ACT_TILES, TAG_ART, drawBackground } from './pieces';
import type { Scene } from './sceneManager';

type TagClaimedEvent = Extract<GameEvent, { type: 'tag_claimed' }>;

const HEAT_COLORS: Record<HeatTier, PaletteColor> = {
  cool: C.slate100,
  hot: C.goldHi,
  blazing: C.redHi,
};

/** Builds the toast notification shown after skipping a round for a tag. */
export function tagToast(event: TagClaimedEvent): ToastItem {
  const parts: string[] = [];
  if (event.gold > 0) parts.push(`+$${event.gold}`);
  if (event.tag === 'tag_cooloff') parts.push('Heat 0%');
  if (event.cheats.length > 0) {
    parts.push(event.cheats.map((c) => CHEATS[c].name).join(', '));
  }
  if (event.ranks.length > 0) {
    parts.push(event.ranks.map((r) => `${HANDS[r].name} +2`).join(', '));
  }
  if (event.tag === 'tag_forge') parts.push('2 free Forge actions');
  if (event.tag === 'tag_paradox') parts.push('Free Paradox relic next shop');
  if (event.tag === 'tag_clearance') parts.push('$1 items in next shop');
  return {
    title: TAGS[event.tag].name.toUpperCase(),
    text: parts.join(' · '),
    tone: 'good',
    icon: TAG_ART[event.tag],
  };
}

/** Play or skip the round ahead. */
export class PreRoundScene implements Scene {
  readonly mood: Mood = 'table';
  private readonly restart: HoldRestart;
  private forgeOpened = false;

  private readonly host: RunHost = {
    run: () => this.run,
    act: (action) => this.act(action),
  };

  constructor(
    private readonly game: Game,
    private run: RunState,
    private readonly fresh = false,
  ) {
    this.restart = new HoldRestart(game);
    game.ui.focusId = 'play';
  }

  update(dt: number): void {
    this.ensureForgeOpen();
    this.restart.update(dt, this.run);
  }

  back(): void {
    this.game.scenes.open(new PauseOverlay(this.game, this.run));
  }

  draw(ui: Ui): void {
    this.ensureForgeOpen();
    const def = roundDef(this.run.round);
    drawBackground(ui, ACT_TILES[def.act]);

    this.drawHeader(ui, def.act);
    this.drawRoundCard(ui, bossFor(this.run));
    this.drawSkipCard(ui);
    this.drawActions(ui);
    this.drawBottomStrip(ui);

    if (ui.input.takeKey('b')) {
      this.game.scenes.open(new BagOverlay(this.game, this.run));
    } else if (ui.input.takeKey('h')) {
      this.game.scenes.open(new HandLevelsOverlay(this.game, this.run));
    }

    this.restart.draw(ui);
  }

  private ensureForgeOpen(): void {
    if (this.run.forge && !this.forgeOpened) {
      this.forgeOpened = true;
      this.game.scenes.open(new ForgeOverlay(this.game, this.host));
    }
  }

  private act(action: RunAction): boolean {
    const { state, events } = applyAction(this.run, action);
    if (events[0]?.type === 'denied') {
      this.game.audio.play('denied');
      return false;
    }
    this.run = state;
    this.game.commit(state, events);
    return true;
  }

  private drawHeader(ui: Ui, act: 1 | 2 | 3 | 4): void {
    ui.text(`ROUND ${this.run.round}`, 160, 6, {
      color: C.goldHi,
      align: 'center',
      outline: true,
    });
    const sub = this.run.round > TOTAL_ROUNDS ? 'ENDLESS' : `ACT ${act}`;
    ui.text(sub, 160, 16, { color: C.slate100, align: 'center', outline: true });

    const gear = ui.region('pause', { x: 304, y: 4, w: 13, h: 13 }, { nav: false });
    ui.sprite('icon_gear', 304, gear.hot ? 3 : 4);
    if (gear.clicked) this.game.scenes.open(new PauseOverlay(this.game, this.run));
  }

  private drawRoundCard(ui: Ui, bossId: BossRuleId | null): void {
    const x = 10;
    const y = 27;
    const w = 146;
    const h = 106;
    const cx = x + w / 2;
    const cursed = STAKES[this.run.stake].curseRounds.includes(this.run.round);

    ui.panel('panel_highlight_9s', x, y, w, h);

    if (!bossId && !cursed) {
      ui.text('GOAL', cx, y + 9, { color: C.slate100, align: 'center' });
      ui.text(formatCompact(this.run.goal), cx, y + 21, {
        color: C.goldHi,
        align: 'center',
        outline: true,
      });
      ui.rule(x + 14, y + 36, w - 28, C.slate500);
      this.drawRoundCounts(ui, x + 8, y + 46);
      ui.rule(x + 14, y + 63, w - 28, C.slate500);
      this.drawNextBoss(ui, x + 14, y + 67, w - 28);
      return;
    }

    ui.text('GOAL', cx, y + 5, { color: C.slate100, align: 'center' });
    ui.text(formatCompact(this.run.goal), cx, y + 14, {
      color: C.goldHi,
      align: 'center',
      outline: true,
    });
    this.drawRoundCounts(ui, x + 8, y + 25);

    let cursorY = y + 37;
    if (bossId) {
      const boss = BOSSES[bossId];
      const bandH = cursed ? 52 : 59;
      ui.g.fillStyle = C.blood;
      ui.g.fillRect(x + 5, cursorY, w - 10, bandH);

      const nameW = this.game.font.measure(boss.name);
      const titleW = 14 + nameW;
      const titleX = Math.round(cx - titleW / 2);
      ui.sprite('icon_skull', titleX, cursorY + 1);
      ui.text(boss.name, titleX + 14, cursorY + 4, { color: C.redHi });

      const lines = this.game.font.wrap(boss.text, w - 16);
      lines.forEach((line, i) => {
        ui.text(line, cx, cursorY + 16 + i * 10, { color: C.bone100, align: 'center' });
      });
      cursorY += bandH + 2;
    }

    if (cursed) {
      ui.text('CURSED STAKE: 2 DICE', cx, bossId ? cursorY + 1 : y + 60, {
        color: C.violetHi,
        align: 'center',
      });
    }
  }

  /** The boss still to come, so there is time to build against its rule. */
  private drawNextBoss(ui: Ui, x: number, y: number, w: number): void {
    const { round, rule } = nextBoss(this.run);
    const boss = BOSSES[rule];
    const rect = { x, y, w, h: 32 };
    const r = ui.region('stage-next-boss', rect);
    if (r.hot && ui.focusVisible) ui.focusMark(rect.x, rect.y, rect.w, rect.h);
    ui.text(`NEXT BOSS: ROUND ${round}`, x + w / 2, y + 5, { color: C.slate100, align: 'center' });
    const nameX = Math.round(x + (w - 14 - this.game.font.measure(boss.name)) / 2);
    ui.sprite('icon_skull', nameX, y + 16);
    ui.text(boss.name, nameX + 14, y + 19, { color: C.redHi });
    ui.tip(r, { anchor: rect, title: `Boss: ${boss.name}`, body: boss.text, titleColor: C.redHi });
  }

  private drawRoundCounts(ui: Ui, x: number, y: number): void {
    const rerolls = rerollsPerHand(this.run);
    ui.sprite('icon_heart_full', x, y - 2);
    ui.text(`${handsPerRound(this.run.deck)} HANDS`, x + 13, y + 1, { color: C.bone100 });
    ui.sprite('icon_die_mini', x + 64, y - 2);
    ui.text(`${rerolls} REROLLS`, x + 77, y + 1, { color: C.bone100 });
  }

  private drawSkipCard(ui: Ui): void {
    const x = 164;
    const y = 27;
    const w = 146;
    const h = 106;
    const cx = x + w / 2;
    const tag = this.run.stage?.tag ?? null;

    if (!tag) {
      ui.panel('panel_dark_9s', x, y, w, h);
      ui.sprite('panel_slot_locked', cx - 12, y + 28);
      const lines = this.game.font.wrap('Bosses cannot be skipped', w - 20);
      lines.forEach((line, i) => {
        ui.text(line, cx, y + 60 + i * 10, { color: C.slate300, align: 'center' });
      });
      return;
    }

    const def = TAGS[tag];
    ui.panel('panel_highlight_9s', x, y, w, h);
    ui.text('SKIP TAG', cx, y + 6, { color: C.slate300, align: 'center' });
    ui.sprite('panel_slot_active', cx - 12, y + 17);
    ui.sprite(TAG_ART[tag], cx - 12, y + 17);
    ui.text(def.name, cx, y + 45, { color: C.mintHi, align: 'center' });

    const lines = this.game.font.wrap(def.text, w - 16);
    lines.forEach((line, i) => {
      ui.text(line, cx, y + 58 + i * 9, { color: C.bone500, align: 'center' });
    });

    ui.text('No gold, no shop', cx, y + h - 13, { color: C.slate300, align: 'center' });
  }

  private drawActions(ui: Ui): void {
    const canSkip = this.run.stage?.tag !== null;

    if (ui.button('play', 'PLAY ROUND', 33, 137, 100, 'mint').clicked) {
      this.playRound();
      return;
    }

    if (canSkip) {
      const skippedByBtn = ui.button('skip', 'SKIP ROUND', 187, 137, 100, 'vermilion').clicked;
      if (skippedByBtn || ui.input.takeKey('s')) {
        this.skipRound();
      }
    }
  }

  private drawBottomStrip(ui: Ui): void {
    const y = 159;
    ui.panel('panel_dark_9s', 10, 158, 210, 18);

    const goldText = `$${this.run.gold > 9999 ? formatCompact(this.run.gold) : this.run.gold}`;
    ui.text(goldText, 17, y + 5, { color: C.goldHi });

    const heatVal = Math.round(this.run.heat.value);
    const tier = heatTier(this.run.heat.value);
    const heatRect = { x: 56, y: 158, w: 66, h: 18 };
    const heatRegion = ui.region('stage-heat', heatRect, { disabled: true, nav: false });
    ui.text(`HEAT ${heatVal}%`, 60, y + 5, { color: HEAT_COLORS[tier] });
    ui.tip(heatRegion, {
      anchor: heatRect,
      title: `Heat: ${tier.toUpperCase()}`,
      body: `Current score multiplier: ^r×${heatMult(this.run.heat.value)}^0.`,
    });

    const relicText = `${this.run.relics.length}/${maxRelics(this.run.relics)}`;
    const relicRect = { x: 124, y: 158, w: 34, h: 18 };
    const relicRegion = ui.region('stage-relics', relicRect, { disabled: true, nav: false });
    ui.sprite('icon_star', 124, y + 2);
    ui.text(relicText, 138, y + 5, { color: C.slate100 });
    ui.tip(relicRegion, {
      anchor: relicRect,
      title: 'Relics',
      body: `${this.run.relics.length} of ${maxRelics(this.run.relics)} relic slots filled.`,
    });

    this.run.tags.slice(0, 3).forEach((tag, i) => {
      const tx = 164 + i * 17;
      const rect = { x: tx, y: 160, w: 14, h: 14 };
      const r = ui.region(`stage-tag-${i}`, rect, { disabled: true, nav: false });
      const img = ui.assets.sprite(TAG_ART[tag]);
      ui.g.drawImage(img, tx, 160, 14, 14);
      ui.tip(r, {
        anchor: rect,
        title: TAGS[tag].name,
        body: TAGS[tag].text,
        titleColor: C.mintHi,
      });
    });

    if (ui.button('stage-bag', 'BAG', 224, 158, 40, 'slate').clicked) {
      this.game.scenes.open(new BagOverlay(this.game, this.run));
    }
    if (ui.button('stage-hands', 'HANDS', 268, 158, 44, 'slate').clicked) {
      this.game.scenes.open(new HandLevelsOverlay(this.game, this.run));
    }
  }

  private playRound(): void {
    const { state, events } = applyAction(this.run, { type: 'PLAY_ROUND' });
    if (events[0]?.type === 'denied') {
      this.game.audio.play('denied');
      return;
    }
    this.run = state;
    this.game.commit(state, events);
    this.game.audio.play('rattle');
    this.game.scenes.go(() => openRun(this.game, state, this.fresh));
  }

  private skipRound(): void {
    const { state, events } = applyAction(this.run, { type: 'SKIP_ROUND' });
    if (events[0]?.type === 'denied') {
      this.game.audio.play('denied');
      return;
    }
    this.run = state;
    this.game.commit(state, events);
    this.game.audio.play('skip');

    const claimed = events.find((e): e is TagClaimedEvent => e.type === 'tag_claimed');
    if (claimed) this.game.toasts.push(tagToast(claimed));

    if (state.forge) {
      this.forgeOpened = true;
      this.game.scenes.open(new ForgeOverlay(this.game, this.host));
    } else {
      this.forgeOpened = false;
    }
  }
}

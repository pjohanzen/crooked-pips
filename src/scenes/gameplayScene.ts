import { drawBar } from '../assets/nineSlice';
import { Actor, animDuration, drawAnim } from '../assets/spriteAnim';
import type { Mood, SfxName } from '../audio/soundEngine';
import { bossFor } from '../engine/bosses';
import {
  AUDITS,
  BOSSES,
  CHEATS,
  STAKES,
  TOTAL_ROUNDS,
  roundDef,
} from '../engine/catalog';
import { cheatBlocker } from '../engine/cheats';
import { faceMaterial, shiftFace, slotMaterial } from '../engine/dice';
import { bribeBlocker, bribeCost, heatTier } from '../engine/heat';
import { activeRelic, hasRelic, relicCurrent } from '../engine/relics';
import {
  type HandPreview,
  applyAction,
  previewHand,
  relicsAsleep,
  rollBlocker,
  rollCost,
} from '../engine/runMachine';
import { formatMult } from '../engine/scoring';
import { cascadeDelay, reachedScore } from '../render/cascade';
import { Odometer, formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import { type BadgeTone, VfxManager } from '../render/vfxManager';
import type {
  AuditKind,
  BossRuleId,
  CheatId,
  Die,
  GameEvent,
  HandRank,
  HeatTier,
  Payout,
  RelicId,
  RunAction,
  RunState,
  ScoreResult,
  ScoreStep,
} from '../types';
import {
  REPEAT_LINE,
  addsNoPips,
  bossDieLine,
  drawNoPips,
  drawSilenced,
  repeatLabel,
  silencedId,
} from './bossMarks';
import { ClearCard } from './clearCard';
import { openRun } from './flow';
import { BagOverlay } from './forgeModal';
import type { Game } from './game';
import { HandLevelsOverlay, LABEL_GAP, handLabel } from './handLevelsModal';
import {
  drawBlazingTrayBorder,
  drawHeatFlames,
  drawHeatGauge,
  drawMultBox,
  hasHeatFlames,
} from './heatGauge';
import { drawHint, hintFor } from './hints';
import { HoldRestart } from './holdRestart';
import { Host } from './host';
import { drawHeatBorder, driftFor, tableHeat } from './livingTable';
import { PauseOverlay } from './pauseOverlay';
import {
  ACT_TILES,
  RelicTray,
  awakeRelics,
  dieTip,
  drawBackground,
  drawCheatDock,
  drawDieFinish,
  drawMiniDie,
} from './pieces';
import type { Scene } from './sceneManager';
import { type Script, Sequencer } from './sequencer';
import { type PadStop, padStep } from './tablePad';

const TRAY = { x: 89, y: 56, w: 222, h: 51 };
const DIE_Y = 70;
/** Labels over the dice start here and stack downward, so the running score above stays readable. */
const BADGE_Y = DIE_Y;
const HOST = { x: 258, y: 5 };
const HUSTLER = { x: 267, y: 124 };
const CHEAT_KEYS = ['z', 'x', 'c', 'v'];
const ROLL_STAGGER = 45;
/** Real time, so the rule can be read at any game speed. */
const BOSS_BANNER_MS = 2200;
/** The second click of a double-click on PLAY must not take the banner away while the screen still opens. */
const BOSS_BANNER_MIN_MS = 400;
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

const TIER_RANK: Record<HeatTier, number> = { cool: 0, hot: 1, blazing: 2 };

interface DieView {
  /** What is on screen. Lags the engine until the animation that changes it has landed. */
  die: Die;
  x: number;
  mode: 'rest' | 'roll' | 'pop' | 'shatter' | 'gone';
  t: number;
  /** Face to reveal when a roll lands. */
  landing: Die | null;
}

interface Cascade {
  rank: HandRank;
  pipsOdo: Odometer;
  multOdo: Odometer;
  scoreBefore: number;
  goal: number;
  goalBroken: boolean;
  /** The score once this hand is counted. */
  scoreAfter: number;
  total: number | null;
  /** Time of the last change to each number, for the little hop. */
  pipsAt: number;
  multAt: number;
  /** The least room the hand's name has had so far. It only gets shorter, so it never flickers. */
  nameRoom: number;
  /** No Repeats will halve the Mult of this hand. */
  repeat: boolean;
}

interface Targeting {
  slot: number;
  cheat: CheatId;
  /** Mercury Vial: the die picked, waiting for a direction. */
  dieId: number | null;
}

export class GameplayScene implements Scene {
  readonly dicePad = true;
  readonly mood: Mood;
  /** Engine truth. `view` is what the player has been shown so far. */
  private run: RunState;
  private view: RunState;
  private preview: HandPreview | null = null;
  private dice: DieView[] = [];
  private cascade: Cascade | null = null;
  private targeting: Targeting | null = null;
  private banner: { title: string; lines: string[]; boss: boolean } | null = null;
  /** When the boss was announced. Null once its banner is gone. */
  private announcedAt: number | null = null;
  /** Something was pressed since then. */
  private bannerSkipped = false;
  private clear: ClearCard | null = null;
  private message: { text: string; until: number; bad: boolean } | null = null;
  private readonly scoreOdo: Odometer;
  private shownGold: number;
  private shownHeat: number;
  private heatTarget: number;
  private heatFlareUntil = 0;
  private rush = false;
  private bustBadge = false;
  private lastDieId: number | null = null;
  private hoveredDieId: number | null = null;
  private dragFrom = -1;
  private dragTo = -1;
  private lastDieDragTarget: number | null = null;
  /** What the gamepad stands on, and whether it was in use in the last frame. */
  private padAt = 'tray0';
  private padShown = false;
  private keptAt = -Infinity;
  private readonly seq = new Sequencer();
  private readonly vfx: VfxManager;
  private readonly host: Host;
  private readonly hustler: Actor;
  private readonly relics: RelicTray;
  private readonly restart: HoldRestart;

  constructor(
    private readonly game: Game,
    run: RunState,
  ) {
    this.run = run;
    this.view = run;
    this.scoreOdo = new Odometer(run.score);
    this.shownGold = run.gold;
    this.shownHeat = run.heat.value;
    this.heatTarget = run.heat.value;
    this.vfx = new VfxManager(game.assets, game.font);
    this.relics = new RelicTray(game, false);
    this.restart = new HoldRestart(game);
    const round = roundDef(run.round);
    this.host = new Host(game.assets, run.round);
    this.hustler = new Actor(game.assets, 'the_hustler');
    this.mood = round.boss ? 'boss' : round.act === 1 ? 'table' : 'deep';
    this.syncDice(true);
    this.preview = previewHand(run);

    if (run.phase === 'round_clear' && run.payout) {
      this.clear = new ClearCard(run.payout, run.stash !== null, true);
      this.game.ui.focusId = run.stash ? 'stash-gold' : 'collect';
    } else if (!run.rolled && run.ranksThisRound.length === 0) {
      this.seq.run(this.introduceRound(this.hexedIds(run)));
    }
  }

  private hexedIds(run: RunState): number[] {
    return run.dice.filter((d) => d.hexedFrom).map((d) => d.id);
  }

  // --- Frame -----------------------------------------------------------------------------------

  update(dt: number): void {
    this.host.update(dt);
    this.hustler.update(dt);
    this.restart.update(dt, this.run);
    this.vfx.shakeEnabled = this.game.settings.shake;
    const speed = this.game.settings.speed * (this.rush ? 5 : 1);
    const live = this.vfx.update(dt * speed);
    this.seq.update(live);
    if (!this.seq.busy) this.rush = false;
    // Neither the count nor the payout card should have an unlock sliding over it.
    this.game.toasts.held = this.seq.busy || this.clear !== null;

    this.updateDice(live);
    this.scoreOdo.update(dt * speed);
    if (this.cascade) {
      this.cascade.pipsOdo.update(dt * speed);
      this.cascade.multOdo.update(dt * speed);
    }
    this.shownGold = approach(this.shownGold, this.view.gold, dt * speed, 90);
    this.shownHeat = approach(this.shownHeat, this.heatTarget, dt * speed, 85);
    if (this.clear) {
      const tick = this.clear.update(dt * speed);
      if (tick.sound) this.sound(tick.sound);
      if (tick.sweep) {
        this.vfx.play('vfx_coin_fountain', TRAY.x + TRAY.w / 2, DIE_Y + 4);
        this.vfx.badge(`SWEEP +$${this.clear.payout.sweep}`, 'gold', TRAY.x + TRAY.w / 2, 34, 1100);
      }
    }
  }

  back(): void {
    if (this.relics.selected !== null) this.relics.selected = null;
    else if (this.targeting) this.targeting = null;
    else this.pause();
  }

  private pause(): void {
    this.game.scenes.open(new PauseOverlay(this.game, this.run, this.preview?.rank ?? null));
  }

  draw(ui: Ui): void {
    const { g } = ui;
    ui.navEnabled = this.relics.selected !== null || this.clear !== null || this.targeting?.dieId != null;
    this.handleKeys(ui);
    ui.tipsEnabled = !this.seq.busy;
    ui.markEnabled = this.banner === null;
    const calm = !this.game.settings.shake;
    const heat = tableHeat(this.shownHeat, this.view.heat.audit !== null);
    ui.driftTarget = driftFor(heat, calm);

    drawBackground(ui, ACT_TILES[roundDef(this.view.round).act]);
    g.save();
    g.translate(this.vfx.offsetX, this.vfx.offsetY);
    this.vfx.drawUnder(g);
    this.drawHost(ui);
    this.hustler.draw(g, HUSTLER.x, HUSTLER.y);
    this.drawSidebar(ui);
    const moved = this.relics.draw(ui, this.view, !this.seq.busy);
    this.drawPreview(ui);
    ui.panel('table_tray_9slice', TRAY.x, TRAY.y, TRAY.w, TRAY.h);
    drawBlazingTrayBorder(ui, this.shownHeat, TRAY);
    this.drawDice(ui);
    this.drawDock(ui);
    this.drawButtons(ui);
    this.drawChips(ui);
    if (this.bustBadge) this.vfx.drawBadge(g, 'BUST!', 'bad', TRAY.x + TRAY.w / 2, 76);
    this.vfx.drawOver(g);
    if (this.banner) this.drawBanner(ui);
    g.restore();
    drawHeatBorder(ui, heat, calm);
    drawHint(
      ui,
      hintFor({
        onboardingDone: this.game.profile.onboardingDone,
        phase: this.view.phase === 'playing' ? 'playing' : 'round_clear',
        rolled: this.run.rolled,
        handsPlayed: this.run.stats.handsPlayed,
        sinceKeep: ui.time - this.keptAt,
      }),
    );

    if (this.clear) {
      const clearAction = this.clear.draw(ui, this.game, this.view);
      if (clearAction?.type === 'claim_stash') this.claimStash(clearAction.choice);
      else if (clearAction?.type === 'collect') this.collect();
    }
    this.drawVialChoice(ui);
    const action = this.relics.drawPopup(ui, this.view.relics) ?? moved;
    if (action?.type === 'move') {
      if (this.act({ type: 'MOVE_RELIC', slot: action.slot, to: action.to })) {
        this.sound('lock');
        if (this.padAt.startsWith('relic')) this.padAt = `relic${action.to}`;
      }
    }
    this.restart.draw(ui);
    ui.tipsEnabled = true;
    if (this.seq.busy && ui.input.pressed) this.hurry();
  }

  // --- Input -----------------------------------------------------------------------------------

  private handleKeys(ui: Ui): void {
    if (this.game.scenes.hasOverlay) return;
    const { input } = ui;
    if (
      this.announcedAt !== null &&
      ui.time - this.announcedAt >= BOSS_BANNER_MIN_MS &&
      (input.pressed || input.keys.length > 0)
    ) {
      this.bannerSkipped = true;
    }
    this.handlePad(ui);
    if (input.takeKey('h')) this.showHands();
    if (this.seq.busy) {
      if (input.hasKey(' ', 'Enter')) this.hurry();
      return;
    }
    if (this.clear) {
      if (this.clear.stage === 'payout' && input.takeKey(' ', 'Enter')) this.collect();
      return;
    }
    if (this.relics.selected !== null) return;
    if (this.targeting?.dieId != null) {
      if (input.takeKey('-', '_')) this.bend(-1);
      else if (input.takeKey('+', '=')) this.bend(1);
      return;
    }
    if (input.takeKey('b')) {
      this.openBag();
      return;
    }
    if (input.takeKey('p')) {
      this.bribe();
      return;
    }
    if (!this.targeting && this.run.phase === 'playing') {
      const dir = input.takeKey('ArrowLeft') ? -1 : input.takeKey('ArrowRight') ? 1 : 0;
      if (dir !== 0) {
        this.nudgeDie(dir);
        return;
      }
    }
    for (let i = 0; i < 7; i++) {
      const view = this.dice[i];
      if (view && input.takeKey(String(i + 1))) {
        this.lastDieId = view.die.id;
        this.clickDie(view.die.id);
      }
    }
    CHEAT_KEYS.forEach((key, slot) => {
      if (input.takeKey(key)) this.clickCheat(slot);
    });
    if (input.takeKey('r')) this.roll();
    if (input.takeKey(' ', 'Enter')) {
      // Before the opening roll there is nothing to keep, so the main key rolls.
      if (this.run.rolled) this.keep();
      else this.roll();
    }
  }

  /** Runs what is playing five times as fast. A press on the boss banner only takes the banner away. */
  private hurry(): void {
    if (this.announcedAt === null) this.rush = true;
  }

  /** A gamepad chooses and presses with the keys that move dice and keep the hand on a keyboard. */
  private handlePad(ui: Ui): void {
    const { input } = ui;
    if (!ui.pad) {
      if (this.padShown) ui.focusVisible = false;
      this.padShown = false;
      return;
    }
    // A card or pop-up is a layer of its own, and the arrows and A already work there.
    if (this.clear || this.relics.selected !== null || this.targeting?.dieId != null) return;
    if (!this.padShown) {
      // Nothing showed what these would act on.
      input.takePad('Enter', '[', ']', ...ARROWS);
      this.padAt = this.lastDieStop();
      this.padShown = true;
    } else if (!this.padStands()) this.padAt = this.lastDieStop();
    const arrow = input.takePad(...ARROWS);
    if (arrow) this.padAt = padStep(this.padRows(), this.padAt, arrow);
    ui.focusId = this.padAt;
    ui.focusVisible = true;
    if (this.seq.busy) {
      if (input.takePad('Enter', ' ', 'r')) this.hurry();
      return;
    }
    const slot = this.padAt.startsWith('tray') ? Number(this.padAt.slice(4)) : -1;
    if (input.takePad('r')) this.roll();
    else if (input.takePad(' ')) this.keep();
    else if (input.takePad('Enter')) {
      // Alone in its row, a relic has nowhere to go: its pop-up would hold nothing to choose.
      if (this.padAt.startsWith('relic') && this.view.relics.length < 2) this.sound('denied');
      else ui.press(this.padAt);
    } else if (slot >= 0 && !this.targeting) {
      const dir = input.takePad('[') ? -1 : input.takePad(']') ? 1 : 0;
      const view = this.dice[slot];
      if (dir === 0 || !view || !this.dice[slot + dir]) return;
      this.lastDieId = view.die.id;
      if (this.act({ type: 'MOVE_DIE', dieId: view.die.id, to: slot + dir })) this.padAt = `tray${slot + dir}`;
    }
  }

  private lastDieStop(): string {
    return `tray${Math.max(0, this.dice.findIndex((v) => v.die.id === this.lastDieId))}`;
  }

  /** Whether what the gamepad stood on is still there. Buttons always are. */
  private padStands(): boolean {
    const slot = Number(this.padAt.at(-1));
    if (this.padAt.startsWith('tray')) return slot < this.dice.length;
    if (this.padAt.startsWith('relic')) return slot < this.view.relics.length;
    return !this.padAt.startsWith('cheat') || slot < this.view.cheats.length;
  }

  /** Everything on the table that can be pressed, from top to bottom. */
  private padRows(): PadStop[][] {
    const { relics, cheats } = this.view;
    return [
      [...relics.map((_, i) => ({ id: `relic${i}`, x: this.relics.slotRect(i).x + 12 })), { id: 'pause', x: 310 }],
      [{ id: 'preview', x: 171 }],
      this.dice.map((_, i) => ({ id: `tray${i}`, x: this.slotX(i, this.dice.length) + 12 })),
      [{ id: 'bribe', x: 110 }, ...cheats.map((_, i) => ({ id: `cheat${i}`, x: 154 + i * 30 }))],
      [
        { id: 'bag', x: 110 },
        { id: 'roll', x: 164 },
        { id: 'keep', x: 232 },
      ],
    ];
  }

  private nudgeDie(dir: -1 | 1): void {
    const id = this.hoveredDieId ?? this.lastDieId;
    if (id === null) return;
    const slot = this.dice.findIndex((v) => v.die.id === id);
    if (slot < 0) return;
    const to = slot + dir;
    if (to < 0 || to >= this.dice.length) return;
    this.lastDieId = id;
    this.act({ type: 'MOVE_DIE', dieId: id, to });
  }

  private roll(): void {
    this.targeting = null;
    this.act({ type: 'ROLL' });
  }

  private keep(): void {
    this.targeting = null;
    if (this.act({ type: 'KEEP' })) this.keptAt = this.game.ui.time;
  }

  private bribe(): void {
    this.targeting = null;
    this.act({ type: 'BRIBE' });
  }

  private openBag(dieId: number | null = null): void {
    this.targeting = null;
    this.game.scenes.open(new BagOverlay(this.game, this.view, dieId));
  }

  private claimStash(choice: 'gold' | 'relic'): void {
    if (!this.act({ type: 'CLAIM_STASH', choice })) return;
    this.sound('stash');
    this.clear?.onStashClaimed();
    this.game.ui.focusId = 'collect';
  }

  private collect(): void {
    if (this.act({ type: 'COLLECT' })) {
      const run = this.run;
      this.game.scenes.go(() => openRun(this.game, run));
    }
  }

  private showHands(): void {
    this.game.scenes.open(new HandLevelsOverlay(this.game, this.view, this.preview?.rank ?? null));
  }

  private clickDie(id: number): void {
    const target = this.targeting;
    if (!target) {
      this.act({ type: 'TOGGLE_LOCK', dieId: id });
      return;
    }
    if (CHEATS[target.cheat].target !== 'die') {
      this.targeting = null;
      return;
    }
    const die = this.run.dice.find((d) => d.id === id);
    const blocked = cheatBlocker(this.run, target.cheat, die);
    if (blocked) {
      this.say(blocked, true);
      this.sound('denied');
    } else if (target.cheat === 'mercury_vial') {
      target.dieId = id;
      this.game.ui.focusId = 'bend+';
    } else {
      this.targeting = null;
      this.act({ type: 'USE_CHEAT', slot: target.slot, dieId: id });
    }
  }

  private bend(delta: 1 | -1): void {
    const target = this.targeting;
    if (target?.dieId == null) return;
    this.targeting = null;
    this.act({ type: 'USE_CHEAT', slot: target.slot, dieId: target.dieId, delta });
  }

  /** First click arms a cheat. Clicking an armed cheat that needs no die plays it. */
  private clickCheat(slot: number): void {
    const cheat = this.run.cheats[slot];
    if (!cheat) return;
    if (this.targeting?.slot === slot) {
      this.targeting = null;
      if (CHEATS[cheat].target === 'none') this.act({ type: 'USE_CHEAT', slot });
      return;
    }
    const blocked = cheatBlocker(this.run, cheat);
    if (blocked) {
      this.say(blocked, true);
      this.sound('denied');
      return;
    }
    this.targeting = { slot, cheat, dieId: null };
    // The gamepad goes on to the dice, where the choice is.
    if (this.padShown && CHEATS[cheat].target === 'die') this.padAt = this.lastDieStop();
  }

  // --- Engine bridge ---------------------------------------------------------------------------

  private act(action: RunAction): boolean {
    const { state, events } = applyAction(this.run, action);
    const first = events[0];
    if (first?.type === 'denied') {
      this.say(first.reason, true);
      this.sound('denied');
      return false;
    }
    this.run = state;
    this.message = null;
    this.game.commit(state, events);

    // Locks, reorders and stash claims must feel instant, never queued behind an animation.
    if (
      first?.type === 'locked' ||
      first?.type === 'unlocked' ||
      first?.type === 'relic_moved' ||
      first?.type === 'die_moved' ||
      first?.type === 'stash_claimed'
    ) {
      this.view = state;
      this.heatTarget = state.heat.value;
      for (const event of events) this.showInstant(event);
      if (first.type === 'die_moved') this.syncDice();
      this.preview = previewHand(state);
      return true;
    }
    if (first?.type !== 'collected') {
      this.seq.run(this.playEvents(events));
      this.game.toasts.held = true;
    }
    return true;
  }

  private showInstant(event: GameEvent): void {
    if (event.type === 'die_moved') {
      this.sound('lock');
      return;
    }
    if (event.type !== 'locked' && event.type !== 'unlocked') return;
    const view = this.dieView(event.dieId);
    const die = this.run.dice.find((d) => d.id === event.dieId);
    if (!view || !die) return;
    view.die = die;
    if (event.type === 'unlocked') {
      this.sound('unlock');
      return;
    }
    this.sound('lock');
    this.vfx.play('vfx_lock_snap_ring', view.x + 12, DIE_Y + 12);
    if (event.magnet) {
      this.pulseRelic('magnet');
      this.pop(view);
      this.vfx.badge('+1 PIP', 'good', view.x + 12, BADGE_Y);
      this.sound('relic');
    }
  }

  private *playEvents(events: GameEvent[]): Script {
    this.preview = null;
    for (const event of events) yield* this.playEvent(event);
    this.view = this.run;
    this.heatTarget = this.run.heat.value;
    this.scoreOdo.set(this.run.score);
    this.syncDice();
    this.preview = previewHand(this.run);
  }

  private *playEvent(event: GameEvent): Script {
    switch (event.type) {
      case 'rolled':
        yield* this.playRoll(event.dieIds, event.opening, event.jammedId, event.cost);
        break;
      case 'cheat_used':
        yield* this.playCheat(event);
        break;
      case 'locked':
        this.showInstant(event);
        yield 160;
        break;
      case 'scored':
        yield* this.playCascade(event.result);
        break;
      case 'heat':
        yield* this.playHeat(event.from, event.to);
        break;
      case 'audit':
        yield* this.playAudit(event.kind, event.relicUid);
        break;
      case 'audit_absorbed':
        yield* this.playAuditAbsorbed();
        break;
      case 'bribed':
        yield* this.playBribed(event.cost);
        break;
      case 'relic_grew':
        yield* this.playRelicGrew(event.uid, event.value);
        break;
      case 'die_added':
        yield* this.playDieAdded(event.dieId);
        break;
      case 'cheat_spawned':
        yield* this.playCheatSpawned();
        break;
      case 'stash_opened':
        this.view = {
          ...this.view,
          stash: this.run.stash,
          heat: { ...this.view.heat, audit: null },
        };
        break;
      case 'hand_started':
        if (this.view.relics.length > 0 && relicsAsleep(this.view)) {
          this.sound('relic');
          for (const { uid } of this.view.relics) this.relics.pulse(uid);
        }
        this.view = {
          ...this.run,
          heat: { ...this.view.heat },
          goal: this.view.goal,
        };
        this.syncDice();
        for (const id of event.cursedIds) yield* this.playCurse(id);
        break;
      case 'heart_saved':
        yield* this.playHeart();
        break;
      case 'round_cleared':
        yield* this.playRoundClear(event.payout);
        break;
      case 'victory':
        yield* this.playVictory();
        break;
      case 'bust':
        yield* this.playBust();
        break;
      default:
        break;
    }
  }

  // --- Scripts ---------------------------------------------------------------------------------

  private *introduceRound(cursedIds: number[]): Script {
    this.host.react('deal');
    const boss = bossFor(this.run);
    if (boss) {
      const { ui, font } = this.game;
      const { name, text } = BOSSES[boss];
      this.banner = { title: name, lines: font.wrap(text, 208), boss: true };
      this.bannerSkipped = false;
      this.announcedAt = ui.time;
      const until = ui.time + BOSS_BANNER_MS;
      while (!this.bannerSkipped && ui.time < until) yield 16;
      this.announcedAt = null;
      this.banner = null;
    } else yield 500;
    for (const id of cursedIds) yield* this.playCurse(id);
  }

  private *playRoll(
    dieIds: number[],
    opening: boolean,
    jammedId: number | null,
    cost: number,
  ): Script {
    this.view = {
      ...this.view,
      rolled: this.run.rolled,
      rerollsLeft: this.run.rerollsLeft,
      rerollsUsed: this.run.rerollsUsed,
      gold: this.view.gold - cost,
    };
    this.hustler.play('roll');
    if (opening && !this.host.isSkull) this.host.react('deal');
    this.sound('rattle');
    if (cost > 0) {
      this.vfx.badge(`-$${cost}`, 'bad', 164, 142);
      this.sound('coin');
    }
    let longest = 0;
    dieIds.forEach((id, i) => {
      const view = this.dieView(id);
      const die = this.run.dice.find((d) => d.id === id);
      if (!view || !die) return;
      view.mode = 'roll';
      view.t = -i * ROLL_STAGGER;
      view.landing = die;
      longest = i * ROLL_STAGGER + this.rollDuration(die);
    });
    yield longest + 30;
    if (jammedId !== null) {
      const view = this.dieView(jammedId);
      if (view) {
        this.sound('jam');
        this.vfx.shake(2.5);
        this.vfx.play('vfx_lock_snap_ring', view.x + 12, DIE_Y + 12);
        this.vfx.badge('JAMMED', 'bad', view.x + 12, BADGE_Y, 1000);
        yield 260;
      }
    }
  }

  private *playCheat(event: Extract<GameEvent, { type: 'cheat_used' }>): Script {
    this.view = {
      ...this.view,
      cheats: this.run.cheats,
      dice: this.run.dice,
      gold: this.view.gold + event.gold,
      paradoxMult: this.run.paradoxMult,
    };
    this.sound('cheat');
    if (event.cloneId !== null) {
      const source = this.dieView(event.dieIds[0] ?? -1);
      const clone = this.run.dice.find((d) => d.id === event.cloneId);
      if (source && clone) {
        this.dice.push({ die: clone, x: source.x, mode: 'pop', t: 0, landing: null });
      }
    }
    this.syncDice();
    if (event.cheat === 'rigged_coupon') {
      this.vfx.play('vfx_coin_fountain', 199, 122);
      this.vfx.badge(`+$${event.gold}`, 'gold', 199, 112);
      this.sound('coin');
      yield 380;
      return;
    }
    if (event.cheat === 'paradox_chip') {
      this.vfx.badge('+1× MULT', 'mult', TRAY.x + TRAY.w / 2, BADGE_Y, 900);
      this.vfx.shake(1.5);
    }
    const labels: Partial<Record<CheatId, string>> = {
      the_splitter: 'SPLIT!',
      fixer_clamp: 'CLAMPED',
      wax_seal: 'SEALED',
    };
    for (const id of event.dieIds) {
      const view = this.dieView(id);
      if (!view) continue;
      this.pop(view);
      this.vfx.play('vfx_sparkle_burst', view.x + 12, DIE_Y + 12);
      const label = labels[event.cheat];
      if (label) this.vfx.badge(label, 'curse', view.x + 12, BADGE_Y);
    }
    yield 340;
  }

  private *playHeat(from: number, to: number): Script {
    const delta = Math.round(to - from);
    this.heatTarget = to;
    this.view = { ...this.view, heat: { ...this.view.heat, value: to } };
    if (delta !== 0) {
      const label = `${delta > 0 ? '+' : ''}${delta}% HEAT`;
      // Placed at the gauge (y 136) so it never covers GOLD at y 109.
      this.vfx.badge(label, delta > 0 ? 'bad' : 'good', 43, 136, 750);
    }
    if (TIER_RANK[heatTier(to)] > TIER_RANK[heatTier(from)]) {
      this.sound('heat');
    }
    yield 220;
  }

  private *playAudit(kind: AuditKind, relicUid: number | null): Script {
    this.sound('audit');
    this.vfx.shake(6);
    for (const dx of [-66, -22, 22, 66]) {
      this.vfx.play('vfx_curse_smoke', TRAY.x + TRAY.w / 2 + dx, DIE_Y + 8);
    }
    this.host.react('gloat');
    const def = AUDITS[kind];
    this.banner = {
      title: 'HOUSE AUDIT',
      lines: [def.name, ...this.game.font.wrap(def.text, 208)],
      boss: true,
    };
    yield 1600;
    this.banner = null;

    const nextRelics =
      kind === 'confiscated_relic' && relicUid !== null
        ? this.view.relics.map((r) => (r.uid === relicUid ? { ...r, confiscated: true } : r))
        : this.view.relics;
    this.view = {
      ...this.view,
      goal: kind === 'audited_goal' ? this.run.goal : this.view.goal,
      relics: nextRelics,
      heat: { ...this.view.heat, audit: kind },
    };
  }

  private *playAuditAbsorbed(): Script {
    this.pulseRelic('heat_sink');
    this.sound('relic');
    const slot = this.view.relics.findIndex((r) => r.id === 'heat_sink');
    const rect = slot >= 0 ? this.relics.slotRect(slot) : { x: 31, y: 120, w: 24, h: 24 };
    this.vfx.play('vfx_sparkle_burst', rect.x + 12, rect.y + 12);
    this.vfx.badge('ABSORBED', 'good', rect.x + 12, rect.y + 24, 900);
    yield 260;
  }

  private *playBribed(cost: number): Script {
    this.view = {
      ...this.view,
      gold: this.view.gold - cost,
      heat: { ...this.view.heat, bribed: true },
    };
    this.sound('bribe');
    this.vfx.badge(`-$${cost}`, 'bad', 110, 128, 750);
    yield 160;
  }

  private *playRelicGrew(uid: number, value: number): Script {
    const slot = this.view.relics.findIndex((r) => r.uid === uid);
    if (slot >= 0) {
      const updated = this.view.relics.map((r) => (r.uid === uid ? { ...r, value } : r));
      this.view = { ...this.view, relics: updated };
      const relic = updated[slot]!;
      this.relics.pulse(uid);
      const rect = this.relics.slotRect(slot);
      const text = relicCurrent(relic, { gold: this.view.gold, heat: this.view.heat.value }) ?? 'GROWS';
      this.vfx.swapBadge(text, 'good', rect.x + 12, rect.y + 24, 800);
      this.sound('relic');
    }
    yield 120;
  }

  private *playDieAdded(dieId: number): Script {
    const added = this.run.dice.find((d) => d.id === dieId);
    if (!added) return;
    this.view = {
      ...this.view,
      gold: this.view.gold + 8,
      dice: [...this.view.dice, added],
    };
    this.syncDice();
    const view = this.dieView(dieId);
    if (view) {
      this.pop(view);
      this.vfx.play('vfx_sparkle_burst', view.x + 12, DIE_Y + 12);
      this.vfx.badge('NEW DIE', 'good', view.x + 12, BADGE_Y, 900);
      this.vfx.badge('+$8', 'gold', view.x + 12, BADGE_Y, 900);
    }
    this.sound('coin');
    yield 320;
  }

  private *playCheatSpawned(): Script {
    this.view = { ...this.view, cheats: this.run.cheats };
    const slot = Math.max(0, this.view.cheats.length - 1);
    const x = 135 + 7 + slot * 30 + 12;
    const y = 115 + 4 + 12;
    this.vfx.play('vfx_sparkle_burst', x, y);
    this.sound('cheat');
    yield 220;
  }

  private *playCascade({ rank, steps, total, shatteredIds: shattered }: ScoreResult): Script {
    const { ui } = this.game;
    const [base, ...rest] = steps;
    if (!base) return;
    const scoreBefore = this.view.score;
    const goal = this.view.goal;
    this.cascade = {
      rank,
      pipsOdo: new Odometer(base.pips),
      multOdo: new Odometer(base.mult),
      scoreBefore,
      goal,
      goalBroken: scoreBefore >= goal,
      scoreAfter: scoreBefore + total,
      total: null,
      pipsAt: ui.time,
      multAt: ui.time,
      nameRoom: Infinity,
      repeat: rest.some((s) => s.source.kind === 'boss' && s.effect === 'mult_mul'),
    };
    const cascade = this.cascade;
    let prevPips = base.pips;
    let prevMult = base.mult;
    let hit = 0;
    this.game.audio.chime(0, 'pips');
    yield 360;

    for (const step of rest) {
      if (step.effect === 'total') break;
      const changed = step.pips !== prevPips || step.mult !== prevMult;
      if (step.pips !== prevPips) {
        cascade.pipsAt = ui.time;
        cascade.pipsOdo.set(step.pips);
      }
      if (step.mult !== prevMult) {
        cascade.multAt = ui.time;
        cascade.multOdo.set(step.mult);
      }
      this.showStep(step, hit);
      if (!cascade.goalBroken && reachedScore(cascade, step.pips, step.mult) >= goal) {
        this.triggerGoalBreak(cascade);
      }
      prevPips = step.pips;
      prevMult = step.mult;
      const delay = cascadeDelay(hit);
      if (changed) hit++;
      if (step.gold > 0) this.view = { ...this.view, gold: this.view.gold + step.gold };
      yield delay;
    }

    yield 180;
    cascade.total = total;
    if (!cascade.goalBroken && cascade.scoreAfter >= goal) {
      this.triggerGoalBreak(cascade);
    }
    const share = total / goal;
    this.view = { ...this.view, score: this.view.score + total };
    this.scoreOdo.set(this.view.score);
    const center = TRAY.x + TRAY.w / 2;

    if (total >= 2 * goal) {
      this.sound('crit');
      this.vfx.play('vfx_crit_explosion', center, DIE_Y + 8);
      this.vfx.badge('CRIT!', 'mult', center, BADGE_Y, 950);
      this.vfx.badge('OVERKILL', 'gold', center, BADGE_Y, 950);
      this.vfx.burst(center, DIE_Y + 10, 32, [C.goldHi, C.redHi, C.gold, C.bone100], 125);
      this.vfx.hitstop(160);
      this.vfx.shake(6);
      this.host.react('flinch');
    } else if (share >= 0.4) {
      this.sound('crit');
      this.vfx.play('vfx_crit_explosion', center, DIE_Y + 8);
      this.vfx.badge('CRIT!', 'mult', center, BADGE_Y, 900);
      this.vfx.burst(center, DIE_Y + 10, 26, [C.goldHi, C.redHi, C.gold, C.bone100], 110);
      this.vfx.hitstop(90);
      this.vfx.shake(Math.min(6, 2.5 + share * 2));
      this.host.react('flinch');
    } else {
      this.sound('land');
      this.sound('coin');
      this.vfx.shake(1);
    }
    yield 720;

    for (const id of shattered) {
      const view = this.dieView(id);
      if (!view) continue;
      view.mode = 'shatter';
      view.t = 0;
      this.sound('shatter');
      this.vfx.play('vfx_glass_shatter_fx', view.x + 12, DIE_Y + 12);
      this.vfx.burst(view.x + 12, DIE_Y + 12, 14, [C.ice, C.iceHi, C.blue], 90);
      this.vfx.shake(2);
      yield 420;
    }
    this.view = { ...this.view, dice: this.view.dice.filter((d) => !shattered.includes(d.id)) };
    this.cascade = null;
  }

  private triggerGoalBreak(cascade: Cascade): void {
    cascade.goalBroken = true;
    this.sound('goal_break');
    this.vfx.burst(43, 71, 14, [C.mintHi, C.mint, C.goldHi, C.bone100], 70);
  }

  private showStep(step: ScoreStep, link: number): void {
    const { source, effect, label } = step;
    if (source.kind === 'heat') {
      const tier = heatTier(this.shownHeat);
      const heatLabel = tier === 'blazing' ? 'BLAZING ×2.5' : 'HOT ×1.5';
      this.vfx.badge(heatLabel, 'mult', TRAY.x + TRAY.w / 2, BADGE_Y, 900);
      this.heatFlareUntil = this.game.ui.time + 550;
      this.sound('heat');
      this.game.audio.chime(link, 'xmult');
      this.vfx.hitstop(45);
      this.vfx.shake(Math.min(4.5, 1.4 + link * 0.22));
      return;
    }

    if (source.kind === 'boss' && effect === 'mult_mul') {
      this.vfx.badge(label, 'bad', TRAY.x + TRAY.w / 2, BADGE_Y, 1000);
      this.sound('curse');
      this.vfx.shake(2);
      return;
    }

    let x = TRAY.x + TRAY.w / 2;
    let y = BADGE_Y;
    if (source.kind === 'relic') {
      this.relics.pulse(source.uid);
      const slot = this.view.relics.findIndex((r) => r.uid === source.uid);
      const rect = this.relics.slotRect(Math.max(0, slot));
      x = rect.x + 12;
      y = rect.y + 24;
    }
    const view = 'dieId' in source && source.dieId !== undefined ? this.dieView(source.dieId) : undefined;
    // Silenced High names the die it skips.
    if (view && source.kind !== 'relic') x = view.x + 12;
    // Relics sit right above the running score, so their labels may not stack down over it.
    const float = (tone: BadgeTone): void =>
      source.kind === 'relic' ? this.vfx.swapBadge(label, tone, x, y) : this.vfx.badge(label, tone, x, y);

    switch (effect) {
      case 'pips':
        if (view) this.pop(view);
        float('pips');
        this.game.audio.chime(link, 'pips');
        break;
      case 'mult_add':
        float('mult');
        this.game.audio.chime(link, 'mult');
        break;
      case 'mult_mul':
        if (view) this.pop(view);
        float('mult');
        this.vfx.play('vfx_sparkle_burst', x, source.kind === 'relic' ? y - 12 : DIE_Y + 12);
        this.game.audio.chime(link, 'xmult');
        this.vfx.hitstop(45);
        this.vfx.shake(Math.min(4.5, 1.4 + link * 0.22));
        break;
      case 'gold':
        float('gold');
        if (view) this.vfx.play('vfx_coin_fountain', view.x + 12, DIE_Y + 2);
        this.sound('coin');
        break;
      case 'retrigger':
        this.vfx.badge(label, 'good', view ? view.x + 12 : x, BADGE_Y);
        if (view && source.kind === 'relic') {
          this.vfx.play('vfx_combo_slash', view.x + 12, DIE_Y + 12);
          this.vfx.shake(1.5);
        }
        this.sound('relic');
        break;
      case 'bonus_roll':
        float('good');
        this.sound('relic');
        break;
      case 'skull_bad':
        if (view) this.vfx.play('vfx_curse_smoke', view.x + 12, DIE_Y + 8);
        float('curse');
        this.sound('curse');
        this.vfx.shake(2);
        break;
      case 'skull_good':
        if (view) {
          this.pop(view);
          this.vfx.play('vfx_curse_smoke', view.x + 12, DIE_Y + 8);
          this.vfx.play('vfx_sparkle_burst', view.x + 12, DIE_Y + 12, { delay: 120 });
        }
        this.pulseRelic('skull_token');
        float('good');
        this.game.audio.chime(link, 'xmult');
        this.vfx.hitstop(45);
        this.vfx.shake(Math.min(4.5, 1.4 + link * 0.22));
        break;
      case 'silenced':
        float('dull');
        this.sound('jam');
        break;
      case 'base':
      case 'total':
        break;
    }
  }

  private *playCurse(dieId: number): Script {
    if (this.host.isSkull) this.host.react('gloat');
    this.sound('curse');
    yield 220;
    const view = this.dieView(dieId);
    const die = this.run.dice.find((d) => d.id === dieId);
    if (view && die) {
      this.vfx.play('vfx_curse_smoke', view.x + 12, DIE_Y + 8);
      this.vfx.badge('CURSED', 'curse', view.x + 12, BADGE_Y, 1000);
      view.die = die;
    }
    this.vfx.shake(1.5);
    yield 520;
  }

  private *playHeart(): Script {
    const slot = Math.max(0, this.view.relics.findIndex((r) => r.id === 'loaded_heart'));
    const rect = this.relics.slotRect(slot);
    this.pulseRelic('loaded_heart');
    this.sound('heart');
    this.vfx.play('vfx_sparkle_burst', rect.x + 12, rect.y + 12);
    this.say('Loaded Heart saves you!');
    yield 650;
    this.sound('shatter');
    this.vfx.play('vfx_glass_shatter_fx', rect.x + 12, rect.y + 12);
    this.vfx.burst(rect.x + 12, rect.y + 12, 18, [C.red, C.redHi, C.blood], 80);
    this.vfx.badge('+1 HAND', 'good', rect.x + 12, rect.y + 24, 1100);
    this.vfx.shake(3);
    this.view = { ...this.view, relics: this.run.relics, handsLeft: 1 };
    yield 750;
  }

  private *playRoundClear(payout: Payout): Script {
    this.view = this.run;
    this.host.react('beaten', null);
    this.hustler.play('win', null);
    this.sound('clear');
    const center = TRAY.x + TRAY.w / 2;
    for (const [dx, delay] of [[0, 0], [-52, 110], [52, 110], [-90, 220], [90, 220]] as const) {
      this.vfx.play('vfx_round_clear_aura', center + dx, DIE_Y + 8, { delay });
    }
    this.vfx.play('vfx_coin_fountain', 100, 132, { delay: 120 });
    this.vfx.play('vfx_coin_fountain', HUSTLER.x + 24, HUSTLER.y + 8, { delay: 240 });
    this.vfx.burst(center, DIE_Y, 30, [C.goldHi, C.mintHi, C.mint, C.gold], 100);
    yield 950;
    const hasStash = this.run.stash !== null;
    this.clear = new ClearCard(payout, hasStash, false);
    this.game.ui.focusId = hasStash ? 'stash-gold' : 'collect';
  }

  private *playVictory(): Script {
    this.view = this.run;
    this.host.react('beaten', null);
    this.hustler.play('win', null);
    this.sound('victory');
    for (let i = 0; i < 7; i++) {
      const x = HOST.x + 8 + Math.random() * 32;
      const y = HOST.y + 10 + Math.random() * 30;
      this.vfx.play('vfx_crit_explosion', x, y);
      this.vfx.burst(x, y, 12, [C.violetHi, C.goldHi, C.redHi], 90);
      this.vfx.shake(4);
      this.sound(i % 2 ? 'land' : 'crit');
      yield 260;
    }
    this.vfx.play('vfx_round_clear_aura', TRAY.x + TRAY.w / 2, DIE_Y + 8);
    yield 900;
    this.finish();
  }

  private *playBust(): Script {
    this.view = this.run;
    this.host.gloatOverBust();
    this.hustler.play('lose', null);
    this.sound('bust');
    this.bustBadge = true;
    this.vfx.shake(5);
    this.vfx.burst(TRAY.x + TRAY.w / 2, 82, 24, [C.red, C.blood, C.redHi], 80);
    yield 1900;
    this.finish();
  }

  private finish(): void {
    const run = this.run;
    this.game.scenes.go(() => openRun(this.game, run));
  }

  // --- Dice ------------------------------------------------------------------------------------

  private dieView(id: number): DieView | undefined {
    return this.dice.find((v) => v.die.id === id);
  }

  private pop(view: DieView): void {
    view.mode = 'pop';
    view.t = 0;
  }

  private rollDuration(die: Die): number {
    return animDuration(this.game.assets.anim(`die_${die.material}_roll`));
  }

  /** Matches the sprites to `view.dice`: order, arrivals, departures and marks. */
  private syncDice(snap = false): void {
    const next: DieView[] = [];
    this.view.dice.forEach((die, i) => {
      const x = this.slotX(i, this.view.dice.length);
      const existing = this.dieView(die.id);
      if (existing) {
        existing.die = die;
        if (existing.mode === 'shatter' || existing.mode === 'gone') existing.mode = 'rest';
        if (snap) existing.x = x;
        next.push(existing);
      } else {
        next.push({ die, x, mode: 'rest', t: 0, landing: null });
      }
    });
    this.dice = next;
  }

  private slotX(index: number, count: number): number {
    const gap = Math.min(42, Math.floor(212 / Math.max(1, count)));
    return Math.round(TRAY.x + (TRAY.w - (gap * (count - 1) + 24)) / 2 + index * gap);
  }

  private dieSlotUnder(x: number, count: number): number {
    if (count <= 1) return 0;
    const left = this.slotX(0, count);
    const pitch = this.slotX(1, count) - left;
    return Math.max(0, Math.min(count - 1, Math.round((x - left - 12) / pitch)));
  }

  private updateDice(dt: number): void {
    const from = this.dragFrom;
    const to = this.dragTo;
    this.dice.forEach((view, i) => {
      const shift = from < 0 || i === from ? 0 : i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0;
      view.x = approach(view.x, this.slotX(i + shift, this.dice.length), dt, 50);
      view.t += dt;
      if (view.mode === 'roll' && view.landing && view.t >= this.rollDuration(view.die) * 0.62) {
        view.die = view.landing;
        view.landing = null;
        this.sound('land');
        this.vfx.play('vfx_dust_land_puff', view.x + 12, DIE_Y + 20, { under: false });
      }
    });
  }

  private drawDice(ui: Ui): void {
    const { g } = ui;
    const sprites = this.game.dice;
    const scoring = this.cascade ? [] : (this.preview?.scoringIds ?? []);
    const showNext = hasRelic(this.view.relics, 'eye_amulet') && !this.cascade;
    const interactive = !this.seq.busy && this.clear === null && this.run.phase === 'playing';
    const canDrag = interactive && this.targeting === null;
    const from = canDrag ? this.dice.findIndex((_, i) => ui.drag(`tray${i}`) !== null) : -1;
    const to = from < 0 ? -1 : this.dieSlotUnder(ui.pointer.x, this.dice.length);
    this.dragFrom = from;
    this.dragTo = to;

    if (from < 0) {
      this.lastDieDragTarget = null;
    } else if (to !== this.lastDieDragTarget) {
      if (this.lastDieDragTarget !== null) this.game.audio.play('hover');
      this.lastDieDragTarget = to;
    }

    const rule = this.markedRule;
    const silenced = silencedId(this.view.dice, rule);
    const awake = awakeRelics(this.view);
    this.hoveredDieId = null;
    let droppedMove: { dieId: number; to: number } | null = null;

    this.dice.forEach((view, i) => {
      const { die, mode, t } = view;
      const x = Math.round(view.x);
      const aimed =
        this.targeting !== null &&
        CHEATS[this.targeting.cheat].target === 'die' &&
        this.targeting.dieId === null;
      const rect = { x: x - 3, y: DIE_Y - 4, w: 30, h: 34 };
      const r = ui.region(`tray${i}`, rect, {
        disabled: !interactive,
        nav: false,
        draggable: canDrag,
        inspectable: canDrag,
        // Pressed just before it lands: lock it.
        eager: true,
      });
      if (r.hot) this.hoveredDieId = die.id;
      if (r.inspected) {
        this.lastDieId = die.id;
        this.openBag(die.id);
      } else if (r.clicked) {
        this.lastDieId = die.id;
        this.clickDie(die.id);
      }
      if (i === from) return;
      if (mode === 'rest' || mode === 'pop') {
        const tip = dieTip(die, awake, { x, y: DIE_Y - 2, w: 24, h: 26 });
        const line = bossDieLine(die, rule, die.id === silenced);
        if (line) tip.body += `\n${line}`;
        ui.tip(r, tip);
      }

      let y = DIE_Y;
      const { face } = die;
      const material = faceMaterial(die);
      if (mode === 'shatter') {
        const def = ui.assets.anim('die_glass_shatter');
        if (t < animDuration(def)) drawAnim(g, def, t, x, y);
        else view.mode = 'gone';
      } else if (mode === 'roll' && t < 0) {
        sprites.static(g, material, face, x, y);
      } else if (mode === 'roll') {
        const progress = Math.min(1, t / (this.rollDuration(die) * 0.62));
        y -= Math.round(Math.sin(progress * Math.PI) * 15);
        if (!sprites.drawRoll(g, material, face, t, x, y)) view.mode = 'rest';
      } else if (mode === 'pop') {
        if (!sprites.drawPop(g, material, face, t, x, y)) view.mode = 'rest';
      }
      if (view.mode === 'rest') {
        const weighted = die.faces[die.slot].weight > 1 && die.face === die.faces[die.slot].value;
        if (die.locked) {
          const lockT = ui.time + i * 90;
          sprites.drawLock(g, material, face, lockT, x, y);
          drawDieFinish(this.game, die, material, face, weighted, x, y + sprites.lockBob(material, lockT));
        } else {
          const lift =
            !this.view.rolled && !this.seq.busy ? Math.round(Math.sin(ui.time / 260 + i * 0.9)) : 0;
          const drawY = y - (r.hot ? 1 : 0) + lift;
          sprites.static(g, material, face, x, drawY);
          drawDieFinish(this.game, die, material, face, weighted, x, drawY);
        }
      }
      if (mode === 'gone' || mode === 'shatter' || mode === 'roll') return;
      this.drawMarks(ui, die, x, y, rule, silenced);

      if (showNext && !die.locked) {
        drawMiniDie(ui, slotMaterial(die, die.next), die.faces[die.next].value, x + 8, DIE_Y - 9);
      }
      if (aimed && r.hot) ui.focusMark(x + 1, y + 1, 22, 22);
      else if (aimed) ui.sprite('icon_arrow_down', x + 6, DIE_Y - 12 + Math.round(Math.sin(ui.time / 120)));

      const scores = scoring.includes(die.id);
      if (scores) {
        g.fillStyle = C.gold;
        g.fillRect(x + 5, DIE_Y + 24, 14, 1);
      }
      ui.text(String(i + 1), x + 12, DIE_Y + 27, {
        align: 'center',
        color: scores ? C.gold : C.slate500,
        shadow: null,
      });
    });

    // Draw the dragged die last so it rides above the rest of the tray.
    const held = from >= 0 ? this.dice[from] : undefined;
    if (held) {
      const { die } = held;
      const material = faceMaterial(die);
      const weighted = die.faces[die.slot].weight > 1 && die.face === die.faces[die.slot].value;
      const dx = Math.round(Math.max(TRAY.x + 2, Math.min(TRAY.x + TRAY.w - 26, ui.pointer.x - 12)));
      const dy = Math.round(Math.max(TRAY.y + 4, Math.min(TRAY.y + TRAY.h - 28, ui.pointer.y - 12)));
      if (die.locked) {
        const lockT = ui.time + from * 90;
        sprites.drawLock(g, material, die.face, lockT, dx, dy);
        drawDieFinish(this.game, die, material, die.face, weighted, dx, dy + sprites.lockBob(material, lockT));
      } else {
        sprites.static(g, material, die.face, dx, dy);
        drawDieFinish(this.game, die, material, die.face, weighted, dx, dy);
      }
      this.drawMarks(ui, die, dx, dy, rule, silenced);
      held.x = dx;
      if (ui.drag(`tray${from}`) === 'dropped' && to !== from) {
        droppedMove = { dieId: die.id, to };
      }
    }

    if (droppedMove) {
      this.lastDieId = droppedMove.dieId;
      this.act({ type: 'MOVE_DIE', dieId: droppedMove.dieId, to: droppedMove.to });
    }
  }

  /** The boss rule that marks dice. None while they roll or wait: their faces do not count yet. */
  private get markedRule(): BossRuleId | null {
    return this.view.rolled && (this.cascade !== null || !this.seq.busy) ? bossFor(this.view) : null;
  }

  private drawMarks(ui: Ui, die: Die, x: number, y: number, rule: BossRuleId | null, silenced: number | null): void {
    const { g } = ui;
    if (die.id === silenced) drawSilenced(ui, x, y);
    else if (addsNoPips(die.face, rule)) drawNoPips(ui, x, y);
    if (die.jammed) ui.sprite('icon_lock_closed', x + 15, y - 5);
    if (die.sealed) {
      g.fillStyle = C.ink;
      g.fillRect(x + 15, y + 14, 8, 8);
      g.fillStyle = C.red;
      g.fillRect(x + 16, y + 15, 6, 6);
      g.fillStyle = C.goldHi;
      g.fillRect(x + 18, y + 17, 2, 2);
    }
    if (die.clamped) {
      g.fillStyle = C.ink;
      g.fillRect(x - 1, y + 5, 5, 14);
      g.fillStyle = C.wood;
      g.fillRect(x, y + 6, 1, 12);
      g.fillRect(x, y + 6, 3, 1);
      g.fillRect(x, y + 17, 3, 1);
    }
    if (die.hexedFrom || die.temp) {
      // Violet motes circle dice that will not stay as they are.
      g.fillStyle = C.violetHi;
      for (let k = 0; k < 3; k++) {
        const angle = ui.time / 420 + (k * Math.PI * 2) / 3;
        g.fillRect(Math.round(x + 12 + Math.cos(angle) * 13), Math.round(y + 12 + Math.sin(angle) * 11), 1, 1);
      }
    }
  }

  // --- Panels ----------------------------------------------------------------------------------

  private drawHost(ui: Ui): void {
    const boss = bossFor(this.view);
    if (boss) {
      const flame = ui.assets.anim('vfx_mult_flame_loop');
      drawAnim(ui.g, flame, ui.time, HOST.x - 8, HOST.y + 12);
      drawAnim(ui.g, flame, ui.time + 300, HOST.x + 24, HOST.y + 12);
    }
    this.host.draw(ui.g, HOST.x, HOST.y);
    const rect = { x: HOST.x + 4, y: HOST.y + 6, w: 38, h: 40 };
    const r = ui.region('host', rect, { disabled: true, nav: false });
    if (boss) {
      ui.tip(r, { anchor: rect, title: BOSSES[boss].name, body: BOSSES[boss].text, titleColor: C.redHi });
    } else {
      ui.tip(r, { anchor: rect, title: 'The Dealer', body: 'House rules. No surprises this round.' });
    }
    const gear = ui.region('pause', { x: 304, y: 4, w: 13, h: 13 }, { nav: false });
    ui.sprite('icon_gear', 304, gear.hot ? 3 : 4);
    if (gear.clicked) this.pause();
  }

  private drawSidebar(ui: Ui): void {
    const run = this.view;
    const cx = 43;
    ui.panel('panel_dark_9s', 7, 7, 72, 166);
    const boss = bossFor(run);
    const auditedGoal = run.heat.audit === 'audited_goal';

    ui.text('ROUND', cx, 12, { align: 'center' });
    const roundText = run.round > TOTAL_ROUNDS ? String(run.round) : `${run.round} / ${TOTAL_ROUNDS}`;
    ui.text(roundText, cx, 21, { color: C.goldHi, align: 'center' });
    ui.sprite(`stake_${run.stake}`, 10, 14);
    const medal = ui.region('stake', { x: 10, y: 14, w: 16, h: 16 }, { disabled: true, nav: false });
    ui.tip(medal, {
      anchor: { x: 10, y: 14, w: 16, h: 16 },
      title: STAKES[run.stake].name,
      body: STAKES[run.stake].text,
    });
    if (boss) {
      const rect = { x: 62, y: 15, w: 14, h: 14 };
      ui.sprite('icon_skull', 63, 16);
      const r = ui.region('boss', rect, { disabled: true, nav: false });
      ui.tip(r, { anchor: rect, title: BOSSES[boss].name, body: BOSSES[boss].text, titleColor: C.redHi });
    }
    ui.rule(14, 31, 58);

    // GOAL on one line; turns crimson under an Audited Goal.
    const goalText = formatCompact(run.goal);
    // 1.2E12 and longer need every pixel between the borders.
    const inset = goalText.length > 5 ? 0 : 2;
    ui.text('GOAL', 11 + inset, 35, { color: auditedGoal ? C.redHi : C.slate100 });
    ui.text(goalText, 75 - inset, 35, {
      color: auditedGoal ? C.redHi : C.bone100,
      align: 'right',
    });

    // Score bar flames burn behind the bar once the cascade breaks the goal.
    const barFlames = this.cascade !== null && this.cascade.goalBroken;
    if (barFlames) {
      const flame = ui.assets.anim('vfx_mult_flame_loop');
      drawAnim(ui.g, flame, ui.time, 13, 49);
      drawAnim(ui.g, flame, ui.time + 280, 39, 49);
    }

    ui.text('SCORE', cx, 46, { color: C.slate100, align: 'center', outline: barFlames });
    ui.text(formatCompact(this.scoreOdo.value), cx, 55, {
      color: C.goldHi,
      align: 'center',
      outline: barFlames,
    });

    const barScore =
      this.cascade && this.cascade.total === null
        ? reachedScore(this.cascade, this.cascade.pipsOdo.value, this.cascade.multOdo.value)
        : this.scoreOdo.value;
    const ratio = barScore / Math.max(1, run.goal);
    const fill = barFlames || ratio >= 1 ? 'bar_fill_mint' : boss ? 'bar_fill_violet' : 'bar_fill_gold';
    drawBar(ui.g, ui.assets.sprite('bar_frame_64x10'), ui.assets.sprite(fill), 11, 66, ratio);
    ui.rule(14, 79, 58);

    // Hands as hearts: running out of them is what ends a run.
    const hearts = Math.max(4, run.handsLeft);
    for (let i = 0; i < hearts; i++) {
      ui.sprite(i < run.handsLeft ? 'icon_heart_full' : 'icon_heart_empty', cx - hearts * 6.5 + i * 13, 82);
    }
    const hands = ui.region('hands-left', { x: 12, y: 81, w: 62, h: 13 }, { disabled: true, nav: false });
    ui.tip(hands, {
      anchor: { x: 12, y: 81, w: 62, h: 13 },
      title: `Hands left: ${run.handsLeft}`,
      body: 'Each Keep spends one. None left below the goal is a Bust.',
    });

    ui.text('ROLLS', 13, 98, { color: C.slate100 });
    ui.text(String(run.rerollsLeft), 60, 98, { align: 'right' });
    ui.sprite('icon_die_mini', 62, 95);

    const mult = this.cascade ? this.cascade.multOdo.value : (this.preview?.mult ?? 0);
    const gaugeState = {
      shownHeat: this.shownHeat,
      mult,
      multHop: this.cascade !== null && ui.time - this.cascade.multAt < 90,
      cascadeHot: this.cascade !== null && mult >= 8,
      flare: ui.time < this.heatFlareUntil,
    };
    const flamesActive = hasHeatFlames(gaugeState);

    // Draw flames before GOLD, HEAT, gauge and mult box so every number stays readable.
    drawHeatFlames(ui, gaugeState);

    const goldVal = Math.round(this.shownGold);
    const goldStr = goldVal > 9999 ? `$${formatCompact(goldVal)}` : `$${goldVal}`;
    ui.text('GOLD', 13, 109, { color: C.slate100, outline: flamesActive });
    ui.text(goldStr, 73, 109, { color: C.goldHi, align: 'right', outline: flamesActive });

    drawHeatGauge(ui, run, this.shownHeat, flamesActive);
    drawMultBox(ui, gaugeState);
  }

  private drawPreview(ui: Ui): void {
    const rect = { x: 89, y: 36, w: 164, h: 18 };
    const active = this.targeting !== null;
    ui.panel(active ? 'panel_highlight_9s' : 'panel_dark_9s', rect.x, rect.y, rect.w, rect.h);
    const r = ui.region('preview', rect, { disabled: this.seq.busy, nav: false });
    if (r.clicked) this.showHands();
    const y = 42;
    const center = rect.x + rect.w / 2;

    if (this.message && ui.time < this.message.until) {
      ui.text(this.message.text, center, y, {
        color: this.message.bad ? C.redHi : C.mintHi,
        align: 'center',
      });
      return;
    }
    if (this.cascade) {
      this.drawCascadeLine(ui, this.cascade, rect.x, y, rect.w);
      return;
    }
    if (this.targeting) {
      const { cheat } = this.targeting;
      const prompt = CHEATS[cheat].target === 'die' ? 'Pick a die' : 'Use again';
      ui.text(`${CHEATS[cheat].name}: ${prompt}`.slice(0, 26), center, y, {
        color: C.violetHi,
        align: 'center',
      });
      return;
    }
    const p = this.preview;
    if (!p) {
      if (!this.seq.busy && !this.clear && this.run.phase === 'playing') {
        ui.text('Roll the dice', center, y, { color: C.slate100, align: 'center' });
      }
      return;
    }
    this.drawHandLine(ui, p.rank, p, p.repeat, rect.x, y, rect.w);
    const how = 'Your dice and relics add to this once you ^yKeep^0. Click for all hands.';
    ui.tip(r, {
      anchor: rect,
      title: `${p.name} LV.${p.level}`,
      body: p.repeat ? `${REPEAT_LINE}\n${how}` : how,
    });
  }

  private drawCascadeLine(ui: Ui, c: Cascade, x: number, y: number, w: number): void {
    if (c.total !== null) {
      ui.text(`+${formatCompact(c.total)}`, x + w / 2, y, { color: C.goldHi, align: 'center' });
      return;
    }
    this.drawHandLine(ui, c.rank, { pips: c.pipsOdo.value, mult: c.multOdo.value }, c.repeat, x, y, w, c);
  }

  /** The hand's name and level on the left, its pips × mult on the right. In a cascade, a number that just changed hops. */
  private drawHandLine(
    ui: Ui,
    rank: HandRank,
    value: { pips: number; mult: number },
    repeat: boolean,
    x: number,
    y: number,
    w: number,
    cascade: Cascade | null = null,
  ): void {
    const measure = (s: string): number => this.game.font.measure(s);
    const pips = formatCompact(value.pips);
    const mult = formatMult(value.mult);
    const left = x + 5;
    const right = x + w - 5;
    const cross = right - measure(mult) - 3;
    const pipsRight = cross - measure('×') - 3;
    let room = pipsRight - measure(pips) - 4 - left;
    if (cascade) room = cascade.nameRoom = Math.min(cascade.nameRoom, room);

    const level = this.view.handLevels[rank];
    const { name, tag } = repeat ? repeatLabel(rank, room, measure) : handLabel(rank, level, room, measure);
    ui.text(name, left, y, { color: C.goldHi });
    ui.text(tag, name ? left + measure(name) + LABEL_GAP : left, y, {
      color: repeat ? C.redHi : level > 1 ? C.mintHi : C.slate300,
    });

    const hops = (at: number): boolean => ui.time - at < 90;
    const multHop = cascade !== null && hops(cascade.multAt);
    const pipHop = cascade !== null && hops(cascade.pipsAt);
    ui.text(mult, right, y - (multHop ? 1 : 0), { color: multHop ? C.bone100 : C.redHi, align: 'right' });
    ui.text('×', cross, y, { color: C.slate300, align: 'right' });
    ui.text(pips, pipsRight, y - (pipHop ? 1 : 0), { color: pipHop ? C.bone100 : C.ice, align: 'right' });
  }

  private drawDock(ui: Ui): void {
    const watched = this.view.heat.audit === 'watched_hands';
    const clicked = drawCheatDock(ui, this.view.cheats, 135, 115, {
      active: this.targeting?.slot ?? null,
      interactive: !this.seq.busy && this.run.phase === 'playing' && !watched,
      locked: watched,
    });
    if (clicked) this.clickCheat(clicked.slot);
  }

  private drawButtons(ui: Ui): void {
    const busy = this.seq.busy || this.clear !== null || this.run.phase !== 'playing';

    // Left column: BRIBE and BAG under the tray.
    const bribeBlocked = bribeBlocker(this.run);
    const bCost = bribeCost(this.view);
    const bribeBtn = ui.button('bribe', 'BRIBE', 89, 132, 42, 'gold', {
      disabled: busy || bribeBlocked !== null,
      nav: false,
    });
    ui.tip(bribeBtn, {
      anchor: { x: 89, y: 132, w: 42, h: 18 },
      title: 'Bribe',
      tag: '[P]',
      body: bribeBlocked ?? `Pay ^y$${bCost}^0 to vent 35% Heat. Once per round.`,
    });
    this.vfx.drawBadge(ui.g, `$${bCost}`, 'gold', 124, 123);
    if (bribeBtn.clicked) this.bribe();

    const bagBtn = ui.button('bag', 'BAG', 89, 154, 42, 'slate', {
      disabled: this.seq.busy,
      nav: false,
    });
    ui.tip(bagBtn, {
      anchor: { x: 89, y: 154, w: 42, h: 18 },
      title: 'Bag',
      tag: '[B]',
      body: 'Inspect every die in your bag and its face odds.',
    });
    if (bagBtn.clicked) this.openBag();

    const blocked = rollBlocker(this.run);
    const cost = rollCost(this.run);
    const roll = this.actionButton(ui, 'roll', 'ROLL', 138, 'vermilion', 'btn_roll_label', busy || blocked !== null);
    ui.tip(roll, {
      anchor: { x: 138, y: 154, w: 52, h: 18 },
      title: 'Roll',
      tag: '[R]',
      body: blocked ?? (this.run.rolled ? 'Reroll every unlocked die.' : 'Open the hand. This roll is free.'),
    });
    if (cost > 0) {
      this.vfx.drawBadge(ui.g, `$${cost}`, 'gold', 138, 148);
    }
    if (roll.clicked) this.roll();

    const keep = this.actionButton(ui, 'keep', 'KEEP', 206, 'mint', 'btn_keep_label', busy || !this.run.rolled);
    ui.tip(keep, {
      anchor: { x: 206, y: 154, w: 52, h: 18 },
      title: 'Keep',
      tag: '[SPACE]',
      body: 'Score the hand on the table.',
    });
    if (keep.clicked) this.keep();
  }

  private actionButton(
    ui: Ui,
    id: string,
    label: string,
    x: number,
    skin: 'vermilion' | 'mint' | 'gold',
    sprite: string,
    disabled: boolean,
    y = 154,
  ): ReturnType<Ui['region']> {
    const r = ui.region(id, { x, y, w: 52, h: 18 }, { disabled });
    if (disabled) {
      ui.panel('btn_slate_pressed', x, y, 52, 18);
      ui.text(label, x + 26, y + 6, { color: C.slate700, align: 'center', shadow: null });
    } else if (!r.hot && !r.held) {
      ui.sprite(sprite, x, y);
    } else {
      ui.panel(`btn_${skin}_${r.held ? 'pressed' : 'hover'}`, x, y, 52, 18);
      ui.text(label, x + 26, y + (r.held ? 7 : 5), { color: C.ink, align: 'center', shadow: null });
    }
    return r;
  }

  /** Compact chip pile tucked above BRIBE. */
  private drawChips(ui: Ui): void {
    const gold = this.view.gold;
    const pile: [string, number, number, number][] = [
      ['vermilion', 90, 111, 1],
      ['gold', 102, 113, 6],
      ['mint', 96, 117, 15],
    ];
    for (const [color, x, y, from] of pile) {
      if (gold >= from) ui.sprite(`chip_${color}_${gold >= from + 4 ? 'stack' : 'single'}`, x, y);
    }
  }

  private drawBanner(ui: Ui): void {
    const { banner } = this;
    if (!banner) return;
    const h = 26 + banner.lines.length * 10;
    const y = Math.round(TRAY.y + (TRAY.h - h) / 2);
    // Takes the taps on it, so none of them reaches the dice below.
    ui.region('banner', TRAY, { nav: false });
    ui.panel('panel_highlight_9s', TRAY.x, y, TRAY.w, h);
    ui.text(banner.title, TRAY.x + TRAY.w / 2, y + 9, {
      color: banner.boss ? C.redHi : C.goldHi,
      align: 'center',
    });
    banner.lines.forEach((line, i) => {
      ui.text(line, TRAY.x + TRAY.w / 2, y + 21 + i * 10, { align: 'center' });
    });
  }

  /** Mercury Vial: shows both resulting faces so the player never has to do the arithmetic. */
  private drawVialChoice(ui: Ui): void {
    const id = this.targeting?.dieId;
    if (id == null) return;
    const view = this.dieView(id);
    if (!view) return;
    ui.modal(() => {
      const [w, h] = [70, 46];
      const x = Math.round(Math.max(89, Math.min(311 - w, view.x + 12 - w / 2)));
      const y = 20;
      if (ui.popup('bend', { x, y, w, h })) {
        this.targeting = null;
        return;
      }
      for (const [delta, ox] of [[-1, 6], [1, 38]] as const) {
        const rect = { x: x + ox, y: y + 5, w: 26, h: 36 };
        const r = ui.region(delta < 0 ? 'bend-' : 'bend+', rect);
        const face = shiftFace(view.die.face, delta);
        ui.text(delta < 0 ? '-1' : '+1', rect.x + 13, rect.y + 2, {
          align: 'center',
          color: delta < 0 ? C.redHi : C.mintHi,
        });
        this.game.dice.static(ui.g, faceMaterial(view.die), face, rect.x + 1, rect.y + 11 - (r.hot ? 1 : 0));
        if (r.hot) ui.focusMark(rect.x + 3, rect.y + 13, 20, 20);
        if (r.clicked) this.bend(delta);
      }
    });
  }

  private pulseRelic(id: RelicId): void {
    const relic = activeRelic(this.view.relics, id);
    if (relic) this.relics.pulse(relic.uid);
  }

  // --- Small helpers ---------------------------------------------------------------------------

  private say(text: string, bad = false): void {
    this.message = { text, until: this.game.ui.time + 1500, bad };
  }

  private sound(name: SfxName): void {
    this.game.audio.play(name);
  }
}

/** Frame-rate independent ease toward a target, landing exactly on it. */
export function approach(value: number, target: number, dt: number, halfLife: number): number {
  const next = target + (value - target) * 0.5 ** (dt / halfLife);
  return Math.abs(next - target) < 0.5 ? target : next;
}

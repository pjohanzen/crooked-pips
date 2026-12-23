import { drawBar } from '../assets/nineSlice';
import { Actor, animDuration, drawAnim } from '../assets/spriteAnim';
import type { Mood, SfxName } from '../audio/soundEngine';
import {
  BOSSES,
  CHEATS,
  HANDS,
  MATERIALS,
  RELICS,
  STAKES,
  TOTAL_ROUNDS,
  roundDef,
} from '../engine/catalog';
import { cheatBlocker } from '../engine/cheats';
import { faceMaterial, shiftFace, slotMaterial } from '../engine/dice';
import { activeRelic, hasRelic } from '../engine/relics';
import {
  type HandPreview,
  applyAction,
  previewHand,
  rollBlocker,
  rollCost,
} from '../engine/runMachine';
import { formatMult } from '../engine/scoring';
import { VIEW_H, VIEW_W } from '../render/canvasHost';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import { VfxManager } from '../render/vfxManager';
import type { CheatId, Die, GameEvent, Payout, RelicId, RunAction, RunState, ScoreStep } from '../types';
import { type Game, formatNumber } from './game';
import { HandLevelsOverlay } from './handLevelsModal';
import { HelpOverlay } from './helpOverlay';
import { PauseOverlay } from './pauseOverlay';
import {
  ACT_TILES,
  RelicTray,
  dieTip,
  drawBackground,
  drawCheatDock,
  drawMiniDie,
} from './pieces';
import type { Scene } from './sceneManager';
import { type Script, Sequencer } from './sequencer';
import { ShopScene } from './shopScene';
import { SummaryScene } from './summaryScene';

const TRAY = { x: 89, y: 56, w: 222, h: 51 };
const DIE_Y = 70;
/** Labels over the dice start here and stack downward, so the running score above stays readable. */
const BADGE_Y = DIE_Y;
const HOST = { x: 258, y: 5 };
const HUSTLER = { x: 267, y: 124 };
const CHEAT_KEYS = ['z', 'x', 'c', 'v'];
const ROLL_STAGGER = 45;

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
  name: string;
  pips: number;
  mult: number;
  total: number | null;
  /** Time of the last change to each number, for the little hop. */
  pipsAt: number;
  multAt: number;
}

interface Targeting {
  slot: number;
  cheat: CheatId;
  /** Mercury Vial: the die picked, waiting for a direction. */
  dieId: number | null;
}

export class GameplayScene implements Scene {
  readonly mood: Mood;
  /** Engine truth. `view` is what the player has been shown so far. */
  private run: RunState;
  private view: RunState;
  private preview: HandPreview | null = null;
  private dice: DieView[] = [];
  private cascade: Cascade | null = null;
  private targeting: Targeting | null = null;
  private banner: { title: string; lines: string[]; boss: boolean } | null = null;
  private clear: { payout: Payout; t: number; ticks: number } | null = null;
  private message: { text: string; until: number; bad: boolean } | null = null;
  private shownScore: number;
  private shownGold: number;
  private rush = false;
  private bustBadge = false;
  private readonly seq = new Sequencer();
  private readonly vfx: VfxManager;
  private readonly host: Actor;
  private readonly hustler: Actor;
  private readonly relics: RelicTray;

  constructor(
    private readonly game: Game,
    run: RunState,
    fresh: boolean,
  ) {
    this.run = run;
    this.view = run;
    this.shownScore = run.score;
    this.shownGold = run.gold;
    this.vfx = new VfxManager(game.assets, game.font);
    this.relics = new RelicTray(game, false);
    const round = roundDef(run.round);
    this.host = new Actor(
      game.assets,
      round.boss === 'the_house' ? 'the_croupier_skull' : 'the_dealer',
    );
    this.hustler = new Actor(game.assets, 'the_hustler');
    this.mood = round.boss ? 'boss' : round.act === 1 ? 'table' : 'deep';
    this.syncDice(true);
    this.preview = previewHand(run);

    if (run.phase === 'round_clear' && run.payout) {
      this.clear = { payout: run.payout, t: 1e6, ticks: 9 };
    } else if (!run.rolled && run.score === 0 && run.stats.handsPlayed === 0) {
      this.seq.run(this.introduceRound(this.hexedId(run)));
      if (fresh && game.profile.runs === 0) game.scenes.open(new HelpOverlay(game));
    } else if (!run.rolled && run.score === 0 && run.handsLeft === 4) {
      this.seq.run(this.introduceRound(this.hexedId(run)));
    }
  }

  private hexedId(run: RunState): number | null {
    return run.dice.find((d) => d.hexedFrom)?.id ?? null;
  }

  // --- Frame -----------------------------------------------------------------------------------

  update(dt: number): void {
    this.host.update(dt);
    this.hustler.update(dt);
    this.vfx.shakeEnabled = this.game.settings.shake;
    const speed = this.game.settings.speed * (this.rush ? 5 : 1);
    const live = this.vfx.update(dt * speed);
    this.seq.update(live);
    if (!this.seq.busy) this.rush = false;

    this.updateDice(live);
    this.shownScore = approach(this.shownScore, this.view.score, dt * speed, 110);
    this.shownGold = approach(this.shownGold, this.view.gold, dt * speed, 90);
    if (this.clear) {
      this.clear.t += dt * speed;
      const tick = Math.min(4, Math.floor(this.clear.t / 260));
      if (tick > this.clear.ticks) {
        this.clear.ticks = tick;
        this.sound(tick === 4 ? 'buy' : 'coin');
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
    this.drawDice(ui);
    this.drawDock(ui);
    this.drawButtons(ui);
    this.drawChips(ui);
    if (this.bustBadge) this.vfx.drawBadge(g, 'BUST!', 'bad', TRAY.x + TRAY.w / 2, 76);
    if (this.banner) this.drawBanner(ui);
    this.vfx.drawOver(g);
    g.restore();

    if (this.clear) this.drawClear(ui, this.clear);
    this.drawVialChoice(ui);
    const action = this.relics.drawPopup(ui, this.view.relics) ?? moved;
    if (action?.type === 'move') {
      if (this.act({ type: 'MOVE_RELIC', slot: action.slot, to: action.to })) this.sound('lock');
    }
    ui.tipsEnabled = true;
    if (this.seq.busy && ui.input.pressed) this.rush = true;
  }

  // --- Input -----------------------------------------------------------------------------------

  private handleKeys(ui: Ui): void {
    if (this.game.scenes.hasOverlay) return;
    const { input } = ui;
    if (input.takeKey('h')) this.showHands();
    if (this.seq.busy) {
      if (input.hasKey(' ', 'Enter')) this.rush = true;
      return;
    }
    if (this.clear) {
      if (input.takeKey(' ', 'Enter')) this.collect();
      return;
    }
    if (this.relics.selected !== null) return;
    if (this.targeting?.dieId != null) {
      if (input.takeKey('-', '_')) this.bend(-1);
      else if (input.takeKey('+', '=')) this.bend(1);
      return;
    }
    for (let i = 0; i < 7; i++) {
      const view = this.dice[i];
      if (view && input.takeKey(String(i + 1))) this.clickDie(view.die.id);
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

  private roll(): void {
    this.targeting = null;
    this.act({ type: 'ROLL' });
  }

  private keep(): void {
    this.targeting = null;
    this.act({ type: 'KEEP' });
  }

  private collect(): void {
    if (this.act({ type: 'COLLECT' })) {
      const run = this.run;
      this.game.scenes.go(() => new ShopScene(this.game, run));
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

    // Locks must feel instant, so they never queue behind an animation.
    if (first?.type === 'locked' || first?.type === 'unlocked' || first?.type === 'relic_moved') {
      this.view = state;
      for (const event of events) this.showInstant(event);
      this.preview = previewHand(state);
      return true;
    }
    if (first?.type !== 'collected') this.seq.run(this.playEvents(events));
    return true;
  }

  private showInstant(event: GameEvent): void {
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
    if (events[0]?.type !== 'scored') this.view = this.run;
    this.preview = null;
    for (const event of events) yield* this.playEvent(event);
    this.view = this.run;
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
        yield* this.playCascade(event.result.steps, event.result.total, event.result.shatteredIds);
        break;
      case 'hand_started':
        this.view = this.run;
        this.syncDice();
        if (event.cursedId !== null) yield* this.playCurse(event.cursedId);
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

  private *introduceRound(cursedId: number | null): Script {
    const round = roundDef(this.run.round);
    const boss = round.boss ? BOSSES[round.boss] : null;
    this.banner = {
      title: boss ? `ROUND ${this.run.round} · ${boss.name}` : `ROUND ${this.run.round}`,
      lines: boss
        ? [...this.game.font.wrap(boss.text, 190), `Goal ^y${formatNumber(this.run.goal)}^0`]
        : [`Goal ^y${formatNumber(this.run.goal)}^0`],
      boss: boss !== null,
    };
    this.host.play(this.host.name === 'the_dealer' ? 'deal' : 'curse');
    yield 160;
    if (boss) {
      this.sound('jam');
      this.vfx.shake(2);
    }
    yield boss ? 2100 : 950;
    this.banner = null;
    if (cursedId !== null) yield* this.playCurse(cursedId);
  }

  private *playRoll(
    dieIds: number[],
    opening: boolean,
    jammedId: number | null,
    cost: number,
  ): Script {
    this.hustler.play('roll');
    if (opening && this.host.name === 'the_dealer') this.host.play('deal');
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

  private *playCascade(steps: ScoreStep[], total: number, shattered: number[]): Script {
    const { ui } = this.game;
    const [base, ...rest] = steps;
    if (!base) return;
    this.cascade = {
      name: base.label,
      pips: base.pips,
      mult: base.mult,
      total: null,
      pipsAt: ui.time,
      multAt: ui.time,
    };
    const cascade = this.cascade;
    let link = 0;
    this.game.audio.chime(link++);
    yield 380;

    for (const step of rest) {
      if (step.effect === 'total') break;
      if (step.pips !== cascade.pips) cascade.pipsAt = ui.time;
      if (step.mult !== cascade.mult) cascade.multAt = ui.time;
      cascade.pips = step.pips;
      cascade.mult = step.mult;
      this.showStep(step, link);
      if (step.effect === 'pips' || step.effect === 'mult_add' || step.effect === 'mult_mul') link++;
      if (step.gold > 0) this.view = { ...this.view, gold: this.view.gold + step.gold };
      // The chain accelerates so long combos build instead of dragging.
      yield Math.max(85, 270 * 0.93 ** link);
    }

    yield 180;
    cascade.total = total;
    const share = total / this.run.goal;
    this.view = { ...this.view, score: this.view.score + total };
    const center = TRAY.x + TRAY.w / 2;
    if (share >= 0.4) {
      this.sound('crit');
      this.vfx.play('vfx_crit_explosion', center, DIE_Y + 8);
      this.vfx.badge('CRIT!', 'mult', center, BADGE_Y, 900);
      this.vfx.burst(center, DIE_Y + 10, 26, [C.goldHi, C.redHi, C.gold, C.bone100], 110);
      this.vfx.hitstop(90);
      this.vfx.shake(Math.min(6, 2.5 + share * 2));
      this.host.play(this.host.name === 'the_dealer' ? 'lose' : 'curse');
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
    this.cascade = null;
  }

  private showStep(step: ScoreStep, link: number): void {
    const { source, effect, label } = step;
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
    if (view && source.kind === 'die') x = view.x + 12;

    switch (effect) {
      case 'pips':
        if (view) this.pop(view);
        this.vfx.badge(label, 'pips', x, y);
        this.game.audio.chime(link);
        break;
      case 'mult_add':
        this.vfx.badge(label, 'mult', x, y);
        this.game.audio.chime(link, true);
        break;
      case 'mult_mul':
        if (view) this.pop(view);
        this.vfx.badge(label, 'mult', x, y);
        this.vfx.play('vfx_sparkle_burst', x, source.kind === 'relic' ? y - 12 : DIE_Y + 12);
        this.game.audio.chime(link, true);
        this.vfx.hitstop(45);
        this.vfx.shake(1.8);
        break;
      case 'gold':
        this.vfx.badge(label, 'gold', x, y);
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
        this.vfx.badge(label, 'good', x, y);
        this.sound('relic');
        break;
      case 'skull_bad':
        if (view) this.vfx.play('vfx_curse_smoke', view.x + 12, DIE_Y + 8);
        this.vfx.badge(label, 'curse', x, y);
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
        this.vfx.badge(label, 'good', x, y);
        this.game.audio.chime(link, true);
        this.vfx.hitstop(45);
        this.vfx.shake(1.8);
        break;
      case 'base':
      case 'total':
        break;
    }
  }

  private *playCurse(dieId: number): Script {
    if (this.host.name === 'the_croupier_skull') this.host.play('curse');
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
    this.host.play('lose', null);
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
    this.clear = { payout, t: 0, ticks: 0 };
    this.game.ui.focusId = 'collect';
  }

  private *playVictory(): Script {
    this.view = this.run;
    this.host.play('defeated', null);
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
    this.host.play(this.host.name === 'the_dealer' ? 'win' : 'curse', this.host.name === 'the_dealer' ? null : 'idle');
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
    this.game.scenes.go(() => new SummaryScene(this.game, run));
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
    const gap = Math.min(42, Math.floor(212 / count));
    return Math.round(TRAY.x + (TRAY.w - (gap * (count - 1) + 24)) / 2 + index * gap);
  }

  private updateDice(dt: number): void {
    this.dice.forEach((view, i) => {
      view.x = approach(view.x, this.slotX(i, this.dice.length), dt, 60);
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
    this.dice.forEach((view, i) => {
      const { die, mode, t } = view;
      const x = Math.round(view.x);
      const aimed =
        this.targeting !== null &&
        CHEATS[this.targeting.cheat].target === 'die' &&
        this.targeting.dieId === null;
      const rect = { x: x - 3, y: DIE_Y - 4, w: 30, h: 34 };
      const r = ui.region(`tray${i}`, rect, { disabled: this.seq.busy, nav: false });
      if (r.clicked) this.clickDie(die.id);
      if (mode === 'rest' || mode === 'pop') {
        ui.tip(r, dieTip(die, this.view.relics, { x, y: DIE_Y - 2, w: 24, h: 26 }));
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
        if (die.locked) sprites.drawLock(g, material, face, ui.time + i * 90, x, y);
        else {
          const lift = !this.view.rolled && !this.seq.busy ? Math.round(Math.sin(ui.time / 260 + i * 0.9)) : 0;
          sprites.static(g, material, face, x, y - (r.hot ? 1 : 0) + lift);
        }
      }
      if (mode === 'gone' || mode === 'shatter' || mode === 'roll') return;
      this.drawMarks(ui, die, x, y);

      if (showNext && !die.locked) drawMiniDie(ui, slotMaterial(die, die.next), die.faces[die.next].value, x + 8, DIE_Y - 9);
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
  }

  private drawMarks(ui: Ui, die: Die, x: number, y: number): void {
    const { g } = ui;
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
    const boss = roundDef(this.view.round).boss;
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
    const boss = roundDef(run.round).boss;
    const label = { color: C.slate100, align: 'center' as const };

    ui.text('ROUND', cx, 14, { align: 'center' });
    ui.text(`${run.round} / ${TOTAL_ROUNDS}`, cx, 24, { color: C.goldHi, align: 'center' });
    ui.sprite(`stake_${run.stake}`, 10, 15);
    const medal = ui.region('stake', { x: 10, y: 15, w: 16, h: 16 }, { disabled: true, nav: false });
    ui.tip(medal, {
      anchor: { x: 10, y: 15, w: 16, h: 16 },
      title: STAKES[run.stake].name,
      body: STAKES[run.stake].text,
    });
    if (boss) {
      const rect = { x: 62, y: 16, w: 14, h: 14 };
      ui.sprite('icon_skull', 63, 17);
      const r = ui.region('boss', rect, { disabled: true, nav: false });
      ui.tip(r, { anchor: rect, title: BOSSES[boss].name, body: BOSSES[boss].text, titleColor: C.redHi });
    }
    ui.rule(14, 35, 58);

    ui.text('GOAL', cx, 40, label);
    ui.text(formatCompact(run.goal), cx, 50, { align: 'center' });
    ui.rule(14, 61, 58);
    ui.text('SCORE', cx, 65, label);
    ui.text(formatCompact(this.shownScore), cx, 75, { color: C.goldHi, align: 'center' });
    const ratio = this.shownScore / run.goal;
    const fill = ratio >= 1 ? 'bar_fill_mint' : boss ? 'bar_fill_violet' : 'bar_fill_gold';
    drawBar(ui.g, ui.assets.sprite('bar_frame_64x10'), ui.assets.sprite(fill), 11, 87, ratio);
    ui.rule(14, 100, 58);

    // Hands as hearts: running out of them is what ends a run.
    const hearts = Math.max(4, run.handsLeft);
    for (let i = 0; i < hearts; i++) {
      ui.sprite(i < run.handsLeft ? 'icon_heart_full' : 'icon_heart_empty', cx - hearts * 6.5 + i * 13, 103);
    }
    const hands = ui.region('hands-left', { x: 12, y: 102, w: 62, h: 13 }, { disabled: true, nav: false });
    ui.tip(hands, {
      anchor: { x: 12, y: 102, w: 62, h: 13 },
      title: `Hands left: ${run.handsLeft}`,
      body: 'Each Keep spends one. None left below the goal is a Bust.',
    });
    ui.text('ROLLS', 13, 119, { color: C.slate100 });
    ui.text(String(run.rerollsLeft), 60, 119, { align: 'right' });
    ui.sprite('icon_die_mini', 62, 116);
    ui.rule(14, 130, 58);

    this.drawMultBox(ui, cx);
    // After the flames, so gold earned mid-combo can be read through them.
    const outline = this.cascade !== null;
    ui.text('GOLD', 13, 135, { color: C.slate100, outline });
    ui.text(`$${Math.round(this.shownGold)}`, 73, 135, { color: C.goldHi, align: 'right', outline });
  }

  private drawMultBox(ui: Ui, cx: number): void {
    const { g } = ui;
    const mult = this.cascade?.mult ?? this.preview?.mult ?? 0;
    const hot = this.cascade !== null && mult >= 8;
    if (hot) {
      const flame = ui.assets.anim('vfx_mult_flame_loop');
      drawAnim(g, flame, ui.time, 11, 128);
      drawAnim(g, flame, ui.time + 250, 27, 126);
      drawAnim(g, flame, ui.time + 500, 43, 128);
    }
    g.fillStyle = C.ink;
    g.fillRect(14, 151, 58, 17);
    g.fillStyle = C.red;
    g.fillRect(15, 152, 56, 15);
    g.fillStyle = C.blood;
    g.fillRect(16, 153, 54, 13);
    const hop = this.cascade && ui.time - this.cascade.multAt < 90 ? 1 : 0;
    ui.text(mult ? `×${formatMult(mult)}` : '-', cx, 156 - hop, {
      color: hop ? C.bone100 : C.goldHi,
      align: 'center',
    });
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
    ui.text(p.name, rect.x + 7, y, { color: C.goldHi });
    ui.text(`^b${p.pips}^0 × ^r${formatMult(p.mult)}^0`, rect.x + rect.w - 7, y, {
      color: C.slate300,
      align: 'right',
    });
    ui.tip(r, {
      anchor: rect,
      title: p.name,
      body: 'Your dice and relics add to this once you ^yKeep^0. Click for all hands.',
    });
  }

  private drawCascadeLine(ui: Ui, c: Cascade, x: number, y: number, w: number): void {
    if (c.total !== null) {
      ui.text(`+${formatNumber(c.total)}`, x + w / 2, y, { color: C.goldHi, align: 'center' });
      return;
    }
    const pips = formatCompact(c.pips);
    const mult = formatMult(c.mult);
    const right = x + w - 7;
    const multWidth = this.game.font.measure(mult);
    const numbers = this.game.font.measure(`${pips} × ${mult}`);
    // Long combos need the room more than the hand's name does.
    if (this.game.font.measure(c.name) + numbers + 8 <= w - 14) ui.text(c.name, x + 7, y, { color: C.goldHi });
    const pipHop = ui.time - c.pipsAt < 90 ? 1 : 0;
    const multHop = ui.time - c.multAt < 90 ? 1 : 0;
    ui.text(mult, right, y - multHop, { color: multHop ? C.bone100 : C.redHi, align: 'right' });
    ui.text('×', right - multWidth - 7, y, { color: C.slate300, align: 'right' });
    ui.text(pips, right - multWidth - 19, y - pipHop, {
      color: pipHop ? C.bone100 : C.ice,
      align: 'right',
    });
  }

  private drawDock(ui: Ui): void {
    const clicked = drawCheatDock(ui, this.view.cheats, 135, 115, {
      active: this.targeting?.slot ?? null,
      interactive: !this.seq.busy && this.run.phase === 'playing',
    });
    if (clicked) this.clickCheat(clicked.slot);
  }

  private drawButtons(ui: Ui): void {
    const busy = this.seq.busy || this.clear !== null || this.run.phase !== 'playing';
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

  /** A little pile that grows with your gold. */
  private drawChips(ui: Ui): void {
    const gold = this.view.gold;
    const pile: [string, number, number, number][] = [
      ['vermilion', 92, 131, 1],
      ['gold', 108, 135, 6],
      ['mint', 96, 145, 12],
      ['violet', 112, 149, 20],
      ['ivory', 98, 159, 30],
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
    ui.panel('panel_highlight_9s', TRAY.x, y, TRAY.w, h);
    ui.text(banner.title, TRAY.x + TRAY.w / 2, y + 9, {
      color: banner.boss ? C.redHi : C.goldHi,
      align: 'center',
    });
    banner.lines.forEach((line, i) => {
      ui.text(line, TRAY.x + TRAY.w / 2, y + 21 + i * 10, { align: 'center' });
    });
  }

  private drawClear(ui: Ui, clear: { payout: Payout; t: number }): void {
    const { payout, t } = clear;
    const [x, y, w] = [89, 36, 164];
    ui.modal(() => {
      ui.panel('panel_highlight_9s', x, y, w, 114);
      ui.text('ROUND CLEAR!', x + w / 2, y + 9, { color: C.goldHi, align: 'center' });
      ui.rule(x + 8, y + 20, w - 16, C.slate500);
      const rows: [string, string, number][] = [
        ['Payout', 'icon_star', payout.base],
        [`Hands left`, 'icon_heart_full', payout.hands],
        ['Interest', 'icon_coin', payout.interest],
      ];
      rows.forEach(([label, icon, value], i) => {
        if (t < (i + 1) * 260) return;
        ui.sprite(icon, x + 10, y + 24 + i * 14);
        ui.text(label, x + 26, y + 27 + i * 14, { color: C.bone500 });
        ui.text(`$${value}`, x + w - 12, y + 27 + i * 14, { color: C.goldHi, align: 'right' });
      });
      if (t >= 4 * 260) {
        ui.rule(x + 8, y + 68, w - 16);
        ui.text('Total', x + 26, y + 73);
        ui.text(`$${payout.total}`, x + w - 12, y + 73, { color: C.goldHi, align: 'right' });
      }
      const shop = this.actionButton(ui, 'collect', 'SHOP', x + 56, 'gold', 'btn_shop_label', false, y + 88);
      if (shop.clicked) this.collect();
    });
  }

  /** Mercury Vial: shows both resulting faces so the player never has to do the arithmetic. */
  private drawVialChoice(ui: Ui): void {
    const id = this.targeting?.dieId;
    if (id == null) return;
    const view = this.dieView(id);
    if (!view) return;
    ui.modal(() => {
      if (ui.region('bend-cancel', { x: 0, y: 0, w: VIEW_W, h: VIEW_H }, { nav: false }).clicked) {
        this.targeting = null;
      }
      const [w, h] = [70, 46];
      const x = Math.round(Math.max(89, Math.min(311 - w, view.x + 12 - w / 2)));
      const y = 20;
      ui.panel('panel_highlight_9s', x, y, w, h);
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

// Referenced by tests to make sure every material and relic has copy the tooltips can show.
export const TOOLTIP_SOURCES = { MATERIALS, RELICS, HANDS };

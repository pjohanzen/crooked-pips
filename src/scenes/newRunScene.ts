import type { Mood } from '../audio/soundEngine';
import { type DeckDef, DECKS, DECK_ORDER, STAKES, STAKE_ORDER } from '../engine/catalog';
import { currentStreak, dailyKey, dailyRecord, dailySetup } from '../engine/dailyRun';
import { unlockedDecks } from '../engine/metaProfile';
import { SEED_LENGTH, normaliseSeed } from '../engine/rng';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Rect, Tooltip } from '../render/tooltipRenderer';
import type { Ui } from '../render/ui';
import type { DeckId, StakeId } from '../types';
import type { Game } from './game';
import { shortDate } from './dailyText';
import { startDaily, startRun } from './flow';
import { MainMenuScene } from './mainMenuScene';
import { cheatTip, drawBackground, drawCheat, drawFrameBands, drawRelic, relicTip } from './pieces';
import type { Scene } from './sceneManager';
import { shade } from './shade';

const CARD_W = 64;
const CARD_H = 76;
const CARD_Y = 18;
const cardX = (i: number): number => 20 + i * 72;
const FAN_FACES = [5, 3, 6, 2, 4, 1] as const;

/** What a card stands for: a deck, or today's Daily. */
export type RunChoice = DeckId | 'daily';
const CHOICES: readonly RunChoice[] = [...DECK_ORDER, 'daily'];
const PER_PAGE = 4;
const PAGES = Math.ceil(CHOICES.length / PER_PAGE);

/** How far a finger or the mouse travels, in logical pixels, before it turns the page. */
const SWIPE = 24;
/** Beyond this a press on a card was no tap. */
const TAP_SLOP = 12;

export class NewRunScene implements Scene {
  readonly mood: Mood = 'menu';
  private stake: StakeId = 'ivory';
  private seed = '';
  private editing = false;
  private page: number;
  /** The pointer went down on the row of cards and is still down. */
  private swiping = false;
  /** Read once per frame, so the Daily on screen is the one that starts, also at midnight. */
  private today = dailyKey(new Date());
  /** Starting any run drops the saved one, which is easy to forget on the way to the Daily. */
  private readonly hasRun: boolean;

  constructor(
    private readonly game: Game,
    private choice: RunChoice = 'street_hustler',
  ) {
    this.hasRun = game.save.loadRun() !== null;
    this.page = Math.floor(CHOICES.indexOf(choice) / PER_PAGE);
    game.ui.focusId = `deck-${choice}`;
  }

  update(): void {}

  back(): void {
    if (this.editing) this.editing = false;
    else this.game.scenes.go(() => new MainMenuScene(this.game));
  }

  draw(ui: Ui): void {
    this.today = dailyKey(new Date());
    this.readSeed(ui);
    const tapped = this.readSwipe(ui);
    if (ui.input.takeKey('q')) this.turnPage(ui, -1);
    else if (ui.input.takeKey('e')) this.turnPage(ui, 1);

    drawBackground(ui, 'bg_navy_diamond_tile');
    drawFrameBands(ui);
    ui.text(this.hasRun ? 'NEW RUN ^r· ENDS YOUR SAVED RUN' : 'NEW RUN', 160, 7, { align: 'center', color: C.goldHi });
    ui.text(`${this.page + 1}/${PAGES}`, 299, 7, { align: 'right', color: C.slate300 });
    const first = this.page * PER_PAGE;
    CHOICES.slice(first, first + PER_PAGE).forEach((choice, i) => this.drawCard(ui, choice, cardX(i), tapped));
    this.drawSteppers(ui);

    if (this.locked) this.drawLockedPanel(ui, DECKS[this.deck]);
    else {
      this.drawDeckPanel(ui);
      this.drawStakePanel(ui);
    }
    this.drawFooter(ui);
  }

  /** The deck a run would start with. */
  private get deck(): DeckId {
    return this.choice === 'daily' ? dailySetup(this.today).deck : this.choice;
  }

  private get locked(): boolean {
    return this.choice !== 'daily' && !this.isOpen(this.choice);
  }

  private isOpen(deck: DeckId): boolean {
    return unlockedDecks(this.game.profile.meta).includes(deck);
  }

  // --- Pages -----------------------------------------------------------------------------------

  private turnPage(ui: Ui, step: -1 | 1): void {
    const page = this.page + step;
    if (page < 0 || page >= PAGES) return;
    // The keyboard was on something that leaves with the page.
    if (ui.focusId?.startsWith('deck-') || ui.focusId?.startsWith('page-')) {
      ui.focusId = `deck-${CHOICES[page * PER_PAGE + (step > 0 ? 0 : PER_PAGE - 1)]!}`;
    }
    this.page = page;
  }

  /** Turns the page on a swipe over the cards. Returns whether a press that ends now was a tap. */
  private readSwipe(ui: Ui): boolean {
    const { input } = ui;
    const { pressedAt, releasedAt } = input;
    if (input.pressed) this.swiping = pressedAt.y >= CARD_Y && pressedAt.y < CARD_Y + CARD_H;
    else if (!input.down && !input.released) this.swiping = false;
    if (!input.released) return true;
    const dx = releasedAt.x - pressedAt.x;
    const dy = releasedAt.y - pressedAt.y;
    if (this.swiping && Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy)) this.turnPage(ui, dx < 0 ? 1 : -1);
    this.swiping = false;
    return Math.hypot(dx, dy) <= TAP_SLOP;
  }

  private drawSteppers(ui: Ui): void {
    const y = CARD_Y + CARD_H / 2;
    for (const { id, sprite, step, x, shown } of [
      { id: 'page-prev', sprite: 'stepper_left', step: -1, x: 3, shown: this.page > 0 },
      { id: 'page-next', sprite: 'stepper_right', step: 1, x: 303, shown: this.page < PAGES - 1 },
    ] as const) {
      if (!shown) continue;
      // Taller than the arrow and out to the edge: a finger needs more than 14 pixels.
      const r = ui.region(id, { x: x - 3, y: y - 18, w: 20, h: 36 });
      ui.sprite(`${sprite}_${r.hot ? 'hover' : 'normal'}`, x, y - 7);
      if (r.hot && ui.focusVisible) ui.focusMark(x, y - 7, 14, 14);
      if (r.clicked) this.turnPage(ui, step);
    }
  }

  // --- Cards -----------------------------------------------------------------------------------

  private drawCard(ui: Ui, choice: RunChoice, x: number, tapped: boolean): void {
    const rect = { x, y: CARD_Y, w: CARD_W, h: CARD_H };
    const r = ui.region(`deck-${choice}`, rect);
    const selected = this.choice === choice;
    const y = CARD_Y - (r.hot && !selected ? 1 : 0);
    ui.sprite(selected ? 'mode_card_selected' : 'mode_card_normal', x, y);
    if (choice === 'daily') this.drawDailyFace(ui, x, y);
    else this.drawDeckFace(ui, choice, x, y, selected);
    if (r.hot && ui.focusVisible) ui.focusMark(x, y, CARD_W, CARD_H);
    if (r.clicked && tapped) this.choice = choice;
  }

  private drawDeckFace(ui: Ui, id: DeckId, x: number, y: number, selected: boolean): void {
    const def = DECKS[id];
    const open = this.isOpen(id);

    // Fan the dice so every one shows its material and a different face.
    const pitch = def.dice.length > 5 ? 7 : 8;
    const left = x + Math.floor((CARD_W - 24 - (def.dice.length - 1) * pitch) / 2);
    def.dice.forEach((material, i) => {
      const lift = selected && open ? Math.round(Math.sin(ui.time / 220 + i * 0.8)) : 0;
      this.game.dice.static(ui.g, material, FAN_FACES[i]!, left + i * pitch, y + 17 + lift);
    });

    if (open) this.drawStart(ui, def, x, y);
    else {
      shade(ui, { x: x + 3, y: y + 16, w: CARD_W - 6, h: CARD_H - 19 });
      ui.sprite('panel_slot_locked', x + 20, y + 39);
      // The outline of the lock is ink and would vanish in the dark slot.
      ui.g.fillStyle = C.slate700;
      ui.g.fillRect(x + 23, y + 42, 18, 18);
      ui.sprite('icon_lock_closed', x + 26, y + 45);
    }
    ui.text(`$${def.gold}`, x + 32, y + 63, { align: 'center', color: open ? C.goldHi : C.slate500 });
    const color = selected ? C.goldHi : open ? C.slate100 : C.slate500;
    ui.text(def.short, x + 32, y + 5, { align: 'center', color });
  }

  /** What the deck brings along, or what makes it different when it brings nothing. */
  private drawStart(ui: Ui, def: DeckDef, x: number, y: number): void {
    const count = def.relics.length + def.cheats.length;
    if (count === 0) {
      const note = def.freeForges > 0 ? [`${def.freeForges} free`, 'forge'] : [`${def.hands} hands`];
      note.forEach((line, i) => {
        ui.text(line, x + 32, y + (note.length > 1 ? 43 : 48) + i * 9, { align: 'center', color: C.mintHi });
      });
      return;
    }
    let ix = x + 33 - count * 13;
    const slot = (draw: () => void): void => {
      ui.sprite('panel_slot_empty', ix, y + 39);
      draw();
      ix += 26;
    };
    for (const relic of def.relics) slot(() => drawRelic(this.game, relic, null, ix, y + 39));
    for (const cheat of def.cheats) slot(() => drawCheat(ui, cheat, ix, y + 39));
  }

  private drawDailyFace(ui: Ui, x: number, y: number): void {
    const cx = x + 32;
    const { deck, stake } = dailySetup(this.today);
    const record = dailyRecord(this.game.profile.daily, this.today);
    ui.text('DAILY', cx, y + 5, { align: 'center', color: C.goldHi });
    ui.text(shortDate(this.today), cx, y + 18, { align: 'center', color: C.bone100 });
    ui.text(DECKS[deck].short, cx, y + 28, { align: 'center', color: C.slate100 });
    ui.sprite(`stake_${stake}`, cx - 8, y + 37);
    if (record?.cleared) ui.sprite('icon_check', cx - 1, y + 43);
    const status = record ? [formatCompact(record.bestScore), `Round ${record.roundReached}`] : ['Not yet', 'played'];
    status.forEach((line, i) => {
      ui.text(line, cx, y + 55 + i * 9, { align: 'center', color: record && i === 0 ? C.goldHi : C.slate300 });
    });
  }

  // --- Panels ----------------------------------------------------------------------------------

  private drawDeckPanel(ui: Ui): void {
    const def = DECKS[this.deck];
    const rect = { x: 20, y: 97, w: 124, h: 56 };
    ui.panel('panel_dark_9s', rect.x, rect.y, rect.w, rect.h);
    ui.text(def.name, 27, 104, { color: C.goldHi });
    this.game.font.wrap(def.text, 112).forEach((line, i) => {
      ui.text(line, 27, 116 + i * 9, { color: C.bone500 });
    });
    // Name what the deck starts with, so the card icons never need decoding.
    const tip = startTip(def, rect);
    const r = ui.region('deck-info', rect, { disabled: true, nav: false });
    if (tip) ui.tip(r, tip);
  }

  /** A locked deck cannot start, so what opens it takes the place of the stakes. */
  private drawLockedPanel(ui: Ui, def: DeckDef): void {
    ui.panel('panel_dark_9s', 20, 97, 280, 56);
    ui.text(def.name, 27, 104, { color: C.goldHi });
    ui.text('LOCKED', 293, 104, { color: C.redHi, align: 'right' });
    this.game.font.wrap(def.text, 266).forEach((line, i) => {
      ui.text(line, 27, 115 + i * 9, { color: C.bone500 });
    });
    ui.rule(27, 134, 266);
    ui.sprite('icon_lock_closed', 26, 136);
    ui.text(def.unlock?.text ?? '', 41, 139, { color: C.mintHi });
  }

  private drawStakePanel(ui: Ui): void {
    const daily = this.choice === 'daily';
    const current = daily ? dailySetup(this.today).stake : this.stake;
    const def = STAKES[current];
    ui.panel('panel_dark_9s', 148, 97, 152, 56);
    const beaten = this.game.profile.cleared[this.deck];
    // The Daily comes with its stake: there is nothing else to pick.
    (daily ? [current] : STAKE_ORDER).forEach((id, i) => {
      const rect = { x: (daily ? 195 : 216) + i * 20, y: 100, w: 18, h: 16 };
      const r = ui.region(`stake-${id}`, rect, { disabled: daily, nav: !daily });
      const active = current === id;
      ui.sprite(`stake_${id}`, rect.x + 1, rect.y - (r.hot && !active ? 1 : 0));
      if (active && !daily) ui.focusMark(rect.x + 1, rect.y + 1, 16, 14);
      if (!daily && beaten.includes(id)) ui.sprite('icon_check', rect.x + 8, rect.y + 6);
      if (r.clicked) this.stake = id;
      ui.tip(r, { anchor: rect, title: STAKES[id].name, body: STAKES[id].text });
    });
    if (daily) {
      const streak = currentStreak(this.game.profile.daily, this.today);
      ui.text(`Streak ${formatCompact(streak)}`, 293, 104, { color: streak > 0 ? C.goldHi : C.slate300, align: 'right' });
    }
    ui.text(def.name.split(' ')[0]!, 155, 104, { color: C.goldHi });
    this.game.font.wrap(def.text, 140).forEach((line, i) => {
      ui.text(line, 155, 118 + i * 8, { color: C.bone500 });
    });
  }

  private drawFooter(ui: Ui): void {
    const back = ui.utilButton('back', 'back', 20, 156);
    if (back.clicked) this.back();

    ui.text('SEED', 46, 162, { color: C.slate300 });
    if (this.choice === 'daily') this.drawDailySeed(ui);
    else this.drawSeedField(ui);
    this.drawStartButton(ui);
  }

  private drawDailySeed(ui: Ui): void {
    this.editing = false;
    const rect = { x: 74, y: 156, w: 66, h: 18 };
    const r = ui.region('seed', rect, { disabled: true, nav: false });
    ui.panel('panel_dark_9s', rect.x, rect.y, rect.w, rect.h);
    ui.text("TODAY'S", rect.x + 33, 162, { color: C.goldHi, align: 'center' });
    ui.sprite('icon_lock_closed', 144, 159);
    ui.tip(r, { anchor: rect, title: "Today's seed", body: 'The same dice for everyone, all day. It cannot be changed.' });
  }

  private drawSeedField(ui: Ui): void {
    const rect = { x: 74, y: 156, w: 66, h: 18 };
    const field = ui.region('seed', rect);
    ui.panel(this.editing ? 'panel_highlight_9s' : 'panel_dark_9s', rect.x, rect.y, rect.w, rect.h);
    if (field.hot && !this.editing) ui.focusMark(rect.x, rect.y, rect.w, rect.h);
    const caret = this.editing && Math.floor(ui.time / 400) % 2 === 0 && this.seed.length < SEED_LENGTH;
    if (this.seed || this.editing) ui.text(this.seed + (caret ? '_' : ''), rect.x + 9, 162);
    else ui.text('RANDOM', rect.x + 33, 162, { color: C.slate500, align: 'center' });
    ui.tip(field, {
      anchor: rect,
      title: 'Run seed',
      body: 'Same seed, deck and stake: same dice. Leave empty for a random run.',
    });
    if (field.clicked) {
      this.editing = true;
      ui.focusId = 'seed';
    } else if (ui.input.pressed && !field.hot) this.editing = false;
    if (this.seed) {
      const clear = ui.region('seed-clear', { x: 143, y: 158, w: 14, h: 14 });
      ui.sprite('icon_cross', 144, 159);
      if (clear.hot) ui.focusMark(144, 159, 12, 12);
      if (clear.clicked) this.seed = '';
    }
  }

  private drawStartButton(ui: Ui): void {
    const { game, choice } = this;
    const rect = { x: 188, y: 156, w: 112, h: 18 };
    if (choice !== 'daily' && this.locked) {
      const r = ui.button('start', 'DECK LOCKED', rect.x, rect.y, rect.w, 'mint', { disabled: true });
      ui.tip(r, { anchor: rect, title: 'Still locked', body: DECKS[choice].unlock?.text ?? '' });
      return;
    }
    const daily = choice === 'daily';
    const start = ui.button('start', daily ? 'PLAY DAILY' : 'START RUN', rect.x, rect.y, rect.w, daily ? 'gold' : 'mint');
    if (start.hot) ui.menuCursors(rect.x, rect.y, rect.w);
    if (!start.clicked) return;
    if (daily) startDaily(game, this.today);
    else startRun(game, choice, this.stake, this.seed);
  }

  private readSeed(ui: Ui): void {
    ui.navEnabled = !this.editing;
    if (!this.editing) return;
    const { input } = ui;
    // A gamepad cannot type: a direction leaves the field again.
    if (input.takePad('ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight')) this.editing = false;
    if (input.pasted) this.seed = normaliseSeed(input.pasted);
    for (const { key } of input.keys) {
      if (key === 'Backspace') this.seed = this.seed.slice(0, -1);
      else if (key === 'Enter' || key === 'Tab') this.editing = false;
      else if (key.length === 1) this.seed = normaliseSeed(this.seed + key);
    }
    input.keys = [];
  }
}

/** The relic or cheat a deck starts with. More than one share a tooltip. */
function startTip(def: DeckDef, anchor: Rect): Tooltip | null {
  const tips = [
    ...def.relics.map((id) => relicTip({ id, edition: null }, anchor)),
    ...def.cheats.map((id) => cheatTip(id, anchor)),
  ];
  if (tips.length < 2) return tips[0] ?? null;
  return { anchor, title: 'Starts with', body: tips.map((tip) => `^v${tip.title}:^0 ${tip.body}`).join('\n') };
}

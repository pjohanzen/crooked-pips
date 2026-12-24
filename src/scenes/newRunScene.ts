import type { Mood } from '../audio/soundEngine';
import { DECKS, DECK_ORDER, STAKES, STAKE_ORDER } from '../engine/catalog';
import { SEED_LENGTH, normaliseSeed } from '../engine/rng';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { DeckId, StakeId } from '../types';
import type { Game } from './game';
import { startRun } from './flow';
import { MainMenuScene } from './mainMenuScene';
import { cheatTip, drawBackground, drawCheat, drawFrameBands, drawRelic, relicTip } from './pieces';
import type { Scene } from './sceneManager';

const CARD_W = 64;
const CARD_Y = 18;
const cardX = (i: number): number => 20 + i * 72;

export class NewRunScene implements Scene {
  readonly mood: Mood = 'menu';
  private deck: DeckId = 'street_hustler';
  private stake: StakeId = 'ivory';
  private seed = '';
  private editing = false;

  constructor(private readonly game: Game) {
    game.ui.focusId = `deck-${this.deck}`;
  }

  update(): void {}

  back(): void {
    if (this.editing) this.editing = false;
    else this.game.scenes.go(() => new MainMenuScene(this.game));
  }

  draw(ui: Ui): void {
    this.readSeed(ui);
    drawBackground(ui, 'bg_navy_diamond_tile');
    drawFrameBands(ui);
    ui.text('NEW RUN', 160, 7, { align: 'center', color: C.goldHi });
    // TODO(v2.5 m2): pages for all seven decks.
    DECK_ORDER.slice(0, 4).forEach((id, i) => this.drawCard(ui, id, cardX(i)));
    this.drawDeckPanel(ui);
    this.drawStakePanel(ui);
    this.drawFooter(ui);
  }

  private drawCard(ui: Ui, id: DeckId, x: number): void {
    const def = DECKS[id];
    const rect = { x, y: CARD_Y, w: CARD_W, h: 76 };
    const r = ui.region(`deck-${id}`, rect);
    const selected = this.deck === id;
    const y = CARD_Y - (r.hot && !selected ? 1 : 0);
    ui.sprite(selected ? 'mode_card_selected' : 'mode_card_normal', x, y);
    if (r.hot && ui.focusVisible) ui.focusMark(x, y, CARD_W, 76);
    ui.text(def.short, x + 32, y + 5, { align: 'center', color: selected ? C.goldHi : C.slate100 });

    // Fan the five dice so every one shows its material and a different face.
    def.dice.forEach((material, i) => {
      const lift = selected ? Math.round(Math.sin(ui.time / 220 + i * 0.8)) : 0;
      this.game.dice.static(ui.g, material, ([5, 3, 6, 2, 4] as const)[i]!, x + 4 + i * 8, y + 17 + lift);
    });

    const relic = def.relics[0];
    const cheat = def.cheats[0];
    const items = (relic ? 1 : 0) + (cheat ? 1 : 0);
    let ix = x + 32 - items * 13;
    if (relic) {
      ui.sprite('panel_slot_empty', ix, y + 39);
      drawRelic(this.game, relic, null, ix, y + 39);
      ix += 26;
    }
    if (cheat) {
      ui.sprite('panel_slot_empty', ix, y + 39);
      drawCheat(ui, cheat, ix, y + 39);
    }
    ui.text(`$${def.gold}`, x + 32, y + 63, { align: 'center', color: C.goldHi });
    if (r.clicked) this.deck = id;
  }

  private drawDeckPanel(ui: Ui): void {
    const def = DECKS[this.deck];
    ui.panel('panel_dark_9s', 20, 97, 124, 56);
    ui.text(def.name, 27, 104, { color: C.goldHi });
    this.game.font.wrap(def.text, 112).forEach((line, i) => {
      ui.text(line, 27, 116 + i * 9, { color: C.bone500 });
    });
    // Name what the deck starts with, so the card icons never need decoding.
    const rect = { x: 20, y: 97, w: 124, h: 56 };
    const r = ui.region('deck-info', rect, { disabled: true, nav: false });
    const relic = def.relics[0];
    const cheat = def.cheats[0];
    if (relic) ui.tip(r, relicTip({ id: relic, edition: null }, rect));
    else if (cheat) ui.tip(r, cheatTip(cheat, rect));
  }

  private drawStakePanel(ui: Ui): void {
    const def = STAKES[this.stake];
    ui.panel('panel_dark_9s', 148, 97, 152, 56);
    const beaten = this.game.profile.cleared[this.deck];
    STAKE_ORDER.forEach((id, i) => {
      const rect = { x: 216 + i * 20, y: 100, w: 18, h: 16 };
      const r = ui.region(`stake-${id}`, rect);
      const active = this.stake === id;
      ui.sprite(`stake_${id}`, rect.x + 1, rect.y - (r.hot && !active ? 1 : 0));
      if (active) ui.focusMark(rect.x + 1, rect.y + 1, 16, 14);
      if (beaten.includes(id)) ui.sprite('icon_check', rect.x + 8, rect.y + 6);
      if (r.clicked) this.stake = id;
      ui.tip(r, { anchor: rect, title: STAKES[id].name, body: STAKES[id].text });
    });
    ui.text(def.name.split(' ')[0]!, 155, 104, { color: C.goldHi });
    this.game.font.wrap(def.text, 140).forEach((line, i) => {
      ui.text(line, 155, 118 + i * 8, { color: C.bone500 });
    });
  }

  private drawFooter(ui: Ui): void {
    const { game } = this;
    const back = ui.utilButton('back', 'back', 20, 156);
    if (back.clicked) this.back();

    ui.text('SEED', 46, 162, { color: C.slate300 });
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
    if (field.clicked) this.editing = true;
    else if (ui.input.pressed && !field.hot) this.editing = false;
    if (this.seed) {
      const clear = ui.region('seed-clear', { x: 143, y: 158, w: 14, h: 14 });
      ui.sprite('icon_cross', 144, 159);
      if (clear.hot) ui.focusMark(144, 159, 12, 12);
      if (clear.clicked) this.seed = '';
    }

    const start = ui.button('start', 'START RUN', 188, 156, 112, 'mint');
    if (start.hot) ui.menuCursors(188, 156, 112);
    if (start.clicked) startRun(game, this.deck, this.stake, this.seed);
  }

  private readSeed(ui: Ui): void {
    ui.navEnabled = !this.editing;
    if (!this.editing) return;
    const { input } = ui;
    if (input.pasted) this.seed = normaliseSeed(input.pasted);
    for (const { key } of input.keys) {
      if (key === 'Backspace') this.seed = this.seed.slice(0, -1);
      else if (key === 'Enter' || key === 'Tab') this.editing = false;
      else if (key.length === 1) this.seed = normaliseSeed(this.seed + key);
    }
    input.keys = [];
  }
}

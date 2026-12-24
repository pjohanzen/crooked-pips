import type { Mood } from '../audio/soundEngine';
import {
  CHEATS,
  CHEAT_ORDER,
  DECKS,
  DECK_ORDER,
  HANDS,
  MATERIALS,
  MATERIAL_ORDER,
  RELICS,
  RELIC_ORDER,
  STAKE_ORDER,
  TOTAL_ROUNDS,
} from '../engine/catalog';
import { currentStreak, dailyKey } from '../engine/dailyRun';
import { FEATS, FEAT_ORDER, unlockedDecks, unlockedRelics } from '../engine/metaProfile';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { CheatId, Face, Material, RelicId } from '../types';
import type { Game } from './game';
import { MainMenuScene } from './mainMenuScene';
import { drawBackground, drawCheat, drawFrameBands, drawRelic, materialText } from './pieces';
import type { Scene } from './sceneManager';

export type CodexTab = 'dice' | 'relics' | 'cheats' | 'records';
const TABS: readonly CodexTab[] = ['dice', 'relics', 'cheats', 'records'];
/** What fits on a 48px tab. */
const TAB_LABELS: Record<CodexTab, string> = {
  dice: 'dice',
  relics: 'relics',
  cheats: 'cheats',
  records: 'stats',
};
const FACES: readonly Face[] = [1, 2, 3, 4, 5, 6, 'special'];

interface Detail {
  title: string;
  body: string;
  tag?: string;
}

export class CollectionScene implements Scene {
  readonly mood: Mood = 'shop';
  private die: Material = 'ivory';
  private relic: RelicId = 'magnet';
  private cheat: CheatId = 'mercury_vial';

  constructor(
    private readonly game: Game,
    private tab: CodexTab,
  ) {
    game.ui.focusId = `tab-${tab}`;
  }

  update(): void {}

  back(): void {
    this.game.scenes.go(() => new MainMenuScene(this.game));
  }

  draw(ui: Ui): void {
    drawBackground(ui, 'bg_navy_diamond_tile');
    drawFrameBands(ui);
    if (ui.utilButton('back', 'back', 8, 8).clicked) this.back();
    TABS.forEach((tab, i) => {
      if (ui.tab(`tab-${tab}`, TAB_LABELS[tab], this.tab === tab, 60 + i * 51, 10)) this.tab = tab;
    });
    const step = ui.input.takeKey('q') ? -1 : ui.input.takeKey('e') ? 1 : 0;
    if (step) this.tab = TABS[(TABS.indexOf(this.tab) + step + TABS.length) % TABS.length]!;

    if (this.tab === 'records') this.drawRecords(ui);
    else {
      ui.panel('table_tray_9slice', 8, 30, 176, 142);
      ui.panel('panel_dark_9s', 188, 30, 124, 142);
      if (this.tab === 'dice') this.drawDice(ui);
      else if (this.tab === 'relics') this.drawRelics(ui);
      else this.drawCheats(ui);
    }
  }

  private detail(ui: Ui, detail: Detail, found: number, total: number, extraFooter?: string): void {
    ui.text(detail.title, 195, 37, { color: C.goldHi });
    if (detail.tag) ui.text(detail.tag, 195, 48, { color: C.slate300 });
    const bodyY = detail.tag ? 59 : 50;
    this.game.font.wrap(detail.body, 110).forEach((line, i) => {
      ui.text(line, 195, bodyY + i * 9, { color: C.bone500 });
    });
    if (extraFooter) {
      ui.rule(194, 148, 112);
      ui.text(`Found ${found}/${total}`, 250, 152, { align: 'center', color: C.slate300 });
      ui.text(extraFooter, 250, 161, { align: 'center', color: C.slate300 });
    } else {
      ui.rule(194, 157, 112);
      ui.text(`Found ${found}/${total}`, 250, 161, { align: 'center', color: C.slate300 });
    }
  }

  private drawDice(ui: Ui): void {
    const seen = this.game.profile.dice;
    MATERIAL_ORDER.forEach((material, row) => {
      const rect = { x: 11, y: 35 + row * 22, w: 170, h: 22 };
      const known = seen.includes(material);
      const r = ui.region(`die-${material}`, rect);
      if (r.hot) this.die = material;
      if (this.die === material) {
        ui.g.fillStyle = C.slate900;
        ui.g.fillRect(rect.x, rect.y, rect.w, rect.h);
      }
      FACES.forEach((face, column) => {
        const x = 12 + column * 24;
        if (known) this.game.dice.static(ui.g, material, face, x, rect.y - 1);
        else this.drawUnknown(ui, x + 2, rect.y + 1, 20);
      });
    });
    const known = seen.includes(this.die);
    this.detail(
      ui,
      known
        ? { title: MATERIALS[this.die].name, body: materialText(this.die) }
        : { title: '???', body: 'Find this die in the shop or in a starter bag.' },
      seen.length,
      MATERIAL_ORDER.length,
    );
  }

  private drawRelics(ui: Ui): void {
    const seen = this.game.profile.relics;
    const unlocked = new Set(unlockedRelics(this.game.profile.meta));
    RELIC_ORDER.forEach((id, i) => {
      const rect = { x: 17 + (i % 6) * 27, y: 35 + Math.floor(i / 6) * 27, w: 24, h: 24 };
      const r = ui.region(`codex-${id}`, rect);
      if (r.hot) this.relic = id;
      const isUnlocked = unlocked.has(id);
      const known = seen.includes(id);
      const selected = this.relic === id;
      if (!isUnlocked) {
        ui.sprite('panel_slot_locked', rect.x, rect.y);
        this.game.editions.silhouette(ui.g, id, C.slate500, rect.x, rect.y);
        if (selected) ui.focusMark(rect.x + 1, rect.y + 1, 22, 22);
      } else {
        ui.sprite(selected ? 'panel_slot_active' : 'panel_slot_empty', rect.x, rect.y);
        if (known) drawRelic(this.game, id, null, rect.x, rect.y);
        else ui.text('?', rect.x + 12, rect.y + 9, { color: C.slate500, align: 'center' });
      }
    });
    const isUnlocked = unlocked.has(this.relic);
    const known = seen.includes(this.relic);
    const def = RELICS[this.relic];
    let info: Detail;
    if (!isUnlocked) {
      const featId = FEAT_ORDER.find((f) => FEATS[f].relic === this.relic);
      const feat = featId ? FEATS[featId] : null;
      info = {
        title: 'LOCKED',
        tag: feat?.name,
        body: feat?.text ?? 'Complete a feat to unlock this relic.',
      };
    } else if (known) {
      info = { title: def.name, body: def.text, tag: `Relic · $${def.price}` };
    } else {
      info = { title: '???', body: 'Not seen yet. The Broker deals in secrets.' };
    }
    this.detail(ui, info, seen.length, RELIC_ORDER.length, `Unlocked ${unlocked.size}/${RELIC_ORDER.length}`);
  }

  private drawCheats(ui: Ui): void {
    const seen = this.game.profile.cheats;
    CHEAT_ORDER.forEach((id, i) => {
      const rect = { x: 34 + (i % 3) * 50, y: 60 + Math.floor(i / 3) * 50, w: 24, h: 24 };
      const r = ui.region(`codex-${id}`, rect);
      if (r.hot) this.cheat = id;
      const known = seen.includes(id);
      ui.sprite(this.cheat === id ? 'panel_slot_active' : 'panel_slot_empty', rect.x, rect.y);
      if (known) drawCheat(ui, id, rect.x, rect.y);
      else ui.text('?', rect.x + 12, rect.y + 9, { color: C.slate500, align: 'center' });
    });
    const known = seen.includes(this.cheat);
    const def = CHEATS[this.cheat];
    this.detail(
      ui,
      known
        ? { title: def.name, body: def.text, tag: `Cheat · $${def.price}` }
        : { title: '???', body: 'Not seen yet. Someone at the table knows.' },
      seen.length,
      CHEAT_ORDER.length,
    );
  }

  private drawUnknown(ui: Ui, x: number, y: number, size: number): void {
    ui.g.fillStyle = C.navy;
    ui.g.fillRect(x + 1, y + 1, size - 2, size - 2);
    ui.text('?', x + size / 2, y + 7, { color: C.slate500, align: 'center', shadow: null });
  }

  private drawRecords(ui: Ui): void {
    const p = this.game.profile;
    ui.panel('panel_dark_9s', 8, 30, 134, 142);
    ui.text('Your stats', 75, 38, { color: C.goldHi, align: 'center' });
    const bestRound = p.bestRound
      ? p.bestRound > TOTAL_ROUNDS
        ? `R${p.bestRound}`
        : `${p.bestRound}/${TOTAL_ROUNDS}`
      : '-';
    const rows: [string, string][] = [
      ['Runs', formatCompact(p.runs)],
      ['Wins', formatCompact(p.wins)],
      ['Best round', bestRound],
      ['Daily streak', formatCompact(currentStreak(p.daily, dailyKey(new Date())))],
      ['Best hand', p.bestScore ? formatCompact(p.bestScore) : '-'],
    ];
    rows.forEach(([label, value], i) => {
      const y = 51 + i * 13;
      ui.text(label, 16, y, { color: C.slate100 });
      ui.text(value, 134, y, { color: C.goldHi, align: 'right' });
      ui.rule(16, y + 9, 118);
    });
    if (p.bestRank) {
      ui.text(HANDS[p.bestRank].name, 134, 116, { color: C.mintHi, align: 'right' });
    }
    ui.sprite(p.wins > 0 ? 'the_hustler_portrait' : 'the_dealer_portrait', 51, 124);

    ui.panel('panel_dark_9s', 146, 30, 166, 142);
    ui.text('Stakes beaten', 229, 38, { color: C.goldHi, align: 'center' });
    const open = unlockedDecks(p.meta);
    DECK_ORDER.forEach((deck, row) => {
      const y = 49 + row * 17;
      const locked = !open.includes(deck);
      ui.text(DECKS[deck].short, 154, y + 5, { color: locked ? C.slate500 : C.slate100 });
      STAKE_ORDER.forEach((stake, column) => {
        const x = 204 + column * 25;
        // A Daily can be won with a deck that is still locked.
        if (p.cleared[deck].includes(stake)) {
          ui.sprite(`stake_${stake}`, x, y);
          ui.sprite('icon_check', x + 8, y + 4);
        } else {
          ui.text('-', x + 8, y + 5, { color: locked ? C.slate700 : C.slate500, align: 'center' });
        }
      });
    });
  }
}

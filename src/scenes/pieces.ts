import { drawIdleAnim } from '../assets/spriteAnim';
import {
  CHEATS,
  MATERIALS,
  MAX_CHEATS,
  MAX_RELICS,
  RELICS,
  pipValue,
} from '../engine/catalog';
import { faceMaterial } from '../engine/dice';
import { skullIsFriendly } from '../engine/scoring';
import { relicRefund } from '../engine/shop';
import { VIEW_H, VIEW_W } from '../render/canvasHost';
import { C } from '../render/palette';
import type { Tooltip } from '../render/tooltipRenderer';
import type { Rect } from '../render/tooltipRenderer';
import type { Response, Ui } from '../render/ui';
import type { CheatId, Die, Face, Material, RelicId, RelicInstance } from '../types';
import type { Game } from './game';

export type Tile =
  | 'bg_navy_diamond_tile'
  | 'bg_felt_emerald_tile'
  | 'bg_velvet_crimson_tile'
  | 'bg_paradox_violet_tile';

export const ACT_TILES: Record<1 | 2 | 3 | 4, Tile> = {
  1: 'bg_navy_diamond_tile',
  2: 'bg_felt_emerald_tile',
  3: 'bg_velvet_crimson_tile',
  4: 'bg_paradox_violet_tile',
};

/** Slowly drifting 32x32 table pattern. */
export function drawBackground(ui: Ui, tile: Tile): void {
  const image = ui.assets.sprite(tile);
  const offset = Math.floor(ui.time / 160) % 32;
  for (let y = -offset; y < VIEW_H; y += 32) {
    for (let x = -offset; x < VIEW_W; x += 32) ui.g.drawImage(image, x, y);
  }
}

/** Ink bands with a slate line, top and bottom, as in the main menu mockup. */
export function drawFrameBands(ui: Ui): void {
  ui.g.fillStyle = C.ink;
  ui.g.fillRect(0, 0, VIEW_W, 3);
  ui.g.fillRect(0, VIEW_H - 3, VIEW_W, 3);
  ui.rule(0, 3, VIEW_W);
  ui.rule(0, VIEW_H - 4, VIEW_W);
}

const RELIC_ANIMS: Partial<Record<RelicId, { name: string; rest: number }>> = {
  gold_coin: { name: 'relic_gold_coin_spin', rest: 1600 },
  loaded_heart: { name: 'relic_heart_pulse', rest: 350 },
  lightning_charm: { name: 'relic_lightning_crackle', rest: 1300 },
  eye_amulet: { name: 'relic_eye_blink', rest: 2600 },
};

export function drawRelic(ui: Ui, id: RelicId, x: number, y: number): void {
  const anim = RELIC_ANIMS[id];
  if (anim) drawIdleAnim(ui.g, ui.assets.anim(anim.name), ui.time, anim.rest, x, y);
  else ui.sprite(`relic_${id}`, x, y);
}

export function drawCheat(ui: Ui, id: CheatId, x: number, y: number): void {
  if (id === 'paradox_chip') {
    drawIdleAnim(ui.g, ui.assets.anim('cheat_paradox_chip_spin'), ui.time, 1200, x, y);
  } else {
    ui.sprite(`cheat_${id}`, x, y);
  }
}

export const relicTip = (id: RelicId, anchor: Rect, tag?: string): Tooltip => ({
  anchor,
  title: RELICS[id].name,
  body: RELICS[id].text,
  tag,
});
export const cheatTip = (id: CheatId, anchor: Rect, tag?: string): Tooltip => ({
  anchor,
  title: CHEATS[id].name,
  body: CHEATS[id].text,
  tag,
  titleColor: C.violetHi,
});

export function materialText(material: Material): string {
  const def = MATERIALS[material];
  return `${def.text}\n^y${def.specialName}:^0 ${def.specialText}`;
}

export function dieTip(die: Die, relics: readonly RelicInstance[], anchor: Rect): Tooltip {
  const material = faceMaterial(die);
  const def = MATERIALS[material];
  const special = die.face === 'special';
  const lines = [special ? `^y${def.specialName}:^0 ${def.specialText}` : def.text];
  if (material === 'cursed' && special && skullIsFriendly(die, relics)) {
    lines[0] = '^ySkull:^0 ^b+50 Pips^0 and ^r×2 Mult^0.';
  }
  if (die.hexedFrom) lines.push(`^vCursed this hand.^0 Really ${MATERIALS[die.hexedFrom.material].name}.`);
  if (die.jammed) lines.push('^rJammed:^0 cannot be unlocked this hand.');
  if (die.clamped) lines.push('^bClamped:^0 pips count double.');
  if (die.sealed) lines.push('^rSealed:^0 +15 Pips, no shatter, no curse.');
  if (die.temp) lines.push('^vClone:^0 gone after this hand.');
  return {
    anchor,
    title: def.name,
    body: lines.join('\n'),
    tag: special ? '6 pips' : `${pipValue(die.face)} pip${die.face === 1 ? '' : 's'}`,
  };
}

/** 9x9 die used for the Eye Amulet's glimpse of the next face. */
export function drawMiniDie(ui: Ui, material: Material, face: Face, x: number, y: number): void {
  const body: Record<Material, [string, string]> = {
    ivory: [C.bone500, C.ink],
    steel: [C.slate300, C.ink],
    gold: [C.gold, C.amber900],
    glass: [C.ice, C.ink],
    mint: [C.mint, C.green900],
    cursed: [C.red, C.bone100],
  };
  const [fill, pip] = body[material];
  const { g } = ui;
  g.fillStyle = C.ink;
  g.fillRect(x + 1, y, 7, 9);
  g.fillRect(x, y + 1, 9, 7);
  g.fillStyle = fill;
  g.fillRect(x + 1, y + 1, 7, 7);
  g.fillStyle = pip;
  const dot = (dx: number, dy: number): void => g.fillRect(x + dx, y + dy, 1, 1);
  if (face === 'special') {
    g.fillRect(x + 4, y + 2, 1, 5);
    g.fillRect(x + 2, y + 4, 5, 1);
    g.fillRect(x + 3, y + 3, 3, 3);
    return;
  }
  if (face % 2 === 1) dot(4, 4);
  if (face >= 2) [dot(6, 2), dot(2, 6)];
  if (face >= 4) [dot(2, 2), dot(6, 6)];
  if (face === 6) [dot(2, 4), dot(6, 4)];
}

export type RelicAction = { type: 'move'; slot: number; to: number } | { type: 'sell'; slot: number };

/** The five relic slots plus the popup for reordering and, in the shop, selling. */
export class RelicTray {
  selected: number | null = null;
  private readonly pulses = new Map<number, number>();
  /** Where each relic is drawn, so it slides to its slot instead of jumping. */
  private readonly drawnX = new Map<number, number>();
  private drawnAt = 0;
  private lastTarget: number | null = null;

  constructor(
    private readonly game: Game,
    private readonly sellable: boolean,
  ) {}

  static slotRect(slot: number): Rect {
    return { x: 97 + slot * 28, y: 9, w: 24, h: 24 };
  }

  pulse(uid: number): void {
    this.pulses.set(uid, this.game.ui.time);
  }

  /** Click a relic to select it. Drag one to reorder: the row parts to show where it will land. */
  draw(ui: Ui, relics: readonly RelicInstance[], interactive: boolean): RelicAction | null {
    const from = interactive ? relics.findIndex((_, slot) => ui.drag(`relic${slot}`) !== null) : -1;
    const to = from < 0 ? -1 : this.slotUnder(ui.input.x, relics.length);
    if (from < 0) this.lastTarget = null;
    else if (to !== this.lastTarget) {
      if (this.lastTarget !== null) this.game.audio.play('hover');
      this.lastTarget = to;
    }
    const ease = 0.5 ** ((ui.time - this.drawnAt) / 45);
    this.drawnAt = ui.time;

    for (let slot = 0; slot < MAX_RELICS; slot++) {
      const rect = RelicTray.slotRect(slot);
      if (relics[slot]) {
        if (from >= 0) ui.sprite(slot === to ? 'panel_slot_active' : 'panel_slot_empty', rect.x, rect.y);
        continue;
      }
      ui.sprite('panel_slot_empty', rect.x, rect.y);
      const empty = ui.region(`relic${slot}`, rect, { disabled: true, nav: false });
      ui.tip(empty, {
        anchor: rect,
        title: 'Relic slot',
        body: 'Buy relics from the Broker. They work on every hand.',
      });
    }

    relics.forEach(({ uid, id }, slot) => {
      const rect = RelicTray.slotRect(slot);
      const r = ui.region(`relic${slot}`, rect, { disabled: !interactive, draggable: true });
      if (slot === from) return;
      // Everything between the gap it left and the slot it is over moves along by one.
      const shift = from < 0 ? 0 : slot > from && slot <= to ? -1 : slot < from && slot >= to ? 1 : 0;
      const home = RelicTray.slotRect(slot + shift).x;
      const drawn = home + ((this.drawnX.get(uid) ?? home) - home) * ease;
      this.drawnX.set(uid, drawn);

      const since = ui.time - (this.pulses.get(uid) ?? -1e9);
      const lift = since < 90 ? 3 : since < 180 ? 2 : r.hot ? 1 : 0;
      const lit = since < 320 || r.hot || this.selected === slot;
      const x = Math.round(drawn);
      if (from < 0) ui.sprite(lit ? 'panel_slot_active' : 'panel_slot_empty', x, rect.y - lift);
      drawRelic(ui, id, x, rect.y - lift);
      ui.tip(r, relicTip(id, rect));
      if (r.clicked) this.selected = slot;
    });

    const held = relics[from];
    if (!held) return null;
    const x = Math.round(ui.input.x - 12);
    const y = Math.round(Math.max(3, Math.min(11, ui.input.y - 14)));
    drawRelic(ui, held.id, x, y);
    this.drawnX.set(held.uid, x);
    return ui.drag(`relic${from}`) === 'dropped' && to !== from ? { type: 'move', slot: from, to } : null;
  }

  /** The filled slot closest to `x`. */
  private slotUnder(x: number, count: number): number {
    const { x: left, w } = RelicTray.slotRect(0);
    const pitch = RelicTray.slotRect(1).x - left;
    return Math.max(0, Math.min(count - 1, Math.round((x - left - w / 2) / pitch)));
  }

  /** Call last: the popup is a modal layer. */
  drawPopup(ui: Ui, relics: readonly RelicInstance[]): RelicAction | null {
    const slot = this.selected;
    if (slot === null) return null;
    const id = relics[slot]?.id;
    if (!id) {
      this.selected = null;
      return null;
    }
    let action: RelicAction | null = null;
    ui.modal(() => {
      if (ui.region('relic-dismiss', { x: 0, y: 0, w: VIEW_W, h: VIEW_H }, { nav: false }).clicked) {
        this.selected = null;
      }
      const rect = RelicTray.slotRect(slot);
      const w = this.sellable ? 100 : 42;
      const x = Math.max(89, Math.min(VIEW_W - 4 - w, rect.x + 12 - w / 2));
      const y = rect.y + 26;
      ui.panel('panel_highlight_9s', x, y, w, 26);
      const left = ui.region('relic-left', { x: x + 6, y: y + 6, w: 14, h: 14 }, { disabled: slot === 0 });
      const right = ui.region(
        'relic-right',
        { x: x + w - 20, y: y + 6, w: 14, h: 14 },
        { disabled: slot >= relics.length - 1 },
      );
      ui.sprite(left.hot ? 'stepper_left_hover' : 'stepper_left_normal', x + 6, y + 6);
      ui.sprite(right.hot ? 'stepper_right_hover' : 'stepper_right_normal', x + w - 20, y + 6);
      const order = 'Relics score left to right. Put + Mult before × Mult.';
      ui.tip(left, { anchor: { x, y, w, h: 26 }, title: 'Move left', body: order });
      ui.tip(right, { anchor: { x, y, w, h: 26 }, title: 'Move right', body: order });
      if (left.clicked) action = { type: 'move', slot, to: slot - 1 };
      if (right.clicked) action = { type: 'move', slot, to: slot + 1 };
      if (this.sellable) {
        const label = `Sell $${relicRefund(id)}`;
        if (ui.button('relic-sell', label, x + 23, y + 4, 54, 'vermilion').clicked) {
          action = { type: 'sell', slot };
          this.selected = null;
        }
      }
    });
    // TypeScript cannot see assignments made inside the closure.
    const chosen = action as RelicAction | null;
    if (chosen?.type === 'move') this.selected = chosen.to;
    return chosen;
  }
}

/** Four cheat slots in their dock. Returns each filled slot's response. */
export function drawCheatDock(
  ui: Ui,
  cheats: readonly CheatId[],
  x: number,
  y: number,
  options: { active: number | null; interactive: boolean; usable?: (id: CheatId) => boolean },
): (Response & { slot: number }) | null {
  ui.panel('panel_dark_9s', x, y, 128, 32);
  let clicked: (Response & { slot: number }) | null = null;
  for (let slot = 0; slot < MAX_CHEATS; slot++) {
    const rect = { x: x + 7 + slot * 30, y: y + 4, w: 24, h: 24 };
    const id = cheats[slot];
    if (!id) {
      ui.sprite('panel_slot_empty', rect.x, rect.y);
      const empty = ui.region(`cheat${slot}`, rect, { disabled: true, nav: false });
      ui.tip(empty, {
        anchor: rect,
        title: 'Cheat slot',
        body: 'One-shot tricks. Use them before you keep a hand.',
        titleColor: C.violetHi,
      });
      continue;
    }
    const usable = options.usable?.(id) ?? true;
    const r = ui.region(`cheat${slot}`, rect, { disabled: !options.interactive || !usable });
    const active = options.active === slot;
    const lift = active ? 2 : r.hot && usable ? 1 : 0;
    ui.sprite(active || (r.hot && usable) ? 'panel_slot_active' : 'panel_slot_empty', rect.x, rect.y - lift);
    drawCheat(ui, id, rect.x, rect.y - lift);
    ui.tip(r, cheatTip(id, rect));
    if (r.clicked) clicked = { ...r, slot };
  }
  return clicked;
}

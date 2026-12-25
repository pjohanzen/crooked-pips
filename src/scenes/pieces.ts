import { drawIdleAnim } from '../assets/spriteAnim';
import { AUDITS, CHEATS, EDITIONS, MATERIALS, MAX_CHEATS, RELICS, pipValue } from '../engine/catalog';
import { FACE_SLOTS, faceMaterial, isModifiedFace, slotMaterial } from '../engine/dice';
import { maxRelics, relicCurrent } from '../engine/relics';
import { relicsAsleep } from '../engine/runMachine';
import { skullIsFriendly } from '../engine/scoring';
import { relicRefund } from '../engine/shop';
import { VIEW_H, VIEW_W } from '../render/canvasHost';
import { C } from '../render/palette';
import type { Tooltip } from '../render/tooltipRenderer';
import type { Rect } from '../render/tooltipRenderer';
import { DRIFT_PIXEL_MS, type Response, type Ui } from '../render/ui';
import type {
  CheatId,
  Die,
  Edition,
  Face,
  FaceSlot,
  HandRank,
  Material,
  RelicId,
  RelicInstance,
  RunState,
  SkipTagId,
} from '../types';
import type { Game } from './game';
import { hintRoom } from './hints';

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
  const offset = Math.floor(ui.drift / DRIFT_PIXEL_MS) % 32;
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

/** A relic at 24x24. Editions trace the still art, so only plain relics play their idle. */
export function drawRelic(
  game: Game,
  id: RelicId,
  edition: Edition | null,
  x: number,
  y: number,
): void {
  const { ui } = game;
  const anim = edition ? undefined : RELIC_ANIMS[id];
  if (anim) drawIdleAnim(ui.g, ui.assets.anim(anim.name), ui.time, anim.rest, x, y);
  else game.editions.relic(ui.g, id, edition, x, y, ui.time);
}

export function drawCheat(ui: Ui, id: CheatId, x: number, y: number): void {
  if (id === 'paradox_chip') {
    drawIdleAnim(ui.g, ui.assets.anim('cheat_paradox_chip_spin'), ui.time, 1200, x, y);
  } else {
    ui.sprite(`cheat_${id}`, x, y);
  }
}

export const editionText = (edition: Edition): string =>
  `^g${EDITIONS[edition].name}:^0 ${EDITIONS[edition].text}`;

/** Cold Start keeps the relics on the table out of the first hand. */
const dozing = (run: RunState): boolean => run.phase === 'playing' && relicsAsleep(run);

/** The relics that count on the hand on the table. */
export const awakeRelics = (run: RunState): readonly RelicInstance[] => (dozing(run) ? [] : run.relics);

/** Pass `owned` and `run` for a relic in the tray, to show what it is worth right now. */
export function relicTip(
  relic: { id: RelicId; edition: Edition | null },
  anchor: Rect,
  extra: { tag?: string; owned?: RelicInstance; run?: RunState } = {},
): Tooltip {
  const { owned, run, tag } = extra;
  const lines = [RELICS[relic.id].text];
  const current = owned && run ? relicCurrent(owned, { gold: run.gold, heat: run.heat.value }) : null;
  if (current) lines.push(`^yCURRENT: ${current.toUpperCase()}^0`);
  if (relic.edition) lines.push(editionText(relic.edition));
  if (run && dozing(run)) lines.push('^bAsleep:^0 wakes for the second hand.');
  if (owned?.confiscated) lines.push('^rConfiscated^0 until the round ends.');
  return { anchor, title: RELICS[relic.id].name, body: lines.join('\n'), tag };
}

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

/** `relics` are the ones at work: under Cold Start a Skull Token does not help on the first hand. */
export function dieTip(die: Die, relics: readonly RelicInstance[], anchor: Rect): Tooltip {
  const material = faceMaterial(die);
  const def = MATERIALS[material];
  const special = die.face === 'special';
  const lines = [special ? `^y${def.specialName}:^0 ${def.specialText}` : def.text];
  if (material === 'cursed' && special && skullIsFriendly(die, relics)) {
    lines[0] = '^ySkull:^0 ^b+50 Pips^0 and ^r×2 Mult^0.';
  } else if (die.hexedFrom && !special) lines[0] = 'Its Skull hurts. High faces add no Mult.';
  if (die.hexedFrom) lines.push(`^vCursed this hand.^0 Really ${MATERIALS[die.hexedFrom.material].name}.`);
  if (die.jammed) lines.push('^rJammed:^0 cannot be unlocked this hand.');
  if (die.clamped) lines.push('^bClamped:^0 pips count double.');
  if (die.sealed) lines.push('^rSealed:^0 +15 Pips, no shatter, no curse.');
  if (die.temp) lines.push('^vClone:^0 gone after this hand.');
  if (die.steelGrowth > 0) lines.push(`^rPressed:^0 ×${(1 + die.steelGrowth).toFixed(2)} Mult.`);
  if (die.edition) lines.push(editionText(die.edition));
  const sculpted = FACE_SLOTS.filter((slot) => isModifiedFace(die, slot)).length;
  if (sculpted > 0) lines.push(`^ySculpted:^0 ${sculpted} of 6 faces.`);
  return {
    anchor,
    title: def.name,
    body: lines.join('\n'),
    tag: special ? '6 pips' : `${pipValue(die.face)} pip${die.face === 1 ? '' : 's'}`,
  };
}

/** One side of a die as it would look facing up, with its edition and weight pip. */
export function drawDieSide(game: Game, die: Die, slot: FaceSlot, x: number, y: number): void {
  const material = slotMaterial(die, slot);
  const { value, weight } = die.faces[slot];
  game.dice.static(game.ui.g, material, value, x, y);
  drawDieFinish(game, die, material, value, weight > 1, x, y);
}

/** Edition shine and weight pip, over a die that is already drawn at x, y. */
export function drawDieFinish(
  game: Game,
  die: Die,
  material: Material,
  face: Face,
  weighted: boolean,
  x: number,
  y: number,
): void {
  const { g, time } = game.ui;
  if (die.edition) game.editions.dieEdition(g, `die_${material}_${face}`, die.edition, x, y, time);
  if (weighted) game.editions.weightPip(g, x, y);
}

/** Which dice belong together in each hand. 0 is a die that does not score. */
const HAND_PATTERN: Record<HandRank, readonly (0 | 1 | 2 | 3)[]> = {
  high_die: [1, 0, 0, 0, 0],
  pair: [1, 1, 0, 0, 0],
  two_pair: [1, 1, 0, 2, 2],
  three_kind: [1, 1, 1, 0, 0],
  small_straight: [1, 1, 1, 1, 0],
  full_house: [1, 1, 1, 2, 2],
  large_straight: [1, 1, 1, 1, 1],
  four_kind: [1, 1, 1, 1, 0],
  five_kind: [1, 1, 1, 1, 1],
  house_break: [3, 3, 3, 0, 0],
};
const PATTERN_COLORS = [C.slate300, C.red, C.blue, C.violet] as const;

/** A 24x24 playbook: a bound page showing the shape of the hand. */
export function drawPlaybook(ui: Ui, rank: HandRank, x: number, y: number): void {
  const { g } = ui;
  const box = (color: string, dx: number, dy: number, w: number, h: number): void => {
    g.fillStyle = color;
    g.fillRect(x + dx, y + dy, w, h);
  };
  box(C.ink, 3, 1, 18, 22);
  box(C.wood, 4, 2, 3, 20);
  box(C.bone100, 7, 2, 13, 20);
  box(C.gold, 9, 4, 9, 1);
  const straight = rank === 'small_straight' || rank === 'large_straight';
  HAND_PATTERN[rank].forEach((group, i) => {
    // Straights climb like stairs. Everything else sits as three dice over two.
    if (straight) box(PATTERN_COLORS[group], 8 + i * 2, 17 - i * 2, 3, 3);
    else box(PATTERN_COLORS[group], 8 + (i % 3) * 4, 8 + Math.floor(i / 3) * 5, 3, 4);
  });
}

/** Existing art that stands for each skip tag. */
export const TAG_ART: Record<SkipTagId, string> = {
  tag_paradox: 'cheat_paradox_chip',
  tag_vault: 'relic_gold_coin',
  tag_forge: 'cheat_fixer_clamp',
  tag_clearance: 'cheat_rigged_coupon',
  tag_playbook: 'relic_crown',
  tag_cooloff: 'cheat_mercury_vial',
};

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

const TRAY_LEFT = 97;
const TRAY_RIGHT = 248;
const SLOT_PITCH = 28;

/** The relic slots plus the popup for reordering and, in the shop, selling. */
export class RelicTray {
  selected: number | null = null;
  /** The slot the popup opened under. It stays there while the relic moves, so no button slips under a second tap. */
  private popupSlot = 0;
  private readonly pulses = new Map<number, number>();
  /** Where each relic is drawn, so it slides to its slot instead of jumping. */
  private readonly drawnX = new Map<number, number>();
  private drawnAt = 0;
  private lastTarget: number | null = null;
  private slots = 5;

  constructor(
    private readonly game: Game,
    private readonly sellable: boolean,
  ) {}

  /** Where a slot is. Smuggled relics add slots, which then move closer together to fit. */
  slotRect(slot: number): Rect {
    const room = Math.floor((TRAY_RIGHT - TRAY_LEFT - 24) / Math.max(1, this.slots - 1));
    return { x: TRAY_LEFT + slot * Math.min(SLOT_PITCH, room), y: 9 + hintRoom(this.game), w: 24, h: 24 };
  }

  pulse(uid: number): void {
    this.pulses.set(uid, this.game.ui.time);
  }

  /** Click a relic to select it. Drag one to reorder: the row parts to show where it will land. */
  draw(ui: Ui, run: RunState, interactive: boolean): RelicAction | null {
    const { relics } = run;
    this.slots = maxRelics(relics);
    const from = interactive ? relics.findIndex((_, slot) => ui.drag(`relic${slot}`) !== null) : -1;
    const to = from < 0 ? -1 : this.slotUnder(ui.pointer.x, relics.length);
    if (from < 0) this.lastTarget = null;
    else if (to !== this.lastTarget) {
      if (this.lastTarget !== null) this.game.audio.play('hover');
      this.lastTarget = to;
    }
    const ease = 0.5 ** ((ui.time - this.drawnAt) / 45);
    this.drawnAt = ui.time;
    const asleep = dozing(run);

    for (let slot = 0; slot < this.slots; slot++) {
      const rect = this.slotRect(slot);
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

    relics.forEach((relic, slot) => {
      const { uid } = relic;
      const rect = this.slotRect(slot);
      const r = ui.region(`relic${slot}`, rect, { disabled: !interactive, draggable: true });
      if (slot === from) return;
      // Everything between the gap it left and the slot it is over moves along by one.
      const shift = from < 0 ? 0 : slot > from && slot <= to ? -1 : slot < from && slot >= to ? 1 : 0;
      const home = this.slotRect(slot + shift).x;
      const drawn = home + ((this.drawnX.get(uid) ?? home) - home) * ease;
      this.drawnX.set(uid, drawn);

      const since = ui.time - (this.pulses.get(uid) ?? -1e9);
      const lift = since < 90 ? 3 : since < 180 ? 2 : r.hot ? 1 : 0;
      const lit = since < 320 || r.hot || this.selected === slot;
      const x = Math.round(drawn);
      if (from < 0) ui.sprite(lit ? 'panel_slot_active' : 'panel_slot_empty', x, rect.y - lift);
      this.drawHeld(relic, x, rect.y - lift, asleep);
      ui.tip(r, relicTip(relic, rect, { owned: relic, run }));
      if (r.clicked) {
        this.selected = this.popupSlot = slot;
        // There is no pointer to go on with: start on something in the pop-up.
        if (ui.pad) ui.focusId = this.sellable ? 'relic-sell' : slot === 0 ? 'relic-right' : 'relic-left';
      }
    });

    const held = relics[from];
    if (!held) return interactive && from < 0 ? this.padMove(ui, relics.length) : null;
    const x = Math.round(ui.pointer.x - 12);
    const y = Math.round(Math.max(3, Math.min(11, ui.pointer.y - 14)));
    this.drawHeld(held, x, y, asleep);
    this.drawnX.set(held.uid, x);
    return ui.drag(`relic${from}`) === 'dropped' && to !== from ? { type: 'move', slot: from, to } : null;
  }

  /** LB and RB carry the relic in the pop-up, or the one the gamepad stands on, one place along. */
  private padMove(ui: Ui, count: number): RelicAction | null {
    if (!ui.pad) return null;
    const focused = /^relic(\d+)$/.exec(ui.focusId ?? '');
    const slot = this.selected ?? (focused ? Number(focused[1]) : null);
    if (slot === null) return null;
    const dir = ui.input.takePad('[') ? -1 : ui.input.takePad(']') ? 1 : 0;
    const to = slot + dir;
    if (dir === 0 || to < 0 || to >= count) return null;
    if (this.selected !== null) this.selected = to;
    else ui.focusId = `relic${to}`;
    return { type: 'move', slot, to };
  }

  private drawHeld(relic: RelicInstance, x: number, y: number, asleep: boolean): void {
    const { ui, editions } = this.game;
    if (relic.confiscated) ui.sprite('panel_slot_locked', x, y);
    if (asleep) {
      // Still, not playing its idle.
      editions.relic(ui.g, relic.id, relic.edition, x, y, 0);
      ui.dimRect(x, y, 24, 24);
    } else drawRelic(this.game, relic.id, relic.edition, x, y);
  }

  /** The filled slot closest to `x`. */
  private slotUnder(x: number, count: number): number {
    const { x: left, w } = this.slotRect(0);
    const pitch = this.slotRect(1).x - left;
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
      const rect = this.slotRect(this.popupSlot);
      const w = this.sellable ? 100 : 42;
      const x = Math.max(89, Math.min(VIEW_W - 4 - w, rect.x + 12 - w / 2));
      const y = rect.y + 26;
      if (ui.popup('relic', { x, y, w, h: 26 })) {
        this.selected = null;
        return;
      }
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
  options: {
    active: number | null;
    interactive: boolean;
    usable?: (id: CheatId) => boolean;
    /** Watched Hands: the cheats stay in sight behind red frames. */
    locked?: boolean;
  },
): (Response & { slot: number }) | null {
  ui.panel('panel_dark_9s', x, y, 128, 32);
  let clicked: (Response & { slot: number }) | null = null;
  for (let slot = 0; slot < MAX_CHEATS; slot++) {
    const rect = { x: x + 7 + slot * 30, y: y + 4, w: 24, h: 24 };
    const id = cheats[slot];
    if (!id) {
      ui.sprite(options.locked ? 'panel_slot_locked' : 'panel_slot_empty', rect.x, rect.y);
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
    const frame = active || (r.hot && usable) ? 'panel_slot_active' : 'panel_slot_empty';
    ui.sprite(options.locked ? 'panel_slot_locked' : frame, rect.x, rect.y - lift);
    drawCheat(ui, id, rect.x, rect.y - lift);
    const tip = cheatTip(id, rect);
    if (options.locked) tip.body += `\n^r${AUDITS.watched_hands.name}:^0 ${AUDITS.watched_hands.text}`;
    ui.tip(r, tip);
    if (r.clicked) clicked = { ...r, slot };
  }
  return clicked;
}

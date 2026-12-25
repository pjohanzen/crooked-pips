import { EDITIONS, MATERIALS, MATERIAL_ORDER } from '../engine/catalog';
import { FACE_SLOTS, faceMaterial, isModifiedFace } from '../engine/dice';
import { FORGE_COST, MAX_WEIGHTED_FACES, applyForge, faceOdds, forgeBlocker } from '../engine/diceForge';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Die, FaceSlot, ForgeKind, ForgeOp, Material, PipFace, RunState } from '../types';
import { drawDieNet, summarizeOdds } from './dieNet';
import type { RunHost } from './flow';
import type { Game } from './game';
import { drawDieFinish } from './pieces';
import type { Overlay } from './sceneManager';

const TOOLS: readonly { kind: ForgeKind; label: string }[] = [
  { kind: 'carve', label: 'CARVE' },
  { kind: 'clone', label: 'CLONE' },
  { kind: 'stamp', label: 'STAMP' },
  { kind: 'weight', label: 'WEIGHT' },
];
const PIPS: readonly PipFace[] = [1, 2, 3, 4, 5, 6];

/** Returns why a die cannot be forged at all (cursed or temp), or null when it can. */
export function dieForgeBlocker(die: Die): string | null {
  const reason = forgeBlocker(die, { kind: 'weight', dieId: die.id, slot: 0 });
  return reason === 'Die is cursed' || reason === 'Temporary die' ? reason : null;
}

/** Builds a ForgeOp once all required selections for the active tool are present. */
export function buildForgeOp(
  tool: ForgeKind,
  dieId: number,
  slot: FaceSlot | null,
  cloneFrom: FaceSlot | null,
  carveValue: PipFace | null,
  stampMaterial: Material | null,
): ForgeOp | null {
  switch (tool) {
    case 'carve':
      return slot !== null && carveValue !== null
        ? { kind: 'carve', dieId, slot, value: carveValue }
        : null;
    case 'clone':
      return cloneFrom !== null && slot !== null
        ? { kind: 'clone', dieId, from: cloneFrom, to: slot }
        : null;
    case 'stamp':
      return slot !== null && stampMaterial !== null
        ? { kind: 'stamp', dieId, slot, material: stampMaterial }
        : null;
    case 'weight':
      return slot !== null ? { kind: 'weight', dieId, slot } : null;
  }
}

/** Guidance text for the next step when the forge operation is not yet complete. */
export function forgeNextHint(
  tool: ForgeKind,
  slot: FaceSlot | null,
  cloneFrom: FaceSlot | null,
): string {
  switch (tool) {
    case 'carve':
      return slot === null ? 'Pick a side' : 'Pick a number';
    case 'clone':
      return cloneFrom === null ? 'Pick the side to copy' : 'Pick target side';
    case 'stamp':
      return slot === null ? 'Pick a side' : 'Pick a special';
    case 'weight':
      return 'Pick a side';
  }
}

/** Sculpts one die at a time: carve, clone, stamp or weight a side of its net. */
export class ForgeOverlay implements Overlay {
  readonly focus = 'tool-carve';
  private selectedDieId: number | null;
  private tool: ForgeKind = 'carve';
  private slot: FaceSlot | null = null;
  private cloneFrom: FaceSlot | null = null;
  private carveValue: PipFace | null = null;
  private stampMaterial: Material | null = null;
  private flash: { slot: FaceSlot; until: number } | null = null;
  private confirmLeave = false;
  private autoCloseAt: number | null = null;

  constructor(
    private readonly game: Game,
    readonly host: RunHost,
    readonly dieId: number | null = null,
  ) {
    const run = host.run();
    const initial =
      (dieId !== null ? run.dice.find((d) => d.id === dieId && !dieForgeBlocker(d)) : null) ??
      run.dice.find((d) => !dieForgeBlocker(d)) ??
      run.dice[0] ??
      null;
    this.selectedDieId = initial?.id ?? null;
  }

  back(): void {
    if (this.autoCloseAt !== null) {
      this.game.scenes.close();
      return;
    }
    if (this.hasChoice()) {
      this.clearChoice();
      return;
    }
    this.tryLeave();
  }

  draw(ui: Ui): void {
    if (this.autoCloseAt !== null && ui.time >= this.autoCloseAt) {
      this.game.scenes.close();
      return;
    }

    const run = this.host.run();
    const isFree = run.forge !== null;
    const isFreeStage = isFree && run.phase === 'stage';

    ui.panel('panel_highlight_9s', 14, 8, 292, 164);
    ui.text('FORGE', 22, 14, { color: C.goldHi });
    const free = isFree ? `^g${run.forge!.free} FREE^0` : '';
    // Gold counts again after the free jobs, but there is nothing to pay for on the stage.
    const gold = isFreeStage ? '' : `$${run.gold > 9999 ? formatCompact(run.gold) : run.gold}`;
    ui.text([free, gold].filter(Boolean).join(' · '), 298, 14, { color: C.goldHi, align: 'right' });

    const die = this.resolveDie(run);
    this.drawDieSelector(ui, run, die);
    if (!die) {
      if (ui.button('forge-done', 'BACK', 238, 146, 60, 'mint').clicked) this.tryLeave();
      return;
    }

    const dieBlocked = dieForgeBlocker(die);
    const op = dieBlocked
      ? null
      : buildForgeOp(this.tool, die.id, this.slot, this.cloneFrom, this.carveValue, this.stampMaterial);
    const opBlocker = op ? forgeBlocker(die, op) : null;
    const cost = isFree ? 0 : FORGE_COST[this.tool];
    const affordable = isFree || run.gold >= cost;
    const blocker = dieBlocked ?? opBlocker ?? (op && !affordable ? 'Not enough gold' : null);

    let preview: { die: Die; slot: FaceSlot; odds: number[] } | null = null;
    if (op && !opBlocker) {
      const copy = structuredClone(die);
      applyForge(copy, op);
      const targetSlot = op.kind === 'clone' ? op.to : op.slot;
      preview = { die: copy, slot: targetSlot, odds: faceOdds(copy, run.relics) };
    }

    const clickedSlot = drawDieNet(this.game, ui, die, run.relics, 22, 54, {
      selected: this.slot,
      secondary: this.tool === 'clone' ? this.cloneFrom : null,
      preview,
      flash: this.flash,
      idPrefix: 'forge-net',
    });
    if (clickedSlot !== null && !dieBlocked && this.autoCloseAt === null) {
      this.confirmLeave = false;
      this.onNetClick(clickedSlot);
    }

    this.drawTools(ui, isFree);
    this.drawChoices(ui, die, dieBlocked !== null);
    this.drawHint(ui, blocker, op !== null);
    this.drawFooter(ui, op, blocker, cost, isFree, isFreeStage);
  }

  private resolveDie(run: RunState): Die | null {
    const found = this.selectedDieId !== null ? run.dice.find((d) => d.id === this.selectedDieId) : null;
    if (found) return found;
    const next = run.dice.find((d) => !dieForgeBlocker(d)) ?? run.dice[0] ?? null;
    this.selectedDieId = next?.id ?? null;
    return next;
  }

  private drawDieSelector(ui: Ui, run: RunState, selected: Die | null): void {
    const count = run.dice.length;
    const pitch = count > 6 ? 26 : 28;
    const startX = 22;
    const y = 24;
    run.dice.forEach((die, i) => {
      const x = startX + i * pitch;
      const rect = { x, y, w: 24, h: 24 };
      const blocked = dieForgeBlocker(die);
      const isSelected = selected?.id === die.id;
      const r = ui.region(`forge-die-${i}`, rect, { disabled: blocked !== null });

      ui.sprite(isSelected ? 'panel_slot_active' : 'panel_slot_empty', x, y);
      const mat = faceMaterial(die);
      this.game.dice.static(ui.g, mat, die.face, x, y);
      drawDieFinish(this.game, die, mat, die.face, die.faces[die.slot].weight > 1, x, y);

      if (blocked) {
        ui.sprite('icon_cross', x + 6, y + 6);
        ui.tip(r, { anchor: rect, title: MATERIALS[mat].name, body: `^r${blocked}.^0` });
      } else {
        if (isSelected || r.hot) ui.focusMark(x + 1, y + 1, 22, 22);
        ui.tip(r, { anchor: rect, title: MATERIALS[mat].name, body: MATERIALS[mat].text });
        if (r.clicked && !isSelected) {
          this.selectedDieId = die.id;
          this.clearChoice();
        }
      }
    });
  }

  private drawTools(ui: Ui, isFree: boolean): void {
    TOOLS.forEach((t, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 146 + col * 78;
      const y = 52 + row * 20;
      const price = isFree ? 'FREE' : `$${FORGE_COST[t.kind]}`;
      const active = this.tool === t.kind;
      const r = ui.button(`tool-${t.kind}`, `${t.label} ${price}`, x, y, 74, active ? 'gold' : 'slate');
      if (r.clicked && !active) {
        this.tool = t.kind;
        this.clearChoice();
      }
    });
  }

  private drawChoices(ui: Ui, die: Die, disabled: boolean): void {
    const y = 94;
    if (this.tool === 'carve') {
      PIPS.forEach((val, i) => {
        const x = 146 + i * 25;
        const rect = { x, y, w: 24, h: 24 };
        const r = ui.region(`carve-${val}`, rect, { disabled });
        const selected = this.carveValue === val;
        ui.sprite(selected ? 'panel_slot_active' : 'panel_slot_empty', x, y);
        this.game.dice.static(ui.g, die.material, val, x, y);
        if (selected || (r.hot && !disabled)) ui.focusMark(x + 1, y + 1, 22, 22);
        if (r.clicked) {
          this.confirmLeave = false;
          this.carveValue = val;
        }
      });
    } else if (this.tool === 'stamp') {
      MATERIAL_ORDER.forEach((mat, i) => {
        const x = 146 + i * 25;
        const rect = { x, y, w: 24, h: 24 };
        const r = ui.region(`stamp-${mat}`, rect, { disabled });
        const selected = this.stampMaterial === mat;
        ui.sprite(selected ? 'panel_slot_active' : 'panel_slot_empty', x, y);
        this.game.dice.static(ui.g, mat, 'special', x, y);
        if (selected || (r.hot && !disabled)) ui.focusMark(x + 1, y + 1, 22, 22);
        const def = MATERIALS[mat];
        ui.tip(r, {
          anchor: rect,
          title: `${def.name}: ${def.specialName}`,
          body: def.specialText,
        });
        if (r.clicked) {
          this.confirmLeave = false;
          this.stampMaterial = mat;
        }
      });
    } else if (this.tool === 'clone') {
      const fromText = this.cloneFrom !== null ? `SIDE ${this.cloneFrom + 1}` : '---';
      const toText = this.slot !== null ? `SIDE ${this.slot + 1}` : '---';
      ui.text(`COPY ${fromText} > ${toText}`, 222, y + 8, {
        color: C.slate100,
        align: 'center',
      });
    } else {
      const weighted = die.faces.filter((f) => f.weight > 1).length;
      ui.text(`WEIGHTED: ${weighted}/${MAX_WEIGHTED_FACES}`, 222, y + 8, {
        color: weighted >= MAX_WEIGHTED_FACES ? C.redHi : C.slate100,
        align: 'center',
      });
    }
  }

  private drawHint(ui: Ui, blocker: string | null, complete: boolean): void {
    const text = blocker ?? (complete ? 'Ready to forge' : forgeNextHint(this.tool, this.slot, this.cloneFrom));
    const color = blocker ? C.redHi : complete ? C.mintHi : C.slate300;
    ui.text(text, 222, 128, { color, align: 'center' });
  }

  private drawFooter(
    ui: Ui,
    op: ForgeOp | null,
    blocker: string | null,
    cost: number,
    isFree: boolean,
    isFreeStage: boolean,
  ): void {
    const applyLabel = isFree ? 'APPLY FREE' : `APPLY $${cost}`;
    const canApply = op !== null && blocker === null && this.autoCloseAt === null;
    if (ui.button('forge-apply', applyLabel, 146, 146, 86, 'mint', { disabled: !canApply }).clicked && op) {
      if (this.host.act({ type: 'FORGE', op })) {
        this.game.audio.play('forge');
        const target = op.kind === 'clone' ? op.to : op.slot;
        this.flash = { slot: target, until: ui.time + 300 };
        this.clearChoice();
        // In the shop the Forge stays open: from here on it takes gold.
        if (isFreeStage && this.host.run().forge === null) {
          this.autoCloseAt = ui.time + 550;
        }
      }
    }

    const doneLabel = this.confirmLeave ? 'SURE?' : isFreeStage ? 'DONE' : 'BACK';
    const doneSkin = this.confirmLeave ? 'vermilion' : 'slate';
    if (ui.button('forge-done', doneLabel, 238, 146, 60, doneSkin).clicked) {
      this.tryLeave();
    }
  }

  private onNetClick(clicked: FaceSlot): void {
    if (this.tool === 'clone') {
      if (this.cloneFrom === null) {
        this.cloneFrom = clicked;
      } else if (clicked === this.cloneFrom) {
        this.cloneFrom = null;
        this.slot = null;
      } else {
        this.slot = clicked;
      }
    } else {
      this.slot = clicked;
    }
  }

  private hasChoice(): boolean {
    return (
      this.slot !== null ||
      this.cloneFrom !== null ||
      this.carveValue !== null ||
      this.stampMaterial !== null
    );
  }

  private clearChoice(): void {
    this.slot = null;
    this.cloneFrom = null;
    this.carveValue = null;
    this.stampMaterial = null;
    this.confirmLeave = false;
  }

  private tryLeave(): void {
    const run = this.host.run();
    const isFreeStage = run.forge !== null && run.phase === 'stage';
    if (isFreeStage && run.forge!.free > 0) {
      if (!this.confirmLeave) {
        this.confirmLeave = true;
        return;
      }
      this.host.act({ type: 'FORGE_DONE' });
    }
    this.game.scenes.close();
  }
}

/** Read-only look at every die in the bag: its net and the live odds of each side. */
export class BagOverlay implements Overlay {
  readonly focus = 'bag-done';
  private index: number;

  constructor(
    private readonly game: Game,
    readonly run: RunState,
    readonly dieId: number | null = null,
  ) {
    const found = dieId !== null ? run.dice.findIndex((d) => d.id === dieId) : -1;
    this.index = found >= 0 ? found : 0;
  }

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    if (ui.input.takeKey('b')) {
      this.back();
      return;
    }
    if (ui.popup('bag', { x: 14, y: 8, w: 292, h: 164 })) {
      this.back();
      return;
    }
    ui.text('BAG', 22, 14, { color: C.goldHi });

    const dice = this.run.dice;
    if (dice.length === 0) {
      ui.text('NO DICE', 160, 80, { color: C.slate300, align: 'center' });
      if (ui.button('bag-done', 'BACK', 234, 146, 64, 'mint').clicked) this.back();
      return;
    }

    this.index = Math.max(0, Math.min(dice.length - 1, this.index));
    this.drawDiceRow(ui, dice);

    const die = dice[this.index]!;
    drawDieNet(this.game, ui, die, this.run.relics, 22, 54, { idPrefix: 'bag-net' });
    this.drawDetails(ui, die);

    if (ui.button('bag-done', 'BACK', 234, 146, 64, 'mint').clicked) this.back();
  }

  private drawDiceRow(ui: Ui, dice: readonly Die[]): void {
    const count = dice.length;
    const pitch = count > 6 ? 26 : 28;
    const rowW = (count - 1) * pitch + 24;
    const startX = Math.round(160 - rowW / 2);
    const y = 24;

    const left = ui.region('bag-prev', { x: startX - 20, y: y + 5, w: 14, h: 14 }, { disabled: count <= 1 });
    ui.sprite(left.hot ? 'stepper_left_hover' : 'stepper_left_normal', startX - 20, y + 5);
    if (left.clicked) this.index = (this.index - 1 + count) % count;

    const rightX = startX + rowW + 6;
    const right = ui.region('bag-next', { x: rightX, y: y + 5, w: 14, h: 14 }, { disabled: count <= 1 });
    ui.sprite(right.hot ? 'stepper_right_hover' : 'stepper_right_normal', rightX, y + 5);
    if (right.clicked) this.index = (this.index + 1) % count;

    dice.forEach((die, i) => {
      const x = startX + i * pitch;
      const rect = { x, y, w: 24, h: 24 };
      const r = ui.region(`bag-die-${i}`, rect);
      const selected = i === this.index;
      ui.sprite(selected ? 'panel_slot_active' : 'panel_slot_empty', x, y);
      const mat = faceMaterial(die);
      this.game.dice.static(ui.g, mat, die.face, x, y);
      drawDieFinish(this.game, die, mat, die.face, die.faces[die.slot].weight > 1, x, y);
      if (selected || r.hot) ui.focusMark(x + 1, y + 1, 22, 22);
      if (r.clicked) this.index = i;
    });
  }

  private drawDetails(ui: Ui, die: Die): void {
    const x = 148;
    const maxW = 150;
    let y = 54;

    const def = MATERIALS[die.material];
    ui.text(def.name, x, y, { color: C.goldHi });
    y += 10;

    if (die.edition) {
      const ed = EDITIONS[die.edition];
      const edLines = this.game.font.wrap(`^g${ed.name}:^0 ${ed.text}`, maxW);
      for (const line of edLines) {
        ui.text(line, x, y, { color: C.bone500 });
        y += 9;
      }
      y += 2;
    }

    const notes: string[] = [];
    if (die.hexedFrom) notes.push('^vCursed this hand^0');
    if (die.sealed) notes.push('^rSealed^0');
    if (die.steelGrowth > 0) notes.push(`^rPressed ×${(1 + die.steelGrowth).toFixed(2)}^0`);
    const sculpted = FACE_SLOTS.filter((slot) => isModifiedFace(die, slot)).length;
    if (sculpted > 0) notes.push('^ySculpted^0');
    if (die.temp) notes.push('^vTemporary clone^0');

    if (notes.length > 0) {
      const noteLines = this.game.font.wrap(notes.join(' · '), maxW);
      for (const line of noteLines) {
        ui.text(line, x, y, { color: C.bone500 });
        y += 9;
      }
      y += 2;
    }

    ui.rule(x, y, maxW, C.slate500);
    y += 4;

    const summary = summarizeOdds(die, this.run.relics);
    const bottom = y + Math.ceil(summary.length / 2) * 10;
    // A die with every kind of note needs this line for its odds.
    if (bottom + 10 <= 146) {
      ui.text('ODDS', x, y, { color: C.slate300 });
      y += 10;
    }
    const colW = 74;
    summary.forEach((row, i) => {
      const col = i % 2;
      const rowIdx = Math.floor(i / 2);
      const rx = x + col * colW;
      const ry = y + rowIdx * 10;
      ui.text(`${row.label}: ${row.pct}%`, rx, ry, { color: C.bone100 });
    });
  }
}

import { EDITIONS, RELICS } from '../engine/catalog';
import { STASH_GOLD } from '../engine/heat';
import { hasRoomFor } from '../engine/relics';
import { VIEW_H } from '../render/canvasHost';
import { C } from '../render/palette';
import type { Rect } from '../render/tooltipRenderer';
import type { Ui } from '../render/ui';
import type { Payout, RunState, StashState } from '../types';
import type { Game } from './game';
import { drawRelic, relicTip } from './pieces';

export type ClearCardAction =
  | { type: 'claim_stash'; choice: 'gold' | 'relic' }
  | { type: 'collect' };

export interface PayoutRow {
  key: 'base' | 'hands' | 'interest' | 'sweep' | 'overkill' | 'blazing';
  label: string;
  icon: string;
  value: number;
}

const ROW_STEP_MS = 240;

export function buildPayoutRows(payout: Payout): PayoutRow[] {
  const all: PayoutRow[] = [
    { key: 'base', label: 'Payout', icon: 'icon_star', value: payout.base },
    { key: 'hands', label: 'Hands left', icon: 'icon_heart_full', value: payout.hands },
    { key: 'interest', label: 'Interest', icon: 'icon_coin', value: payout.interest },
    { key: 'sweep', label: 'First-hand sweep', icon: 'icon_bolt', value: payout.sweep },
    { key: 'overkill', label: 'Overkill', icon: 'icon_star', value: payout.overkill },
    { key: 'blazing', label: 'Blazing', icon: 'icon_bolt', value: payout.blazing },
  ];
  return all.filter((row) => row.value > 0);
}

/** Round-clear overlay: High-Roller Stash choice (when earned), then the itemised payout card. */
export class ClearCard {
  stage: 'stash' | 'payout';
  readonly rows: PayoutRow[];
  private t: number;
  private ticks: number;

  constructor(
    readonly payout: Payout,
    hasStash: boolean,
    instant = false,
  ) {
    this.stage = hasStash ? 'stash' : 'payout';
    this.rows = buildPayoutRows(payout);
    this.t = instant ? 1e6 : 0;
    this.ticks = instant ? this.rows.length + 2 : 0;
  }

  onStashClaimed(): void {
    this.stage = 'payout';
    this.t = 0;
    this.ticks = 0;
  }

  update(dt: number): { sound?: 'coin' | 'buy'; sweep?: boolean } {
    if (this.stage !== 'payout') return {};
    this.t += dt;
    const totalStep = this.rows.length + 1;
    const tick = Math.min(totalStep, Math.floor(this.t / ROW_STEP_MS));
    if (tick <= this.ticks) return {};
    this.ticks = tick;
    const revealed = this.rows[tick - 1];
    return {
      sound: tick === totalStep ? 'buy' : 'coin',
      sweep: revealed?.key === 'sweep',
    };
  }

  draw(ui: Ui, game: Game, run: RunState): ClearCardAction | null {
    if (this.stage === 'stash' && run.stash) {
      return this.drawStash(ui, game, run, run.stash);
    }
    return this.drawPayout(ui);
  }

  private drawStash(ui: Ui, game: Game, run: RunState, stash: StashState): ClearCardAction | null {
    let result: ClearCardAction | null = null;
    const hasRelicOffer = stash.relic !== null;
    const w = hasRelicOffer ? 212 : 156;
    const h = 114;
    const x = Math.round(89 + (222 - w) / 2);
    const y = Math.round((VIEW_H - h) / 2);

    ui.modal(() => {
      ui.panel('panel_highlight_9s', x, y, w, h);
      ui.text('HIGH-ROLLER STASH', x + w / 2, y + 8, { color: C.goldHi, align: 'center' });
      ui.text('You survived the audit. Take one.', x + w / 2, y + 19, {
        color: C.bone500,
        align: 'center',
      });
      ui.rule(x + 8, y + 29, w - 16, C.slate500);

      const cardW = 88;
      const cardH = 74;
      const cardY = y + 34;
      const goldX = hasRelicOffer ? x + 10 : Math.round(x + (w - cardW) / 2);

      // Gold card
      const goldRect: Rect = { x: goldX, y: cardY, w: cardW, h: cardH };
      const goldR = ui.region('stash-gold', goldRect);
      ui.panel(goldR.hot ? 'panel_highlight_9s' : 'panel_dark_9s', goldX, cardY, cardW, cardH);
      ui.sprite('chip_gold_stack', goldX + Math.round((cardW - 16) / 2), cardY + 12);
      ui.text(`+$${STASH_GOLD}`, goldX + cardW / 2, cardY + 34, { color: C.goldHi, align: 'center' });
      this.drawMiniButton(ui, 'TAKE GOLD', goldX + 8, cardY + 50, cardW - 16, 'gold', goldR.hot, goldR.held, false);
      ui.tip(goldR, {
        anchor: goldRect,
        title: `+$${STASH_GOLD} Gold`,
        body: 'Straight to your bankroll.',
      });
      if (goldR.clicked) result = { type: 'claim_stash', choice: 'gold' };

      // Relic card (only when stash.relic is present)
      if (stash.relic) {
        const offer = stash.relic;
        const canTake = hasRoomFor(run.relics, offer.edition);
        const relicX = x + w - 10 - cardW;
        const relicRect: Rect = { x: relicX, y: cardY, w: cardW, h: cardH };
        const relicR = ui.region('stash-relic', relicRect, { disabled: !canTake });
        ui.panel(relicR.hot && canTake ? 'panel_highlight_9s' : 'panel_dark_9s', relicX, cardY, cardW, cardH);
        drawRelic(game, offer.id, offer.edition, relicX + Math.round((cardW - 24) / 2), cardY + 6);

        const name = RELICS[offer.id].name;
        const shownName = name.length > 13 ? `${name.slice(0, 12)}.` : name;
        ui.text(shownName, relicX + cardW / 2, cardY + 32, {
          color: canTake ? C.goldHi : C.slate500,
          align: 'center',
        });
        ui.text(EDITIONS[offer.edition].name, relicX + cardW / 2, cardY + 41, {
          color: canTake ? C.mintHi : C.slate500,
          align: 'center',
        });
        this.drawMiniButton(
          ui,
          canTake ? 'TAKE' : 'SLOTS FULL',
          relicX + 8,
          cardY + 50,
          cardW - 16,
          'mint',
          relicR.hot,
          relicR.held,
          !canTake,
        );

        const tip = relicTip(offer, relicRect);
        if (!canTake) tip.body = `${tip.body}\n^rRelic slots full^0`;
        ui.tip(relicR, tip);
        if (relicR.clicked) result = { type: 'claim_stash', choice: 'relic' };
      }
    });
    return result;
  }

  private drawPayout(ui: Ui): ClearCardAction | null {
    let result: ClearCardAction | null = null;
    const rows = this.rows;
    const rowH = 13;
    const w = 176;
    const listTop = 24;
    const totalY = listTop + rows.length * rowH + 6;
    const btnY = totalY + 14;
    const h = btnY + 24;
    const x = Math.round(89 + (222 - w) / 2);
    const y = Math.round((VIEW_H - h) / 2);

    ui.modal(() => {
      ui.panel('panel_highlight_9s', x, y, w, h);
      ui.text('ROUND CLEAR!', x + w / 2, y + 8, { color: C.goldHi, align: 'center' });
      ui.rule(x + 8, y + 19, w - 16, C.slate500);

      rows.forEach((row, i) => {
        if (this.t < (i + 1) * ROW_STEP_MS) return;
        const ry = y + listTop + i * rowH;
        ui.sprite(row.icon, x + 10, ry - 1);
        ui.text(row.label, x + 26, ry + 1, { color: C.bone500 });
        ui.text(`$${row.value}`, x + w - 10, ry + 1, { color: C.goldHi, align: 'right' });
      });

      if (this.t >= (rows.length + 1) * ROW_STEP_MS) {
        ui.rule(x + 8, y + totalY - 4, w - 16);
        ui.text('Total', x + 26, y + totalY);
        ui.text(`$${this.payout.total}`, x + w - 10, y + totalY, { color: C.goldHi, align: 'right' });
      }

      const btnX = x + Math.round((w - 52) / 2);
      const shop = ui.region('collect', { x: btnX, y: y + btnY, w: 52, h: 18 });
      if (!shop.hot && !shop.held) {
        ui.sprite('btn_shop_label', btnX, y + btnY);
      } else {
        ui.panel(`btn_gold_${shop.held ? 'pressed' : 'hover'}`, btnX, y + btnY, 52, 18);
        ui.text('SHOP', btnX + 26, y + btnY + (shop.held ? 7 : 5), {
          color: C.ink,
          align: 'center',
          shadow: null,
        });
      }
      if (shop.clicked) result = { type: 'collect' };
    });
    return result;
  }

  private drawMiniButton(
    ui: Ui,
    label: string,
    x: number,
    y: number,
    w: number,
    skin: 'gold' | 'mint',
    hot: boolean,
    held: boolean,
    disabled: boolean,
  ): void {
    const h = 16;
    if (disabled) {
      ui.panel('btn_slate_pressed', x, y, w, h);
      ui.text(label, x + w / 2, y + 5, { color: C.slate700, align: 'center', shadow: null });
      return;
    }
    const state = held ? 'pressed' : hot ? 'hover' : 'normal';
    ui.panel(`btn_${skin}_${state}`, x, y, w, h);
    ui.text(label, x + w / 2, y + (held ? 6 : 4), { color: C.ink, align: 'center', shadow: null });
  }
}

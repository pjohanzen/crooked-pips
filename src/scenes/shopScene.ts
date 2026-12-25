import { Actor } from '../assets/spriteAnim';
import type { Mood, SfxName } from '../audio/soundEngine';
import { nextBoss } from '../engine/bosses';
import {
  BOSSES,
  EDITIONS,
  HANDS,
  MATERIALS,
  MAX_HAND_LEVEL,
  TOTAL_ROUNDS,
  bagSize,
  goalFor,
  handBase,
  pipValue,
  roundDef,
} from '../engine/catalog';
import { FACE_SLOTS, isModifiedFace } from '../engine/dice';
import { heatTier } from '../engine/heat';
import { applyAction } from '../engine/runMachine';
import { formatMult } from '../engine/scoring';
import { formatCompact } from '../render/numberFormat';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import { VfxManager } from '../render/vfxManager';
import type { Die, FaceSlot, RunAction, RunState } from '../types';
import type { Game } from './game';
import { type RunHost, openRun } from './flow';
import { BagOverlay, ForgeOverlay } from './forgeModal';
import { approach } from './gameplayScene';
import { HandLevelsOverlay } from './handLevelsModal';
import { drawShopHint, finishHints } from './hints';
import { HoldRestart } from './holdRestart';
import { PauseOverlay } from './pauseOverlay';
import {
  ACT_TILES,
  RelicTray,
  cheatTip,
  dieTip,
  drawBackground,
  drawCheat,
  drawCheatDock,
  drawDieSide,
  drawPlaybook,
  drawRelic,
  editionText,
  materialText,
  relicTip,
} from './pieces';
import type { Scene } from './sceneManager';

const OFFERS = { x: 89, y: 38, w: 222, h: 73 };
const CARD_X0 = 98;
const CARD_PITCH = 30;
const QUIPS = {
  hello: ['Everything is slightly used.', 'No refunds. Half refunds.', 'The dice asked about you.'],
  sold: ['Pleasure cheating with you.', 'It fell off a table.', 'You never saw me.'],
  broke: ['Come back with gold.', 'I do not do credit.'],
  reroll: ['Fresh stock. Same prices.', 'Look again.'],
  forged: ['Sharp work.', 'The table will never notice.', 'A little heavier now.'],
};

interface OfferCard {
  key: string;
  slot: number;
  price: number;
  sold: boolean;
  draw: (x: number, y: number) => void;
  tip: (rect: { x: number; y: number; w: number; h: number }) => ReturnType<typeof relicTip>;
  buy: () => void;
}

const OFFER_GROUPS: readonly { label: string; first: number; last: number }[] = [
  { label: 'RELICS', first: 0, last: 1 },
  { label: 'CHEATS', first: 2, last: 3 },
  { label: 'DIE', first: 4, last: 4 },
  { label: 'PLAYBOOKS', first: 5, last: 6 },
];

export class ShopScene implements Scene {
  readonly mood: Mood = 'shop';
  private readonly broker: Actor;
  private readonly vfx: VfxManager;
  private readonly relics: RelicTray;
  private readonly restart: HoldRestart;
  private shownGold: number;
  private quip = pick(QUIPS.hello);
  private quipBad = false;
  private hovered: string | null = null;
  private swapping = false;
  /** What opened the swap, to go back to. */
  private swapFrom: string | null = null;

  constructor(
    private readonly game: Game,
    private run: RunState,
  ) {
    this.broker = new Actor(game.assets, 'the_broker');
    this.vfx = new VfxManager(game.assets, game.font);
    this.relics = new RelicTray(game, true);
    this.restart = new HoldRestart(game);
    this.shownGold = run.gold;
    game.ui.focusId = 'offer0';
  }

  update(dt: number): void {
    this.broker.update(dt);
    this.vfx.shakeEnabled = this.game.settings.shake;
    this.vfx.update(dt);
    this.shownGold = approach(this.shownGold, this.run.gold, dt, 90);
    this.restart.update(dt, this.run);
  }

  back(): void {
    if (this.relics.selected !== null) this.closeRelic(this.relics.selected);
    else if (this.swapping) this.closeSwap();
    else this.game.scenes.open(new PauseOverlay(this.game, this.run));
  }

  private closeSwap(): void {
    this.swapping = false;
    this.game.ui.focusId = this.swapFrom;
  }

  /** The gamepad goes back to the relic, not to whatever for sale is nearest. */
  private closeRelic(slot: number): void {
    this.relics.selected = null;
    this.game.ui.focusId = `relic${Math.min(slot, this.run.relics.length - 1)}`;
  }

  draw(ui: Ui): void {
    const next = this.run.round + 1;
    if (!this.swapping && this.relics.selected === null) {
      if (ui.input.takeKey('h')) this.game.scenes.open(new HandLevelsOverlay(this.game, this.run));
      else if (ui.input.takeKey('b')) this.game.scenes.open(new BagOverlay(this.game, this.run));
      else if (ui.input.takeKey('f')) this.game.scenes.open(new ForgeOverlay(this.game, this.forgeHost()));
    }
    drawBackground(ui, ACT_TILES[roundDef(this.run.round).act]);
    ui.g.save();
    ui.g.translate(this.vfx.offsetX, this.vfx.offsetY);
    this.drawSidebar(ui, next);
    const moved = this.relics.draw(ui, this.run, true);
    this.drawSign(ui);
    this.drawOffers(ui);
    this.drawInventory(ui);
    this.drawFooter(ui);
    this.vfx.drawOver(ui.g);
    ui.g.restore();
    drawShopHint(ui, this.game);
    if (this.swapping) this.drawSwap(ui);
    const action = this.relics.drawPopup(ui, this.run.relics) ?? moved;
    if (action?.type === 'move') {
      if (this.act({ type: 'MOVE_RELIC', slot: action.slot, to: action.to })) this.sound('lock');
    } else if (action?.type === 'sell') {
      this.act({ type: 'SELL_RELIC', slot: action.slot });
      this.closeRelic(action.slot);
    }
    this.restart.draw(ui);
  }

  private forgeHost(): RunHost {
    return {
      run: () => this.run,
      act: (action) => this.act(action),
    };
  }

  // --- Engine bridge ---------------------------------------------------------------------------

  private act(action: RunAction): boolean {
    const { state, events } = applyAction(this.run, action);
    const event = events[0];
    if (event?.type === 'denied') {
      this.sound('denied');
      this.quip = event.reason === 'Not enough gold' ? pick(QUIPS.broke) : `${event.reason}.`;
      this.quipBad = true;
      return false;
    }
    this.run = state;
    this.quipBad = false;
    this.game.commit(state, events);
    if (event?.type === 'bought') {
      this.sound('buy');
      this.broker.play('sold', null);
      this.quip = pick(QUIPS.sold);
      this.vfx.play('vfx_coin_fountain', 43, 30);
      this.vfx.badge(event.free ? 'FREE!' : `-$${event.price}`, event.free ? 'good' : 'gold', 43, 74);
      if (event.kind === 'playbook') this.vfx.badge('LEVEL UP', 'good', 200, 62);
    } else if (event?.type === 'sold') {
      this.sound('coin');
      this.quip = `Sold for $${event.price}.`;
      this.vfx.badge(`+$${event.price}`, 'gold', 43, 74);
    } else if (event?.type === 'shop_rerolled') {
      this.sound('rattle');
      this.quip = pick(QUIPS.reroll);
      for (let i = 0; i < 7; i++) this.vfx.play('vfx_dust_land_puff', CARD_X0 + i * CARD_PITCH, 65);
    } else if (event?.type === 'coupon') {
      this.sound('cheat');
      this.quip = event.armed ? 'Coupon out. Next item is free.' : 'Changed your mind?';
    } else if (event?.type === 'forged') {
      // ForgeOverlay plays its own forge sound.
      this.quip = pick(QUIPS.forged);
      this.vfx.badge(event.cost > 0 ? `-$${event.cost}` : 'FREE!', event.cost > 0 ? 'gold' : 'good', 43, 74);
    }
    return true;
  }

  // --- Panels ----------------------------------------------------------------------------------

  private drawSidebar(ui: Ui, next: number): void {
    const cx = 43;
    const { run } = this;
    ui.panel('panel_dark_9s', 7, 7, 72, 166);
    this.broker.draw(ui.g, 19, 10);
    ui.rule(14, 59, 58);
    const goldValue = Math.round(this.shownGold);
    ui.text('GOLD', cx, 62, { color: C.slate100, align: 'center' });
    ui.text(`$${goldValue > 9999 ? formatCompact(goldValue) : goldValue}`, cx, 71, {
      color: C.goldHi,
      align: 'center',
    });
    ui.rule(14, 80, 58);

    if (next > TOTAL_ROUNDS) {
      ui.text('ENDLESS', cx, 83, { color: C.violetHi, align: 'center' });
      ui.text(`${next}`, cx, 92, { color: C.goldHi, align: 'center' });
    } else {
      ui.text('NEXT', cx, 83, { color: C.slate100, align: 'center' });
      ui.text(`${next} / ${TOTAL_ROUNDS}`, cx, 92, { color: C.goldHi, align: 'center' });
    }
    ui.rule(14, 101, 58);
    ui.text('GOAL', cx, 104, { color: C.slate100, align: 'center' });
    ui.text(formatCompact(goalFor(next, run.stake, run.deck)), cx, 113, { align: 'center' });
    ui.rule(14, 122, 58);

    const tier = heatTier(run.heat.value);
    const heatColor = tier === 'blazing' ? C.redHi : tier === 'hot' ? C.goldHi : C.slate300;
    ui.text(`HEAT ${Math.round(run.heat.value)}%`, cx, 126, { color: heatColor, align: 'center' });

    this.drawNextBoss(ui, cx, next);
  }

  /** Always there: red when the next round is the boss, quiet while it is further away. */
  private drawNextBoss(ui: Ui, cx: number, next: number): void {
    const { round, rule } = nextBoss(this.run, next);
    const boss = BOSSES[rule];
    const rect = { x: 11, y: 138, w: 64, h: 31 };
    const r = ui.region('next-boss', rect);
    const lines = this.game.font.wrap(boss.name, 56);
    if (round === next) {
      ui.g.fillStyle = C.blood;
      ui.g.fillRect(13, 140, 60, 27);
      // Short names leave room for the skull above them, long ones for it beside the first line.
      if (lines.length === 1) ui.sprite('icon_skull', 37, 141);
      lines.forEach((line, i) => {
        ui.text(line, cx, (lines.length === 1 ? 156 : 145) + i * 11, { color: C.redHi, align: 'center' });
      });
    } else {
      ui.rule(14, 137, 58);
      ui.text(`BOSS R${round}`, cx, 141, { color: C.slate100, align: 'center' });
      lines.forEach((line, i) => {
        ui.text(line, cx, (lines.length === 1 ? 155 : 151) + i * 9, { color: C.redHi, align: 'center' });
      });
    }
    if (r.hot && ui.focusVisible) ui.focusMark(13, 140, 60, 27);
    ui.tip(r, {
      anchor: rect,
      title: `Boss: ${boss.name}`,
      tag: `R${round}`,
      body: boss.text,
      titleColor: C.redHi,
    });
  }

  private drawSign(ui: Ui): void {
    ui.text("BROKER'S", 274, 12, { color: C.goldHi, align: 'center', outline: true });
    ui.text('SHOP', 274, 22, { color: C.goldHi, align: 'center', outline: true });
    if (ui.gear()) this.game.scenes.open(new PauseOverlay(this.game, this.run));
  }

  private offers(ui: Ui): OfferCard[] {
    const shop = this.run.shop;
    if (!shop) return [];
    const priceTag = (price: number): string => (price === 0 ? 'FREE' : `$${price}`);
    const relics = shop.relics.map((o, index): OfferCard => ({
      key: `relic-${o.id}`,
      slot: index,
      price: o.price,
      sold: o.sold,
      draw: (x, y) => drawRelic(this.game, o.id, o.edition, x, y),
      tip: (rect) => relicTip(o, rect, { tag: priceTag(o.price) }),
      buy: () => this.act({ type: 'BUY_RELIC', index }),
    }));
    const cheats = shop.cheats.map((o, index): OfferCard => ({
      key: `cheat-${o.id}`,
      slot: 2 + index,
      price: o.price,
      sold: o.sold,
      draw: (x, y) => drawCheat(ui, o.id, x, y),
      tip: (rect) => cheatTip(o.id, rect, priceTag(o.price)),
      buy: () => this.act({ type: 'BUY_CHEAT', index }),
    }));
    const { die } = shop;
    const dice: OfferCard = {
      key: `die-${die.id}`,
      slot: 4,
      price: die.price,
      sold: die.sold,
      draw: (x, y) => {
        this.game.dice.static(ui.g, die.id, 6, x, y);
        if (die.edition) {
          this.game.editions.dieEdition(ui.g, `die_${die.id}_6`, die.edition, x, y, ui.time);
        }
      },
      tip: (anchor) => ({
        anchor,
        title: MATERIALS[die.id].name,
        body: die.edition ? `${materialText(die.id)}\n${editionText(die.edition)}` : materialText(die.id),
        tag: priceTag(die.price),
        titleColor: C.mintHi,
      }),
      buy: () => {
        if (!shop.couponArmed && this.run.gold < die.price) {
          this.act({ type: 'BUY_DIE', dieId: this.run.dice[0]?.id ?? null });
          return;
        }
        this.swapping = true;
        this.swapFrom = ui.focusId;
        ui.focusId = null;
      },
    };
    const playbooks = shop.playbooks.map((o, index): OfferCard => ({
      key: `playbook-${o.id}`,
      slot: 5 + index,
      price: o.price,
      sold: o.sold,
      draw: (x, y) => drawPlaybook(ui, o.id, x, y),
      tip: (anchor) => {
        const level = this.run.handLevels[o.id];
        const nextLevel = Math.min(MAX_HAND_LEVEL, level + 1);
        const cur = handBase(o.id, level);
        const nxt = handBase(o.id, nextLevel);
        return {
          anchor,
          title: HANDS[o.id].name,
          body: `LV.${level} to LV.${nextLevel}\n^b${cur.pips}^0 × ^r${formatMult(cur.mult)}^0 to ^b${nxt.pips}^0 × ^r${formatMult(nxt.mult)}^0`,
          tag: priceTag(o.price),
        };
      },
      buy: () => this.act({ type: 'BUY_PLAYBOOK', index }),
    }));
    return [...relics, ...cheats, dice, ...playbooks];
  }

  private drawOffers(ui: Ui): void {
    ui.panel('table_tray_9slice', OFFERS.x, OFFERS.y, OFFERS.w, OFFERS.h);
    const coupon = this.run.shop?.couponArmed ?? false;

    for (const group of OFFER_GROUPS) {
      const left = CARD_X0 + group.first * CARD_PITCH;
      const right = CARD_X0 + group.last * CARD_PITCH + 24;
      ui.text(group.label, Math.round((left + right) / 2), OFFERS.y + 5, {
        color: C.slate300,
        align: 'center',
      });
      if (group.first > 0) {
        ui.g.fillStyle = C.slate700;
        ui.g.fillRect(left - 3, OFFERS.y + 15, 1, 36);
      }
    }

    let hovered: string | null = null;
    this.offers(ui).forEach((offer, i) => {
      const slotX = CARD_X0 + offer.slot * CARD_PITCH;
      const rect = { x: slotX - 2, y: OFFERS.y + 13, w: 28, h: 39 };
      const r = ui.region(`offer${i}`, rect, { disabled: offer.sold });
      const cx = slotX + 12;
      const y = OFFERS.y + 15 - (r.hot && !offer.sold ? 1 : 0);
      ui.sprite(offer.sold ? 'panel_slot_locked' : r.hot ? 'panel_slot_active' : 'panel_slot_empty', slotX, y);
      if (offer.sold) {
        ui.text('SOLD', cx, OFFERS.y + 42, { color: C.slate500, align: 'center' });
        return;
      }
      offer.draw(slotX, y);
      const isFree = coupon || offer.price === 0;
      const affordable = isFree || this.run.gold >= offer.price;
      ui.text(isFree ? 'FREE' : `$${offer.price}`, cx, OFFERS.y + 42, {
        color: isFree ? C.mintHi : affordable ? C.goldHi : C.slate500,
        align: 'center',
      });
      if (r.hot) {
        hovered = offer.key;
        ui.tip(r, offer.tip(rect));
      }
      if (r.clicked) offer.buy();
    });
    if (hovered && hovered !== this.hovered) this.broker.play('offer');
    this.hovered = hovered;
    ui.rule(OFFERS.x + 8, OFFERS.y + 55, OFFERS.w - 16);
    ui.text(this.quip, OFFERS.x + OFFERS.w / 2, OFFERS.y + 59, {
      color: this.quipBad ? C.redHi : C.bone500,
      align: 'center',
    });
  }

  private drawInventory(ui: Ui): void {
    const shop = this.run.shop;
    const coupon = this.run.cheats.indexOf('rigged_coupon');
    const clicked = drawCheatDock(ui, this.run.cheats, 89, 115, {
      active: shop?.couponArmed ? coupon : null,
      interactive: true,
      usable: (id) => id === 'rigged_coupon',
    });
    if (clicked) this.act({ type: 'TOGGLE_COUPON' });

    ui.panel('panel_dark_9s', 219, 115, 92, 32);
    this.run.dice.forEach((die, i) => {
      const x = 219 + 5 + i * 15;
      const rect = { x: x + 2, y: 119, w: i === this.run.dice.length - 1 ? 20 : 15, h: 24 };
      const r = ui.region(`bag${i}`, rect, { inspectable: true });
      drawDieSide(this.game, die, bestSlot(die), x, 119 - (r.hot ? 1 : 0));
      if (die.sealed) {
        ui.g.fillStyle = C.ink;
        ui.g.fillRect(x + 4, 135, 6, 6);
        ui.g.fillStyle = C.red;
        ui.g.fillRect(x + 5, 136, 4, 4);
      }
      const tip = dieTip(die, this.run.relics, rect);
      ui.tip(r, { ...tip, body: `${tip.body}\n^dClick: Forge. Hold: inspect.^0` });
      if (r.clicked) this.game.scenes.open(new ForgeOverlay(this.game, this.forgeHost(), die.id));
      else if (r.inspected) this.game.scenes.open(new BagOverlay(this.game, this.run, die.id));
    });
  }

  private drawFooter(ui: Ui): void {
    const cost = this.run.shop?.rerollCost ?? 0;
    const reroll = ui.button('reroll', `REROLL $${cost}`, 89, 154, 76, 'gold', {
      disabled: this.run.gold < cost,
    });
    ui.tip(reroll, {
      anchor: { x: 89, y: 154, w: 76, h: 18 },
      title: 'Reroll the shop',
      body: 'New stock in every slot. Each reroll costs $1 more this visit.',
    });
    if (reroll.clicked) this.act({ type: 'REROLL_SHOP' });

    const freeForges = this.run.forge?.free ?? 0;
    const forge = ui.button('forge', 'FORGE', 169, 154, 60, 'vermilion');
    ui.tip(forge, {
      anchor: { x: 169, y: 154, w: 60, h: 18 },
      title: 'Dice Forge',
      body: `Carve, clone, stamp or weight faces on your dice.${freeForges > 0 ? `\n^g${freeForges} free this visit.^0` : ''}`,
    });
    if (freeForges > 0) this.vfx.drawBadge(ui.g, `${freeForges} FREE`, 'gold', 211, 143);
    if (forge.clicked) this.game.scenes.open(new ForgeOverlay(this.game, this.forgeHost()));

    const go = ui.button('next', 'NEXT ROUND', 233, 154, 78, 'mint');
    if (go.clicked && this.act({ type: 'NEXT_ROUND' })) {
      finishHints(this.game);
      const run = this.run;
      this.game.scenes.go(() => openRun(this.game, run));
    }
  }

  /** Pick which die becomes the new material, or fill a slot a shattered die left. */
  private drawSwap(ui: Ui): void {
    const offer = this.run.shop?.die;
    if (!offer) return;
    ui.modal(() => {
      ui.dim();
      if (ui.popup('swap', { x: 50, y: 34, w: 220, h: 112 })) {
        this.closeSwap();
        return;
      }
      const room = this.run.dice.length < bagSize(this.run.deck);
      ui.text(room ? 'SWAP A DIE OR FILL THE GAP' : 'SWAP WHICH DIE?', 160, 42, {
        color: C.goldHi,
        align: 'center',
      });
      this.game.dice.static(ui.g, offer.id, 'special', 148, 52);
      if (offer.edition) {
        this.game.editions.dieEdition(ui.g, `die_${offer.id}_special`, offer.edition, 148, 52, ui.time);
      }
      ui.text(MATERIALS[offer.id].name, 160, 77, { color: C.mintHi, align: 'center' });

      const slots = this.run.dice.length + (room ? 1 : 0);
      const left = 160 - (slots * 32 - 8) / 2;
      for (let i = 0; i < slots; i++) {
        const die = this.run.dice[i];
        const rect = { x: left + i * 32, y: 90, w: 24, h: 24 };
        const same = die?.material === offer.id;
        const r = ui.region(`swap${i}`, rect, { disabled: same });
        if (die) {
          const y = rect.y - (r.hot && !same ? 1 : 0);
          drawDieSide(this.game, die, bestSlot(die), rect.x, y);
          if (die.sealed) {
            ui.g.fillStyle = C.ink;
            ui.g.fillRect(rect.x + 4, y + 16, 6, 6);
            ui.g.fillStyle = C.red;
            ui.g.fillRect(rect.x + 5, y + 17, 4, 4);
          }
          const tip = dieTip(die, this.run.relics, rect);
          const warning = swapLossWarning(die);
          ui.tip(r, warning ? { ...tip, body: `${tip.body}\n${warning}` } : tip);
          if (same) ui.sprite('icon_cross', rect.x + 6, rect.y + 6);
        } else {
          ui.sprite(r.hot ? 'panel_slot_active' : 'panel_slot_empty', rect.x, rect.y);
          ui.text('+', rect.x + 12, rect.y + 9, { color: C.mintHi, align: 'center' });
        }
        if (r.hot && !same) ui.focusMark(rect.x + 2, rect.y + 2, 20, 20);
        if (r.clicked) {
          this.closeSwap();
          this.act({ type: 'BUY_DIE', dieId: die?.id ?? null });
        }
      }
      if (ui.button('swap-cancel', 'CANCEL', 128, 122, 64, 'slate').clicked) this.closeSwap();
    });
  }

  private sound(name: SfxName): void {
    this.game.audio.play(name);
  }
}

function bestSlot(die: Die): FaceSlot {
  const special = FACE_SLOTS.find((slot) => die.faces[slot].value === 'special');
  if (special !== undefined) return special;
  let best: FaceSlot = 5;
  let bestPips = -1;
  for (const slot of FACE_SLOTS) {
    const pips = pipValue(die.faces[slot].value);
    if (pips >= bestPips) {
      bestPips = pips;
      best = slot;
    }
  }
  return best;
}

function swapLossWarning(die: Die): string | null {
  const lost: string[] = [];
  if (FACE_SLOTS.some((slot) => isModifiedFace(die, slot))) lost.push('sculpted faces');
  if (die.sealed) lost.push('Wax Seal');
  if (die.edition) lost.push(`${EDITIONS[die.edition].name} edition`);
  return lost.length > 0 ? `^rLoses ${lost.join(', ')}.^0` : null;
}

function pick(lines: readonly string[]): string {
  return lines[Math.floor(Math.random() * lines.length)]!;
}

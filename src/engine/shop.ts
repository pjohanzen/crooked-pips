import type {
  CheatId,
  Die,
  DieEdition,
  Edition,
  ForgeOp,
  GameEvent,
  HandRank,
  Material,
  RelicId,
  RelicOffer,
  RunState,
  ShopOffer,
  ShopState,
} from '../types';
import {
  BAG_SIZE,
  CHEATS,
  CHEAT_ORDER,
  EDITIONS,
  EDITION_ORDER,
  HANDS,
  HAND_ORDER,
  MATERIALS,
  MATERIAL_ORDER,
  MAX_CHEATS,
  MAX_HAND_LEVEL,
  RELICS,
  RELIC_REFUND,
  STAKES,
} from './catalog';
import { createDie, rollSlot } from './dice';
import { FORGE_COST, applyForge, forgeBlocker } from './diceForge';
import { createRelic, hasRoomFor } from './relics';
import type { Rng } from './rng';

const RELIC_OFFERS = 2;
const CHEAT_OFFERS = 2;
const PLAYBOOK_OFFERS = 2;

export function relicRefund(relic: RelicId): number {
  return Math.max(1, Math.floor(RELICS[relic].price * RELIC_REFUND));
}

export function relicPool(state: RunState): RelicId[] {
  const stashId = state.stash?.relic?.id;
  return state.relicPool.filter(
    (id) =>
      !state.relics.some((r) => r.id === id) &&
      !(id === 'loaded_heart' && state.heartUsed) &&
      id !== stashId,
  );
}

function rollEdition(rng: Rng): Edition | null {
  let draw = rng.next();
  for (const edition of EDITION_ORDER) {
    draw -= EDITIONS[edition].odds;
    if (draw < 0) return edition;
  }
  return null;
}

function rollDieEdition(rng: Rng): DieEdition | null {
  let draw = rng.next();
  for (const edition of EDITION_ORDER) {
    if (edition === 'smuggled') continue;
    draw -= EDITIONS[edition].odds;
    if (draw < 0) return edition;
  }
  return null;
}

function applyClearance(stock: Pick<ShopState, 'relics' | 'cheats' | 'die' | 'playbooks'>): void {
  const cap = (offer: ShopOffer<string>): void => {
    if (offer.price > 1) offer.price = 1;
  };
  for (const r of stock.relics) cap(r);
  for (const c of stock.cheats) cap(c);
  cap(stock.die);
  for (const p of stock.playbooks) cap(p);
}

/** Fresh stock. The reroll price is left to the caller so it can escalate within a visit. */
function rollStock(
  state: RunState,
  rng: Rng,
  preservedParadox?: RelicOffer,
): Pick<ShopState, 'relics' | 'cheats' | 'die' | 'playbooks'> {
  const materials = MATERIAL_ORDER.filter((m) => MATERIALS[m].price !== null);
  const material = rng.pick<Material>(materials);
  const pool = preservedParadox
    ? relicPool(state).filter((id) => id !== preservedParadox.id)
    : relicPool(state);
  const rolledRelics: RelicOffer[] = rng
    .sample<RelicId>(pool, preservedParadox ? RELIC_OFFERS - 1 : RELIC_OFFERS)
    .map((id) => ({ id, price: RELICS[id].price, sold: false, edition: rollEdition(rng) }));
  const relics = preservedParadox ? [preservedParadox, ...rolledRelics] : rolledRelics;

  const stock: Pick<ShopState, 'relics' | 'cheats' | 'die' | 'playbooks'> = {
    relics,
    cheats: rng
      .sample<CheatId>(CHEAT_ORDER, CHEAT_OFFERS)
      .map((id) => ({ id, price: CHEATS[id].price, sold: false })),
    die: {
      id: material,
      price: MATERIALS[material].price ?? 0,
      sold: false,
      edition: rollDieEdition(rng),
    },
    playbooks: rng
      .sample<HandRank>(HAND_ORDER, PLAYBOOK_OFFERS)
      .map((id) => ({ id, price: HANDS[id].playbookPrice, sold: false })),
  };
  if (state.tags.includes('tag_clearance')) applyClearance(stock);
  return stock;
}

export function openShop(state: RunState, rng: Rng): ShopState {
  const hasParadox = state.tags.includes('tag_paradox');
  if (hasParadox) {
    state.tags = state.tags.filter((t) => t !== 'tag_paradox');
  }
  const stock = rollStock(state, rng);
  if (hasParadox && stock.relics[0]) {
    stock.relics[0].edition = 'paradox';
    stock.relics[0].price = 0;
  }
  return {
    ...stock,
    rerollCost: STAKES[state.stake].shopRerollCost,
    couponArmed: false,
  };
}

const denied = (reason: string): GameEvent[] => [{ type: 'denied', reason }];

/** Charges a draft state for an offer, spending the armed coupon instead of gold if there is one. */
function pay(state: RunState, shop: ShopState, price: number): { free: boolean } | null {
  if (shop.couponArmed) {
    const slot = state.cheats.indexOf('rigged_coupon');
    if (slot >= 0) state.cheats.splice(slot, 1);
    state.stats.cheatsUsed++;
    shop.couponArmed = false;
    return { free: true };
  }
  if (state.gold < price) return null;
  state.gold -= price;
  return { free: false };
}

export function buyRelic(state: RunState, shop: ShopState, index: number): GameEvent[] {
  const offer = shop.relics[index];
  if (!offer || offer.sold) return denied('Sold out');
  if (!hasRoomFor(state.relics, offer.edition)) return denied('Relic slots full');
  const paid = pay(state, shop, offer.price);
  if (!paid) return denied('Not enough gold');
  offer.sold = true;
  state.relics.push(createRelic(state.nextRelicUid++, offer.id, offer.edition));
  state.stats.relicsBought++;
  return [
    { type: 'bought', kind: 'relic', id: offer.id, price: paid.free ? 0 : offer.price, ...paid },
  ];
}

export function buyCheat(state: RunState, shop: ShopState, index: number): GameEvent[] {
  const offer = shop.cheats[index];
  if (!offer || offer.sold) return denied('Sold out');
  // The coupon leaves its slot when it pays, so it always makes room for itself.
  if (state.cheats.length >= MAX_CHEATS && !shop.couponArmed) return denied('Cheat slots full');
  const paid = pay(state, shop, offer.price);
  if (!paid) return denied('Not enough gold');
  offer.sold = true;
  state.cheats.push(offer.id);
  return [
    { type: 'bought', kind: 'cheat', id: offer.id, price: paid.free ? 0 : offer.price, ...paid },
  ];
}

/** Swaps a die's material, or fills a slot left by a shattered die when dieId is null. */
export function buyDie(
  state: RunState,
  shop: ShopState,
  dieId: number | null,
  rng: Rng,
): GameEvent[] {
  const offer = shop.die;
  if (offer.sold) return denied('Sold out');
  let target: Die | undefined;
  if (dieId === null) {
    if (state.dice.length >= BAG_SIZE) return denied('Bag is full');
  } else {
    target = state.dice.find((d) => d.id === dieId);
    if (!target) return denied('Pick a die');
    if (target.material === offer.id) return denied('Same material');
  }
  const paid = pay(state, shop, offer.price);
  if (!paid) return denied('Not enough gold');
  offer.sold = true;
  // Seals, sculpting and editions belong to the old die and leave with it.
  const fresh = createDie(target?.id ?? state.nextDieId++, offer.id, offer.edition);
  fresh.next = rollSlot(rng, fresh, state.relics);
  if (target) state.dice[state.dice.indexOf(target)] = fresh;
  else state.dice.push(fresh);
  return [
    { type: 'bought', kind: 'die', id: offer.id, price: paid.free ? 0 : offer.price, ...paid },
  ];
}

export function buyPlaybook(state: RunState, shop: ShopState, index: number): GameEvent[] {
  const offer = shop.playbooks[index];
  if (!offer || offer.sold) return denied('Sold out');
  const paid = pay(state, shop, offer.price);
  if (!paid) return denied('Not enough gold');
  offer.sold = true;
  state.handLevels[offer.id] = Math.min(MAX_HAND_LEVEL, state.handLevels[offer.id] + 1);
  return [
    { type: 'bought', kind: 'playbook', id: offer.id, price: paid.free ? 0 : offer.price, ...paid },
  ];
}

export function forge(state: RunState, op: ForgeOp): GameEvent[] {
  const freeSession = state.forge !== null && state.forge.free > 0;
  if (!freeSession && state.phase !== 'shop') return denied('Not now');
  const die = state.dice.find((d) => d.id === op.dieId);
  if (!die) return denied('Pick a die');
  const blocked = forgeBlocker(die, op);
  if (blocked) return denied(blocked);
  const cost = freeSession ? 0 : FORGE_COST[op.kind];
  if (cost > state.gold) return denied('Not enough gold');
  state.gold -= cost;
  if (freeSession) {
    state.forge!.free -= 1;
    if (state.forge!.free <= 0) state.forge = null;
  }
  applyForge(die, op);
  return [{ type: 'forged', kind: op.kind, dieId: op.dieId, cost }];
}

export function sellRelic(state: RunState, slot: number): GameEvent[] {
  const relic = state.relics[slot];
  if (!relic) return denied('Empty slot');
  const price = relicRefund(relic.id);
  state.relics.splice(slot, 1);
  state.gold += price;
  return [{ type: 'sold', relic: relic.id, price }];
}

export function rerollShop(state: RunState, shop: ShopState, rng: Rng): GameEvent[] {
  if (state.gold < shop.rerollCost) return denied('Not enough gold');
  const cost = shop.rerollCost;
  state.gold -= cost;
  const preserved = shop.relics.find((r) => !r.sold && r.edition === 'paradox' && r.price === 0);
  Object.assign(shop, rollStock(state, rng, preserved));
  shop.rerollCost = cost + 1;
  return [{ type: 'shop_rerolled', cost }];
}

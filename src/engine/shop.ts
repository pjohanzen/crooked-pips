import type { CheatId, Die, GameEvent, Material, RelicId, RunState, ShopState } from '../types';
import {
  BAG_SIZE,
  CHEATS,
  CHEAT_ORDER,
  MATERIALS,
  MATERIAL_ORDER,
  MAX_CHEATS,
  MAX_RELICS,
  RELICS,
  RELIC_ORDER,
  RELIC_REFUND,
  STAKES,
} from './catalog';
import { createDie, rollFace } from './dice';
import type { Rng } from './rng';

const RELIC_OFFERS = 2;
const CHEAT_OFFERS = 2;

export function relicRefund(relic: RelicId): number {
  return Math.max(1, Math.floor(RELICS[relic].price * RELIC_REFUND));
}

export function relicPool(state: RunState): RelicId[] {
  return RELIC_ORDER.filter(
    (id) => !state.relics.includes(id) && !(id === 'loaded_heart' && state.heartUsed),
  );
}

/** Fresh stock. The reroll price is left to the caller so it can escalate within a visit. */
function rollStock(state: RunState, rng: Rng): Pick<ShopState, 'relics' | 'cheats' | 'die'> {
  const materials = MATERIAL_ORDER.filter((m) => MATERIALS[m].price !== null);
  const material = rng.pick<Material>(materials);
  return {
    relics: rng
      .sample<RelicId>(relicPool(state), RELIC_OFFERS)
      .map((id) => ({ id, price: RELICS[id].price, sold: false })),
    cheats: rng
      .sample<CheatId>(CHEAT_ORDER, CHEAT_OFFERS)
      .map((id) => ({ id, price: CHEATS[id].price, sold: false })),
    die: { id: material, price: MATERIALS[material].price ?? 0, sold: false },
  };
}

export function openShop(state: RunState, rng: Rng): ShopState {
  return {
    ...rollStock(state, rng),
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
  if (state.relics.length >= MAX_RELICS) return denied('Relic slots full');
  const paid = pay(state, shop, offer.price);
  if (!paid) return denied('Not enough gold');
  offer.sold = true;
  state.relics.push(offer.id);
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
  const next = rollFace(rng, offer.id, state.relics);
  if (target) {
    // A wax seal belongs to the old die and leaves with it.
    const fresh = createDie(target.id, offer.id, 6, next);
    state.dice[state.dice.indexOf(target)] = fresh;
  } else {
    state.dice.push(createDie(state.nextDieId++, offer.id, 6, next));
  }
  return [
    { type: 'bought', kind: 'die', id: offer.id, price: paid.free ? 0 : offer.price, ...paid },
  ];
}

export function sellRelic(state: RunState, slot: number): GameEvent[] {
  const relic = state.relics[slot];
  if (!relic) return denied('Empty slot');
  const price = relicRefund(relic);
  state.relics.splice(slot, 1);
  state.gold += price;
  return [{ type: 'sold', relic, price }];
}

export function rerollShop(state: RunState, shop: ShopState, rng: Rng): GameEvent[] {
  if (state.gold < shop.rerollCost) return denied('Not enough gold');
  const cost = shop.rerollCost;
  state.gold -= cost;
  Object.assign(shop, rollStock(state, rng));
  shop.rerollCost = cost + 1;
  return [{ type: 'shop_rerolled', cost }];
}

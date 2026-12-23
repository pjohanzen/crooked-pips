import { describe, expect, it } from 'vitest';
import { RELICS } from '../src/engine/catalog';
import { applyAction, createRun } from '../src/engine/runMachine';
import type { RunState, ShopState } from '../src/types';
import { dice, ivory, relicIds, relics, run } from './helpers';

const PAYOUT = { base: 4, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 4 };
const stock = (patch: Partial<ShopState> = {}): ShopState => ({
  relics: [
    { id: 'magnet', price: 5, sold: false, edition: null },
    { id: 'scales', price: 6, sold: false, edition: null },
  ],
  cheats: [
    { id: 'wax_seal', price: 5, sold: false },
    { id: 'mercury_vial', price: 3, sold: false },
  ],
  die: { id: 'glass', price: 6, sold: false, edition: null },
  playbooks: [],
  rerollCost: 3,
  couponArmed: false,
  ...patch,
});
const shopRun = (patch: Partial<RunState> = {}, shop: Partial<ShopState> = {}): RunState =>
  run({ phase: 'shop', gold: 20, cheats: [], shop: stock(shop), ...patch });

describe('shop', () => {
  it('stocks 2 relics, 2 cheats and 1 non-ivory die, never a relic you own', () => {
    for (let i = 0; i < 60; i++) {
      const base = createRun({ seed: `SHOP${i}`, deck: 'glass_cannon', stake: 'ivory' });
      const state = applyAction(
        { ...base, phase: 'round_clear', payout: PAYOUT },
        { type: 'COLLECT' },
      ).state;
      const shop = state.shop!;
      expect(shop.relics).toHaveLength(2);
      expect(shop.cheats).toHaveLength(2);
      expect(shop.playbooks).toHaveLength(2);
      expect(shop.playbooks[0]!.id).not.toBe(shop.playbooks[1]!.id);
      expect(shop.die.id).not.toBe('ivory');
      expect(shop.relics.map((r) => r.id)).not.toContain('clover');
      expect(shop.relics[0]!.id).not.toBe(shop.relics[1]!.id);
    }
  });

  it('sells a relic once and charges for it', () => {
    const { state } = applyAction(shopRun(), { type: 'BUY_RELIC', index: 0 });
    expect(relicIds(state)).toEqual(['magnet']);
    expect(state.gold).toBe(15);
    expect(applyAction(state, { type: 'BUY_RELIC', index: 0 }).events[0]).toMatchObject({
      reason: 'Sold out',
    });
  });

  it('refuses when broke or full', () => {
    const broke = applyAction(shopRun({ gold: 4 }), { type: 'BUY_RELIC', index: 0 });
    expect(broke.events[0]).toMatchObject({ reason: 'Not enough gold' });
    const full = shopRun({ relics: relics('clover', 'crown', 'padlock', 'gold_coin', 'hourglass') });
    expect(applyAction(full, { type: 'BUY_RELIC', index: 0 }).events[0]).toMatchObject({
      reason: 'Relic slots full',
    });
    const cheats = shopRun({ cheats: ['wax_seal', 'wax_seal', 'wax_seal', 'wax_seal'] });
    expect(applyAction(cheats, { type: 'BUY_CHEAT', index: 0 }).events[0]).toMatchObject({
      reason: 'Cheat slots full',
    });
  });

  it('refunds half a relic', () => {
    const { state, events } = applyAction(shopRun({ relics: relics('crown') }), {
      type: 'SELL_RELIC',
      slot: 0,
    });
    expect(state.relics).toEqual([]);
    expect(events[0]).toMatchObject({ type: 'sold', price: RELICS.crown.price / 2 });
    expect(state.gold).toBe(24);
  });

  it('swaps a die in place, or fills a slot a shattered die left', () => {
    const swapped = applyAction(shopRun(), { type: 'BUY_DIE', dieId: 3 }).state;
    expect(swapped.dice.map((d) => d.material)).toEqual(['ivory', 'ivory', 'glass', 'ivory', 'ivory']);
    expect(applyAction(shopRun(), { type: 'BUY_DIE', dieId: null }).events[0]).toMatchObject({
      reason: 'Bag is full',
    });
    const short = shopRun({ dice: ivory(1, 2, 3, 4) });
    expect(applyAction(short, { type: 'BUY_DIE', dieId: null }).state.dice).toHaveLength(5);
  });

  it('will not waste a swap on the same material', () => {
    const state = shopRun({ dice: dice('glass:1', 'ivory:2') });
    expect(applyAction(state, { type: 'BUY_DIE', dieId: 1 }).events[0]).toMatchObject({
      reason: 'Same material',
    });
  });

  it('rerolls stock at a rising price', () => {
    const { state } = applyAction(shopRun(), { type: 'REROLL_SHOP' });
    expect(state.gold).toBe(17);
    expect(state.shop!.rerollCost).toBe(4);
    expect(state.shop!.relics.every((r) => !r.sold)).toBe(true);
  });

  it('coupon buys one item for free and frees its own slot', () => {
    const start = shopRun({
      gold: 0,
      cheats: ['rigged_coupon', 'wax_seal', 'wax_seal', 'wax_seal'],
    });
    const armed = applyAction(start, { type: 'TOGGLE_COUPON' }).state;
    const { state, events } = applyAction(armed, { type: 'BUY_CHEAT', index: 1 });
    expect(events[0]).toMatchObject({ type: 'bought', free: true, price: 0 });
    expect(state.cheats).toEqual(['wax_seal', 'wax_seal', 'wax_seal', 'mercury_vial']);
    expect(applyAction(state, { type: 'BUY_RELIC', index: 0 }).events[0]).toMatchObject({
      reason: 'Not enough gold',
    });
  });

  it('never restocks a heart that has been spent', () => {
    for (let i = 0; i < 40; i++) {
      const base = shopRun({ heartUsed: true, gold: 99 });
      base.rng.shop = i * 7919;
      const { state } = applyAction(base, { type: 'REROLL_SHOP' });
      expect(state.shop!.relics.map((r) => r.id)).not.toContain('loaded_heart');
    }
  });
});

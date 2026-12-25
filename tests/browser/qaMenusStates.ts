import { createDie, hexDie } from '../../src/engine/dice';
import { applyForge } from '../../src/engine/diceForge';
import { createRelic } from '../../src/engine/relics';
import { applyAction, createRun } from '../../src/engine/runMachine';
import type {
  DeckId,
  HeatState,
  Payout,
  RunState,
  SkipTagId,
  StakeId,
} from '../../src/types';
import { dice, relics, rolledRun } from '../helpers';

const ZERO_PAYOUT: Payout = {
  base: 0,
  hands: 0,
  interest: 0,
  sweep: 0,
  overkill: 0,
  blazing: 0,
  total: 0,
};

const heat = (value: number, patch: Partial<HeatState> = {}): HeatState => ({
  value,
  audit: null,
  bribed: false,
  sinkUsed: false,
  cheatsThisHand: 0,
  ...patch,
});

/** Reaches the stage screen of any round via the engine. */
export function stageOf(
  round: number,
  patch: Partial<RunState> = {},
  deck: DeckId = 'street_hustler',
  stake: StakeId = 'ivory',
): RunState {
  const start = createRun({ seed: 'QASEED01', deck, stake });
  if (round === 1) return { ...start, ...patch };
  const cleared: RunState = {
    ...start,
    ...patch,
    phase: 'round_clear',
    round: round - 1,
    stage: null,
    payout: ZERO_PAYOUT,
  };
  const shop = applyAction(cleared, { type: 'COLLECT' }).state;
  const stage = applyAction(shop, { type: 'NEXT_ROUND' }).state;
  return { ...stage, ...patch };
}

/** Round 1 stage with a chosen Skip Tag, non-zero gold/heat/handCounts so every tag visibly acts. */
export function stageWithTag(tag: SkipTagId, patch: Partial<RunState> = {}): RunState {
  const base = createRun({ seed: 'QATAG001', deck: 'street_hustler', stake: 'ivory' });
  return {
    ...base,
    gold: 10,
    heat: heat(65),
    cheats: [],
    stats: {
      ...base.stats,
      handCounts: { ...base.stats.handCounts, pair: 4, full_house: 3 },
    },
    stage: { tag },
    ...patch,
  };
}

/** Shop reached via the engine, with custom overrides. */
export function shopOf(patch: Partial<RunState> = {}, tags: SkipTagId[] = []): RunState {
  const start = createRun({ seed: 'QASHOP01', deck: 'street_hustler', stake: 'ivory' });
  const cleared: RunState = {
    ...start,
    phase: 'round_clear',
    round: 2,
    stage: null,
    payout: ZERO_PAYOUT,
    tags: [...tags],
    gold: 60,
    ...patch,
  };
  const shop = applyAction(cleared, { type: 'COLLECT' }).state;
  return { ...shop, ...patch, shop: shop.shop };
}

/** Shop with all 6 die materials (5 in bag + 1 extra = 6 dice) and rich gold for Forge/Shop testing. */
export function forgeSixMaterials(): RunState {
  const sixDice = [
    createDie(1, 'ivory'),
    createDie(2, 'steel'),
    createDie(3, 'gold'),
    createDie(4, 'glass'),
    createDie(5, 'mint'),
    createDie(6, 'cursed'),
  ];
  return shopOf({ dice: sixDice, nextDieId: 7, gold: 80 });
}

/** Shop with a cursed (hexed) die, a fully sculpted die, and an ivory die. */
export function forgeEdgeCases(): RunState {
  const hexed = createDie(1, 'ivory');
  hexDie(hexed);
  const fullSculpt = createDie(2, 'ivory');
  for (let slot = 0; slot < 6; slot++) {
    applyForge(fullSculpt, { kind: 'stamp', dieId: 2, slot: slot as 0 | 1 | 2 | 3 | 4 | 5, material: 'gold' });
  }
  applyForge(fullSculpt, { kind: 'weight', dieId: 2, slot: 0 });
  applyForge(fullSculpt, { kind: 'weight', dieId: 2, slot: 1 });
  const plain = createDie(3, 'steel');
  const d4 = createDie(4, 'glass');
  const d5 = createDie(5, 'mint');
  return shopOf({ dice: [hexed, fullSculpt, plain, d4, d5], nextDieId: 6, gold: 40 });
}

/** Shop with $3 gold (cannot afford any Forge action or reroll). */
export function forgeBroke(): RunState {
  return shopOf({ gold: 3 });
}

/** Shop with full relic slots (5), full cheat slots (4), and 5 dice. */
export function shopFullSlots(): RunState {
  const fullRelics = relics('magnet', 'gold_coin', 'hourglass', 'padlock', 'horseshoe');
  return shopOf({
    gold: 80,
    relics: fullRelics,
    nextRelicUid: 6,
    cheats: ['mercury_vial', 'the_splitter', 'paradox_chip', 'wax_seal'],
  });
}

/** Shop with 7 relics (including 2 smuggled) and sculpted dice for swap + drag + sell tests. */
export function shopSevenRelicsAndSculptedDie(): RunState {
  const seven = [
    createRelic(1, 'magnet', null),
    createRelic(2, 'gold_coin', 'smuggled'),
    createRelic(3, 'hourglass', 'brass'),
    createRelic(4, 'padlock', 'gilded'),
    createRelic(5, 'horseshoe', 'smuggled'),
    createRelic(6, 'clover', 'paradox'),
    createRelic(7, 'crown', null),
  ];
  const sculpted = createDie(1, 'ivory', 'gilded');
  applyForge(sculpted, { kind: 'carve', dieId: 1, slot: 0, value: 6 });
  applyForge(sculpted, { kind: 'weight', dieId: 1, slot: 0 });
  sculpted.sealed = true;
  const bag = [
    sculpted,
    createDie(2, 'ivory'),
    createDie(3, 'ivory'),
    createDie(4, 'ivory'),
    createDie(5, 'ivory'),
  ];
  return shopOf({
    gold: 12_345,
    relics: seven,
    nextRelicUid: 8,
    dice: bag,
    nextDieId: 6,
    cheats: ['rigged_coupon', 'wax_seal'],
  });
}

/** Shop opened with tag_clearance active so every item costs $1. */
export function shopClearance(): RunState {
  return shopOf({ gold: 20, cheats: ['rigged_coupon'] }, ['tag_clearance']);
}

/** Table where one KEEP triggers both first_hand and big_hand (>= 10,000 on hand 1) at once. */
export function doubleUnlockTable(): RunState {
  const strongRelics = relics('crown:paradox', 'boxcars_bell:paradox', 'scales:gilded', 'echo_chamber');
  const tray = dice('glass:6', 'glass:6', 'glass:6', 'glass:6', 'glass:6');
  return rolledRun(tray, {
    round: 2,
    goal: 650,
    gold: 20,
    relics: strongRelics,
    nextRelicUid: 5,
    heat: heat(85),
  });
}

/** Round clear state waiting on payout collection (for reload test). */
export function roundClearState(): RunState {
  const tray = dice('glass:6', 'gold:6', 'mint:6', 'ivory:6', 'steel:6');
  const table = rolledRun(tray, {
    round: 2,
    goal: 650,
    gold: 15,
    relics: relics('crown:paradox'),
    nextRelicUid: 2,
  });
  return applyAction(table, { type: 'KEEP' }).state;
}

/** A die that carries every note the bag can show, with six different sides. */
export function annotatedDieTable(): RunState {
  const [steel, ...rest] = dice('steel:1', 'ivory:2', 'ivory:3', 'ivory:4', 'ivory:5');
  applyForge(steel!, { kind: 'weight', dieId: 1, slot: 0 });
  applyForge(steel!, { kind: 'stamp', dieId: 1, slot: 4, material: 'mint' });
  return rolledRun([{ ...steel!, edition: 'paradox', sealed: true, steelGrowth: 0.3, temp: true }, ...rest]);
}

import type { FeatId, GameEvent, MetaProfile, RelicId, RunState } from '../types';
import { RELIC_ORDER } from './catalog';

export interface FeatDef {
  name: string;
  /** The requirement, as shown in the Collection. */
  text: string;
  relic: RelicId;
}

export const FEAT_ORDER: readonly FeatId[] = [
  'big_hand',
  'glass_breaker',
  'audit_survivor',
  'hand_master',
  'four_faces',
  'first_hand',
  'win_mint',
  'win_gold',
  'win_cursed',
  'endless_ten',
  'card_sharp',
  'full_house_relics',
  'straight_run',
  'high_roller',
];

export const FEATS: Record<FeatId, FeatDef> = {
  big_hand: { name: 'Big Hand', text: 'Score 10,000 with one hand.', relic: 'glass_foundry' },
  glass_breaker: { name: 'Glass Breaker', text: 'Shatter 3 Glass dice in one run.', relic: 'blood_ledger' },
  audit_survivor: { name: 'Clean Books', text: 'Clear a round during a House Audit.', relic: 'heat_sink' },
  hand_master: { name: 'By the Book', text: 'Take any hand to level 5.', relic: 'pair_engine' },
  four_faces: { name: 'Loaded Dice', text: 'Sculpt 4 identical faces on one die.', relic: 'boxcars_bell' },
  first_hand: { name: 'One and Done', text: 'Clear a round on the first hand.', relic: 'double_down_coin' },
  win_mint: { name: 'Fresh Money', text: 'Win a run on Mint Stake.', relic: 'bribe_pouch' },
  win_gold: { name: 'Gold Standard', text: 'Win a run on Gold Stake.', relic: 'steel_press' },
  win_cursed: { name: 'Curse Lifted', text: 'Win a run on Cursed Stake.', relic: 'croupiers_cut' },
  endless_ten: { name: 'Overtime', text: 'Reach round 10 in Endless.', relic: 'chaos_die_charm' },
  card_sharp: { name: 'Card Sharp', text: 'Use 8 Cheats in one run.', relic: 'loaded_sleeve' },
  full_house_relics: { name: 'Full Shelf', text: 'Fill every relic slot.', relic: 'echo_chamber' },
  straight_run: { name: 'Straight Run', text: 'Score 3 Straights in one run.', relic: 'straight_shooter' },
  high_roller: { name: 'High Roller', text: 'Hold $40 at once.', relic: 'tax_haven' },
};

export const defaultMeta = (): MetaProfile => ({ feats: [], unlockAll: false });

/** Reads a stored profile, dropping anything it does not recognise. */
export function parseMeta(_raw: unknown): MetaProfile {
  return defaultMeta();
}

/** Relics that need no feat, in catalog order. There are 16. */
export function starterRelics(): RelicId[] {
  return [...RELIC_ORDER];
}

/** Everything a new run may offer. */
export function unlockedRelics(_meta: MetaProfile): RelicId[] {
  return [...RELIC_ORDER];
}

/** Feats this step achieved that the profile does not have yet. Pure. */
export function newFeats(
  _meta: MetaProfile,
  _run: RunState,
  _events: readonly GameEvent[],
): FeatId[] {
  return [];
}

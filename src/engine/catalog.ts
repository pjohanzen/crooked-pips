import type {
  AuditKind,
  BossRuleId,
  CheatId,
  DeckId,
  Edition,
  Face,
  FeatId,
  HandRank,
  Material,
  RelicId,
  SkipTagId,
  StakeId,
} from '../types';
import { endlessGoal, isEndlessBossRound } from './endless';

/**
 * Text uses ^-codes for colour: ^y gold, ^g mint, ^r red, ^b blue, ^v violet, ^0 default.
 * The renderer owns what those codes mean; the engine only stores strings.
 */

/** Most decks. See `handsPerRound` for the hands a deck really gets. */
export const HANDS_PER_ROUND = 4;
export const REROLLS_PER_HAND = 3;
export const MAX_DICE = 7;
export const MAX_RELICS = 5;
export const MAX_CHEATS = 4;
export const TOTAL_ROUNDS = 8;

export const PAYOUT_BASE = 4;
export const INTEREST_STEP = 5;
export const INTEREST_CAP = 5;
export const TAX_HAVEN_INTEREST_CAP = 15;
export const SHOP_REROLL_COST = 3;
export const COUPON_GOLD = 6;
export const RELIC_REFUND = 0.5;

/** Lucky Clover: flat bonus on chances that help, relative bonus on the weight of special faces. */
export const CLOVER_LUCK = 0.2;
export const CLOVER_SHATTER_GUARD = 0.15;

export const PIP_VALUE = 5;
export const MINT_RETRIGGER_ODDS = 0.25;
export const GLASS_SHATTER_ODDS = 0.25;
export const GLASS_CRACK_SHATTER_ODDS = 0.5;

export interface HandDef {
  name: string;
  /** For the table, longest first, when a high level or a big combo leaves no room for the whole name. */
  shortNames?: readonly string[];
  pips: number;
  mult: number;
  hint: string;
  /** Added per Playbook level above the first. */
  levelPips: number;
  levelMult: number;
  playbookPrice: number;
}

/** Ordered weakest to strongest. */
export const HAND_ORDER: readonly HandRank[] = [
  'high_die',
  'pair',
  'two_pair',
  'three_kind',
  'small_straight',
  'full_house',
  'large_straight',
  'four_kind',
  'five_kind',
  'house_break',
];

export const HANDS: Record<HandRank, HandDef> = {
  high_die: {
    name: 'High Die',
    pips: 10,
    mult: 1,
    hint: 'Nothing matches',
    levelPips: 15,
    levelMult: 1,
    playbookPrice: 3,
  },
  pair: {
    name: 'Pair',
    pips: 25,
    mult: 1.5,
    hint: '2 alike',
    levelPips: 15,
    levelMult: 1,
    playbookPrice: 3,
  },
  two_pair: {
    name: 'Two Pair',
    pips: 45,
    mult: 2,
    hint: '2 + 2 alike',
    levelPips: 20,
    levelMult: 1.5,
    playbookPrice: 3,
  },
  three_kind: {
    name: 'Three of a Kind',
    shortNames: ['3 of a Kind', '3 Alike'],
    pips: 60,
    mult: 2.5,
    hint: '3 alike',
    levelPips: 20,
    levelMult: 1.5,
    playbookPrice: 3,
  },
  small_straight: {
    name: 'Small Straight',
    shortNames: ['S.Straight'],
    pips: 80,
    mult: 3,
    hint: '4 in a row',
    levelPips: 30,
    levelMult: 2,
    playbookPrice: 3,
  },
  full_house: {
    name: 'Full House',
    shortNames: ['F.House'],
    pips: 100,
    mult: 3.5,
    hint: '3 + 2 alike',
    levelPips: 30,
    levelMult: 2,
    playbookPrice: 3,
  },
  large_straight: {
    name: 'Large Straight',
    shortNames: ['L.Straight'],
    pips: 130,
    mult: 4,
    hint: '5 in a row',
    levelPips: 30,
    levelMult: 2,
    playbookPrice: 4,
  },
  four_kind: {
    name: 'Four of a Kind',
    shortNames: ['4 of a Kind', '4 Alike'],
    pips: 160,
    mult: 4.5,
    hint: '4 alike',
    levelPips: 45,
    levelMult: 3,
    playbookPrice: 4,
  },
  five_kind: {
    name: 'Crooked Flush',
    shortNames: ['C.Flush'],
    pips: 240,
    mult: 6,
    hint: '5 alike',
    levelPips: 45,
    levelMult: 3,
    playbookPrice: 4,
  },
  house_break: {
    name: 'House Break',
    shortNames: ['H.Break'],
    pips: 400,
    mult: 8,
    hint: '6 alike or 3 specials',
    levelPips: 45,
    levelMult: 3,
    playbookPrice: 4,
  },
};

export const MAX_HAND_LEVEL = 99;

/** What a hand is worth before any die or relic, at a Playbook level (1 is the start). */
export function handBase(rank: HandRank, level: number): { pips: number; mult: number } {
  const def = HANDS[rank];
  return {
    pips: def.pips + def.levelPips * (level - 1),
    mult: def.mult + def.levelMult * (level - 1),
  };
}

export interface MaterialDef {
  name: string;
  text: string;
  specialName: string;
  specialText: string;
  /** Shop price, or null when it is never sold. */
  price: number | null;
}

export const MATERIAL_ORDER: readonly Material[] = [
  'ivory',
  'steel',
  'gold',
  'glass',
  'mint',
  'cursed',
];

export const MATERIALS: Record<Material, MaterialDef> = {
  ivory: {
    name: 'Ivory Die',
    text: 'An honest die. Mostly.',
    specialName: 'Star',
    specialText: '^yWild^0: completes any set or straight.',
    price: null,
  },
  steel: {
    name: 'Steel Die',
    text: '^r+0.5 Mult^0 while locked, even if unscored.',
    specialName: 'X2',
    specialText: '^r×1.5 Mult^0 when scored.',
    price: 5,
  },
  gold: {
    name: 'Gold Die',
    text: '^y+$2^0 when scored.',
    specialName: 'Crown',
    specialText: '^y+$4^0 and ^b+20 Pips^0 when scored.',
    price: 5,
  },
  glass: {
    name: 'Glass Die',
    text: '^r×2 Mult^0 when scored. 25% to shatter for good.',
    specialName: 'Crack',
    specialText: '^r×3 Mult^0 when scored. 50% to shatter.',
    price: 6,
  },
  mint: {
    name: 'Mint Die',
    text: '^b+15 Pips^0 and 25% to score twice.',
    specialName: 'Clover',
    specialText: 'Always scores twice. ^g+1 Reroll^0 next hand.',
    price: 5,
  },
  cursed: {
    name: 'Cursed Die',
    text: '^r×2 Mult^0 when a 4, 5 or 6 scores.',
    specialName: 'Skull',
    specialText: '^v×0.65 Mult^0, even if unscored.',
    price: 4,
  },
};

/** What a relic's permanent `value` means, and so how its tooltip shows it. */
export type RelicScale = 'pips' | 'mult' | 'xmult';

export interface RelicDef {
  name: string;
  text: string;
  price: number;
  /** Set for relics that grow. */
  scale?: { kind: RelicScale; start: number; step: number };
}

export const RELIC_ORDER: readonly RelicId[] = [
  'magnet',
  'gold_coin',
  'hourglass',
  'padlock',
  'horseshoe',
  'clover',
  'crown',
  'loaded_heart',
  'lightning_charm',
  'eye_amulet',
  'skull_token',
  'scales',
  'blood_ledger',
  'loaded_sleeve',
  'compound_interest',
  'echo_chamber',
  'double_down_coin',
  'heat_sink',
  'rigged_magnet',
  'pair_engine',
  'straight_shooter',
  'boxcars_bell',
  'snake_eyes_charm',
  'bribe_pouch',
  'glass_foundry',
  'steel_press',
  'lucky_penny',
  'tax_haven',
  'croupiers_cut',
  'chaos_die_charm',
];

export const RELICS: Record<RelicId, RelicDef> = {
  magnet: {
    name: 'Magnet',
    text: 'The first die you lock each hand shifts ^g+1^0 toward 6.',
    price: 5,
  },
  gold_coin: {
    name: 'Lucky Coin',
    text: '^y+$1^0 every time a 6 or a Gold die triggers.',
    price: 5,
  },
  hourglass: {
    name: 'Hourglass',
    text: '^g+1 Reroll^0 per hand. Unused rerolls give ^b+15 Pips^0 each.',
    price: 6,
  },
  padlock: {
    name: 'Padlock',
    text: 'Each locked die that scores gives ^b+20 Pips^0.',
    price: 5,
  },
  horseshoe: {
    name: 'Horseshoe',
    text: 'Each 1, 3 or 5 that scores gives ^r+0.5 Mult^0.',
    price: 5,
  },
  clover: {
    name: 'Clover',
    text: '^g+20%^0 on Mint and special face odds. Glass shatters 15% less.',
    price: 5,
  },
  crown: {
    name: 'Crown',
    text: 'Four of a Kind, Crooked Flush and House Break get ^r×2 Mult^0.',
    price: 8,
  },
  loaded_heart: {
    name: 'Loaded Heart',
    text: 'Once per run: cheats a Bust. ^g+1 Hand^0, full rerolls, then it breaks.',
    price: 7,
  },
  lightning_charm: {
    name: 'Bolt Charm',
    text: 'Straights score their highest die ^ytwice^0.',
    price: 6,
  },
  eye_amulet: {
    name: 'Eye Amulet',
    text: 'See the next face of every unlocked die.',
    price: 5,
  },
  skull_token: {
    name: 'Skull Token',
    text: 'Skulls give ^b+50 Pips^0 and ^r×2 Mult^0 instead of hurting.',
    price: 5,
  },
  scales: {
    name: 'Scales',
    text: '^r×2 Mult^0 if evens equal odds in your roll. Specials do not count.',
    price: 6,
  },
  blood_ledger: {
    name: 'Blood Ledger',
    text: 'Gains ^r×0.35 Mult^0 for good whenever a die is destroyed.',
    price: 7,
    scale: { kind: 'xmult', start: 1, step: 0.35 },
  },
  loaded_sleeve: {
    name: 'Loaded Sleeve',
    text: 'Gains ^r+3 Mult^0 for good every time you use a Cheat.',
    price: 6,
    scale: { kind: 'mult', start: 0, step: 3 },
  },
  compound_interest: {
    name: 'Compound Interest',
    text: '^b+12 Pips^0 for every ^y$1^0 you hold.',
    price: 6,
  },
  echo_chamber: {
    name: 'Echo Chamber',
    text: 'Copies the relic on its ^yleft^0 and triggers it again.',
    price: 9,
  },
  double_down_coin: {
    name: 'Double Down',
    text: 'Gains ^r+4 Mult^0 for good when you clear a round on Hand 1.',
    price: 6,
    scale: { kind: 'mult', start: 0, step: 4 },
  },
  heat_sink: {
    name: 'Heat Sink',
    text: '^r+1.5 Mult^0 per 10% Heat. Once a round, absorbs an Audit and vents Heat to 60%.',
    price: 7,
  },
  rigged_magnet: {
    name: 'Rigged Magnet',
    text: 'Each scored die showing a sculpted or weighted face gives ^b+35 Pips^0 and ^r+2 Mult^0.',
    price: 7,
  },
  pair_engine: {
    name: 'Pair Engine',
    text: 'Pair and Two Pair score all their dice ^yagain^0.',
    price: 6,
  },
  straight_shooter: {
    name: 'Straight Shooter',
    text: 'Gains ^r×0.5 Mult^0 for good each time you score a Straight.',
    price: 7,
    scale: { kind: 'xmult', start: 1.5, step: 0.5 },
  },
  boxcars_bell: {
    name: 'Boxcars Bell',
    text: 'Each 6 scored gives ^b+25 Pips^0 and ^r+3 Mult^0. Two or more: ^r×1.5 Mult^0.',
    price: 7,
  },
  snake_eyes_charm: {
    name: 'Snake Eyes',
    text: 'Each 1 scored gives ^b+45 Pips^0 and ^r+5 Mult^0.',
    price: 6,
  },
  bribe_pouch: {
    name: 'Bribe Pouch',
    text: 'Bribes cost ^y$1^0 and give ^r+6 Mult^0 for the rest of the round.',
    price: 5,
  },
  glass_foundry: {
    name: 'Glass Foundry',
    text: 'Glass gives ^r×2.5^0. A shattered one pays ^y$8^0 and leaves a fresh Ivory die.',
    price: 7,
  },
  steel_press: {
    name: 'Steel Press',
    text: 'Locked Steel triggers twice, and gains ^r×0.15 Mult^0 each round it ends locked.',
    price: 7,
  },
  lucky_penny: {
    name: 'Lucky Penny',
    text: 'Gains ^b+10 Pips^0 for good every time you reroll.',
    price: 5,
    scale: { kind: 'pips', start: 0, step: 10 },
  },
  tax_haven: {
    name: 'Tax Haven',
    text: 'Interest can reach ^y$15^0. Skipping a round pays ^y$5^0.',
    price: 6,
  },
  croupiers_cut: {
    name: "Croupier's Cut",
    text: 'In Boss rounds or at 50% Heat, every ×Mult is ^r0.5^0 stronger.',
    price: 8,
  },
  chaos_die_charm: {
    name: 'Chaos Charm',
    text: 'Each round starts with a random Cheat if a slot is free.',
    price: 6,
  },
};

export interface EditionDef {
  name: string;
  text: string;
  /** Chance that a shop offer carries it. Dice never roll Smuggled. */
  odds: number;
}

export const EDITION_ORDER: readonly Edition[] = ['brass', 'gilded', 'paradox', 'smuggled'];

export const EDITIONS: Record<Edition, EditionDef> = {
  brass: { name: 'Brass', text: '^b+40 Pips^0 when it triggers.', odds: 0.06 },
  gilded: { name: 'Gilded', text: '^r+8 Mult^0 when it triggers.', odds: 0.04 },
  paradox: { name: 'Paradox', text: '^r×1.5 Mult^0 when it triggers.', odds: 0.025 },
  smuggled: { name: 'Smuggled', text: 'Brings its own relic slot.', odds: 0.025 },
};
export const BRASS_PIPS = 40;
export const GILDED_MULT = 8;
export const PARADOX_MULT = 1.5;

export const AUDIT_ORDER: readonly AuditKind[] = ['audited_goal', 'confiscated_relic', 'watched_hands'];

export const AUDITS: Record<AuditKind, { name: string; text: string }> = {
  audited_goal: { name: 'Audited Goal', text: 'The goal is 25% higher this round.' },
  confiscated_relic: { name: 'Confiscated', text: 'One relic does nothing until the round ends.' },
  watched_hands: { name: 'Watched Hands', text: 'No Cheats for the rest of the round.' },
};

export const TAG_ORDER: readonly SkipTagId[] = [
  'tag_paradox',
  'tag_vault',
  'tag_forge',
  'tag_clearance',
  'tag_playbook',
  'tag_cooloff',
];

export const TAGS: Record<SkipTagId, { name: string; text: string }> = {
  tag_paradox: { name: 'Paradox Tag', text: 'The next shop has a ^gfree^0 Paradox relic.' },
  tag_vault: { name: 'Vault Tag', text: 'Doubles your gold, up to ^y+$25^0.' },
  tag_forge: { name: 'Forge Tag', text: 'Two ^gfree^0 Forge actions, right now.' },
  tag_clearance: { name: 'Clearance Tag', text: 'Everything in the next shop costs ^y$1^0.' },
  tag_playbook: { name: 'Playbook Tag', text: 'Your two most played hands gain ^g2 levels^0.' },
  tag_cooloff: { name: 'Cool-Off Tag', text: 'Heat drops to 0% and you get ^v2 Cheats^0.' },
};

export type CheatTarget = 'die' | 'none';

export interface CheatDef {
  name: string;
  text: string;
  price: number;
  target: CheatTarget;
  /** Whether the opening roll must have happened first. */
  needsRoll: boolean;
}

export const CHEAT_ORDER: readonly CheatId[] = [
  'mercury_vial',
  'the_splitter',
  'paradox_chip',
  'fixer_clamp',
  'wax_seal',
  'rigged_coupon',
];

export const CHEATS: Record<CheatId, CheatDef> = {
  mercury_vial: {
    name: 'Mercury Vial',
    text: 'Bend one die by ^g+1^0 or ^r-1^0. Wraps from 6 to 1.',
    price: 3,
    target: 'die',
    needsRoll: true,
  },
  the_splitter: {
    name: 'The Splitter',
    text: 'Clone one die into the tray for this hand. 7 dice at most.',
    price: 4,
    target: 'die',
    needsRoll: true,
  },
  paradox_chip: {
    name: 'Paradox Chip',
    text: 'Evens drop 1, odds rise 1. ^r+1 Mult^0 this hand.',
    price: 4,
    target: 'none',
    needsRoll: true,
  },
  fixer_clamp: {
    name: 'Fixer Clamp',
    text: 'Lock one die and ^bdouble its pips^0 this hand.',
    price: 3,
    target: 'die',
    needsRoll: true,
  },
  wax_seal: {
    name: 'Wax Seal',
    text: 'Seal one die for the run: no shatter, no curse, ^b+15 Pips^0 per score.',
    price: 5,
    target: 'die',
    needsRoll: false,
  },
  rigged_coupon: {
    name: 'Rigged Coupon',
    text: 'Cash in for ^y+$6^0, or hold it for one free item in the shop.',
    price: 5,
    target: 'none',
    needsRoll: false,
  },
};

export interface DeckDef {
  name: string;
  short: string;
  text: string;
  dice: readonly Material[];
  gold: number;
  relics: readonly RelicId[];
  cheats: readonly CheatId[];
  hands: number;
  goalMult: number;
  /** Forge actions that cost nothing, per shop visit. */
  freeForges: number;
  /** Any one of these feats opens the deck. Null when it is open from the start. */
  unlock: { feats: readonly FeatId[]; text: string } | null;
}

const PLAIN = { hands: HANDS_PER_ROUND, goalMult: 1, freeForges: 0, unlock: null } as const;

export const DECK_ORDER: readonly DeckId[] = [
  'street_hustler',
  'heavy_metal',
  'glass_cannon',
  'house_cursed',
  'the_forger',
  'six_shooter',
  'high_roller',
];

export const DECKS: Record<DeckId, DeckDef> = {
  street_hustler: {
    name: 'Street Hustler',
    short: 'Hustler',
    text: 'Clean dice, deep pockets and a vial up the sleeve.',
    dice: ['ivory', 'ivory', 'ivory', 'ivory', 'ivory'],
    gold: 10,
    relics: [],
    cheats: ['mercury_vial'],
    ...PLAIN,
  },
  heavy_metal: {
    name: 'Heavy Metal',
    short: 'Metal',
    text: 'Lock steel early and let the Mult pile up.',
    dice: ['ivory', 'ivory', 'ivory', 'steel', 'steel'],
    gold: 4,
    relics: ['padlock'],
    cheats: [],
    ...PLAIN,
  },
  glass_cannon: {
    name: 'Glass Cannon',
    short: 'Glass',
    text: 'Huge hits until something breaks. It will.',
    dice: ['ivory', 'ivory', 'ivory', 'glass', 'glass'],
    gold: 5,
    relics: ['clover'],
    cheats: [],
    ...PLAIN,
  },
  house_cursed: {
    name: 'House Cursed',
    short: 'Cursed',
    text: 'A Cursed die and two Cheats. Goals are 15% higher.',
    dice: ['ivory', 'ivory', 'ivory', 'gold', 'cursed'],
    gold: 4,
    relics: [],
    cheats: ['paradox_chip', 'mercury_vial'],
    ...PLAIN,
    goalMult: 1.15,
  },
  the_forger: {
    name: 'The Forger',
    short: 'Forger',
    text: 'Flat broke, but one Forge job per shop is free.',
    dice: ['ivory', 'ivory', 'ivory', 'ivory', 'ivory'],
    gold: 0,
    relics: [],
    cheats: [],
    ...PLAIN,
    freeForges: 1,
    unlock: { feats: ['four_faces'], text: 'Sculpt 4 identical faces on one die.' },
  },
  six_shooter: {
    name: 'Six-Shooter',
    short: 'Shooter',
    text: 'Six dice in every hand, but only 3 hands a round.',
    dice: ['ivory', 'ivory', 'ivory', 'ivory', 'ivory', 'ivory'],
    gold: 6,
    relics: [],
    cheats: [],
    ...PLAIN,
    hands: 3,
    unlock: { feats: ['win_mint', 'win_gold', 'win_cursed'], text: 'Win a run on Mint Stake or higher.' },
  },
  high_roller: {
    name: 'High Roller',
    short: 'Roller',
    text: 'Rich from the start. Every goal is 20% higher.',
    dice: ['ivory', 'ivory', 'ivory', 'ivory', 'ivory'],
    gold: 20,
    relics: ['tax_haven'],
    cheats: [],
    ...PLAIN,
    goalMult: 1.2,
    unlock: { feats: ['high_roller'], text: 'Hold $40 in a run.' },
  },
};

export const handsPerRound = (deck: DeckId): number => DECKS[deck].hands;
/** Dice the bag holds: a shattered one can be replaced up to here. */
export const bagSize = (deck: DeckId): number => DECKS[deck].dice.length;

export interface StakeDef {
  name: string;
  text: string;
  goalMult: number;
  shopRerollCost: number;
  rerollPenalty: number;
  cursedDice: number;
  /** Rounds in which two dice are cursed at the start of every hand. */
  curseRounds: readonly number[];
  /** Multiplies every Heat gain. */
  heatGain: number;
}

export const STAKE_ORDER: readonly StakeId[] = ['ivory', 'mint', 'gold', 'cursed'];

export const STAKES: Record<StakeId, StakeDef> = {
  ivory: {
    name: 'Ivory Stake',
    text: 'House rules. Standard goals.',
    goalMult: 1,
    shopRerollCost: SHOP_REROLL_COST,
    rerollPenalty: 0,
    cursedDice: 0,
    curseRounds: [],
    heatGain: 1,
  },
  mint: {
    name: 'Mint Stake',
    text: 'Goals ×1.25. Shop rerolls start at $4.',
    goalMult: 1.25,
    shopRerollCost: 4,
    rerollPenalty: 0,
    cursedDice: 0,
    curseRounds: [],
    heatGain: 1,
  },
  gold: {
    name: 'Gold Stake',
    text: 'Goals ×1.5, $4 shop rerolls, 1 less reroll per hand.',
    goalMult: 1.5,
    shopRerollCost: 4,
    rerollPenalty: 1,
    cursedDice: 0,
    curseRounds: [],
    heatGain: 1,
  },
  cursed: {
    name: 'Cursed Stake',
    text: 'As Gold, goals ×1.95, +25% Heat, Cursed die, 2 curses in R4, R6, R8.',
    goalMult: 1.95,
    shopRerollCost: 4,
    rerollPenalty: 1,
    cursedDice: 1,
    curseRounds: [4, 6, 8],
    heatGain: 1.25,
  },
};

export interface RoundDef {
  goal: number;
  act: 1 | 2 | 3 | 4;
  /** Which rule it plays by is up to the run: see `bossFor` in bosses.ts. */
  boss: boolean;
}

export const ROUNDS: readonly RoundDef[] = [
  { goal: 300, act: 1, boss: false },
  { goal: 650, act: 1, boss: false },
  { goal: 1200, act: 2, boss: false },
  { goal: 2200, act: 2, boss: true },
  { goal: 3800, act: 2, boss: false },
  { goal: 6500, act: 3, boss: true },
  { goal: 11000, act: 3, boss: false },
  { goal: 18000, act: 4, boss: true },
];

export const BOSS_ORDER: readonly BossRuleId[] = [
  'boss_loaded_house',
  'boss_tax_collector',
  'boss_croupier_curse',
  'boss_even_ban',
  'boss_odd_ban',
  'boss_cold_start',
  'boss_short_leash',
  'boss_hot_table',
  'boss_silenced_high',
  'boss_no_repeats',
];

export const BOSS_REROLL_HEAT = 15;
export const NO_REPEATS_MULT = 0.5;

export const BOSSES: Record<BossRuleId, { name: string; text: string }> = {
  boss_loaded_house: {
    name: 'Loaded House',
    text: 'The first roll of every hand jams one die on a low face.',
  },
  boss_tax_collector: {
    name: 'Tax Collector',
    text: 'After the first reroll each hand, rerolls cost $1.',
  },
  boss_croupier_curse: {
    name: 'Skull Curse',
    text: 'Each hand curses a die. Its Skull hurts and joins no hand.',
  },
  boss_even_ban: {
    name: 'Even Ban',
    text: 'Faces 2, 4 and 6 add no Pips. They still make hands.',
  },
  boss_odd_ban: {
    name: 'Odd Ban',
    text: 'Faces 1, 3 and 5 add no Pips. They still make hands.',
  },
  boss_cold_start: {
    name: 'Cold Start',
    text: 'Relics do not trigger on the first hand.',
  },
  boss_short_leash: {
    name: 'Short Leash',
    text: 'One less reroll per hand, but never fewer than one.',
  },
  boss_hot_table: {
    name: 'Hot Table',
    text: 'Every reroll adds 15% Heat.',
  },
  boss_silenced_high: {
    name: 'Silenced High',
    text: 'Your highest numbered die makes hands but does not score.',
  },
  boss_no_repeats: {
    name: 'No Repeats',
    text: 'A hand you already played this round gets half its Mult.',
  },
};

export function roundDef(round: number): RoundDef {
  if (!Number.isInteger(round) || round < 1) {
    throw new RangeError(`Round ${round} does not exist`);
  }
  const def = ROUNDS[round - 1];
  if (def) return def;
  return { goal: endlessGoal(round), act: 4, boss: isEndlessBossRound(round) };
}

export function goalFor(round: number, stake: StakeId, deck: DeckId = 'street_hustler'): number {
  return Math.round(roundDef(round).goal * STAKES[stake].goalMult * DECKS[deck].goalMult);
}

/** Every special face counts as a 6. Only the ivory Star is also wild. */
export function pipValue(face: Face): number {
  return face === 'special' ? 6 : face;
}

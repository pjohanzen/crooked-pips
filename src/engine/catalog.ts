import type {
  BossId,
  CheatId,
  DeckId,
  Face,
  HandRank,
  Material,
  RelicId,
  StakeId,
} from '../types';

/**
 * Text uses ^-codes for colour: ^y gold, ^g mint, ^r red, ^b blue, ^v violet, ^0 default.
 * The renderer owns what those codes mean; the engine only stores strings.
 */

export const HANDS_PER_ROUND = 4;
export const REROLLS_PER_HAND = 3;
export const BAG_SIZE = 5;
export const MAX_DICE = 7;
export const MAX_RELICS = 5;
export const MAX_CHEATS = 4;
export const TOTAL_ROUNDS = 8;

export const PAYOUT_BASE = 4;
export const INTEREST_STEP = 5;
export const INTEREST_CAP = 5;
export const SHOP_REROLL_COST = 3;
export const COUPON_GOLD = 6;
export const RELIC_REFUND = 0.5;

/** Chance that any roll lands on the seventh, special face. */
export const SPECIAL_ODDS = 0.07;
export const CURSED_SPECIAL_ODDS = 0.14;
/** Lucky Clover: flat bonus on chances that help, relative bonus on special faces. */
export const CLOVER_LUCK = 0.2;
export const CLOVER_SHATTER_GUARD = 0.15;

export const PIP_VALUE = 5;
export const MINT_RETRIGGER_ODDS = 0.25;
export const GLASS_SHATTER_ODDS = 0.25;
export const GLASS_CRACK_SHATTER_ODDS = 0.5;

export interface HandDef {
  name: string;
  pips: number;
  mult: number;
  hint: string;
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
  high_die: { name: 'High Die', pips: 10, mult: 1, hint: 'Nothing matches' },
  pair: { name: 'Pair', pips: 25, mult: 1.5, hint: '2 alike' },
  two_pair: { name: 'Two Pair', pips: 45, mult: 2, hint: '2 + 2 alike' },
  three_kind: { name: 'Three of a Kind', pips: 60, mult: 2.5, hint: '3 alike' },
  small_straight: { name: 'Small Straight', pips: 80, mult: 3, hint: '4 in a row' },
  full_house: { name: 'Full House', pips: 100, mult: 3.5, hint: '3 + 2 alike' },
  large_straight: { name: 'Large Straight', pips: 130, mult: 4, hint: '5 in a row' },
  four_kind: { name: 'Four of a Kind', pips: 160, mult: 4.5, hint: '4 alike' },
  five_kind: { name: 'Crooked Flush', pips: 240, mult: 6, hint: '5 alike' },
  house_break: { name: 'House Break', pips: 400, mult: 8, hint: '6 alike or 3 specials' },
};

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
    text: '^r×2.5 Mult^0 when a 4, 5 or 6 scores.',
    specialName: 'Skull',
    specialText: '^v×0.75 Mult^0, even if unscored.',
    price: 4,
  },
};

export interface RelicDef {
  name: string;
  text: string;
  price: number;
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
}

export const DECK_ORDER: readonly DeckId[] = [
  'street_hustler',
  'heavy_metal',
  'glass_cannon',
  'house_cursed',
];

export const DECKS: Record<DeckId, DeckDef> = {
  street_hustler: {
    name: 'Street Hustler',
    short: 'Hustler',
    text: 'Clean dice, deep pockets and a vial up the sleeve.',
    dice: ['ivory', 'ivory', 'ivory', 'ivory', 'ivory'],
    gold: 6,
    relics: [],
    cheats: ['mercury_vial'],
  },
  heavy_metal: {
    name: 'Heavy Metal',
    short: 'Metal',
    text: 'Lock steel early and let the Mult pile up.',
    dice: ['ivory', 'ivory', 'ivory', 'steel', 'steel'],
    gold: 4,
    relics: ['padlock'],
    cheats: [],
  },
  glass_cannon: {
    name: 'Glass Cannon',
    short: 'Glass',
    text: 'Huge hits until something breaks. It will.',
    dice: ['ivory', 'ivory', 'ivory', 'glass', 'glass'],
    gold: 5,
    relics: ['clover'],
    cheats: [],
  },
  house_cursed: {
    name: 'House Cursed',
    short: 'Cursed',
    text: 'Skulls pay you. The House hates that.',
    dice: ['ivory', 'ivory', 'ivory', 'gold', 'cursed'],
    gold: 4,
    relics: ['skull_token'],
    cheats: ['paradox_chip'],
  },
};

export interface StakeDef {
  name: string;
  text: string;
  goalMult: number;
  shopRerollCost: number;
  rerollPenalty: number;
  cursedDice: number;
  /** Rounds in which The House curses a die at the start of every hand. */
  curseRounds: readonly number[];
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
    curseRounds: [8],
  },
  mint: {
    name: 'Mint Stake',
    text: 'Goals ×1.25. Shop rerolls start at $4.',
    goalMult: 1.25,
    shopRerollCost: 4,
    rerollPenalty: 0,
    cursedDice: 0,
    curseRounds: [8],
  },
  gold: {
    name: 'Gold Stake',
    text: 'Goals ×1.5. One less reroll per hand.',
    goalMult: 1.5,
    shopRerollCost: SHOP_REROLL_COST,
    rerollPenalty: 1,
    cursedDice: 0,
    curseRounds: [8],
  },
  cursed: {
    name: 'Cursed Stake',
    text: 'Goals ×1.85. One die starts Cursed. Curses in rounds 4, 6, 8.',
    goalMult: 1.85,
    shopRerollCost: SHOP_REROLL_COST,
    rerollPenalty: 0,
    cursedDice: 1,
    curseRounds: [4, 6, 8],
  },
};

export interface RoundDef {
  goal: number;
  act: 1 | 2 | 3 | 4;
  boss: BossId | null;
}

export const ROUNDS: readonly RoundDef[] = [
  { goal: 300, act: 1, boss: null },
  { goal: 650, act: 1, boss: null },
  { goal: 1200, act: 2, boss: null },
  { goal: 2200, act: 2, boss: 'loaded_house' },
  { goal: 3800, act: 2, boss: null },
  { goal: 6500, act: 3, boss: 'tax_collector' },
  { goal: 11000, act: 3, boss: null },
  { goal: 18000, act: 4, boss: 'the_house' },
];

export const BOSSES: Record<BossId, { name: string; text: string }> = {
  loaded_house: {
    name: 'Loaded House',
    text: 'One die is jammed on a low face every hand.',
  },
  tax_collector: {
    name: 'Tax Collector',
    text: 'After the first reroll each hand, rerolls cost $1.',
  },
  the_house: {
    name: 'The House',
    text: 'One die is cursed at the start of every hand.',
  },
};

export function roundDef(round: number): RoundDef {
  const def = ROUNDS[round - 1];
  if (!def) throw new RangeError(`Round ${round} does not exist`);
  return def;
}

export function goalFor(round: number, stake: StakeId): number {
  return Math.round(roundDef(round).goal * STAKES[stake].goalMult);
}

/** Every special face counts as a 6. Only the ivory Star is also wild. */
export function pipValue(face: Face): number {
  return face === 'special' ? 6 : face;
}

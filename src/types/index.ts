/** Shared, serialisable game types. No runtime code and no DOM types live here. */

export type Material = 'ivory' | 'steel' | 'gold' | 'glass' | 'mint' | 'cursed';
export type PipFace = 1 | 2 | 3 | 4 | 5 | 6;
export type Face = PipFace | 'special';

export type RelicId =
  | 'magnet'
  | 'gold_coin'
  | 'hourglass'
  | 'padlock'
  | 'horseshoe'
  | 'clover'
  | 'crown'
  | 'loaded_heart'
  | 'lightning_charm'
  | 'eye_amulet'
  | 'skull_token'
  | 'scales';

export type CheatId =
  | 'mercury_vial'
  | 'the_splitter'
  | 'paradox_chip'
  | 'fixer_clamp'
  | 'wax_seal'
  | 'rigged_coupon';

export type DeckId = 'street_hustler' | 'heavy_metal' | 'glass_cannon' | 'house_cursed';
export type StakeId = 'ivory' | 'mint' | 'gold' | 'cursed';
export type BossId = 'loaded_house' | 'tax_collector' | 'the_house';

export type HandRank =
  | 'high_die'
  | 'pair'
  | 'two_pair'
  | 'three_kind'
  | 'small_straight'
  | 'full_house'
  | 'large_straight'
  | 'four_kind'
  | 'five_kind'
  | 'house_break';

export interface Die {
  id: number;
  material: Material;
  face: Face;
  /** Pre-rolled face the die will land on next. This is what the Eye Amulet reveals. */
  next: Face;
  locked: boolean;
  /** Boss force-lock: cannot be unlocked by hand this hand. */
  jammed: boolean;
  /** Fixer Clamp: pip contribution doubled this hand. */
  clamped: boolean;
  /** Wax Seal: permanent for the run. */
  sealed: boolean;
  /** Splitter clone: leaves the tray when the hand ends. */
  temp: boolean;
  /** Material to restore once a boss curse wears off, or null when not hexed. */
  hexedFrom: Material | null;
}

export interface HandResult {
  rank: HandRank;
  /** Dice that form the hand and therefore score, in tray order. */
  scoringIds: number[];
}

export type ScoreSource =
  | { kind: 'hand' }
  | { kind: 'die'; dieId: number }
  | { kind: 'relic'; relic: RelicId; dieId?: number }
  | { kind: 'cheat'; cheat: CheatId };

export type ScoreEffect =
  | 'base'
  | 'pips'
  | 'mult_add'
  | 'mult_mul'
  | 'gold'
  | 'retrigger'
  | 'bonus_roll'
  | 'skull_bad'
  | 'skull_good'
  | 'total';

export interface ScoreStep {
  source: ScoreSource;
  effect: ScoreEffect;
  label: string;
  /** Running totals after this step resolves. */
  pips: number;
  mult: number;
  /** Gold earned by this step alone. */
  gold: number;
}

export interface ScoreResult {
  rank: HandRank;
  scoringIds: number[];
  steps: ScoreStep[];
  pips: number;
  mult: number;
  total: number;
  gold: number;
  shatteredIds: number[];
  bonusRerolls: number;
}

export interface ShopOffer<T extends string> {
  id: T;
  price: number;
  sold: boolean;
}

export interface ShopState {
  relics: ShopOffer<RelicId>[];
  cheats: ShopOffer<CheatId>[];
  die: ShopOffer<Material>;
  rerollCost: number;
  couponArmed: boolean;
}

export interface Payout {
  base: number;
  hands: number;
  interest: number;
  total: number;
}

export interface RunStats {
  handsPlayed: number;
  rerolls: number;
  totalScore: number;
  bestScore: number;
  bestRank: HandRank | null;
  goldEarned: number;
  diceShattered: number;
  cheatsUsed: number;
  relicsBought: number;
}

export type RunPhase = 'playing' | 'round_clear' | 'shop' | 'victory' | 'bust';

export interface RngStreams {
  roll: number;
  luck: number;
  boss: number;
  shop: number;
}

export interface RunState {
  version: number;
  seed: string;
  deck: DeckId;
  stake: StakeId;
  phase: RunPhase;
  round: number;
  goal: number;
  score: number;
  handsLeft: number;
  rerollsLeft: number;
  rerollsUsed: number;
  /** False until the opening roll of the current hand. */
  rolled: boolean;
  gold: number;
  dice: Die[];
  nextDieId: number;
  relics: RelicId[];
  cheats: CheatId[];
  magnetUsed: boolean;
  paradoxMult: number;
  bonusRerollsNext: number;
  heartUsed: boolean;
  shop: ShopState | null;
  payout: Payout | null;
  rng: RngStreams;
  stats: RunStats;
}

export type RunAction =
  | { type: 'ROLL' }
  | { type: 'TOGGLE_LOCK'; dieId: number }
  | { type: 'USE_CHEAT'; slot: number; dieId?: number; delta?: 1 | -1 }
  | { type: 'KEEP' }
  | { type: 'COLLECT' }
  | { type: 'BUY_RELIC'; index: number }
  | { type: 'BUY_CHEAT'; index: number }
  /** dieId null fills an empty bag slot instead of replacing a die. */
  | { type: 'BUY_DIE'; dieId: number | null }
  | { type: 'SELL_RELIC'; slot: number }
  /** Takes the relic out of `slot` and puts it back in at index `to`. */
  | { type: 'MOVE_RELIC'; slot: number; to: number }
  | { type: 'TOGGLE_COUPON' }
  | { type: 'REROLL_SHOP' }
  | { type: 'NEXT_ROUND' };

export type GameEvent =
  | { type: 'denied'; reason: string }
  | { type: 'round_started'; round: number }
  | { type: 'hand_started'; cursedId: number | null }
  | { type: 'rolled'; dieIds: number[]; opening: boolean; jammedId: number | null; cost: number }
  | { type: 'locked'; dieId: number; magnet: boolean }
  | { type: 'unlocked'; dieId: number }
  | { type: 'cheat_used'; cheat: CheatId; dieIds: number[]; cloneId: number | null; gold: number }
  | { type: 'scored'; result: ScoreResult; score: number }
  | { type: 'heart_saved' }
  | { type: 'round_cleared'; payout: Payout }
  | { type: 'victory' }
  | { type: 'bust' }
  | { type: 'collected'; gold: number }
  | { type: 'bought'; kind: 'relic' | 'cheat' | 'die'; id: string; price: number; free: boolean }
  | { type: 'sold'; relic: RelicId; price: number }
  | { type: 'relic_moved' }
  | { type: 'coupon'; armed: boolean }
  | { type: 'shop_rerolled'; cost: number };

export interface StepResult {
  state: RunState;
  events: GameEvent[];
}

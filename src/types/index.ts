/** Shared, serialisable game types. No runtime code and no DOM types live here. */

export type Material = 'ivory' | 'steel' | 'gold' | 'glass' | 'mint' | 'cursed';
export type PipFace = 1 | 2 | 3 | 4 | 5 | 6;
export type Face = PipFace | 'special';
/** The brief's name for a material a face can be stamped with. */
export type DieMaterial = Material;

/** One side of a die. Sculpting edits these; rolling draws one of the six by weight. */
export interface DieFace {
  value: Face;
  /** Set by stamping: this side looks and scores as another material. */
  materialOverride?: DieMaterial;
  /** 2 doubles the chance of landing on this side. */
  weight: 1 | 2;
}
export type FaceSlot = 0 | 1 | 2 | 3 | 4 | 5;
export type DieFaces = [DieFace, DieFace, DieFace, DieFace, DieFace, DieFace];

export type Edition = 'brass' | 'gilded' | 'paradox' | 'smuggled';
export type DieEdition = Exclude<Edition, 'smuggled'>;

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
  | 'scales'
  | 'blood_ledger'
  | 'loaded_sleeve'
  | 'compound_interest'
  | 'echo_chamber'
  | 'double_down_coin'
  | 'heat_sink'
  | 'rigged_magnet'
  | 'pair_engine'
  | 'straight_shooter'
  | 'boxcars_bell'
  | 'snake_eyes_charm'
  | 'bribe_pouch'
  | 'glass_foundry'
  | 'steel_press'
  | 'lucky_penny'
  | 'tax_haven'
  | 'croupiers_cut'
  | 'chaos_die_charm';

export interface RelicInstance {
  /** Unique within the run, so animations can follow a relic as it moves. */
  uid: number;
  id: RelicId;
  edition: Edition | null;
  /** Permanent growth. Meaning depends on the relic: see RELICS[id].scale. */
  value: number;
  /** Locked by a House Audit until the round ends: does nothing at all. */
  confiscated: boolean;
}

export type CheatId =
  | 'mercury_vial'
  | 'the_splitter'
  | 'paradox_chip'
  | 'fixer_clamp'
  | 'wax_seal'
  | 'rigged_coupon';

export type DeckId =
  | 'street_hustler'
  | 'heavy_metal'
  | 'glass_cannon'
  | 'house_cursed'
  | 'the_forger'
  | 'six_shooter'
  | 'high_roller';
export type StakeId = 'ivory' | 'mint' | 'gold' | 'cursed';
export type BossRuleId =
  | 'boss_loaded_house'
  | 'boss_tax_collector'
  | 'boss_croupier_curse'
  | 'boss_even_ban'
  | 'boss_odd_ban'
  | 'boss_cold_start'
  | 'boss_short_leash'
  | 'boss_hot_table'
  | 'boss_silenced_high'
  | 'boss_no_repeats';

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
  edition: DieEdition | null;
  /** The net. Permanent: only the Forge edits it. */
  faces: DieFaces;
  /** Side of the net facing up. Decides the material the die scores as. */
  slot: FaceSlot;
  /** What is showing. Equals faces[slot].value until a cheat or a boss bends it for the hand. */
  face: Face;
  /** Pre-rolled side the die will land on next. This is what the Eye Amulet reveals. */
  next: FaceSlot;
  /** Steel Press: extra ×Mult this die has earned, as the part above ×1. */
  steelGrowth: number;
  locked: boolean;
  /** Boss force-lock: cannot be unlocked by hand this hand. */
  jammed: boolean;
  /** Fixer Clamp: pip contribution doubled this hand. */
  clamped: boolean;
  /** Wax Seal: permanent for the run. */
  sealed: boolean;
  /** Splitter clone: leaves the tray when the hand ends. */
  temp: boolean;
  /** What to restore once a boss curse wears off, or null when not hexed. */
  hexedFrom: { material: Material; faces: DieFaces } | null;
}

export interface HandResult {
  rank: HandRank;
  /** Dice that form the hand and therefore score, in tray order. */
  scoringIds: number[];
}

export type ScoreSource =
  | { kind: 'hand' }
  | { kind: 'die'; dieId: number }
  | { kind: 'relic'; relic: RelicId; uid: number; dieId?: number }
  | { kind: 'cheat'; cheat: CheatId }
  | { kind: 'heat' }
  /** The boss rule of the round changed the score. */
  | { kind: 'boss'; rule: BossRuleId; dieId?: number };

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
  /** A boss keeps this die from scoring. */
  | 'silenced'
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
  /** How often any die triggered, retriggers included. */
  triggers: number;
  /** Scoring dice whose upward side was sculpted or weighted. */
  modifiedFaces: number;
}

export interface ShopOffer<T extends string> {
  id: T;
  price: number;
  sold: boolean;
}

export interface RelicOffer extends ShopOffer<RelicId> {
  edition: Edition | null;
}
export interface DieOffer extends ShopOffer<Material> {
  edition: DieEdition | null;
}

export interface ShopState {
  relics: RelicOffer[];
  cheats: ShopOffer<CheatId>[];
  die: DieOffer;
  playbooks: ShopOffer<HandRank>[];
  rerollCost: number;
  couponArmed: boolean;
}

export interface Payout {
  base: number;
  hands: number;
  interest: number;
  /** Goal reached on the first hand of the round. */
  sweep: number;
  /** One hand scored at least twice the goal. */
  overkill: number;
  /** Cleared while Blazing. */
  blazing: number;
  total: number;
}

export type HeatTier = 'cool' | 'hot' | 'blazing';
export type AuditKind = 'audited_goal' | 'confiscated_relic' | 'watched_hands';

export interface HeatState {
  /** 0 to 100. */
  value: number;
  /** Active complication, for the rest of the round. */
  audit: AuditKind | null;
  /** A bribe was paid this round. */
  bribed: boolean;
  /** Heat Sink has already absorbed an audit this round. */
  sinkUsed: boolean;
  /** Cheats played during the current hand. Zero is part of an honest hand. */
  cheatsThisHand: number;
}

export type SkipTagId =
  | 'tag_paradox'
  | 'tag_vault'
  | 'tag_forge'
  | 'tag_clearance'
  | 'tag_playbook'
  | 'tag_cooloff';

/** Reward for clearing a round under an audit: gold, or this relic when there is one. */
export interface StashState {
  relic: { id: RelicId; edition: Edition } | null;
}

export type ForgeOp =
  | { kind: 'carve'; dieId: number; slot: FaceSlot; value: PipFace }
  | { kind: 'clone'; dieId: number; from: FaceSlot; to: FaceSlot }
  | { kind: 'stamp'; dieId: number; slot: FaceSlot; material: DieMaterial }
  | { kind: 'weight'; dieId: number; slot: FaceSlot };
export type ForgeKind = ForgeOp['kind'];

export type FeatId =
  | 'big_hand'
  | 'glass_breaker'
  | 'audit_survivor'
  | 'hand_master'
  | 'four_faces'
  | 'first_hand'
  | 'win_mint'
  | 'win_gold'
  | 'win_cursed'
  | 'endless_ten'
  | 'card_sharp'
  | 'full_house_relics'
  | 'straight_run'
  | 'high_roller';

/** Persistent across runs. Lives in the player's profile, never in RunState. */
export interface MetaProfile {
  feats: FeatId[];
  /** Options toggle: every relic is available whatever the feats say. */
  unlockAll: boolean;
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
  glassShattered: number;
  straights: number;
  auditsSurvived: number;
  roundsSkipped: number;
  /** Forge jobs done, free ones included. */
  forges: number;
  /** Times each hand was kept. */
  handCounts: Record<HandRank, number>;
}

/** `stage` is the play-or-skip screen before a round. */
export type RunPhase = 'stage' | 'playing' | 'round_clear' | 'shop' | 'victory' | 'bust';

export interface RngStreams {
  roll: number;
  luck: number;
  boss: number;
  shop: number;
}

export interface RunState {
  schemaVersion: 3;
  seed: string;
  /** Local calendar day `YYYY-MM-DD` of a Daily Rigged Run, or null for an ordinary run. */
  daily: string | null;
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
  relics: RelicInstance[];
  nextRelicUid: number;
  /** Relics this run may offer. Fixed at the start, so a seed replays the same way. */
  relicPool: RelicId[];
  cheats: CheatId[];
  handLevels: Record<HandRank, number>;
  heat: HeatState;
  /** All ten rules, shuffled once per run. The n-th boss of the run plays the n-th, so none repeats before the tenth. */
  bossOrder: BossRuleId[];
  /** Hands kept in this round, for the boss that forbids repeats. */
  ranksThisRound: HandRank[];
  /** Claimed tags still waiting for the next shop. */
  tags: SkipTagId[];
  /** Only in phase `stage`. A null tag means the round cannot be skipped. */
  stage: { tag: SkipTagId | null } | null;
  /** Free Forge actions left: from a tag, or The Forger's one per shop. */
  forge: { free: number } | null;
  /** Unclaimed High-Roller Stash. Only in phase `round_clear`. */
  stash: StashState | null;
  /** Round 8 has been beaten. Stays true through Endless. */
  won: boolean;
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
  | { type: 'NEXT_ROUND' }
  | { type: 'PLAY_ROUND' }
  | { type: 'SKIP_ROUND' }
  | { type: 'BUY_PLAYBOOK'; index: number }
  /** Paid in the shop, free while state.forge is open. */
  | { type: 'FORGE'; op: ForgeOp }
  | { type: 'FORGE_DONE' }
  | { type: 'BRIBE' }
  | { type: 'MOVE_DIE'; dieId: number; to: number }
  | { type: 'CLAIM_STASH'; choice: 'gold' | 'relic' }
  | { type: 'ENTER_ENDLESS' };

export type GameEvent =
  | { type: 'denied'; reason: string }
  | { type: 'round_started'; round: number }
  | { type: 'hand_started'; cursedIds: number[] }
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
  | { type: 'bought'; kind: 'relic' | 'cheat' | 'die' | 'playbook'; id: string; price: number; free: boolean }
  | { type: 'sold'; relic: RelicId; price: number }
  | { type: 'relic_moved' }
  | { type: 'coupon'; armed: boolean }
  | { type: 'shop_rerolled'; cost: number }
  | { type: 'stage_opened'; round: number }
  | { type: 'tag_claimed'; tag: SkipTagId; gold: number; cheats: CheatId[]; ranks: HandRank[] }
  | { type: 'die_moved' }
  | { type: 'forged'; kind: ForgeKind; dieId: number; cost: number }
  | { type: 'heat'; from: number; to: number; reason: HeatReason }
  | { type: 'audit'; kind: AuditKind; relicUid: number | null }
  | { type: 'audit_absorbed' }
  | { type: 'bribed'; cost: number }
  | { type: 'stash_opened' }
  | { type: 'stash_claimed'; choice: 'gold' | 'relic' }
  | { type: 'cheat_spawned'; cheat: CheatId }
  | { type: 'relic_grew'; uid: number; relic: RelicId; value: number }
  | { type: 'die_added'; dieId: number };

export type HeatReason = 'boss' | 'cheat' | 'score' | 'honest' | 'bribe' | 'absorbed' | 'reset' | 'tag';

/** Best result of one day's Daily Rigged Run. */
export interface DailyRecord {
  /** `YYYY-MM-DD` */
  date: string;
  /** Highest total score of any finished attempt. */
  bestScore: number;
  /** Round 8 was beaten that day. */
  cleared: boolean;
  /** Furthest round of any finished attempt. */
  roundReached: number;
  attempts: number;
}

/** Everything the Daily keeps between runs. Lives in the player's profile. */
export interface DailyRunState {
  /** Newest first, at most 30. */
  records: DailyRecord[];
  /** Days in a row with at least one finished attempt, up to `lastPlayed`. */
  dailyStreak: number;
  lastPlayed: string | null;
}

/** What the screen after a run shows. */
export interface RunSummaryStats {
  bestHand: { rank: HandRank; score: number } | null;
  mostPlayed: { rank: HandRank; count: number } | null;
  forges: number;
  auditsSurvived: number;
  seed: string;
  /** Final relics, left to right. */
  relics: { id: RelicId; edition: Edition | null }[];
}

export interface StepResult {
  state: RunState;
  events: GameEvent[];
}

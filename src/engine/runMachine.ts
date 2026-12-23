import type {
  DeckId,
  Die,
  GameEvent,
  HandResult,
  Payout,
  PipFace,
  RunAction,
  RunState,
  ScoreResult,
  StakeId,
  StepResult,
} from '../types';
import {
  CHEATS,
  DECKS,
  HANDS,
  HANDS_PER_ROUND,
  INTEREST_CAP,
  INTEREST_STEP,
  MATERIALS,
  PAYOUT_BASE,
  RELICS,
  REROLLS_PER_HAND,
  STAKES,
  TOTAL_ROUNDS,
  goalFor,
  roundDef,
} from './catalog';
import { lockDie, resolveCheat } from './cheats';
import { createDie, rollFace } from './dice';
import { evaluateHand } from './hands';
import { Rng, hashSeed } from './rng';
import { scoreHand } from './scoring';
import { buyCheat, buyDie, buyRelic, openShop, rerollShop, sellRelic } from './shop';

export const SAVE_VERSION = 1;

/** Runs `use` with a stream from the state and writes the advanced state back. */
function withRng<T>(state: RunState, stream: keyof RunState['rng'], use: (rng: Rng) => T): T {
  const rng = new Rng(state.rng[stream]);
  const out = use(rng);
  state.rng[stream] = rng.state;
  return out;
}

export interface NewRunOptions {
  seed: string;
  deck: DeckId;
  stake: StakeId;
}

export function createRun({ seed, deck, stake }: NewRunOptions): RunState {
  const def = DECKS[deck];
  const materials = [...def.dice];
  for (let i = 0; i < STAKES[stake].cursedDice; i++) {
    const slot = materials.indexOf('ivory');
    if (slot >= 0) materials[slot] = 'cursed';
  }

  const state: RunState = {
    version: SAVE_VERSION,
    seed,
    deck,
    stake,
    phase: 'playing',
    round: 1,
    goal: 0,
    score: 0,
    handsLeft: 0,
    rerollsLeft: 0,
    rerollsUsed: 0,
    rolled: false,
    gold: def.gold,
    dice: [],
    nextDieId: 1,
    relics: [...def.relics],
    cheats: [...def.cheats],
    magnetUsed: false,
    paradoxMult: 0,
    bonusRerollsNext: 0,
    heartUsed: false,
    shop: null,
    payout: null,
    rng: {
      roll: hashSeed(`${seed}:roll`),
      luck: hashSeed(`${seed}:luck`),
      boss: hashSeed(`${seed}:boss`),
      shop: hashSeed(`${seed}:shop`),
    },
    stats: {
      handsPlayed: 0,
      rerolls: 0,
      totalScore: 0,
      bestScore: 0,
      bestRank: null,
      goldEarned: 0,
      diceShattered: 0,
      cheatsUsed: 0,
      relicsBought: 0,
    },
  };

  withRng(state, 'roll', (rng) => {
    for (const material of materials) {
      const next = rollFace(rng, material, state.relics);
      state.dice.push(createDie(state.nextDieId++, material, 6, next));
    }
  });
  startRound(state, 1);
  return state;
}

export function rerollsPerHand(state: RunState): number {
  const hourglass = state.relics.includes('hourglass') ? 1 : 0;
  return Math.max(0, REROLLS_PER_HAND + hourglass - STAKES[state.stake].rerollPenalty);
}

/** Gold the next roll costs. Only the Tax Collector ever charges. */
export function rollCost(state: RunState): number {
  const taxed = roundDef(state.round).boss === 'tax_collector';
  return taxed && state.rolled && state.rerollsUsed >= 1 ? 1 : 0;
}

export function rollBlocker(state: RunState): string | null {
  if (state.phase !== 'playing') return 'Not now';
  if (!state.rolled) return null;
  if (state.rerollsLeft <= 0) return 'No rerolls left';
  if (state.dice.every((d) => d.locked)) return 'All dice are locked';
  if (rollCost(state) > state.gold) return 'Tax Collector wants $1';
  return null;
}

/** Drops everything that only lasts one hand. */
function clearHandEffects(state: RunState): void {
  state.dice = state.dice.filter((d) => !d.temp);
  for (const die of state.dice) {
    die.locked = false;
    die.jammed = false;
    die.clamped = false;
    if (die.hexedFrom) {
      die.material = die.hexedFrom;
      die.hexedFrom = null;
    }
  }
  state.magnetUsed = false;
  state.paradoxMult = 0;
  state.rolled = false;
  state.rerollsUsed = 0;
}

function startHand(state: RunState): GameEvent[] {
  clearHandEffects(state);
  if (state.dice.length === 0) {
    // Every die shattered. The House lends one so the run can still be played out.
    withRng(state, 'roll', (rng) => {
      const next = rollFace(rng, 'ivory', state.relics);
      state.dice.push(createDie(state.nextDieId++, 'ivory', 6, next));
    });
  }
  state.rerollsLeft = rerollsPerHand(state) + state.bonusRerollsNext;
  state.bonusRerollsNext = 0;

  let cursedId: number | null = null;
  if (STAKES[state.stake].curseRounds.includes(state.round)) {
    const targets = state.dice.filter((d) => !d.sealed);
    if (targets.length > 0) {
      const die = withRng(state, 'boss', (rng) => rng.pick(targets));
      die.hexedFrom = die.material;
      die.material = 'cursed';
      die.next = 'special';
      cursedId = die.id;
    }
  }
  return [{ type: 'hand_started', cursedId }];
}

function startRound(state: RunState, round: number): GameEvent[] {
  state.round = round;
  state.goal = goalFor(round, state.stake);
  state.score = 0;
  state.handsLeft = HANDS_PER_ROUND;
  state.bonusRerollsNext = 0;
  state.phase = 'playing';
  state.shop = null;
  state.payout = null;
  return [{ type: 'round_started', round }, ...startHand(state)];
}

const denied = (reason: string): GameEvent[] => [{ type: 'denied', reason }];

function roll(state: RunState): GameEvent[] {
  const blocked = rollBlocker(state);
  if (blocked) return denied(blocked);

  const opening = !state.rolled;
  const cost = rollCost(state);
  const moving = state.dice.filter((d) => !d.locked);
  withRng(state, 'roll', (rng) => {
    for (const die of moving) {
      die.face = die.next;
      die.next = rollFace(rng, die.material, state.relics);
    }
  });

  let jammedId: number | null = null;
  if (opening) {
    state.rolled = true;
    if (roundDef(state.round).boss === 'loaded_house') {
      jammedId = withRng(state, 'boss', (rng) => {
        const die = rng.pick(state.dice);
        die.face = (rng.int(2) + 1) as PipFace;
        die.locked = true;
        die.jammed = true;
        return die.id;
      });
    }
  } else {
    state.gold -= cost;
    state.rerollsLeft--;
    state.rerollsUsed++;
    state.stats.rerolls++;
  }
  return [{ type: 'rolled', dieIds: moving.map((d) => d.id), opening, jammedId, cost }];
}

function toggleLock(state: RunState, dieId: number): GameEvent[] {
  if (state.phase !== 'playing') return denied('Not now');
  if (!state.rolled) return denied('Roll first');
  const die = state.dice.find((d) => d.id === dieId);
  if (!die) return denied('No such die');
  if (die.jammed) return denied('The House jammed this die');
  if (die.locked) {
    if (die.clamped) return denied('Clamped shut');
    die.locked = false;
    return [{ type: 'unlocked', dieId }];
  }
  const magnet = lockDie(state, die);
  return [{ type: 'locked', dieId, magnet }];
}

function scoreInput(state: RunState, random: () => number): ScoreResult {
  return scoreHand({
    dice: state.dice,
    relics: state.relics,
    rerollsLeft: state.rerollsLeft,
    paradoxMult: state.paradoxMult,
    random,
  });
}

function keep(state: RunState): GameEvent[] {
  if (state.phase !== 'playing') return denied('Not now');
  if (!state.rolled) return denied('Roll first');

  const result = withRng(state, 'luck', (rng) => scoreInput(state, () => rng.next()));
  state.score += result.total;
  state.gold += result.gold;
  state.handsLeft--;
  state.bonusRerollsNext = result.bonusRerolls;

  const permanent = result.shatteredIds.filter((id) => !state.dice.find((d) => d.id === id)?.temp);
  state.dice = state.dice.filter((d) => !result.shatteredIds.includes(d.id));

  const stats = state.stats;
  stats.handsPlayed++;
  stats.totalScore += result.total;
  stats.goldEarned += result.gold;
  stats.diceShattered += permanent.length;
  if (result.total > stats.bestScore) {
    stats.bestScore = result.total;
    stats.bestRank = result.rank;
  }

  const events: GameEvent[] = [{ type: 'scored', result, score: state.score }];

  if (state.score >= state.goal) {
    clearHandEffects(state);
    if (state.round >= TOTAL_ROUNDS) {
      state.phase = 'victory';
      events.push({ type: 'victory' });
    } else {
      state.payout = computePayout(state);
      state.phase = 'round_clear';
      events.push({ type: 'round_cleared', payout: state.payout });
    }
    return events;
  }

  if (state.handsLeft <= 0) {
    const heart = state.relics.indexOf('loaded_heart');
    if (heart < 0 || state.heartUsed) {
      clearHandEffects(state);
      state.phase = 'bust';
      events.push({ type: 'bust' });
      return events;
    }
    state.relics.splice(heart, 1);
    state.heartUsed = true;
    state.handsLeft = 1;
    events.push({ type: 'heart_saved' });
  }
  events.push(...startHand(state));
  return events;
}

export function computePayout(state: RunState): Payout {
  const interest = Math.min(INTEREST_CAP, Math.floor(state.gold / INTEREST_STEP));
  const hands = state.handsLeft;
  return { base: PAYOUT_BASE, hands, interest, total: PAYOUT_BASE + hands + interest };
}

function collect(state: RunState): GameEvent[] {
  if (state.phase !== 'round_clear' || !state.payout) return denied('Not now');
  const gold = state.payout.total;
  state.gold += gold;
  state.stats.goldEarned += gold;
  state.phase = 'shop';
  state.payout = null;
  state.shop = withRng(state, 'shop', (rng) => openShop(state, rng));
  return [{ type: 'collected', gold }];
}

function moveRelic(state: RunState, slot: number, to: number): GameEvent[] {
  const { relics } = state;
  if (relics[slot] === undefined || relics[to] === undefined || slot === to) {
    return denied('No room to move');
  }
  relics.splice(to, 0, ...relics.splice(slot, 1));
  return [{ type: 'relic_moved' }];
}

function reduce(state: RunState, action: RunAction): GameEvent[] {
  switch (action.type) {
    case 'ROLL':
      return roll(state);
    case 'TOGGLE_LOCK':
      return toggleLock(state, action.dieId);
    case 'KEEP':
      return keep(state);
    case 'COLLECT':
      return collect(state);
    case 'USE_CHEAT': {
      const die =
        action.dieId === undefined ? undefined : state.dice.find((d) => d.id === action.dieId);
      return withRng(state, 'roll', (rng) =>
        resolveCheat(state, action.slot, die, action.delta, rng),
      );
    }
    case 'MOVE_RELIC':
      if (state.phase !== 'playing' && state.phase !== 'shop') return denied('Not now');
      return moveRelic(state, action.slot, action.to);
    case 'BUY_RELIC':
    case 'BUY_CHEAT':
    case 'BUY_DIE':
    case 'SELL_RELIC':
    case 'TOGGLE_COUPON':
    case 'REROLL_SHOP':
    case 'NEXT_ROUND':
      return reduceShop(state, action);
  }
}

type ShopAction = Extract<
  RunAction,
  {
    type:
      | 'BUY_RELIC'
      | 'BUY_CHEAT'
      | 'BUY_DIE'
      | 'SELL_RELIC'
      | 'TOGGLE_COUPON'
      | 'REROLL_SHOP'
      | 'NEXT_ROUND';
  }
>;

function reduceShop(state: RunState, action: ShopAction): GameEvent[] {
  const shop = state.shop;
  if (state.phase !== 'shop' || !shop) return denied('The shop is closed');
  switch (action.type) {
    case 'BUY_RELIC':
      return buyRelic(state, shop, action.index);
    case 'BUY_CHEAT':
      return buyCheat(state, shop, action.index);
    case 'BUY_DIE':
      return withRng(state, 'roll', (rng) => buyDie(state, shop, action.dieId, rng));
    case 'SELL_RELIC':
      return sellRelic(state, action.slot);
    case 'TOGGLE_COUPON':
      if (!state.cheats.includes('rigged_coupon')) return denied('No coupon');
      shop.couponArmed = !shop.couponArmed;
      return [{ type: 'coupon', armed: shop.couponArmed }];
    case 'REROLL_SHOP':
      return withRng(state, 'shop', (rng) => rerollShop(state, shop, rng));
    case 'NEXT_ROUND':
      return startRound(state, state.round + 1);
  }
}

/** Pure reducer: never mutates `state`. A refused action returns the same state object. */
export function applyAction(state: RunState, action: RunAction): StepResult {
  const draft = JSON.parse(JSON.stringify(state)) as RunState;
  const events = reduce(draft, action);
  if (events[0]?.type === 'denied') return { state, events };
  return { state: draft, events };
}

/** What the table says about the dice. The final score stays hidden until the hand is kept. */
export interface HandPreview extends HandResult {
  name: string;
  pips: number;
  mult: number;
}

export function previewHand(state: RunState): HandPreview | null {
  if (state.phase !== 'playing' || !state.rolled) return null;
  const hand = evaluateHand(state.dice);
  if (!hand) return null;
  const def = HANDS[hand.rank];
  return { ...hand, name: def.name, pips: def.pips, mult: def.mult };
}

// --- Serialisation -------------------------------------------------------------------------------

export function serializeRun(state: RunState): string {
  return JSON.stringify(state);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function isDie(value: unknown): value is Die {
  if (!isRecord(value)) return false;
  const face = (f: unknown): boolean =>
    f === 'special' || (typeof f === 'number' && Number.isInteger(f) && f >= 1 && f <= 6);
  return (
    isCount(value.id) &&
    typeof value.material === 'string' &&
    value.material in MATERIALS &&
    face(value.face) &&
    face(value.next)
  );
}

/** Returns null for anything that is not a run this version can resume. */
export function deserializeRun(text: string | null): RunState | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || raw.version !== SAVE_VERSION) return null;
  const resumable = raw.phase === 'playing' || raw.phase === 'round_clear' || raw.phase === 'shop';
  const valid =
    resumable &&
    typeof raw.seed === 'string' &&
    typeof raw.deck === 'string' &&
    raw.deck in DECKS &&
    typeof raw.stake === 'string' &&
    raw.stake in STAKES &&
    isCount(raw.round) &&
    raw.round >= 1 &&
    raw.round <= TOTAL_ROUNDS &&
    [raw.goal, raw.score, raw.gold, raw.handsLeft, raw.rerollsLeft, raw.nextDieId].every(isCount) &&
    Array.isArray(raw.dice) &&
    raw.dice.length > 0 &&
    raw.dice.every(isDie) &&
    Array.isArray(raw.relics) &&
    raw.relics.every((r) => typeof r === 'string' && r in RELICS) &&
    Array.isArray(raw.cheats) &&
    raw.cheats.every((c) => typeof c === 'string' && c in CHEATS) &&
    isRecord(raw.rng) &&
    isRecord(raw.stats) &&
    (raw.phase !== 'shop' || isRecord(raw.shop)) &&
    (raw.phase !== 'round_clear' || isRecord(raw.payout));
  return valid ? (raw as unknown as RunState) : null;
}

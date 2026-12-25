import type {
  BossRuleId,
  CheatId,
  DeckId,
  Die,
  GameEvent,
  HandRank,
  HandResult,
  Payout,
  RelicId,
  RunAction,
  RunPhase,
  RunState,
  ScoreResult,
  StakeId,
  StepResult,
} from '../types';
import { bossFor, bossIndex, drawBossOrder } from './bosses';
import {
  BOSS_ORDER,
  BOSS_REROLL_HEAT,
  CHEATS,
  CHEAT_ORDER,
  DECKS,
  HANDS,
  HAND_ORDER,
  INTEREST_CAP,
  INTEREST_STEP,
  MATERIALS,
  MAX_CHEATS,
  MAX_HAND_LEVEL,
  PAYOUT_BASE,
  RELICS,
  RELIC_ORDER,
  REROLLS_PER_HAND,
  STAKES,
  TAG_ORDER,
  TAX_HAVEN_INTEREST_CAP,
  TOTAL_ROUNDS,
  goalFor,
  handBase,
  handsPerRound,
  roundDef,
} from './catalog';
import { lockDie, resolveCheat } from './cheats';
import { createDie, faceMaterial, hexDie, liftHex, lowSlots, rollSlot, showSlot } from './dice';
import { evaluateHand } from './hands';
import {
  bribe,
  claimStash,
  createHeat,
  endRoundHeat,
  heatFromBoss,
  heatFromCheat,
  heatFromHand,
  heatTier,
  startRoundHeat,
} from './heat';
import { activeRelic, createRelic, growRelic, hasRelic } from './relics';
import { Rng, hashSeed } from './rng';
import { scoreHand } from './scoring';
import {
  buyCheat,
  buyDie,
  buyPlaybook,
  buyRelic,
  forge,
  openShop,
  relicPool,
  rerollShop,
  sellRelic,
} from './shop';

export const SCHEMA_VERSION = 3;

const SWEEP_BONUS = 3;
const OVERKILL_BONUS = 4;
const BLAZING_BONUS = 2;
const TAX_HAVEN_SKIP_GOLD = 5;
const VAULT_TAG_CAP = 25;
const GLASS_FOUNDRY_PAYOUT = 8;
const STEEL_PRESS_GROWTH = 0.15;
const STAKE_CURSES = 2;

const perHand = (value: number): Record<HandRank, number> =>
  Object.fromEntries(HAND_ORDER.map((rank) => [rank, value])) as Record<HandRank, number>;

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
  /** Relics the player has unlocked. Defaults to all of them. */
  relicPool?: readonly RelicId[];
  /** Set for a Daily Rigged Run: its calendar day. */
  daily?: string | null;
}

export function createRun({ seed, deck, stake, relicPool: pool, daily = null }: NewRunOptions): RunState {
  const def = DECKS[deck];
  const materials = [...def.dice];
  // A deck that already carries a Cursed die gets no second one: that would be a gift.
  const cursed = materials.filter((m) => m === 'cursed').length;
  for (let i = cursed; i < STAKES[stake].cursedDice; i++) {
    const slot = materials.indexOf('ivory');
    if (slot >= 0) materials[slot] = 'cursed';
  }

  const state: RunState = {
    schemaVersion: SCHEMA_VERSION,
    seed,
    daily,
    deck,
    stake,
    phase: 'stage',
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
    relics: def.relics.map((id, i) => createRelic(i + 1, id)),
    nextRelicUid: def.relics.length + 1,
    // A Daily is the same run for everybody, whatever they have unlocked.
    relicPool: [...((daily === null ? pool : null) ?? RELIC_ORDER)],
    cheats: [...def.cheats],
    handLevels: perHand(1),
    heat: createHeat(),
    bossOrder: drawBossOrder(seed),
    ranksThisRound: [],
    tags: [],
    stage: null,
    forge: null,
    stash: null,
    won: false,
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
      glassShattered: 0,
      straights: 0,
      auditsSurvived: 0,
      roundsSkipped: 0,
      forges: 0,
      handCounts: perHand(0),
    },
  };

  withRng(state, 'roll', (rng) => {
    for (const material of materials) {
      const die = createDie(state.nextDieId++, material);
      die.next = rollSlot(rng, die, state.relics);
      state.dice.push(die);
    }
  });
  openStage(state, 1);
  return state;
}

export function rerollsPerHand(state: RunState): number {
  const hourglass = hasRelic(state.relics, 'hourglass') ? 1 : 0;
  const base = Math.max(0, REROLLS_PER_HAND + hourglass - STAKES[state.stake].rerollPenalty);
  if (bossFor(state) === 'boss_short_leash') return Math.max(1, base - 1);
  return base;
}

/** Gold the next roll costs. Only the Tax Collector ever charges. */
export function rollCost(state: RunState): number {
  const taxed = bossFor(state) === 'boss_tax_collector';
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
    liftHex(die);
  }
  state.magnetUsed = false;
  state.paradoxMult = 0;
  state.rolled = false;
  state.rerollsUsed = 0;
  if (state.dice.length === 0) lendDie(state);
}

function openStage(state: RunState, round: number): GameEvent[] {
  state.round = round;
  state.goal = goalFor(round, state.stake, state.deck);
  state.score = 0;
  state.handsLeft = handsPerRound(state.deck);
  state.rerollsLeft = rerollsPerHand(state);
  state.rerollsUsed = 0;
  state.rolled = false;
  state.ranksThisRound = [];
  state.phase = 'stage';
  state.shop = null;
  state.payout = null;
  state.stash = null;
  const tag = roundDef(round).boss ? null : withRng(state, 'shop', (rng) => rng.pick(TAG_ORDER));
  state.stage = { tag };
  return [{ type: 'stage_opened', round }];
}

/** One boss curses a die. A stake's own curse rounds are worse. */
function cursesPerHand(state: RunState): number {
  if (STAKES[state.stake].curseRounds.includes(state.round)) return STAKE_CURSES;
  return bossFor(state) === 'boss_croupier_curse' ? 1 : 0;
}

/** Every die shattered. The House lends one so the run can still be played out. */
function lendDie(state: RunState): void {
  withRng(state, 'roll', (rng) => {
    const die = createDie(state.nextDieId++, 'ivory');
    die.next = rollSlot(rng, die, state.relics);
    state.dice.push(die);
  });
}

function startHand(state: RunState): GameEvent[] {
  clearHandEffects(state);
  state.rerollsLeft = rerollsPerHand(state) + state.bonusRerollsNext;
  state.bonusRerollsNext = 0;

  const cursedIds: number[] = [];
  for (let i = 0; i < cursesPerHand(state); i++) {
    const targets = state.dice.filter((d) => !d.sealed && !d.hexedFrom);
    if (targets.length === 0) break;
    const die = withRng(state, 'boss', (rng) => rng.pick(targets));
    hexDie(die);
    cursedIds.push(die.id);
  }
  return [{ type: 'hand_started', cursedIds }];
}

function startRound(state: RunState, round: number): GameEvent[] {
  state.round = round;
  state.goal = goalFor(round, state.stake, state.deck);
  state.score = 0;
  state.handsLeft = handsPerRound(state.deck);
  state.bonusRerollsNext = 0;
  state.ranksThisRound = [];
  state.phase = 'playing';
  state.stage = null;
  state.forge = null;
  state.shop = null;
  state.payout = null;
  state.stash = null;
  startRoundHeat(state);

  const events: GameEvent[] = [{ type: 'round_started', round }];
  if (hasRelic(state.relics, 'chaos_die_charm') && state.cheats.length < MAX_CHEATS) {
    const cheat = withRng(state, 'boss', (rng) => rng.pick(CHEAT_ORDER));
    state.cheats.push(cheat);
    events.push({ type: 'cheat_spawned', cheat });
  }
  events.push(...startHand(state));
  return events;
}

const denied = (reason: string): GameEvent[] => [{ type: 'denied', reason }];

function growIfActive(state: RunState, id: RelicId, times = 1): GameEvent[] {
  const relic = activeRelic(state.relics, id);
  if (!relic) return [];
  const value = growRelic(relic, times);
  if (value === null) return [];
  return [{ type: 'relic_grew', uid: relic.uid, relic: id, value }];
}

function playRound(state: RunState): GameEvent[] {
  if (state.phase !== 'stage') return denied('Not now');
  return startRound(state, state.round);
}

function skipRound(state: RunState): GameEvent[] {
  if (state.phase !== 'stage') return denied('Not now');
  if (!state.stage || state.stage.tag === null) return denied('Bosses cannot be skipped');

  const tag = state.stage.tag;
  state.stats.roundsSkipped++;

  let gold = 0;
  if (hasRelic(state.relics, 'tax_haven')) {
    state.gold += TAX_HAVEN_SKIP_GOLD;
    state.stats.goldEarned += TAX_HAVEN_SKIP_GOLD;
    gold += TAX_HAVEN_SKIP_GOLD;
  }

  const cheats: CheatId[] = [];
  const ranks: HandRank[] = [];

  switch (tag) {
    case 'tag_vault': {
      const bonus = Math.min(state.gold, VAULT_TAG_CAP);
      state.gold += bonus;
      state.stats.goldEarned += bonus;
      gold += bonus;
      break;
    }
    case 'tag_forge':
      state.forge = { free: (state.forge?.free ?? 0) + 2 };
      break;
    case 'tag_playbook': {
      const anyPlayed = HAND_ORDER.some((r) => state.stats.handCounts[r] > 0);
      const picked: HandRank[] = anyPlayed
        ? [...HAND_ORDER]
            .sort(
              (a, b) =>
                state.stats.handCounts[b] - state.stats.handCounts[a] ||
                HAND_ORDER.indexOf(a) - HAND_ORDER.indexOf(b),
            )
            .slice(0, 2)
        : ['pair', 'two_pair'];
      for (const rank of picked) {
        state.handLevels[rank] = Math.min(MAX_HAND_LEVEL, state.handLevels[rank] + 2);
        ranks.push(rank);
      }
      break;
    }
    case 'tag_cooloff':
      state.heat.value = 0;
      for (let i = 0; i < 2 && state.cheats.length < MAX_CHEATS; i++) {
        const cheat = withRng(state, 'shop', (rng) => rng.pick(CHEAT_ORDER));
        state.cheats.push(cheat);
        cheats.push(cheat);
      }
      break;
    case 'tag_paradox':
    case 'tag_clearance':
      state.tags.push(tag);
      break;
  }

  const stageEvents = openStage(state, state.round + 1);
  return [{ type: 'tag_claimed', tag, gold, cheats, ranks }, ...stageEvents];
}

function roll(state: RunState): GameEvent[] {
  const blocked = rollBlocker(state);
  if (blocked) return denied(blocked);

  const opening = !state.rolled;
  const cost = rollCost(state);
  const moving = state.dice.filter((d) => !d.locked);
  withRng(state, 'roll', (rng) => {
    for (const die of moving) {
      showSlot(die, die.next);
      die.next = rollSlot(rng, die, state.relics);
    }
  });

  let jammedId: number | null = null;
  const extra: GameEvent[] = [];
  if (opening) {
    state.rolled = true;
    if (bossFor(state) === 'boss_loaded_house') {
      jammedId = withRng(state, 'boss', (rng) => {
        const die = rng.pick(state.dice);
        showSlot(die, lowSlots(die)[rng.int(2)]!);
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
    extra.push(...growIfActive(state, 'lucky_penny'));
    if (bossFor(state) === 'boss_hot_table') {
      extra.push(...withRng(state, 'boss', (rng) => heatFromBoss(state, BOSS_REROLL_HEAT, rng)));
    }
  }
  return [
    { type: 'rolled', dieIds: moving.map((d) => d.id), opening, jammedId, cost },
    ...extra,
  ];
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

const isFirstHand = (state: RunState): boolean => state.ranksThisRound.length === 0;

/** Cold Start: nothing a relic does on Keep happens on the first hand of the round. */
export const relicsAsleep = (state: RunState): boolean =>
  bossFor(state) === 'boss_cold_start' && isFirstHand(state);

function scoreInput(state: RunState, random: () => number): ScoreResult {
  const hand = evaluateHand(state.dice);
  const bossRule = bossFor(state);
  return scoreHand({
    dice: state.dice,
    relics: state.relics,
    handLevels: state.handLevels,
    rerollsLeft: state.rerollsLeft,
    paradoxMult: state.paradoxMult,
    gold: state.gold,
    heat: state.heat.value,
    boss: bossRule !== null,
    bossRule,
    firstHand: isFirstHand(state),
    repeat: hand !== null && state.ranksThisRound.includes(hand.rank),
    bribed: state.heat.bribed,
    random,
  });
}

function keep(state: RunState): GameEvent[] {
  if (state.phase !== 'playing') return denied('Not now');
  if (!state.rolled) return denied('Roll first');

  const asleep = relicsAsleep(state);
  const goalBefore = state.goal;
  const tierAtKeep = heatTier(state.heat.value);
  const result = withRng(state, 'luck', (rng) => scoreInput(state, () => rng.next()));
  state.score += result.total;
  state.gold += result.gold;
  state.handsLeft--;
  state.bonusRerollsNext = result.bonusRerolls;

  const shatteredDice = state.dice.filter((d) => result.shatteredIds.includes(d.id));
  const permanentShattered = shatteredDice.filter((d) => !d.temp);
  const glassShatteredCount = shatteredDice.filter((d) => faceMaterial(d) === 'glass').length;
  state.dice = state.dice.filter((d) => !result.shatteredIds.includes(d.id));

  const isStraight = result.rank === 'small_straight' || result.rank === 'large_straight';
  const stats = state.stats;
  stats.handsPlayed++;
  stats.totalScore += result.total;
  stats.goldEarned += result.gold;
  stats.diceShattered += permanentShattered.length;
  stats.glassShattered += glassShatteredCount;
  stats.handCounts[result.rank]++;
  state.ranksThisRound.push(result.rank);
  if (isStraight) stats.straights++;
  if (result.total > stats.bestScore || stats.bestRank === null) {
    stats.bestScore = result.total;
    stats.bestRank = result.rank;
  }

  // Decide cleared and overkill against the goal the hand was played against (before any audit).
  const cleared = state.score >= goalBefore;
  const overkill = result.total >= 2 * goalBefore;
  const sweep = cleared && state.handsLeft === handsPerRound(state.deck) - 1;

  const events: GameEvent[] = [{ type: 'scored', result, score: state.score }];

  if (result.shatteredIds.length > 0 && !asleep) {
    events.push(...growIfActive(state, 'blood_ledger', result.shatteredIds.length));
  }
  if (isStraight && !asleep) {
    events.push(...growIfActive(state, 'straight_shooter'));
  }
  if (sweep && !asleep) {
    events.push(...growIfActive(state, 'double_down_coin'));
  }

  if (hasRelic(state.relics, 'glass_foundry') && permanentShattered.length > 0 && !asleep) {
    withRng(state, 'roll', (rng) => {
      for (let i = 0; i < permanentShattered.length; i++) {
        state.gold += GLASS_FOUNDRY_PAYOUT;
        state.stats.goldEarned += GLASS_FOUNDRY_PAYOUT;
        const fresh = createDie(state.nextDieId++, 'ivory');
        fresh.next = rollSlot(rng, fresh, state.relics);
        state.dice.push(fresh);
        events.push({ type: 'die_added', dieId: fresh.id });
      }
    });
  }

  events.push(
    ...withRng(state, 'boss', (rng) =>
      heatFromHand(
        state,
        {
          modifiedFaces: result.modifiedFaces,
          triggers: result.triggers,
          overkill,
          cleared,
        },
        rng,
      ),
    ),
  );

  if (cleared) {
    if (hasRelic(state.relics, 'steel_press') && !asleep) {
      for (const die of state.dice) {
        if (die.locked && !die.temp && faceMaterial(die) === 'steel') {
          die.steelGrowth = Math.round((die.steelGrowth + STEEL_PRESS_GROWTH) * 100) / 100;
        }
      }
    }
    clearHandEffects(state);
    const payout = computePayout(state, {
      sweep,
      overkill,
      blazing: tierAtKeep === 'blazing',
    });
    events.push(...withRng(state, 'boss', (rng) => endRoundHeat(state, relicPool(state), rng)));

    if (state.round === TOTAL_ROUNDS && !state.won) {
      state.won = true;
      state.stash = null;
      state.payout = payout;
      state.phase = 'victory';
      events.push({ type: 'victory' });
    } else {
      state.payout = payout;
      state.phase = 'round_clear';
      events.push({ type: 'round_cleared', payout });
    }
    return events;
  }

  if (state.handsLeft <= 0) {
    const heart = state.relics.findIndex((r) => r.id === 'loaded_heart' && !r.confiscated);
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

export function computePayout(
  state: RunState,
  bonuses: { sweep?: boolean; overkill?: boolean; blazing?: boolean } = {},
): Payout {
  const cap = hasRelic(state.relics, 'tax_haven') ? TAX_HAVEN_INTEREST_CAP : INTEREST_CAP;
  const interest = Math.min(cap, Math.floor(state.gold / INTEREST_STEP));
  const hands = state.handsLeft;
  const sweep = bonuses.sweep ? SWEEP_BONUS : 0;
  const overkill = bonuses.overkill ? OVERKILL_BONUS : 0;
  const blazing = bonuses.blazing ? BLAZING_BONUS : 0;
  return {
    base: PAYOUT_BASE,
    hands,
    interest,
    sweep,
    overkill,
    blazing,
    total: PAYOUT_BASE + hands + interest + sweep + overkill + blazing,
  };
}

function enterShop(state: RunState, gold: number): GameEvent[] {
  state.gold += gold;
  state.stats.goldEarned += gold;
  state.phase = 'shop';
  state.payout = null;
  const freeForges = DECKS[state.deck].freeForges;
  state.forge = freeForges > 0 ? { free: freeForges } : null;
  state.shop = withRng(state, 'shop', (rng) => openShop(state, rng));
  return [{ type: 'collected', gold }];
}

function collect(state: RunState): GameEvent[] {
  if (state.phase !== 'round_clear' || !state.payout) return denied('Not now');
  if (state.stash) return denied('Claim the stash first');
  return enterShop(state, state.payout.total);
}

function enterEndless(state: RunState): GameEvent[] {
  if (state.phase !== 'victory') return denied('Not now');
  return enterShop(state, (state.payout ?? computePayout(state)).total);
}

function moveRelic(state: RunState, slot: number, to: number): GameEvent[] {
  const { relics } = state;
  if (relics[slot] === undefined || relics[to] === undefined || slot === to) {
    return denied('No room to move');
  }
  relics.splice(to, 0, ...relics.splice(slot, 1));
  return [{ type: 'relic_moved' }];
}

function moveDie(state: RunState, dieId: number, to: number): GameEvent[] {
  const { dice } = state;
  const slot = dice.findIndex((d) => d.id === dieId);
  if (slot < 0 || dice[to] === undefined || slot === to) {
    return denied('No room to move');
  }
  dice.splice(to, 0, ...dice.splice(slot, 1));
  return [{ type: 'die_moved' }];
}

function reduce(state: RunState, action: RunAction): GameEvent[] {
  switch (action.type) {
    case 'PLAY_ROUND':
      return playRound(state);
    case 'SKIP_ROUND':
      return skipRound(state);
    case 'ROLL':
      return roll(state);
    case 'TOGGLE_LOCK':
      return toggleLock(state, action.dieId);
    case 'KEEP':
      return keep(state);
    case 'COLLECT':
      return collect(state);
    case 'ENTER_ENDLESS':
      return enterEndless(state);
    case 'BRIBE':
      return bribe(state);
    case 'CLAIM_STASH':
      return claimStash(state, action.choice);
    case 'FORGE':
      return forge(state, action.op);
    case 'FORGE_DONE':
      if (!state.forge || state.phase === 'shop') return denied('Not now');
      state.forge = null;
      return [];
    case 'USE_CHEAT': {
      const die =
        action.dieId === undefined ? undefined : state.dice.find((d) => d.id === action.dieId);
      const events = withRng(state, 'roll', (rng) =>
        resolveCheat(state, action.slot, die, action.delta, rng),
      );
      if (events[0]?.type === 'denied') return events;
      events.push(...growIfActive(state, 'loaded_sleeve'));
      events.push(...withRng(state, 'boss', (rng) => heatFromCheat(state, rng)));
      return events;
    }
    case 'MOVE_RELIC':
      if (state.phase !== 'playing' && state.phase !== 'shop') return denied('Not now');
      return moveRelic(state, action.slot, action.to);
    case 'MOVE_DIE':
      if (state.phase !== 'playing' && state.phase !== 'shop') return denied('Not now');
      return moveDie(state, action.dieId, action.to);
    case 'BUY_RELIC':
    case 'BUY_CHEAT':
    case 'BUY_DIE':
    case 'BUY_PLAYBOOK':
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
      | 'BUY_PLAYBOOK'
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
    case 'BUY_PLAYBOOK':
      return buyPlaybook(state, shop, action.index);
    case 'SELL_RELIC':
      return sellRelic(state, action.slot);
    case 'TOGGLE_COUPON':
      if (!state.cheats.includes('rigged_coupon')) return denied('No coupon');
      shop.couponArmed = !shop.couponArmed;
      return [{ type: 'coupon', armed: shop.couponArmed }];
    case 'REROLL_SHOP':
      return withRng(state, 'shop', (rng) => rerollShop(state, shop, rng));
    case 'NEXT_ROUND':
      state.tags = state.tags.filter((t) => t !== 'tag_clearance');
      state.forge = null;
      return openStage(state, state.round + 1);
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
  level: number;
  pips: number;
  mult: number;
  repeat: boolean;
}

export function previewHand(state: RunState): HandPreview | null {
  if (state.phase !== 'playing' || !state.rolled) return null;
  const hand = evaluateHand(state.dice);
  if (!hand) return null;
  const def = HANDS[hand.rank];
  const level = state.handLevels[hand.rank];
  const repeat =
    bossFor(state) === 'boss_no_repeats' && state.ranksThisRound.includes(hand.rank);
  return { ...hand, name: def.name, level, ...handBase(hand.rank, level), repeat };
}

// --- Serialisation -------------------------------------------------------------------------------

export function serializeRun(state: RunState): string {
  return JSON.stringify(state);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isKeyOf = <T extends object>(table: T, key: unknown): key is keyof T =>
  typeof key === 'string' && Object.hasOwn(table, key);
/** A finished run is never saved, so these are the phases a save can be in. */
const RESUMABLE: readonly RunPhase[] = ['stage', 'playing', 'round_clear', 'shop'];

function isDie(value: unknown): value is Die {
  if (!isRecord(value)) return false;
  const face = (f: unknown): boolean =>
    f === 'special' || (typeof f === 'number' && Number.isInteger(f) && f >= 1 && f <= 6);
  const slot = (n: unknown): boolean => isCount(n) && Number.isInteger(n) && n <= 5;
  const side = (f: unknown): boolean =>
    isRecord(f) &&
    face(f.value) &&
    (f.weight === 1 || f.weight === 2) &&
    (f.materialOverride === undefined || isKeyOf(MATERIALS, f.materialOverride));
  return (
    isCount(value.id) &&
    isKeyOf(MATERIALS, value.material) &&
    face(value.face) &&
    slot(value.slot) &&
    slot(value.next) &&
    Array.isArray(value.faces) &&
    value.faces.length === 6 &&
    value.faces.every(side)
  );
}

/** Whether `value` has every field `like` has, of the same kind. A null in `like` allows anything. */
function hasShape(value: unknown, like: unknown): boolean {
  if (value === undefined) return false;
  if (like === null) return true;
  if (Array.isArray(like)) return Array.isArray(value);
  if (isRecord(like)) {
    return isRecord(value) && Object.entries(like).every(([key, part]) => hasShape(value[key], part));
  }
  return typeof like === 'number' ? isCount(value) : typeof value === typeof like;
}

/** Boss of a round in version 2, where rounds 4, 8, 11, 14 and so on had fixed ones. */
function bossInV2(round: number): BossRuleId | null {
  if (round === 4) return 'boss_loaded_house';
  if (round === 8) return 'boss_croupier_curse';
  if (round < 11 || (round - 11) % 3 !== 0) return null;
  return (['boss_loaded_house', 'boss_tax_collector', 'boss_croupier_curse'] as const)[((round - 11) / 3) % 3]!;
}

/** Fills in what version 3 added. A round that has begun keeps its boss. */
function upgradeFromV2(raw: Record<string, unknown>): void {
  const order = drawBossOrder(typeof raw.seed === 'string' ? raw.seed : '');
  const round = isCount(raw.round) && Number.isInteger(raw.round) && raw.round >= 1 ? raw.round : 1;
  const boss = bossInV2(round);
  if (boss) {
    const at = bossIndex(round) % order.length;
    order[order.indexOf(boss)] = order[at]!;
    order[at] = boss;
  } else if (round === 6 && raw.phase === 'playing') {
    // No boss was at this table. The one who comes in late must not take a later hand for the first.
    const at = bossIndex(round);
    if (order[at] === 'boss_cold_start') order.splice(at, 2, order[at + 1]!, order[at]!);
  }
  raw.schemaVersion = SCHEMA_VERSION;
  raw.daily = null;
  raw.bossOrder = order;
  raw.ranksThisRound = [];
  if (isRecord(raw.stats)) raw.stats.forges = 0;
  // Round 6 has a boss now, and bosses cannot be skipped.
  if (isRecord(raw.stage) && roundDef(round).boss) raw.stage.tag = null;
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
  if (!isRecord(raw)) return null;
  if (raw.schemaVersion === 2) upgradeFromV2(raw);
  if (raw.schemaVersion !== SCHEMA_VERSION) return null;
  if (!isKeyOf(DECKS, raw.deck) || !isKeyOf(STAKES, raw.stake)) return null;
  const fresh = createRun({ seed: '', deck: raw.deck, stake: raw.stake });
  const open = { stage: null, forge: null, stash: null, shop: null, payout: null };
  const valid =
    hasShape(raw, { ...fresh, ...open }) &&
    RESUMABLE.some((phase) => phase === raw.phase) &&
    Number.isInteger(raw.round) &&
    Number(raw.round) >= 1 &&
    Array.isArray(raw.dice) &&
    raw.dice.length > 0 &&
    raw.dice.every(isDie) &&
    Array.isArray(raw.relics) &&
    raw.relics.every((r) => isRecord(r) && isKeyOf(RELICS, r.id)) &&
    Array.isArray(raw.cheats) &&
    raw.cheats.every((c) => isKeyOf(CHEATS, c)) &&
    (raw.daily === null || typeof raw.daily === 'string') &&
    Array.isArray(raw.bossOrder) &&
    BOSS_ORDER.every((rule) => (raw.bossOrder as unknown[]).includes(rule)) &&
    raw.bossOrder.length === BOSS_ORDER.length &&
    (raw.ranksThisRound as unknown[]).every((rank) => isKeyOf(HANDS, rank)) &&
    (raw.phase !== 'stage' || isRecord(raw.stage)) &&
    (raw.phase !== 'shop' || isRecord(raw.shop)) &&
    (raw.phase !== 'round_clear' || isRecord(raw.payout));
  return valid ? (raw as unknown as RunState) : null;
}

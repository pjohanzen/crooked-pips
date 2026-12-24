import type {
  AuditKind,
  Edition,
  GameEvent,
  HeatReason,
  HeatState,
  HeatTier,
  RelicId,
  RunState,
} from '../types';
import { AUDIT_ORDER, STAKES } from './catalog';
import { createRelic, hasRelic, hasRoomFor } from './relics';
import type { Rng } from './rng';

export const HEAT_HOT = 50;
export const HEAT_BLAZING = 80;
export const HEAT_AUDIT = 100;
export const HEAT_CLEAR_CAP = 99;

export const HEAT_MULT_COOL = 1;
export const HEAT_MULT_HOT = 1.5;
export const HEAT_MULT_BLAZING = 2.5;

export const HEAT_CHEAT_GAIN = 18;
export const HEAT_MODIFIED_FACE_GAIN = 6;
export const HEAT_BIG_HAND_TRIGGERS = 5;
export const HEAT_BIG_HAND_GAIN = 10;
export const HEAT_HONEST_VENT = 15;

export const HEAT_SINK_VENT = 60;
export const HEAT_AUDIT_RESET = 25;
export const AUDIT_GOAL_MULT = 1.25;

export const BRIBE_COST = 3;
export const BRIBE_POUCH_COST = 1;
export const BRIBE_VENT = 35;

export const STASH_GOLD = 12;
const STASH_EDITIONS: readonly Edition[] = ['paradox', 'gilded'];

export const createHeat = (): HeatState => ({
  value: 0,
  audit: null,
  bribed: false,
  sinkUsed: false,
  cheatsThisHand: 0,
});

const roundHeat = (value: number): number => Math.round(value * 10) / 10;

export function heatTier(value: number): HeatTier {
  if (value >= HEAT_BLAZING) return 'blazing';
  if (value >= HEAT_HOT) return 'hot';
  return 'cool';
}

/** What the final score is multiplied by at this Heat. */
export function heatMult(value: number): number {
  switch (heatTier(value)) {
    case 'cool':
      return HEAT_MULT_COOL;
    case 'hot':
      return HEAT_MULT_HOT;
    case 'blazing':
      return HEAT_MULT_BLAZING;
  }
}

function startAudit(state: RunState, rng: Rng): GameEvent {
  const kinds: readonly AuditKind[] =
    state.relics.length > 0
      ? AUDIT_ORDER
      : AUDIT_ORDER.filter((k) => k !== 'confiscated_relic');
  const kind = rng.pick(kinds);
  let relicUid: number | null = null;

  if (kind === 'audited_goal') {
    state.goal = Math.round(state.goal * AUDIT_GOAL_MULT);
  } else if (kind === 'confiscated_relic') {
    const relic = rng.pick(state.relics);
    relic.confiscated = true;
    relicUid = relic.uid;
  }

  state.heat.audit = kind;
  return { type: 'audit', kind, relicUid };
}

function raiseHeat(
  state: RunState,
  amount: number,
  reason: HeatReason,
  rng: Rng,
  cap = HEAT_AUDIT,
): GameEvent[] {
  const gain = roundHeat(amount * STAKES[state.stake].heatGain);
  if (gain <= 0) return [];

  const from = state.heat.value;
  // Never drop Heat when a clearing hand caps at 99 while an audit already holds Heat at 100.
  const limit = Math.max(from, cap);
  const to = Math.min(limit, roundHeat(from + gain));
  const events: GameEvent[] = [];

  if (to !== from) {
    state.heat.value = to;
    events.push({ type: 'heat', from, to, reason });
  }

  if (cap >= HEAT_AUDIT && state.heat.value >= HEAT_AUDIT && state.heat.audit === null) {
    if (hasRelic(state.relics, 'heat_sink') && !state.heat.sinkUsed) {
      state.heat.sinkUsed = true;
      const beforeSink = state.heat.value;
      state.heat.value = HEAT_SINK_VENT;
      events.push({ type: 'audit_absorbed' });
      events.push({ type: 'heat', from: beforeSink, to: HEAT_SINK_VENT, reason: 'absorbed' });
    } else {
      events.push(startAudit(state, rng));
    }
  }

  return events;
}

function lowerHeat(state: RunState, amount: number, reason: HeatReason): GameEvent[] {
  const from = state.heat.value;
  const to = Math.max(0, roundHeat(from - amount));
  if (to === from) return [];
  state.heat.value = to;
  return [{ type: 'heat', from, to, reason }];
}

/** Call after a cheat has been played. Raises Heat and may start an audit. */
export function heatFromCheat(state: RunState, rng: Rng): GameEvent[] {
  state.heat.cheatsThisHand += 1;
  return raiseHeat(state, HEAT_CHEAT_GAIN, 'cheat', rng);
}

/** Call when a boss rule raises Heat (e.g. Hot Table reroll). Keeps the hand honest. */
export function heatFromBoss(state: RunState, amount: number, rng: Rng): GameEvent[] {
  return raiseHeat(state, amount, 'boss', rng);
}

export interface HandHeat {
  modifiedFaces: number;
  triggers: number;
  /** The hand alone scored at least twice the goal. */
  overkill: boolean;
  /** The hand cleared the round. */
  cleared: boolean;
}

/** Call after a hand has scored. Raises or vents Heat and may start an audit. */
export function heatFromHand(state: RunState, hand: HandHeat, rng: Rng): GameEvent[] {
  const honest = state.heat.cheatsThisHand === 0 && hand.modifiedFaces === 0;
  state.heat.cheatsThisHand = 0;
  const bigHand = hand.triggers >= HEAT_BIG_HAND_TRIGGERS || hand.overkill ? HEAT_BIG_HAND_GAIN : 0;

  if (honest) {
    // A big honest hand still vents, only less, so honest play never starts an audit.
    const kept = roundHeat(bigHand * STAKES[state.stake].heatGain);
    return lowerHeat(state, HEAT_HONEST_VENT - kept, 'honest');
  }
  const gain = hand.modifiedFaces * HEAT_MODIFIED_FACE_GAIN + bigHand;
  return raiseHeat(state, gain, 'score', rng, hand.cleared ? HEAT_CLEAR_CAP : HEAT_AUDIT);
}

export function bribeCost(state: RunState): number {
  return hasRelic(state.relics, 'bribe_pouch') ? BRIBE_POUCH_COST : BRIBE_COST;
}

export function bribeBlocker(state: RunState): string | null {
  if (state.phase !== 'playing') return 'Not now';
  if (state.heat.bribed) return 'Already bribed';
  if (state.gold < bribeCost(state)) return 'Not enough gold';
  if (state.heat.value <= 0) return 'No Heat to vent';
  return null;
}

export function bribe(state: RunState): GameEvent[] {
  const reason = bribeBlocker(state);
  if (reason) return [{ type: 'denied', reason }];

  const cost = bribeCost(state);
  state.gold -= cost;
  state.heat.bribed = true;
  return [{ type: 'bribed', cost }, ...lowerHeat(state, BRIBE_VENT, 'bribe')];
}

/** Clears everything that lasts one round. Heat itself carries over. */
export function startRoundHeat(state: RunState): void {
  state.heat.audit = null;
  state.heat.bribed = false;
  state.heat.sinkUsed = false;
  state.heat.cheatsThisHand = 0;
  for (const relic of state.relics) relic.confiscated = false;
  state.stash = null;
}

/** Lifts an audit at the end of a cleared round and opens the stash for surviving it. */
export function endRoundHeat(state: RunState, pool: readonly RelicId[], rng: Rng): GameEvent[] {
  for (const relic of state.relics) relic.confiscated = false;
  if (!state.heat.audit) return [];

  state.heat.audit = null;
  const events: GameEvent[] = [];
  const from = state.heat.value;
  if (from !== HEAT_AUDIT_RESET) {
    state.heat.value = HEAT_AUDIT_RESET;
    events.push({ type: 'heat', from, to: HEAT_AUDIT_RESET, reason: 'reset' });
  }

  state.stats.auditsSurvived += 1;
  state.stash = {
    relic:
      pool.length > 0
        ? { id: rng.pick(pool), edition: rng.pick(STASH_EDITIONS) }
        : null,
  };
  events.push({ type: 'stash_opened' });
  return events;
}

export function claimStash(state: RunState, choice: 'gold' | 'relic'): GameEvent[] {
  if (!state.stash) return [{ type: 'denied', reason: 'No stash' }];

  if (choice === 'gold') {
    state.gold += STASH_GOLD;
    state.stats.goldEarned += STASH_GOLD;
  } else {
    const offer = state.stash.relic;
    if (!offer) return [{ type: 'denied', reason: 'No relic here' }];
    if (!hasRoomFor(state.relics, offer.edition)) {
      return [{ type: 'denied', reason: 'Relic slots full' }];
    }
    state.relics.push(createRelic(state.nextRelicUid++, offer.id, offer.edition));
  }

  state.stash = null;
  return [{ type: 'stash_claimed', choice }];
}

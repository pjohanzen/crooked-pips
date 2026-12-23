import type { CheatId, Die, GameEvent, RunState } from '../types';
import { CHEATS, COUPON_GOLD, MAX_DICE } from './catalog';
import { flipParity, liftHex, rollSlot, shiftFace } from './dice';
import { hasRelic } from './relics';
import type { Rng } from './rng';

/** Why a cheat cannot be used right now, or null when it can. */
export function cheatBlocker(state: RunState, cheat: CheatId, die?: Die): string | null {
  if (state.phase !== 'playing') return 'Not now';
  if (state.heat.audit === 'watched_hands') return 'The House is watching';
  if (CHEATS[cheat].needsRoll && !state.rolled) return 'Roll first';
  if (cheat === 'the_splitter' && state.dice.length >= MAX_DICE) return 'Tray is full';
  if (!die) return null;
  if (cheat === 'wax_seal' && die.sealed) return 'Already sealed';
  if (cheat === 'wax_seal' && die.temp) return 'Clones do not last';
  if (cheat === 'fixer_clamp' && die.clamped) return 'Already clamped';
  return null;
}

/**
 * Locks a die the way a player would, letting the Magnet pull the first one.
 * Returns true when the Magnet changed the face.
 */
export function lockDie(state: RunState, die: Die): boolean {
  die.locked = true;
  if (state.magnetUsed || !hasRelic(state.relics, 'magnet')) return false;
  state.magnetUsed = true;
  if (die.face === 'special' || die.face === 6) return false;
  die.face = shiftFace(die.face, 1);
  return true;
}

/** Applies a cheat to a draft state. The caller has already validated the slot. */
export function resolveCheat(
  state: RunState,
  slot: number,
  die: Die | undefined,
  delta: 1 | -1 | undefined,
  rng: Rng,
): GameEvent[] {
  const cheat = state.cheats[slot];
  if (!cheat) return [{ type: 'denied', reason: 'Empty slot' }];
  if (CHEATS[cheat].target === 'die' && !die) return [{ type: 'denied', reason: 'Pick a die' }];
  const blocked = cheatBlocker(state, cheat, die);
  if (blocked) return [{ type: 'denied', reason: blocked }];

  const used: GameEvent = {
    type: 'cheat_used',
    cheat,
    dieIds: die ? [die.id] : [],
    cloneId: null,
    gold: 0,
  };
  const events: GameEvent[] = [used];

  switch (cheat) {
    case 'mercury_vial':
      if (!delta) return [{ type: 'denied', reason: 'Pick +1 or -1' }];
      die!.face = shiftFace(die!.face, delta);
      break;
    case 'the_splitter': {
      const clone: Die = {
        ...die!,
        id: state.nextDieId++,
        next: rollSlot(rng, die!, state.relics),
        jammed: false,
        temp: true,
      };
      state.dice.splice(state.dice.indexOf(die!) + 1, 0, clone);
      used.cloneId = clone.id;
      break;
    }
    case 'paradox_chip':
      for (const d of state.dice) {
        const flipped = flipParity(d.face);
        if (flipped !== d.face) used.dieIds.push(d.id);
        d.face = flipped;
      }
      state.paradoxMult += 1;
      break;
    case 'fixer_clamp':
      die!.clamped = true;
      if (!die!.locked) {
        const magnet = lockDie(state, die!);
        events.push({ type: 'locked', dieId: die!.id, magnet });
      }
      break;
    case 'wax_seal':
      die!.sealed = true;
      // Sealing a hexed die breaks the curse on the spot.
      liftHex(die!);
      break;
    case 'rigged_coupon':
      state.gold += COUPON_GOLD;
      state.stats.goldEarned += COUPON_GOLD;
      used.gold = COUPON_GOLD;
      break;
  }

  state.cheats.splice(slot, 1);
  state.stats.cheatsUsed++;
  return events;
}

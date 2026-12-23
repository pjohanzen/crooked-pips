import type { Die, HandRank, HandResult, Material } from '../types';
import { pipValue } from './catalog';
import { faceMaterial } from './dice';

export function isWild(die: Die): boolean {
  return faceMaterial(die) === 'ivory' && die.face === 'special';
}

/** The Skull of a curse the House laid is dead weight: it joins no hand. Reroll it, or live with it. */
export function isDeadSkull(die: Die): boolean {
  return die.hexedFrom !== null && die.face === 'special';
}

/** When two dice could fill the same straight slot, score the one with the better payoff. */
const PAYOFF: Record<Material, number> = {
  glass: 5,
  cursed: 4,
  mint: 3,
  gold: 2,
  steel: 1,
  ivory: 0,
};

function better(a: Die, b: Die): Die {
  const score = (d: Die): number =>
    PAYOFF[faceMaterial(d)] * 10 + (d.clamped ? 5 : 0) + (d.sealed ? 3 : 0) + (d.locked ? 1 : 0);
  return score(b) > score(a) ? b : a;
}

/** Finds the highest-ranked hand in the tray. Returns null only for an empty tray. */
export function evaluateHand(dice: readonly Die[]): HandResult | null {
  if (dice.length === 0) return null;

  const live = dice.filter((d) => !isDeadSkull(d));
  // Nothing but dead weight still has to score as something.
  if (live.length === 0) return { rank: 'high_die', scoringIds: [dice[0]!.id] };

  const wilds = live.filter(isWild);
  const byValue: Die[][] = [[], [], [], [], [], [], []];
  for (const die of live) {
    if (!isWild(die)) byValue[pipValue(die.face)]!.push(die);
  }

  const make = (rank: HandRank, members: readonly Die[]): HandResult => {
    const ids = new Set(members.map((d) => d.id));
    return { rank, scoringIds: dice.filter((d) => ids.has(d.id)).map((d) => d.id) };
  };

  /** Members of the best n-of-a-kind, or null. Larger groups first, then higher faces. */
  const ofKind = (n: number): Die[] | null => {
    let best: Die[] | null = null;
    for (let v = 6; v >= 1; v--) {
      const group = byValue[v]!;
      if (group.length + wilds.length >= n && (!best || group.length > best.length)) best = group;
    }
    return best ? [...best, ...wilds] : null;
  };

  const straight = (length: number): Die[] | null => {
    for (let low = 7 - length; low >= 1; low--) {
      const members: Die[] = [];
      let missing = 0;
      for (let v = low; v < low + length; v++) {
        const group = byValue[v]!;
        if (group.length > 0) members.push(group.reduce(better));
        else missing++;
      }
      if (missing <= wilds.length) return [...members, ...wilds.slice(0, missing)];
    }
    return null;
  };

  const fullHouse = (): Die[] | null => {
    let best: Die[] | null = null;
    let bestValue = 0;
    for (let a = 6; a >= 1; a--) {
      for (let b = 6; b >= 1; b--) {
        if (a === b) continue;
        const trio = byValue[a]!;
        const duo = byValue[b]!;
        const need = Math.max(0, 3 - trio.length) + Math.max(0, 2 - duo.length);
        const value = a * 3 + b * 2;
        if (trio.length > 0 && duo.length > 0 && need <= wilds.length && value > bestValue) {
          best = [...trio, ...duo, ...wilds];
          bestValue = value;
        }
      }
    }
    return best;
  };

  const specials = live.filter((d) => d.face === 'special').length;
  if (specials >= 3 || ofKind(6)) return make('house_break', live);

  const five = ofKind(5);
  if (five) return make('five_kind', five);
  const four = ofKind(4);
  if (four) return make('four_kind', four);
  const large = straight(5);
  if (large) return make('large_straight', large);
  const full = fullHouse();
  if (full) return make('full_house', full);
  const small = straight(4);
  if (small) return make('small_straight', small);
  const three = ofKind(3);
  if (three) return make('three_kind', three);

  const pairs = [6, 5, 4, 3, 2, 1].map((v) => byValue[v]!).filter((g) => g.length >= 2);
  if (pairs.length >= 2) return make('two_pair', [...pairs[0]!, ...pairs[1]!]);
  const pair = ofKind(2);
  if (pair) return make('pair', pair);

  const high = live.reduce((a, b) => {
    const diff = pipValue(b.face) - pipValue(a.face);
    return diff > 0 ? b : diff < 0 ? a : better(a, b);
  });
  return make('high_die', [high]);
}

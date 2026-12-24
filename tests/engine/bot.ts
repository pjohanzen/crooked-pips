import { bossFor } from '../../src/engine/bosses';
import { bagSize, pipValue } from '../../src/engine/catalog';
import { FACE_SLOTS, rollSlot, showSlot } from '../../src/engine/dice';
import { forgeBlocker } from '../../src/engine/diceForge';
import { evaluateHand } from '../../src/engine/hands';
import { Rng, hashSeed } from '../../src/engine/rng';
import { applyAction, createRun, rollBlocker } from '../../src/engine/runMachine';
import { scoreHand } from '../../src/engine/scoring';
import type {
  DeckId,
  Die,
  FaceSlot,
  ForgeOp,
  PipFace,
  RelicId,
  RunAction,
  RunState,
  StakeId,
} from '../../src/types';

const SAMPLES = 6;

/** Simple preference order across all 30 relics. */
const TASTE: readonly RelicId[] = [
  'echo_chamber',
  'crown',
  'croupiers_cut',
  'pair_engine',
  'boxcars_bell',
  'snake_eyes_charm',
  'straight_shooter',
  'blood_ledger',
  'double_down_coin',
  'loaded_sleeve',
  'compound_interest',
  'hourglass',
  'padlock',
  'horseshoe',
  'scales',
  'steel_press',
  'glass_foundry',
  'lucky_penny',
  'loaded_heart',
  'magnet',
  'lightning_charm',
  'heat_sink',
  'rigged_magnet',
  'bribe_pouch',
  'gold_coin',
  'tax_haven',
  'chaos_die_charm',
  'clover',
  'skull_token',
  'eye_amulet',
];

const rankOf = (id: RelicId): number => {
  const idx = TASTE.indexOf(id);
  return idx < 0 ? TASTE.length : idx;
};

const value = (s: RunState, dice: Die[]): number => {
  const bossRule = bossFor(s);
  return scoreHand({
    dice,
    relics: s.relics,
    handLevels: s.handLevels,
    rerollsLeft: 0,
    paradoxMult: s.paradoxMult,
    gold: s.gold,
    heat: s.heat.value,
    boss: bossRule !== null,
    bossRule,
    firstHand: s.ranksThisRound.length === 0,
    // Only this rule asks, and this runs hundreds of times per roll.
    repeat: bossRule === 'boss_no_repeats' && s.ranksThisRound.includes(evaluateHand(dice)!.rank),
    bribed: s.heat.bribed,
    random: () => 1,
  }).total;
};

/** Carves the lowest side of the die with the most equal numbered sides into that value. */
function pickFreeForge(dice: readonly Die[]): ForgeOp | null {
  let best: { die: Die; target: PipFace; count: number; slot: FaceSlot } | null = null;
  for (const die of dice) {
    if (die.temp || die.hexedFrom) continue;
    const counts = new Map<PipFace, number>();
    for (const f of die.faces) {
      if (f.value !== 'special') counts.set(f.value, (counts.get(f.value) ?? 0) + 1);
    }
    let target: PipFace = 6;
    let count = 0;
    for (const [face, n] of counts) {
      if (n > count || (n === count && face > target)) {
        target = face;
        count = n;
      }
    }
    let lowestSlot: FaceSlot | null = null;
    let lowestVal = Infinity;
    for (const slot of FACE_SLOTS) {
      const f = die.faces[slot];
      if (f.value === 'special' || f.value === target) continue;
      if (f.value < lowestVal) {
        const op: ForgeOp = { kind: 'carve', dieId: die.id, slot, value: target };
        if (forgeBlocker(die, op) === null) {
          lowestVal = f.value;
          lowestSlot = slot;
        }
      }
    }
    if (lowestSlot === null) continue;
    if (!best || count > best.count || (count === best.count && target > best.target)) {
      best = { die, target, count, slot: lowestSlot };
    }
  }
  return best ? { kind: 'carve', dieId: best.die.id, slot: best.slot, value: best.target } : null;
}

/**
 * Picks the lock set with the best sampled score one reroll ahead. Every lock set is judged on the
 * same sampled rolls, which is faster than rolling afresh for each and compares them more fairly.
 */
function bestLocks(s: RunState, rng: Rng): Set<number> | null {
  const now = value(s, s.dice);
  const n = s.dice.length;
  const held = s.dice.map((d) => ({ ...d, locked: true }));
  const rolls = Array.from({ length: SAMPLES }, () =>
    s.dice.map((d) => {
      const die = { ...d, locked: false };
      showSlot(die, rollSlot(rng, die, s.relics));
      return die;
    }),
  );
  let best = { ev: -1, mask: 0 };
  for (let mask = 0; mask < (1 << n) - 1; mask++) {
    if (s.dice.some((d, i) => d.jammed && !(mask & (1 << i)))) continue;
    let sum = 0;
    for (const roll of rolls) {
      sum += Math.max(0, value(s, roll.map((die, i) => (mask & (1 << i) ? held[i]! : die))));
    }
    const ev = sum / SAMPLES;
    if (ev > best.ev) best = { ev, mask };
  }
  if (best.ev <= now * 1.05) return null;
  return new Set(s.dice.filter((_, i) => best.mask & (1 << i)).map((d) => d.id));
}

export interface PlayResult {
  round: number;
  won: boolean;
  best: number;
}

export function play(deck: DeckId, stake: StakeId, seed: string): PlayResult {
  const rng = new Rng(hashSeed(`${seed}:bot`));
  let s = createRun({ seed, deck, stake });
  const act = (a: RunAction): boolean => {
    const r = applyAction(s, a);
    s = r.state;
    return r.events[0]?.type !== 'denied';
  };

  while (s.phase !== 'bust' && s.phase !== 'victory') {
    if (s.phase === 'stage') {
      act({ type: 'PLAY_ROUND' });
    } else if (s.phase === 'round_clear') {
      if (s.stash) act({ type: 'CLAIM_STASH', choice: 'gold' });
      act({ type: 'COLLECT' });
    } else if (s.phase === 'shop') {
      const shop = s.shop!;
      const order = shop.relics
        .map((_, i) => i)
        .sort((a, b) => rankOf(shop.relics[a]!.id) - rankOf(shop.relics[b]!.id));
      for (const i of order) act({ type: 'BUY_RELIC', index: i });
      if (shop.playbooks.length > 0 && s.gold >= shop.playbooks[0]!.price) {
        act({ type: 'BUY_PLAYBOOK', index: 0 });
      }
      while (s.forge && s.forge.free > 0) {
        const op = pickFreeForge(s.dice);
        if (!op || !act({ type: 'FORGE', op })) break;
      }
      if (s.dice.length < bagSize(s.deck)) {
        act({ type: 'BUY_DIE', dieId: null });
      } else {
        const plain = s.dice.find((d) => d.material === 'ivory');
        if (plain && s.gold >= 6) act({ type: 'BUY_DIE', dieId: plain.id });
      }
      if (s.gold >= 8) act({ type: 'BUY_CHEAT', index: 0 });
      act({ type: 'NEXT_ROUND' });
    } else {
      act({ type: 'ROLL' });
      while (!rollBlocker(s)) {
        const keep = bestLocks(s, rng);
        if (!keep) break;
        for (const d of [...s.dice]) {
          if (d.jammed || d.clamped) continue;
          if (d.locked !== keep.has(d.id)) act({ type: 'TOGGLE_LOCK', dieId: d.id });
        }
        if (!act({ type: 'ROLL' })) break;
      }
      // Lock everything that scores: free value for steel and padlock.
      for (const d of [...s.dice]) if (!d.locked) act({ type: 'TOGGLE_LOCK', dieId: d.id });
      for (let slot = s.cheats.length - 1; slot >= 0; slot--) {
        const top = [...s.dice].sort((a, b) => pipValue(b.face) - pipValue(a.face))[0]!;
        const cheat = s.cheats[slot]!;
        if (cheat === 'mercury_vial' || cheat === 'paradox_chip') {
          const now = value(s, s.dice);
          const tries: RunAction[] =
            cheat === 'paradox_chip'
              ? [{ type: 'USE_CHEAT', slot }]
              : s.dice.flatMap((d) => [
                  { type: 'USE_CHEAT' as const, slot, dieId: d.id, delta: 1 as const },
                  { type: 'USE_CHEAT' as const, slot, dieId: d.id, delta: -1 as const },
                ]);
          const good = tries
            .map((a) => {
              const next = applyAction(s, a).state;
              return { a, v: value(next, next.dice) };
            })
            .sort((x, y) => y.v - x.v)[0]!;
          if (good.v > now * 1.4) act(good.a);
        } else {
          act({ type: 'USE_CHEAT', slot, dieId: top.id });
        }
      }
      act({ type: 'KEEP' });
    }
  }
  return { round: s.round, won: s.phase === 'victory', best: s.stats.bestScore };
}

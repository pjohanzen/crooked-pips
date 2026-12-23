import { pipValue } from '../../src/engine/catalog';
import { rollSlot, showSlot } from '../../src/engine/dice';
import { Rng } from '../../src/engine/rng';
import { applyAction, createRun, rollBlocker } from '../../src/engine/runMachine';
import { scoreHand } from '../../src/engine/scoring';
import type { DeckId, Die, RelicId, RunAction, RunState, StakeId } from '../../src/types';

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

const value = (s: RunState, dice: Die[]): number =>
  scoreHand({
    dice,
    relics: s.relics,
    handLevels: s.handLevels,
    rerollsLeft: 0,
    paradoxMult: s.paradoxMult,
    gold: s.gold,
    heat: s.heat.value,
    boss: false,
    bribed: s.heat.bribed,
    random: () => 1,
  }).total;

/** Picks the lock set with the best sampled score one reroll ahead. */
function bestLocks(s: RunState, rng: Rng): Set<number> | null {
  const now = value(s, s.dice);
  let best: { ev: number; keep: Set<number> } | null = null;
  const n = s.dice.length;
  for (let mask = 0; mask < (1 << n) - 1; mask++) {
    if (s.dice.some((d, i) => d.jammed && !(mask & (1 << i)))) continue;
    let sum = 0;
    for (let k = 0; k < SAMPLES; k++) {
      const next = s.dice.map((d, i) => {
        const held = (mask & (1 << i)) !== 0;
        const die = { ...d, locked: held };
        if (!held) showSlot(die, rollSlot(rng, die, s.relics));
        return die;
      });
      sum += Math.max(value(s, next), 0);
    }
    const ev = sum / SAMPLES;
    if (!best || ev > best.ev) {
      best = { ev, keep: new Set(s.dice.filter((_, i) => mask & (1 << i)).map((d) => d.id)) };
    }
  }
  return best && best.ev > now * 1.05 ? best.keep : null;
}

export interface PlayResult {
  round: number;
  won: boolean;
  best: number;
}

export function play(deck: DeckId, stake: StakeId, seed: string): PlayResult {
  const rng = new Rng(seed.length * 7919 + seed.charCodeAt(seed.length - 1));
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
      if (s.dice.length < 5) {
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

export interface WinRateResult {
  wins: number;
  runs: number;
  rate: number;
  reached: number[];
  best: number;
}

export function winRate(deck: DeckId, stake: StakeId, runs: number): WinRateResult {
  const reached = Array.from({ length: 9 }, () => 0);
  let wins = 0;
  let best = 0;
  for (let i = 0; i < runs; i++) {
    const r = play(deck, stake, `SIM${i}`);
    reached[Math.min(8, r.round)]!++;
    if (r.won) wins++;
    best = Math.max(best, r.best);
  }
  return { wins, runs, rate: wins / runs, reached, best };
}

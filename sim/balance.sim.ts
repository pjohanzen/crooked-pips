/**
 * Balance bot: plays full runs with a decent-but-not-perfect policy and prints how far it gets.
 * Run with `npm run sim`. It asserts only that the game is neither trivial nor hopeless.
 */
import { expect, it } from 'vitest';
import { DECK_ORDER, RELICS, STAKE_ORDER, pipValue } from '../src/engine/catalog';
import { rollSlot, showSlot } from '../src/engine/dice';
import { Rng } from '../src/engine/rng';
import { applyAction, createRun, rollBlocker } from '../src/engine/runMachine';
import { scoreHand } from '../src/engine/scoring';
import type { DeckId, Die, RelicId, RunAction, RunState, StakeId } from '../src/types';

const RUNS = Number(process.env.RUNS ?? 40);
const SAMPLES = 8;
/** Comma-separated subset, so stakes can be simulated in parallel processes. */
const STAKES_TO_PLAY = (process.env.STAKES?.split(',') ?? STAKE_ORDER) as StakeId[];

const TASTE: RelicId[] = [
  'crown', 'hourglass', 'padlock', 'horseshoe', 'loaded_heart', 'magnet',
  'lightning_charm', 'scales', 'gold_coin', 'clover', 'skull_token', 'eye_amulet',
];

const value = (s: RunState, dice: Die[]): number =>
  scoreHand({
    dice, relics: s.relics, handLevels: s.handLevels, rerollsLeft: 0, paradoxMult: s.paradoxMult,
    gold: s.gold, heat: s.heat.value, boss: false, bribed: s.heat.bribed, random: () => 1,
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

function play(deck: DeckId, stake: StakeId, seed: string): { round: number; won: boolean; best: number } {
  const rng = new Rng(seed.length * 7919 + seed.charCodeAt(seed.length - 1));
  let s = createRun({ seed, deck, stake });
  const act = (a: RunAction): boolean => {
    const r = applyAction(s, a);
    s = r.state;
    return r.events[0]?.type !== 'denied';
  };
  while (s.phase !== 'bust' && s.phase !== 'victory') {
    if (s.phase === 'round_clear') act({ type: 'COLLECT' });
    else if (s.phase === 'shop') {
      const shop = s.shop!;
      const order = [0, 1].sort(
        (a, b) => TASTE.indexOf(shop.relics[a]?.id ?? 'eye_amulet') - TASTE.indexOf(shop.relics[b]?.id ?? 'eye_amulet'),
      );
      for (const i of order) act({ type: 'BUY_RELIC', index: i });
      if (s.dice.length < 5) act({ type: 'BUY_DIE', dieId: null });
      else {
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
            .map((a) => ({ a, v: value(applyAction(s, a).state, applyAction(s, a).state.dice) }))
            .sort((x, y) => y.v - x.v)[0]!;
          if (good.v > now * 1.4) act(good.a);
        } else act({ type: 'USE_CHEAT', slot, dieId: top.id });
      }
      act({ type: 'KEEP' });
    }
  }
  return { round: s.round, won: s.phase === 'victory', best: s.stats.bestScore };
}

it('plays every deck and stake', () => {
  const rows: string[] = [];
  let ivoryWins = 0;
  for (const stake of STAKES_TO_PLAY) {
    for (const deck of DECK_ORDER) {
      const reached = Array.from({ length: 9 }, () => 0);
      let wins = 0;
      let best = 0;
      for (let i = 0; i < RUNS; i++) {
        const r = play(deck, stake, `SIM${i}`);
        reached[r.round]!++;
        if (r.won) wins++;
        best = Math.max(best, r.best);
      }
      if (stake === 'ivory') ivoryWins += wins;
      rows.push(
        `${stake.padEnd(7)} ${deck.padEnd(15)} win ${String(Math.round((wins / RUNS) * 100)).padStart(3)}%  ` +
          `ended in R1-8: ${reached.slice(1).map((n) => String(n).padStart(2)).join(' ')}  best hand ${best}`,
      );
    }
  }
  console.log(`\n${rows.join('\n')}\n(${RUNS} runs per row, ${Object.keys(RELICS).length} relics)`);
  if (!STAKES_TO_PLAY.includes('ivory')) return;
  const rate = ivoryWins / (RUNS * DECK_ORDER.length);
  expect(rate).toBeGreaterThan(0.05);
  expect(rate).toBeLessThan(0.75);
});

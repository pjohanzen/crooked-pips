import type { DeckId, FeatId, GameEvent, MetaProfile, RelicId, RunState } from '../types';
import { DECKS, DECK_ORDER, RELIC_ORDER, handsPerRound } from './catalog';
import { identicalFaces } from './diceForge';
import { maxRelics } from './relics';

export interface FeatDef {
  name: string;
  /** The requirement, as shown in the Collection. */
  text: string;
  relic: RelicId;
}

export const FEAT_ORDER: readonly FeatId[] = [
  'big_hand',
  'glass_breaker',
  'audit_survivor',
  'hand_master',
  'four_faces',
  'first_hand',
  'win_mint',
  'win_gold',
  'win_cursed',
  'endless_ten',
  'card_sharp',
  'full_house_relics',
  'straight_run',
  'high_roller',
];

export const FEATS: Record<FeatId, FeatDef> = {
  big_hand: { name: 'Big Hand', text: 'Score 10,000 with one hand.', relic: 'glass_foundry' },
  glass_breaker: { name: 'Glass Breaker', text: 'Shatter 3 Glass dice in one run.', relic: 'blood_ledger' },
  audit_survivor: { name: 'Clean Books', text: 'Clear a round during a House Audit.', relic: 'heat_sink' },
  hand_master: { name: 'By the Book', text: 'Take any hand to level 5.', relic: 'pair_engine' },
  four_faces: { name: 'Loaded Dice', text: 'Sculpt 4 identical faces on one die.', relic: 'boxcars_bell' },
  first_hand: { name: 'One and Done', text: 'Clear a round on the first hand.', relic: 'double_down_coin' },
  win_mint: { name: 'Fresh Money', text: 'Win a run on Mint Stake.', relic: 'bribe_pouch' },
  win_gold: { name: 'Gold Standard', text: 'Win a run on Gold Stake.', relic: 'steel_press' },
  win_cursed: { name: 'Curse Lifted', text: 'Win a run on Cursed Stake.', relic: 'croupiers_cut' },
  endless_ten: { name: 'Overtime', text: 'Reach round 10 in Endless.', relic: 'chaos_die_charm' },
  card_sharp: { name: 'Card Sharp', text: 'Use 8 Cheats in one run.', relic: 'loaded_sleeve' },
  full_house_relics: { name: 'Full Shelf', text: 'Fill every relic slot.', relic: 'echo_chamber' },
  straight_run: { name: 'Straight Run', text: 'Score 3 Straights in one run.', relic: 'straight_shooter' },
  high_roller: { name: 'High Roller', text: 'Hold $40 at once.', relic: 'tax_haven' },
};

const KNOWN_FEATS = new Set<FeatId>(FEAT_ORDER);
const FEAT_RELICS = new Set<RelicId>(FEAT_ORDER.map((id) => FEATS[id].relic));

export const defaultMeta = (): MetaProfile => ({ feats: [], unlockAll: false });

/** Reads a stored profile, dropping anything it does not recognise. */
export function parseMeta(raw: unknown): MetaProfile {
  if (typeof raw !== 'object' || raw === null) return defaultMeta();
  const data = raw as Record<string, unknown>;
  const feats: FeatId[] = [];
  const seen = new Set<FeatId>();

  if (Array.isArray(data.feats)) {
    for (const item of data.feats) {
      if (typeof item === 'string' && KNOWN_FEATS.has(item as FeatId)) {
        const id = item as FeatId;
        if (!seen.has(id)) {
          seen.add(id);
          feats.push(id);
        }
      }
    }
  }

  return { feats, unlockAll: data.unlockAll === true };
}

/** Relics that need no feat, in catalog order. There are 16. */
export function starterRelics(): RelicId[] {
  return RELIC_ORDER.filter((id) => !FEAT_RELICS.has(id));
}

/** Everything a new run may offer. */
export function unlockedRelics(meta: MetaProfile): RelicId[] {
  if (meta.unlockAll) return [...RELIC_ORDER];
  const unlocked = new Set<RelicId>(starterRelics());
  for (const feat of meta.feats) {
    if (KNOWN_FEATS.has(feat)) unlocked.add(FEATS[feat].relic);
  }
  return RELIC_ORDER.filter((id) => unlocked.has(id));
}

/** Decks open from the start, plus those whose feat is done. */
export function unlockedDecks(meta: MetaProfile): DeckId[] {
  return DECK_ORDER.filter((id) => {
    const { unlock } = DECKS[id];
    return meta.unlockAll || unlock === null || unlock.feats.some((feat) => meta.feats.includes(feat));
  });
}

function featMet(id: FeatId, run: RunState, events: readonly GameEvent[]): boolean {
  switch (id) {
    case 'big_hand':
      return events.some((e) => e.type === 'scored' && e.result.total >= 10_000);
    case 'glass_breaker':
      return run.stats.glassShattered >= 3;
    case 'audit_survivor':
      return run.stats.auditsSurvived >= 1;
    case 'hand_master':
      return Object.values(run.handLevels).some((level) => level >= 5);
    case 'four_faces':
      return run.dice.some((d) => !d.temp && d.hexedFrom === null && identicalFaces(d) >= 4);
    case 'first_hand':
      return events.some(
        (e) =>
          (e.type === 'round_cleared' && e.payout.sweep > 0) ||
          (e.type === 'victory' && run.handsLeft === handsPerRound(run.deck) - 1),
      );
    case 'win_mint':
      return run.won && run.stake === 'mint';
    case 'win_gold':
      return run.won && run.stake === 'gold';
    case 'win_cursed':
      return run.won && run.stake === 'cursed';
    case 'endless_ten':
      return run.round >= 10 && run.phase === 'playing';
    case 'card_sharp':
      return run.stats.cheatsUsed >= 8;
    case 'full_house_relics':
      return run.relics.length >= maxRelics(run.relics);
    case 'straight_run':
      return run.stats.straights >= 3;
    case 'high_roller':
      return run.gold >= 40;
  }
}

/** Feats this step achieved that the profile does not have yet. Pure. */
export function newFeats(
  meta: MetaProfile,
  run: RunState,
  events: readonly GameEvent[],
): FeatId[] {
  const earned = new Set<FeatId>(meta.feats);
  return FEAT_ORDER.filter((id) => !earned.has(id) && featMet(id, run, events));
}

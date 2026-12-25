import { applyAction, createRun } from '../../src/engine/runMachine';
import type {
  AuditKind,
  CheatId,
  DeckId,
  DieFaces,
  HeatState,
  Payout,
  RelicId,
  RunState,
  StakeId,
} from '../../src/types';
import { dice, relics, rolledRun } from '../helpers';

const heat = (value: number, patch: Partial<HeatState> = {}): HeatState => ({
  value,
  audit: null,
  bribed: false,
  sinkUsed: false,
  cheatsThisHand: 0,
  ...patch,
});

export function stageOf(
  round: number,
  patch: Partial<RunState> = {},
  deck: DeckId = 'street_hustler',
  stake: StakeId = 'ivory',
): RunState {
  const start = createRun({ seed: 'QATABLE01', deck, stake });
  if (round === 1) return { ...start, ...patch };
  const payout: Payout = { base: 0, hands: 0, interest: 0, sweep: 0, overkill: 0, blazing: 0, total: 0 };
  const cleared: RunState = { ...start, ...patch, phase: 'round_clear', round: round - 1, stage: null, payout };
  const shop = applyAction(cleared, { type: 'COLLECT' }).state;
  return applyAction(shop, { type: 'NEXT_ROUND' }).state;
}

export function tableOf(
  round: number,
  tray: string[],
  patch: Partial<RunState> = {},
  seed = 'QATABLE01',
): RunState {
  const { goal } = stageOf(round);
  return rolledRun(dice(...tray), {
    seed,
    round,
    goal,
    gold: 20,
    relics: [],
    nextRelicUid: 1,
    cheats: [],
    ...patch,
  });
}

/** Exact trays for all 10 hand ranks, with non-winning high goal so keeping never clears early. */
export const HAND_TRAYS: Record<string, string[]> = {
  high_die: ['ivory:1', 'ivory:2', 'ivory:3', 'ivory:5', 'ivory:6'],
  pair: ['ivory:2', 'ivory:2', 'ivory:4', 'ivory:5', 'ivory:6'],
  two_pair: ['ivory:2', 'ivory:2', 'ivory:5', 'ivory:5', 'ivory:6'],
  three_kind: ['ivory:3', 'ivory:3', 'ivory:3', 'ivory:5', 'ivory:6'],
  small_straight: ['ivory:1', 'ivory:2', 'ivory:3', 'ivory:4', 'ivory:6'],
  full_house: ['ivory:4', 'ivory:4', 'ivory:4', 'ivory:2', 'ivory:2'],
  large_straight: ['ivory:2', 'ivory:3', 'ivory:4', 'ivory:5', 'ivory:6'],
  four_kind: ['ivory:5', 'ivory:5', 'ivory:5', 'ivory:5', 'ivory:1'],
  five_kind: ['ivory:6', 'ivory:6', 'ivory:6', 'ivory:6', 'ivory:6'],
  house_break: ['ivory:S', 'gold:S', 'mint:S', 'ivory:2', 'ivory:4'],
};

export function handRankTable(
  rank: keyof typeof HAND_TRAYS,
  level = 1,
  withRelics = false,
): RunState {
  const base = tableOf(2, HAND_TRAYS[rank]!, {
    goal: 999_999,
    handsLeft: 4,
    relics: withRelics ? relics('padlock', 'horseshoe', 'boxcars_bell', 'crown') : [],
    nextRelicUid: withRelics ? 5 : 1,
  });
  return {
    ...base,
    handLevels: { ...base.handLevels, [rank]: level },
  };
}

/** Table ready for animation-spam & drag tests: unrolled with relics, cheats, and high heat. */
export function animSpamTable(): RunState {
  return tableOf(3, ['glass:6', 'gold:6', 'mint:6', 'ivory:6', 'steel:6'], {
    rolled: false,
    goal: 400,
    gold: 25,
    relics: relics('lucky_penny', 'boxcars_bell', 'crown', 'gold_coin'),
    nextRelicUid: 5,
    cheats: ['rigged_coupon', 'paradox_chip', 'mercury_vial', 'wax_seal'],
    heat: heat(90),
  });
}

export function dragTable(): RunState {
  return tableOf(2, ['ivory:2', 'gold:3', 'mint:4', 'steel:5', 'ivory:6'], {
    goal: 999_999,
    gold: 20,
    relics: relics('magnet', 'padlock', 'horseshoe', 'crown', 'echo_chamber'),
    nextRelicUid: 6,
    cheats: ['mercury_vial', 'the_splitter', 'paradox_chip', 'fixer_clamp'],
    heat: heat(55),
  });
}

export function cheatsTable(cheats: CheatId[], tray = ['ivory:2', 'ivory:3', 'ivory:4', 'ivory:5', 'glass:6']): RunState {
  return tableOf(2, tray, {
    goal: 999_999,
    gold: 10,
    relics: [],
    nextRelicUid: 1,
    cheats,
    heat: heat(10),
  });
}

export function heatTable(value: number, patch: Partial<RunState> = {}): RunState {
  return tableOf(4, ['glass:6', 'gold:6', 'mint:5', 'ivory:4', 'steel:3!'], {
    goal: 5000,
    gold: 15,
    relics: relics('lucky_penny', 'boxcars_bell', 'crown'),
    nextRelicUid: 4,
    cheats: ['mercury_vial', 'wax_seal'],
    heat: heat(value),
    ...patch,
  });
}

/** Finds a deterministic seed that triggers `targetAudit` when slot 0 (rigged_coupon) is used at 95% heat. */
export function auditTriggerTable(targetAudit: AuditKind): RunState {
  for (let i = 0; i < 200; i++) {
    const seed = `AUDIT_${targetAudit}_${i}`;
    const fresh = createRun({ seed, deck: 'street_hustler', stake: 'ivory' });
    const tray = dice('ivory:2', 'ivory:3', 'ivory:4', 'ivory:5', 'ivory:6');
    const candidate: RunState = {
      ...fresh,
      phase: 'playing',
      stage: null,
      round: 3,
      goal: 1000,
      gold: 12,
      rolled: true,
      handsLeft: 4,
      rerollsLeft: 3,
      dice: tray,
      nextDieId: tray.length + 1,
      relics: relics('lucky_penny', 'boxcars_bell', 'crown'),
      nextRelicUid: 4,
      cheats: ['rigged_coupon', 'wax_seal'],
      heat: heat(95),
    };
    const { state } = applyAction(candidate, { type: 'USE_CHEAT', slot: 0 });
    if (state.heat.audit === targetAudit) return candidate;
  }
  throw new Error(`Could not find seed for audit ${targetAudit}`);
}

export function auditedClearTable(fullRelics: boolean): RunState {
  const owned = fullRelics
    ? relics('lucky_penny', 'boxcars_bell', 'crown', 'gold_coin', 'padlock')
    : relics('lucky_penny', 'boxcars_bell', 'crown');
  return tableOf(3, ['glass:6', 'gold:6', 'mint:6', 'ivory:6', 'steel:6'], {
    goal: 400,
    gold: 15,
    relics: owned,
    nextRelicUid: owned.length + 1,
    cheats: ['wax_seal'],
    heat: heat(100, { audit: 'watched_hands' }),
  });
}

export function bribeTable(gold: number, withPouch = false): RunState {
  return tableOf(3, ['ivory:2', 'ivory:2', 'ivory:4', 'ivory:5', 'ivory:6'], {
    goal: 999_999,
    gold,
    relics: withPouch ? relics('bribe_pouch') : [],
    nextRelicUid: withPouch ? 2 : 1,
    heat: heat(75),
  });
}

export function endlessStage(round: number): RunState {
  return stageOf(round, {
    won: true,
    gold: 40,
    relics: relics('boxcars_bell:paradox', 'crown:gilded', 'echo_chamber'),
    nextRelicUid: 4,
  });
}

export function endlessTable(round: number, winInOne: boolean): RunState {
  const { goal } = stageOf(round);
  if (winInOne) {
    return tableOf(round, ['glass:6', 'gold:6', 'mint:6', 'ivory:6', 'steel:6'], {
      won: true,
      score: Math.max(0, goal - 100),
      goal,
      gold: round >= 26 ? 999_999 : 50,
      relics: relics('boxcars_bell:paradox', 'crown:gilded', 'echo_chamber'),
      nextRelicUid: 4,
    });
  }
  return tableOf(round, ['ivory:1', 'ivory:2', 'ivory:4', 'ivory:6', 'ivory:3'], {
    won: true,
    score: 0,
    goal,
    handsLeft: 1,
    gold: 10,
    relics: [],
    nextRelicUid: 1,
    cheats: [],
  });
}

export function extremeMaxTable(): RunState {
  const sevenRelics = relics(
    'compound_interest:smuggled',
    'straight_shooter:smuggled',
    'glass_foundry:paradox',
    'croupiers_cut:gilded',
    'double_down_coin:brass',
    'bribe_pouch',
    'snake_eyes_charm',
  );
  return tableOf(
    26,
    ['glass:6', 'gold:6', 'mint:6', 'ivory:6', 'steel:6', 'cursed:6'],
    {
      won: true,
      goal: 2.5e15,
      score: 1.8e15,
      gold: 999_999,
      relics: sevenRelics,
      nextRelicUid: 8,
      cheats: ['mercury_vial', 'the_splitter', 'paradox_chip', 'wax_seal'],
      heat: heat(88),
    },
  );
}

export function extremeMinTable(): RunState {
  return tableOf(1, ['ivory:3'], {
    goal: 300,
    score: 0,
    gold: 0,
    relics: [],
    nextRelicUid: 1,
    cheats: [],
    heat: heat(0),
  });
}

/** High-trigger single-hand table for Area 7 (downward badge stacking, gold over flames, hidden tips). */
export function cascadeStackTable(): RunState {
  const tray = dice('mint:6', 'gold:6', 'glass:6', 'ivory:6', 'steel:6!');
  tray[0]!.edition = 'brass';
  tray[1]!.edition = 'gilded';
  tray[2]!.edition = 'paradox';
  return tableOf(4, ['mint:6', 'gold:6', 'glass:6', 'ivory:6', 'steel:6!'], {
    dice: tray,
    goal: 999_999,
    gold: 42,
    relics: relics('boxcars_bell', 'padlock', 'gold_coin', 'crown', 'echo_chamber'),
    nextRelicUid: 6,
    heat: heat(85),
  });
}

export function shopState(): RunState {
  const cleared = applyAction(
    tableOf(2, ['glass:6', 'gold:6', 'mint:6', 'ivory:6', 'steel:6'], {
      goal: 400,
      relics: relics('boxcars_bell', 'crown'),
      nextRelicUid: 3,
    }),
    { type: 'KEEP' },
  ).state;
  return applyAction(cleared, { type: 'COLLECT' }).state;
}

export function enduranceStart(): RunState {
  // Continuous 15-round build: all 5 ivory dice carved to 6 on every face, huge gold + Compound Interest so every round clears in 1 hand without reloading.
  const allSixes: DieFaces = [
    { value: 6, weight: 1 },
    { value: 6, weight: 1 },
    { value: 6, weight: 1 },
    { value: 6, weight: 1 },
    { value: 6, weight: 1 },
    { value: 6, weight: 1 },
  ];
  const loadedDice = dice('ivory:6', 'ivory:6', 'ivory:6', 'ivory:6', 'ivory:6').map((d) => ({
    ...d,
    faces: allSixes,
  }));
  return stageOf(1, {
    dice: loadedDice,
    nextDieId: 6,
    gold: 500_000,
    relics: relics(
      'compound_interest:paradox',
      'echo_chamber:paradox',
      'crown:paradox',
      'boxcars_bell:paradox',
      'croupiers_cut:paradox',
    ),
    nextRelicUid: 6,
  });
}

export const LONG_RELIC_IDS: readonly RelicId[] = [
  'compound_interest',
  'straight_shooter',
  'glass_foundry',
  'croupiers_cut',
  'double_down_coin',
  'bribe_pouch',
  'snake_eyes_charm',
];

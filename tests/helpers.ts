import { bossIndex } from '../src/engine/bosses';
import { FACE_SLOTS, createDie } from '../src/engine/dice';
import { createRelic } from '../src/engine/relics';
import { createRun } from '../src/engine/runMachine';
import type { BossRuleId, Die, Edition, Face, Material, RelicId, RelicInstance, RunState } from '../src/types';

const SPECIAL: Record<string, Face> = { S: 'special' };

/** dice('ivory:5', 'glass:S!') builds dice with ids 1..n. A trailing ! locks the die. */
export function dice(...specs: string[]): Die[] {
  return specs.map((spec, i) => {
    const locked = spec.endsWith('!');
    const [material, name] = spec.replace('!', '').split(':') as [Material, string];
    const face = SPECIAL[name] ?? (Number(name) as Face);
    const die = createDie(i + 1, material);
    // Ivory has no special of its own, so a Star is there because someone stamped it.
    if (face === 'special' && material === 'ivory') die.faces[5] = { value: 'special', weight: 1 };
    // A 6 on a die that has none is a bent face: any unsculpted side will do.
    die.slot = FACE_SLOTS.find((slot) => die.faces[slot].value === face) ?? 0;
    die.face = face;
    die.next = 0;
    die.locked = locked;
    return die;
  });
}

export const ivory = (...faces: (number | 'S')[]): Die[] => dice(...faces.map((f) => `ivory:${f}`));

/** relics('crown', 'scales:gilded') builds owned relics with uids 1..n. */
export function relics(...specs: (RelicId | `${RelicId}:${Edition}`)[]): RelicInstance[] {
  return specs.map((spec, i) => {
    const [id, edition] = spec.split(':') as [RelicId, Edition | undefined];
    return createRelic(i + 1, id, edition ?? null);
  });
}

export const relicIds = (state: RunState): RelicId[] => state.relics.map((r) => r.id);

/** Round 1 of an Ivory run, past the play-or-skip stage and waiting for its opening roll. */
export function run(patch: Partial<RunState> = {}): RunState {
  return {
    ...createRun({ seed: 'TESTSEED', deck: 'street_hustler', stake: 'ivory' }),
    phase: 'playing',
    stage: null,
    ...patch,
  };
}

/** The same run with this rule for the boss of `round`. The rules it displaces swap places. */
export function withBoss(state: RunState, rule: BossRuleId, round = state.round): RunState {
  const bossOrder = [...state.bossOrder];
  const at = bossIndex(round) % bossOrder.length;
  bossOrder[bossOrder.indexOf(rule)] = bossOrder[at]!;
  bossOrder[at] = rule;
  return { ...state, bossOrder };
}

/** A run that has already made its opening roll with exactly these dice. */
export function rolledRun(tray: Die[], patch: Partial<RunState> = {}): RunState {
  return run({ dice: tray, nextDieId: tray.length + 1, rolled: true, ...patch });
}

import { createDie } from '../src/engine/dice';
import { createRun } from '../src/engine/runMachine';
import type { Die, Face, Material, RunState } from '../src/types';

const SPECIAL: Record<string, Face> = { S: 'special' };

/** dice('ivory:5', 'glass:S!') builds dice with ids 1..n. A trailing ! locks the die. */
export function dice(...specs: string[]): Die[] {
  return specs.map((spec, i) => {
    const locked = spec.endsWith('!');
    const [material, face] = spec.replace('!', '').split(':') as [Material, string];
    const die = createDie(i + 1, material, SPECIAL[face] ?? (Number(face) as Face), 1);
    die.locked = locked;
    return die;
  });
}

export const ivory = (...faces: (number | 'S')[]): Die[] => dice(...faces.map((f) => `ivory:${f}`));

export function run(patch: Partial<RunState> = {}): RunState {
  return {
    ...createRun({ seed: 'TESTSEED', deck: 'street_hustler', stake: 'ivory' }),
    ...patch,
  };
}

/** A run that has already made its opening roll with exactly these dice. */
export function rolledRun(tray: Die[], patch: Partial<RunState> = {}): RunState {
  return run({ dice: tray, nextDieId: tray.length + 1, rolled: true, ...patch });
}

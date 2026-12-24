import { silencedDie } from '../engine/bosses';
import { BOSSES, HANDS } from '../engine/catalog';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { BossRuleId, Die, Face, HandRank } from '../types';
import { LABEL_GAP } from './handLevelsModal';

/** Even Ban and Odd Ban: this face makes hands but its number is worth nothing. */
export function addsNoPips(face: Face, rule: BossRuleId | null): boolean {
  if (face === 'special') return false;
  return (rule === 'boss_even_ban' && face % 2 === 0) || (rule === 'boss_odd_ban' && face % 2 === 1);
}

/** The die Silenced High will skip, or null under any other rule. */
export const silencedId = (dice: readonly Die[], rule: BossRuleId | null): number | null =>
  rule === 'boss_silenced_high' ? (silencedDie(dice)?.id ?? null) : null;

/** What the boss does to this die, for its tooltip. */
export function bossDieLine(die: Die, rule: BossRuleId | null, silenced: boolean): string | null {
  if (silenced) return '^rSilenced:^0 makes hands, does not score.';
  if (rule && addsNoPips(die.face, rule)) return `^r${BOSSES[rule].name}:^0 this face adds no Pips.`;
  return null;
}

/** A small crossed-out tag on the corner of a die whose face adds no Pips. */
export function drawNoPips(ui: Ui, x: number, y: number): void {
  const { g } = ui;
  g.fillStyle = C.ink;
  g.fillRect(x - 1, y - 1, 9, 9);
  g.fillStyle = C.blood;
  g.fillRect(x, y, 7, 7);
  g.fillStyle = C.redHi;
  for (let i = 0; i < 5; i++) {
    g.fillRect(x + 1 + i, y + 1 + i, 1, 1);
    g.fillRect(x + 5 - i, y + 1 + i, 1, 1);
  }
}

/** The die the boss does not count: dimmed, under a small muted speaker. Its face still makes hands, so it stays readable. */
export function drawSilenced(ui: Ui, x: number, y: number): void {
  const { g } = ui;
  g.fillStyle = C.ink;
  for (let j = 3; j < 21; j += 2) for (let i = 3; i < 21; i += 2) g.fillRect(x + i, y + j, 1, 1);
  g.fillRect(x - 1, y - 1, 12, 9);
  g.fillStyle = C.slate100;
  g.fillRect(x + 1, y + 2, 2, 3);
  g.fillRect(x + 3, y + 1, 1, 5);
  g.fillRect(x + 4, y, 1, 7);
  g.fillStyle = C.redHi;
  for (let i = 0; i < 3; i++) {
    g.fillRect(x + 6 + i, y + 2 + i, 1, 1);
    g.fillRect(x + 8 - i, y + 2 + i, 1, 1);
  }
}

export const REPEAT_TAG = 'REPEAT';
export const REPEAT_LINE = '^rRepeat:^0 you kept this hand before in this round, so its Mult is halved.';

/** Like `handLabel`, for a hand No Repeats will halve: the mark stands where the level was, and it outlives the name. */
export function repeatLabel(rank: HandRank, room: number, measure: (s: string) => number): { name: string; tag: string } {
  const { name, shortNames = [] } = HANDS[rank];
  const tag = measure(REPEAT_TAG);
  const fits = [name, ...shortNames].find((n) => measure(n) + LABEL_GAP + tag <= room);
  return { name: fits ?? '', tag: tag <= room ? REPEAT_TAG : '' };
}

import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Game } from './game';

/** What a first run is told, in the order it comes up. */
export const HINTS = {
  roll: 'TAP DICE TO LOCK, THEN ROLL OR KEEP',
  keep: 'RELICS TRIGGER LEFT TO RIGHT',
  shop: 'BUY RELICS, PLAYBOOKS OR FORGE FACES',
} as const;
export type HintId = keyof typeof HINTS;

export interface HintState {
  onboardingDone: boolean;
  phase: 'playing' | 'round_clear' | 'shop';
  /** The opening roll of the hand on the table has been made. */
  rolled: boolean;
  /** Hands kept in this run. */
  handsPlayed: number;
  /** Real milliseconds since the last Keep. Infinity when that was before this screen opened. */
  sinceKeep: number;
}

const KEEP_HINT_MS = 3000;

export function hintFor(s: HintState): HintId | null {
  if (s.onboardingDone || s.phase === 'round_clear') return null;
  if (s.phase === 'shop') return 'shop';
  if (s.handsPlayed === 0) return s.rolled ? 'roll' : null;
  if (s.handsPlayed === 1) return !s.rolled || s.sinceKeep < KEEP_HINT_MS ? 'keep' : null;
  return null;
}

const DROP_MS = 150;
const H = 11;
/** The middle of the strip between the sidebar and the gear. */
const CENTER = 192;

/** Relics make room for the banner until the hints are over. */
export const hintRoom = (game: Game): number => (game.profile.onboardingDone === false ? 2 : 0);

/** The banner now on screen. One for all screens, so moving on to the next hint drops a new one in. */
let shown: HintId | null = null;
let shownAt = 0;

/** Draw right after the background. It declares no region, so it never takes a tap. */
export function drawHint(ui: Ui, id: HintId | null): void {
  if (id !== shown) {
    shown = id;
    shownAt = ui.time;
  }
  if (!id) return;
  const text = HINTS[id];
  const w = ui.font.measure(text) + 6;
  const x = Math.round(CENTER - w / 2);
  const y = Math.round(-H * (1 - Math.min(1, (ui.time - shownAt) / DROP_MS)));
  ui.g.fillStyle = C.gold;
  ui.g.fillRect(x, y, w, H);
  ui.g.fillStyle = C.ink;
  ui.g.fillRect(x + 1, y + 1, w - 2, H - 2);
  ui.text(text, x + 3, y + 2, { color: C.goldHi, shadow: null });
}

export const drawShopHint = (ui: Ui, game: Game): void => drawHint(ui, game.profile.onboardingDone ? null : 'shop');

/** The first shop is behind the player: no more hints. */
export function finishHints(game: Game): void {
  if (game.profile.onboardingDone) return;
  game.profile.onboardingDone = true;
  game.save.saveProfile(game.profile);
}

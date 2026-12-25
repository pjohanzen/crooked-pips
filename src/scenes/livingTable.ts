import { heatTier } from '../engine/heat';
import { VIEW_H, VIEW_W } from '../render/canvasHost';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { HeatTier } from '../types';

const DRIFT: Record<HeatTier, number> = { cool: 1, hot: 1.6, blazing: 2.4 };
const PULSE_STEP_MS = 450;

/** An audit in force is as hot as it gets, whatever the gauge says. */
export const tableHeat = (shownHeat: number, audited: boolean): HeatTier => (audited ? 'blazing' : heatTier(shownHeat));

/** How fast the table pattern drifts. `calm` is the comfort setting: Screen Shake off. */
export const driftFor = (heat: HeatTier, calm: boolean): number => (calm ? 1 : DRIFT[heat]);

/** A line of light along the edge of the view. It breathes in steps between two colours, by a dither. */
export function drawHeatBorder(ui: Ui, heat: HeatTier, calm: boolean): void {
  if (heat === 'cool') return;
  const { g } = ui;
  g.fillStyle = heat === 'hot' ? C.gold : C.red;
  g.fillRect(0, 0, VIEW_W, 1);
  g.fillRect(0, VIEW_H - 1, VIEW_W, 1);
  g.fillRect(0, 1, 1, VIEW_H - 2);
  g.fillRect(VIEW_W - 1, 1, 1, VIEW_H - 2);
  const step = calm ? 0 : Math.floor(ui.time / PULSE_STEP_MS) % 4;
  if (step === 0) return;
  g.fillStyle = heat === 'hot' ? C.amber700 : C.red700;
  // Every other pair of pixels on the way down and up, all of them at the bottom.
  const width = step === 2 ? 4 : 2;
  for (let x = 0; x < VIEW_W; x += 4) {
    g.fillRect(x, 0, width, 1);
    g.fillRect(x, VIEW_H - 1, width, 1);
  }
  for (let y = 0; y < VIEW_H; y += 4) {
    g.fillRect(0, y, 1, width);
    g.fillRect(VIEW_W - 1, y, 1, width);
  }
}

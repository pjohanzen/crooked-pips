import { drawBar } from '../assets/nineSlice';
import { drawAnim } from '../assets/spriteAnim';
import { AUDITS } from '../engine/catalog';
import { HEAT_BLAZING, heatTier } from '../engine/heat';
import { formatMult } from '../engine/scoring';
import { C } from '../render/palette';
import type { Rect } from '../render/tooltipRenderer';
import type { Ui } from '../render/ui';
import type { HeatTier, RunState } from '../types';

export interface HeatGaugeState {
  shownHeat: number;
  mult: number;
  multHop: boolean;
  cascadeHot: boolean;
  flare: boolean;
}

const TIER_TITLE: Record<HeatTier, string> = {
  cool: 'COOL',
  hot: 'HOT',
  blazing: 'BLAZING',
};

const TIER_COLOR: Record<HeatTier, string> = {
  cool: C.slate100,
  hot: C.goldHi,
  blazing: C.redHi,
};

/** Top edges of the gauge bar and the mult box. The flames show in the gap between them. */
const GAUGE_Y = 129;
const BOX_Y = 152;

/** Whether any heat or combo flames are currently active behind the sidebar lower rows. */
export function hasHeatFlames(state: HeatGaugeState): boolean {
  return state.cascadeHot || state.flare || heatTier(state.shownHeat) !== 'cool';
}

/** Draws heat and combo flames behind the mult box, before HEAT/GOLD/gauge so text stays readable. */
export function drawHeatFlames(ui: Ui, state: HeatGaugeState): void {
  const { g, time } = ui;
  const tier = heatTier(state.shownHeat);
  const full = state.cascadeHot || state.flare || tier === 'blazing';
  if (!full && tier !== 'hot') return;

  const flame = ui.assets.anim('vfx_mult_flame_loop');
  g.save();
  // They lick up from behind the mult box and stop at the gauge, so the numbers stay clean.
  g.beginPath();
  g.rect(9, GAUGE_Y + 9, 68, BOX_Y - GAUGE_Y);
  g.clip();
  if (full) {
    drawAnim(g, flame, time, 9, BOX_Y - 17);
    drawAnim(g, flame, time + 250, 27, BOX_Y - 19);
    drawAnim(g, flame, time + 500, 45, BOX_Y - 17);
  } else {
    // HOT: one or two flames flickering on and off (stepped, no alpha).
    const phase = Math.floor(time / 240) % 4;
    if (phase !== 2) drawAnim(g, flame, time, 15, BOX_Y - 14);
    if (phase === 1 || phase === 3) drawAnim(g, flame, time + 320, 41, BOX_Y - 14);
  }
  g.restore();
}

/** Draws the HEAT label, 64x10 gauge bar, and hover tooltip in the sidebar. */
export function drawHeatGauge(ui: Ui, run: RunState, shownHeat: number, outline: boolean): void {
  const cx = 43;
  const pct = Math.max(0, Math.min(100, Math.round(shownHeat)));
  const shownTier = heatTier(shownHeat);
  ui.text(`HEAT ${pct}%`, cx, GAUGE_Y - 9, {
    color: TIER_COLOR[shownTier],
    align: 'center',
    outline,
  });

  const fill = shownHeat >= HEAT_BLAZING ? 'bar_fill_vermilion' : 'bar_fill_gold';
  drawBar(ui.g, ui.assets.sprite('bar_frame_64x10'), ui.assets.sprite(fill), 11, GAUGE_Y, shownHeat / 100);

  const rect: Rect = { x: 10, y: GAUGE_Y - 11, w: 66, h: 23 };
  const r = ui.region('heat-gauge', rect, { disabled: true, nav: false });
  const liveTier = heatTier(run.heat.value);
  const effect =
    liveTier === 'blazing'
      ? '^r×2.5^0 to every hand.'
      : liveTier === 'hot'
        ? '^r×1.5^0 to every hand. ^rBlazing^0 at 80%.'
        : 'No bonus yet. ^yHot^0 at 50% (^r×1.5^0), ^rBlazing^0 at 80% (^r×2.5^0).';
  const lines = [
    effect,
    'Cheats, sculpted faces and big hands raise Heat. Honest hands and Bribe lower it.',
    '100% starts a ^rHouse Audit^0.',
  ];
  if (run.heat.audit) {
    const audit = AUDITS[run.heat.audit];
    lines.push(`^r${audit.name}:^0 ${audit.text}`);
  }
  ui.tip(r, {
    anchor: rect,
    title: `Heat ${Math.round(run.heat.value)}%: ${TIER_TITLE[liveTier]}`,
    titleColor: TIER_COLOR[liveTier],
    body: lines.join('\n'),
  });
}

/** Draws the sidebar multiplier box, with a stepped pulsing border while Blazing. */
export function drawMultBox(ui: Ui, state: HeatGaugeState): void {
  const { g, time } = ui;
  const cx = 43;
  if (heatTier(state.shownHeat) === 'blazing') {
    g.fillStyle = Math.floor(time / 180) % 2 === 0 ? C.redHi : C.red;
    g.fillRect(13, BOX_Y - 1, 60, 19);
  }
  g.fillStyle = C.ink;
  g.fillRect(14, BOX_Y, 58, 17);
  g.fillStyle = C.red;
  g.fillRect(15, BOX_Y + 1, 56, 15);
  g.fillStyle = C.blood;
  g.fillRect(16, BOX_Y + 2, 54, 13);
  const hop = state.multHop ? 1 : 0;
  ui.text(state.mult ? `×${formatMult(state.mult)}` : '-', cx, BOX_Y + 5 - hop, {
    color: hop ? C.bone100 : C.goldHi,
    align: 'center',
  });
}

/** Draws a stepped pulsing 1px crimson border around the dice tray while Blazing. */
export function drawBlazingTrayBorder(ui: Ui, shownHeat: number, tray: Rect): void {
  if (heatTier(shownHeat) !== 'blazing') return;
  const { g, time } = ui;
  g.fillStyle = Math.floor(time / 180) % 2 === 0 ? C.redHi : C.red;
  g.fillRect(tray.x - 1, tray.y - 1, tray.w + 2, 1);
  g.fillRect(tray.x - 1, tray.y + tray.h, tray.w + 2, 1);
  g.fillRect(tray.x - 1, tray.y, 1, tray.h);
  g.fillRect(tray.x + tray.w, tray.y, 1, tray.h);
}

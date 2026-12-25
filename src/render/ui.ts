import type { Assets } from '../assets/assetLoader';
import type { BitmapFont, TextOptions } from '../assets/bitmapFont';
import { drawNineSlice } from '../assets/nineSlice';
import { type Ctx, drawAnim } from '../assets/spriteAnim';
import { VIEW_H, VIEW_W } from './canvasHost';
import type { Input } from './input';
import { C } from './palette';
import { type Rect, type Tooltip, drawTooltip } from './tooltipRenderer';

interface Region extends Rect {
  id: string;
  layer: number;
  disabled: boolean;
  nav: boolean;
  draggable: boolean;
  inspectable: boolean;
  eager: boolean;
}

export interface Response {
  /** Pointer is over it, or keyboard focus is on it. */
  hot: boolean;
  held: boolean;
  clicked: boolean;
  /** Right-clicked, or pressed and held without moving. Only for inspectable regions. */
  inspected: boolean;
}

export interface RegionOptions {
  disabled?: boolean;
  /** Skip arrow-key navigation. */
  nav?: boolean;
  /** Holding and moving drags it. A press that never moves is still a click. */
  draggable?: boolean;
  /** Reports right-clicks and long presses as `inspected`. A long press is then not a click. */
  inspectable?: boolean;
  /** A press that began while it was still disabled counts too. */
  eager?: boolean;
}

export type Skin = 'vermilion' | 'mint' | 'gold' | 'slate' | 'dark';
export type UiSound = 'hover' | 'click' | 'denied';

const LABEL_COLOR: Record<Skin, string> = {
  vermilion: C.bone100,
  mint: C.ink,
  gold: C.ink,
  slate: C.bone100,
  dark: C.bone500,
};
const TOOLTIP_DELAY = 260;
/** A gamepad always stands on something. On the table its tooltip would cover the hand for good. */
const PAD_TIP_MS = 3500;
/** Logical pixels the pointer may wander before a press becomes a drag. */
const DRAG_SLOP = 3;
/** The game screen and the black bars around it, on any window. */
const EVERYWHERE: Rect = { x: -5000, y: -5000, w: 10_000 + VIEW_W, h: 10_000 + VIEW_H };
const LONG_PRESS_MS = 420;
/** The table pattern moves a pixel every 160 ms and repeats every 32. */
export const DRIFT_PIXEL_MS = 160;
const DRIFT_LOOP_MS = DRIFT_PIXEL_MS * 32;
/** Change of drift speed per second: from Cool to Blazing takes one. */
const DRIFT_EASE = 1.4;

/**
 * Small immediate-mode UI. Scenes declare widgets while drawing; hits are resolved against the
 * regions declared last frame, so whatever was drawn on the topmost layer wins.
 */
export class Ui {
  g!: Ctx;
  time = 0;
  /** Keyboard focus, shown only after a navigation key was used. */
  focusId: string | null = null;
  focusVisible = false;
  /** Scenes with their own key bindings turn arrow navigation off. */
  navEnabled = true;
  /** Off while something is animating that a tooltip would cover. Back on every frame. */
  tipsEnabled = true;
  /** The gamepad was used last. Then a focus mark is always shown, and always on something that is there. */
  pad = false;
  /** Off while something covers the screen that is not a layer of its own. Back on every frame. */
  markEnabled = true;
  /** How fast the table pattern should drift. A screen that wants more than 1 says so every frame. */
  driftTarget = 1;
  /** Milliseconds of drift so far, wrapped where the pattern repeats. */
  drift = 0;
  playSound: (sound: UiSound) => void = () => {};

  private regions: Region[] = [];
  private previous: Region[] = [];
  private layer = 0;
  /** The layer that takes input this frame: the topmost one drawn last frame. */
  private liveLayer = 0;
  private hotId: string | null = null;
  private heldId: string | null = null;
  /** The press began on something disabled. Letting go once it is live again must not click it. */
  private tooEarly = false;
  private refused = false;
  private clickedId: string | null = null;
  private dragId: string | null = null;
  private droppedId: string | null = null;
  /** Let go of in this frame, wherever the pointer was. */
  private releasedId: string | null = null;
  private inspectedId: string | null = null;
  private pressedAt = 0;
  private lastHot: string | null = null;
  private hotSince = 0;
  private tooltip: Tooltip | null = null;
  private dimmer: HTMLCanvasElement | null = null;
  private driftSpeed = 1;
  /** Where the focused widget was, for finding the next one when it goes away. */
  private focusAt = { x: 0, y: 0 };
  private focusLostFor = 0;
  /** A widget has marked itself as focused in this frame. */
  private marked = false;

  constructor(
    readonly assets: Assets,
    readonly font: BitmapFont,
    readonly input: Input,
  ) {}

  /** Where the pointer counts this frame. After a release that is where it let go, not where it went next. */
  get pointer(): { x: number; y: number } {
    return this.input.released ? this.input.releasedAt : this.input;
  }

  begin(g: Ctx, dt: number): void {
    this.g = g;
    this.time += dt;
    this.previous = this.regions;
    this.regions = [];
    this.layer = 0;
    this.tooltip = null;
    this.tipsEnabled = true;
    this.markEnabled = true;
    this.marked = false;
    this.advanceDrift(dt);
    this.clickedId = null;
    this.refused = false;
    this.droppedId = null;
    this.releasedId = null;

    const { input } = this;
    const top = this.topRegions();
    const at = ({ x, y }: { x: number; y: number }): Region | undefined =>
      top.findLast((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    this.hotId = (input.away ? null : at(input)?.id) ?? null;
    if (input.moved || input.pressed) this.focusVisible = false;
    if (input.pressed) {
      const target = at(input.pressedAt);
      this.heldId = target?.id ?? null;
      this.tooEarly = target !== undefined && target.disabled && !target.eager;
      this.pressedAt = this.time;
    }
    // A cancelled touch or a window that lost focus: no release will come.
    if (!input.down && !input.released) this.heldId = this.dragId = null;
    this.trackDrag(top);
    this.trackLongPress(top);
    if (input.released) {
      if (this.dragId !== null) this.droppedId = this.dragId;
      else if (this.heldId !== null && this.heldId === at(input.releasedAt)?.id) {
        this.clickedId = this.heldId;
        this.refused = this.tooEarly;
      }
      this.releasedId = this.heldId;
      this.heldId = null;
      this.dragId = null;
    }
    if (this.navEnabled) {
      const stops = top.filter((r) => r.nav && !r.disabled);
      if (this.pad) this.keepFocus(stops);
      this.navigate(stops);
    } else if (this.pad) this.focusVisible = true;

    const active = this.activeId();
    if (active !== this.lastHot) {
      this.lastHot = active;
      this.hotSince = this.time;
      if (active && top.some((r) => r.id === active && !r.disabled)) this.playSound('hover');
    }
  }

  end(): void {
    this.inspectedId = null;
    this.markFocus();
    if (this.tooltip) drawTooltip(this.g, this.assets, this.font, this.tooltip);
    const hot = this.regions.find((r) => r.id === this.hotId);
    document.body.style.cursor = this.dragId ? 'grabbing' : hot && !hot.disabled ? 'pointer' : 'default';
  }

  /** Everything declared inside `draw` sits above, and blocks, what came before. */
  modal(draw: () => void): void {
    this.layer++;
    draw();
  }

  /** The frame of a pop-up. Returns true when the player tapped outside it to close it. */
  popup(id: string, rect: Rect): boolean {
    const outside = this.region(`${id}-outside`, EVERYWHERE, { nav: false });
    if (outside.clicked) return true;
    this.region(`${id}-panel`, rect, { disabled: true, nav: false });
    this.panel('panel_highlight_9s', rect.x, rect.y, rect.w, rect.h);
    return false;
  }

  /** Drops held state and focus when the screen underneath changes. */
  reset(focus: string | null = null): void {
    this.regions = [];
    this.previous = [];
    this.heldId = null;
    this.clickedId = null;
    this.dragId = null;
    this.droppedId = null;
    this.inspectedId = null;
    this.focusId = focus;
    this.navEnabled = true;
  }

  /** Clicks a widget that will be declared later in this frame. */
  press(id: string): void {
    this.clickedId = id;
    this.refused = false;
  }

  /** Whether the last frame had this widget, covered or not. */
  has(id: string): boolean {
    return this.regions.some((r) => r.id === id);
  }

  region(id: string, rect: Rect, options: RegionOptions = {}): Response {
    const disabled = options.disabled ?? false;
    this.regions.push({
      ...rect,
      id,
      layer: this.layer,
      disabled,
      nav: options.nav ?? true,
      draggable: options.draggable ?? false,
      inspectable: options.inspectable ?? false,
      eager: options.eager ?? false,
    });
    // A covered screen may use the same ids as what covers it. Only the top one answers.
    if (this.layer !== this.liveLayer) return { hot: false, held: false, clicked: false, inspected: false };
    // It may have gone dim in the last frame, after `begin` could know.
    if (this.input.pressed && this.heldId === id && disabled && !options.eager) this.tooEarly = true;
    const clicked = this.clickedId === id;
    const denied = disabled || this.refused;
    if (clicked) this.playSound(denied ? 'denied' : 'click');
    return {
      hot: this.activeId() === id,
      held: !disabled && !this.tooEarly && this.heldId === id && this.hotId === id,
      clicked: clicked && !denied,
      inspected: this.inspectedId === id && !disabled,
    };
  }

  /** Whether a draggable region is on the move, or was let go of this frame. */
  drag(id: string): 'dragging' | 'dropped' | null {
    return this.droppedId === id ? 'dropped' : this.dragId === id ? 'dragging' : null;
  }

  /** Call before begin on a right-click. Returns false when nothing under the pointer inspects. */
  inspectAtPointer(): boolean {
    const { x, y } = this.input;
    const top = this.regions.reduce((max, r) => Math.max(max, r.layer), 0);
    const hit = this.regions
      .filter((r) => r.layer === top && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
      .at(-1);
    if (!hit?.inspectable || hit.disabled) return false;
    this.inspectedId = hit.id;
    return true;
  }

  /** Puts back whatever is being dragged. Returns false if nothing was. */
  cancelDrag(): boolean {
    if (this.dragId === null) return false;
    this.dragId = null;
    this.heldId = null;
    return true;
  }

  tip(response: Response, tooltip: Tooltip): void {
    if (!this.tipsEnabled || this.dragId !== null) return;
    const age = this.time - this.hotSince;
    if (this.pad && !this.navEnabled && age > PAD_TIP_MS) return;
    if (response.hot && age >= TOOLTIP_DELAY) this.tooltip = tooltip;
  }

  // --- Drawing helpers -------------------------------------------------------------------------

  text(text: string, x: number, y: number, options?: TextOptions): void {
    this.font.draw(this.g, text, x, y, options);
  }

  sprite(name: string, x: number, y: number): void {
    this.g.drawImage(this.assets.sprite(name), Math.round(x), Math.round(y));
  }

  panel(sprite: string, x: number, y: number, w: number, h: number): void {
    drawNineSlice(this.g, this.assets.sprite(sprite), x, y, w, h);
  }

  rule(x: number, y: number, w: number, color: string = C.slate700): void {
    this.g.fillStyle = color;
    this.g.fillRect(x, y, w, 1);
  }

  /** 50% checkerboard of ink, as in the options mockup: dims without leaving the palette. */
  dim(): void {
    this.g.drawImage(this.dither(), 0, 0);
  }

  /** The same checkerboard over a part of the screen. */
  dimRect(x: number, y: number, w: number, h: number): void {
    this.g.drawImage(this.dither(), x, y, w, h, x, y, w, h);
  }

  private dither(): HTMLCanvasElement {
    if (!this.dimmer) {
      this.dimmer = document.createElement('canvas');
      this.dimmer.width = VIEW_W;
      this.dimmer.height = VIEW_H;
      const d = this.dimmer.getContext('2d')!;
      d.imageSmoothingEnabled = false;
      d.fillStyle = C.ink;
      for (let y = 0; y < VIEW_H; y++) {
        for (let x = y % 2; x < VIEW_W; x += 2) d.fillRect(x, y, 1, 1);
      }
    }
    return this.dimmer;
  }

  // --- Widgets ---------------------------------------------------------------------------------

  button(
    id: string,
    label: string,
    x: number,
    y: number,
    w: number,
    skin: Skin,
    options: RegionOptions & { h?: number } = {},
  ): Response {
    const { h = 18, ...regionOptions } = options;
    const r = this.region(id, { x, y, w, h }, regionOptions);
    const wide = skin === 'dark' || w > 60;
    const prefix = wide ? 'menu_btn_blank' : 'btn';
    const labelY = y + (h < 18 ? (r.held ? 5 : 4) : r.held ? 6 : 5);
    if (options.disabled) {
      this.panel('menu_btn_blank_dark_pressed', x, y, w, h);
      this.text(label, x + w / 2, labelY, { color: C.slate500, align: 'center', shadow: null });
      return r;
    }
    const state = r.held ? 'pressed' : r.hot ? 'hover' : 'normal';
    this.panel(`${prefix}_${skin}_${state}`, x, y, w, h);
    const color = r.hot && skin === 'slate' ? C.ink : r.hot && skin === 'dark' ? C.bone100 : LABEL_COLOR[skin];
    this.text(label, x + w / 2, labelY, {
      color,
      align: 'center',
      shadow: color === C.ink ? null : C.ink,
    });
    return r;
  }

  /** Pre-lettered 88x18 menu button from the pack. */
  menuButton(id: string, sprite: string, x: number, y: number): Response {
    const r = this.region(id, { x, y, w: 88, h: 18 });
    this.sprite(`menu_btn_${sprite}_${r.held ? 'pressed' : r.hot ? 'hover' : 'normal'}`, x, y);
    return r;
  }

  utilButton(id: string, sprite: string, x: number, y: number): Response {
    const r = this.region(id, { x, y, w: 18, h: 18 });
    this.sprite(`util_btn_${sprite}_${r.hot ? 'hover' : 'normal'}`, x, y + (r.held ? 1 : 0));
    return r;
  }

  /** The gear that pauses, in the top right corner. A finger needs more than the drawing. */
  gear(): boolean {
    const r = this.region('pause', { x: 298, y: 0, w: 22, h: 20 }, { nav: false });
    this.sprite('icon_gear', 304, r.hot ? 3 : 4);
    return r.clicked;
  }

  toggle(id: string, on: boolean, x: number, y: number): boolean {
    const r = this.region(id, { x: x - 2, y: y - 2, w: 30, h: 16 });
    this.sprite(on ? 'toggle_on' : 'toggle_off', x, y);
    if (r.hot) this.focusMark(x, y, 26, 12);
    return r.clicked;
  }

  checkbox(id: string, on: boolean, x: number, y: number): boolean {
    const r = this.region(id, { x: x - 2, y: y - 2, w: 16, h: 16 });
    this.sprite(on ? 'checkbox_checked' : 'checkbox_unchecked', x, y);
    if (r.hot) this.focusMark(x, y, 12, 12);
    return r.clicked;
  }

  tab(id: string, label: string, active: boolean, x: number, y: number): boolean {
    const r = this.region(id, { x, y, w: 48, h: 14 });
    this.sprite(active ? 'tab_active' : 'tab_inactive', x, y);
    const color = active ? C.goldHi : r.hot ? C.bone100 : C.slate300;
    // A shadow would fall on the frame.
    this.text(label, x + 24, y + 4, { color, align: 'center', shadow: null });
    return r.clicked && !active;
  }

  /** Returns the new 0-1 value. Drag, click, or focus it and use left and right. */
  slider(id: string, value: number, fill: string, x: number, y: number): number {
    const r = this.region(id, { x: x - 4, y: y - 3, w: 72, h: 14 });
    let next = value;
    if (this.heldId === id || this.releasedId === id) next = (this.pointer.x - x - 3) / 58;
    else if (r.hot && this.focusVisible) {
      if (this.input.takeKey('ArrowLeft')) next -= 0.1;
      if (this.input.takeKey('ArrowRight')) next += 0.1;
    }
    next = Math.round(Math.max(0, Math.min(1, next)) * 20) / 20;
    this.sprite('slider_track_64x8', x, y);
    const width = Math.round(next * 58);
    if (width > 0) {
      this.g.drawImage(this.assets.sprite(fill), 0, 0, width, 2, x + 3, y + 3, width, 2);
    }
    const knob = r.hot || this.heldId === id ? 'slider_knob_hover' : 'slider_knob_normal';
    this.sprite(knob, x + 3 + width - 5, y - 2);
    return next;
  }

  /** Left and right arrows around a value. Returns -1, 0 or 1. */
  stepper(id: string, label: string, x: number, y: number, w: number): -1 | 0 | 1 {
    const left = this.region(`${id}-`, { x, y, w: 14, h: 14 });
    const right = this.region(`${id}+`, { x: x + w - 14, y, w: 14, h: 14 });
    this.sprite(left.hot ? 'stepper_left_hover' : 'stepper_left_normal', x, y);
    this.sprite(right.hot ? 'stepper_right_hover' : 'stepper_right_normal', x + w - 14, y);
    this.text(label, x + w / 2 + 1, y + 4, { color: C.goldHi, align: 'center' });
    return left.clicked ? -1 : right.clicked ? 1 : 0;
  }

  /** Bouncing arrow on the left and spinning die on the right of the active menu row. */
  menuCursors(x: number, y: number, w: number): void {
    drawAnim(this.g, this.assets.anim('menu_cursor_arrow'), this.time, x - 14, y + 3);
    drawAnim(this.g, this.assets.anim('menu_cursor_die_spin'), this.time, x + w + 3, y + 3);
  }

  /** Corners around the region declared last: the focus, or something chosen. With a focus on screen only that is gold. */
  focusMark(x: number, y: number, w: number, h: number): void {
    const focused = this.focusVisible && this.regions.at(-1)?.id === this.focusId;
    if (focused) this.marked = true;
    this.corners(x, y, w, h, focused || !this.focusVisible ? C.goldHi : C.slate300);
  }

  private corners(x: number, y: number, w: number, h: number, color: string): void {
    this.g.fillStyle = color;
    const [l, t, r, b] = [x - 2, y - 2, x + w + 1, y + h + 1];
    for (const [cx, cy, sx, sy] of [
      [l, t, 1, 1],
      [r, t, -1, 1],
      [l, b, 1, -1],
      [r, b, -1, -1],
    ] as const) {
      this.g.fillRect(Math.min(cx, cx + sx * 2), cy, 3, 1);
      this.g.fillRect(cx, Math.min(cy, cy + sy * 2), 1, 3);
    }
  }

  // --- Internals -------------------------------------------------------------------------------

  private advanceDrift(dt: number): void {
    const step = (dt * DRIFT_EASE) / 1000;
    this.driftSpeed += Math.max(-step, Math.min(step, this.driftTarget - this.driftSpeed));
    this.drift = (this.drift + dt * this.driftSpeed) % DRIFT_LOOP_MS;
    this.driftTarget = 1;
  }

  /** With a gamepad there is no pointer to fall back on: a focus that went away moves to its nearest neighbour. */
  private keepFocus(stops: readonly Region[]): void {
    if (!this.focusVisible) {
      this.focusVisible = true;
      // Nothing showed what this would press.
      this.input.takePad('Enter');
    }
    const current = stops.find((r) => r.id === this.focusId);
    if (current) {
      this.focusAt = { x: current.x + current.w / 2, y: current.y + current.h / 2 };
      this.focusLostFor = 0;
      return;
    }
    // A screen that opened a layer may have named a widget that is only drawn from this frame on.
    if (++this.focusLostFor < 2 || stops.length === 0) return;
    const { x, y } = this.focusAt;
    const far = (r: Region): number => Math.hypot(r.x + r.w / 2 - x, r.y + r.h / 2 - y);
    this.focusId = stops.reduce((a, b) => (far(b) < far(a) ? b : a)).id;
  }

  private markFocus(): void {
    if (!this.pad || !this.markEnabled || this.marked || !this.focusVisible) return;
    const top = this.regions.reduce((max, r) => Math.max(max, r.layer), 0);
    const focus = this.regions.find((r) => r.id === this.focusId && r.layer === top);
    if (focus) this.corners(focus.x + 2, focus.y + 2, focus.w - 4, focus.h - 4, C.goldHi);
  }

  private activeId(): string | null {
    if (this.dragId !== null) return this.dragId;
    return this.focusVisible ? this.focusId : this.hotId;
  }

  private trackLongPress(top: readonly Region[]): void {
    if (this.heldId === null || this.dragId !== null || !this.input.down) return;
    if (this.time - this.pressedAt < LONG_PRESS_MS || this.hotId !== this.heldId) return;
    const held = top.find((r) => r.id === this.heldId && r.inspectable && !r.disabled);
    if (!held) return;
    this.inspectedId = held.id;
    this.heldId = null;
  }

  private trackDrag(top: readonly Region[]): void {
    const { input } = this;
    if (this.heldId === null) return;
    const held = top.find((r) => r.id === this.heldId && r.draggable && !r.disabled);
    // The widget was taken away mid-drag.
    if (this.dragId !== null && !held) {
      this.cancelDrag();
      return;
    }
    const { x, y } = this.pointer;
    if (held && Math.hypot(x - input.pressedAt.x, y - input.pressedAt.y) > DRAG_SLOP) {
      this.dragId = held.id;
    }
  }

  private topRegions(): Region[] {
    this.liveLayer = this.previous.reduce((top, r) => Math.max(top, r.layer), 0);
    return this.previous.filter((r) => r.layer === this.liveLayer);
  }

  private navigate(regions: Region[]): void {
    const { input } = this;
    const current = regions.find((r) => r.id === this.focusId);
    // The pad's Y sends a space too, but it keeps the hand and presses nothing.
    if (current && this.focusVisible && input.keys.some((k) => k.key === 'Enter' || (k.key === ' ' && !k.pad))) {
      input.takeKey('Enter', ' ');
      this.clickedId = current.id;
      this.refused = false;
      return;
    }
    // Sliders use left and right themselves.
    const sliding = this.focusVisible && this.focusId?.startsWith('slider');
    const direction = input.hasKey('ArrowUp')
      ? [0, -1]
      : input.hasKey('ArrowDown')
        ? [0, 1]
        : !sliding && input.hasKey('ArrowLeft')
          ? [-1, 0]
          : !sliding && input.hasKey('ArrowRight')
            ? [1, 0]
            : null;
    if (input.hasKey('Tab') && regions.length > 0) {
      const back = input.keys.some((k) => k.key === 'Tab' && k.shift);
      const index = current ? regions.indexOf(current) : back ? 0 : -1;
      this.focusId = regions[(index + (back ? -1 : 1) + regions.length) % regions.length]!.id;
      this.focusVisible = true;
      return;
    }
    if (!direction || regions.length === 0) return;
    this.focusVisible = true;
    if (!current) {
      this.focusId = regions[0]!.id;
      return;
    }
    const [dx, dy] = direction as [number, number];
    const cx = current.x + current.w / 2;
    const cy = current.y + current.h / 2;
    let best: Region | null = null;
    let bestCost = Infinity;
    let otherRow: Region | null = null;
    let otherRowCost = Infinity;
    for (const r of regions) {
      if (r === current) continue;
      const ox = r.x + r.w / 2 - cx;
      const oy = r.y + r.h / 2 - cy;
      const along = ox * dx + oy * dy;
      if (along <= 1) continue;
      const across = Math.abs(ox * dy) + Math.abs(oy * dx);
      let cost = along + across * 2.5;
      if (dy !== 0) {
        // Up and down go to the next row, and what stands beside this is not one. Controls are wide: one
        // that is partly above or below another counts as straight above or below it.
        if (along < Math.min(current.h, r.h) / 2) continue;
        cost = along + Math.max(0, across - (current.w + r.w) / 2) + across * 0.2;
      } else {
        // Left and right go along the row, and what stands above or below this is not on it. Only when
        // nothing on this row lies that way do they reach across to another row, and only to something
        // that sticks out past this control on that side.
        const sameRow = r.y < current.y + current.h && current.y < r.y + r.h;
        if (!sameRow) {
          const beyond = dx > 0 ? r.x + r.w > current.x + current.w : r.x < current.x;
          if (!beyond) continue;
        }
        cost = along + Math.max(0, across - (current.h + r.h) / 2) + across * 0.2;
        if (!sameRow) {
          if (cost < otherRowCost) {
            otherRowCost = cost;
            otherRow = r;
          }
          continue;
        }
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = r;
      }
    }
    const chosen = best ?? otherRow;
    if (chosen) this.focusId = chosen.id;
  }
}

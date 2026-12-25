import type { KeyPress } from '../render/input';

const DEADZONE_ON = 0.5;
const DEADZONE_OFF = 0.35;
/** How much further the other way the stick may lean before a direction it holds lets go. */
const AXIS_SLACK = 0.2;
const REPEAT_DELAY_MS = 350;
const REPEAT_INTERVAL_MS = 110;

const EMPTY_PADS: readonly (Gamepad | null)[] = [];
const EMPTY_KEYS: KeyPress[] = [];

const BUTTON_MAP: readonly (readonly [number, string])[] = [
  [0, 'Enter'],
  [1, 'Escape'],
  [2, 'r'],
  [3, ' '],
  [4, '['],
  [5, ']'],
  [9, 'Pause'],
];

interface DirectionDef {
  key: string;
  button: number;
  axis: 0 | 1;
  sign: -1 | 1;
}

const DIRECTIONS: readonly DirectionDef[] = [
  { key: 'ArrowUp', button: 12, axis: 1, sign: -1 },
  { key: 'ArrowDown', button: 13, axis: 1, sign: 1 },
  { key: 'ArrowLeft', button: 14, axis: 0, sign: -1 },
  { key: 'ArrowRight', button: 15, axis: 0, sign: 1 },
];

interface PadState {
  buttons: boolean[];
  stick: boolean[];
  dirHeld: boolean[];
  dirNextRepeat: number[];
  /** Bitmask or flags for inputs that were already held when the pad first appeared. */
  suppressedDir: boolean[];
  seen: boolean;
}

function isPressed(buttons: readonly (GamepadButton | null | undefined)[] | undefined, index: number): boolean {
  const btn = buttons?.[index];
  return Boolean(btn && btn.pressed === true);
}

function readAxis(axes: readonly number[] | undefined, index: number): number {
  const value = axes?.[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Reads `navigator.getGamepads()` safely, returning an empty list if unavailable or blocked. */
export function readNavigatorGamepads(): readonly (Gamepad | null)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return EMPTY_PADS;
  try {
    return navigator.getGamepads() ?? EMPTY_PADS;
  } catch {
    return EMPTY_PADS;
  }
}

/** Polls connected gamepads and translates buttons, D-pad, and left stick into game KeyPresses. */
export class Gamepads {
  private readonly pads = new Map<number, PadState>();
  private _active = false;

  constructor(private readonly read: () => readonly (Gamepad | null)[]) {}

  get active(): boolean {
    return this._active;
  }

  idle(): void {
    this._active = false;
  }

  poll(now: number): KeyPress[] {
    const raw = this.read();
    if (raw.length === 0 && this.pads.size === 0) return EMPTY_KEYS;

    if (this.pads.size > 0) {
      for (const state of this.pads.values()) state.seen = false;
    }

    let out: KeyPress[] | null = null;

    for (let i = 0; i < raw.length; i++) {
      const pad = raw[i];
      if (!pad || pad.connected === false) continue;
      const index = typeof pad.index === 'number' ? pad.index : i;
      let state = this.pads.get(index);
      const isNew = state === undefined;
      if (!state) {
        state = {
          buttons: new Array<boolean>(BUTTON_MAP.length).fill(false),
          stick: new Array<boolean>(DIRECTIONS.length).fill(false),
          dirHeld: new Array<boolean>(DIRECTIONS.length).fill(false),
          dirNextRepeat: new Array<number>(DIRECTIONS.length).fill(0),
          suppressedDir: new Array<boolean>(DIRECTIONS.length).fill(false),
          seen: true,
        };
        this.pads.set(index, state);
      } else {
        state.seen = true;
      }

      // Action buttons: edge-triggered, never repeat while held.
      for (let b = 0; b < BUTTON_MAP.length; b++) {
        const [btnIndex, key] = BUTTON_MAP[b]!;
        const down = isPressed(pad.buttons, btnIndex);
        if (isNew) {
          state.buttons[b] = down;
          continue;
        }
        if (down && !state.buttons[b]) {
          if (!out) out = [];
          out.push({ key, shift: false });
        }
        state.buttons[b] = down;
      }

      // Directions: D-pad OR left stick (with hysteresis), immediate press + repeat.
      for (let d = 0; d < DIRECTIONS.length; d++) {
        const def = DIRECTIONS[d]!;
        const axisVal = readAxis(pad.axes, def.axis) * def.sign;
        // A thumb never pushes quite straight: only the way the stick leans most counts.
        const across = Math.abs(readAxis(pad.axes, def.axis === 0 ? 1 : 0));
        const stickActive = state.stick[d]
          ? axisVal >= DEADZONE_OFF && across <= axisVal + AXIS_SLACK
          : axisVal >= DEADZONE_ON && axisVal >= across;
        state.stick[d] = stickActive;
        const down = isPressed(pad.buttons, def.button) || stickActive;

        if (isNew) {
          state.dirHeld[d] = down;
          state.suppressedDir[d] = down;
          continue;
        }

        if (!down) {
          state.dirHeld[d] = false;
          state.suppressedDir[d] = false;
          continue;
        }

        // Held since the pad appeared: wait for a release before firing.
        if (state.suppressedDir[d]) continue;

        if (!state.dirHeld[d]) {
          state.dirHeld[d] = true;
          state.dirNextRepeat[d] = now + REPEAT_DELAY_MS;
          if (!out) out = [];
          out.push({ key: def.key, shift: false });
        } else if (now >= state.dirNextRepeat[d]!) {
          const next = state.dirNextRepeat[d]! + REPEAT_INTERVAL_MS;
          state.dirNextRepeat[d] = now >= next ? now + REPEAT_INTERVAL_MS : next;
          if (!out) out = [];
          out.push({ key: def.key, shift: false });
        }
      }
    }

    if (this.pads.size > 0) {
      for (const [id, state] of this.pads) {
        if (!state.seen) this.pads.delete(id);
      }
    }

    if (out && out.length > 0) {
      this._active = true;
      return out;
    }
    return EMPTY_KEYS;
  }
}

/** Factory wired to `navigator.getGamepads()`. */
export function createGamepads(): Gamepads {
  return new Gamepads(readNavigatorGamepads);
}

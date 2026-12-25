import { afterEach, describe, expect, it } from 'vitest';
import { Gamepads, createGamepads, readNavigatorGamepads } from '../../src/input/gamepad';

interface PadConfig {
  index?: number;
  connected?: boolean;
  mapping?: GamepadMappingType;
  pressed?: readonly number[];
  axes?: readonly number[];
  buttonCount?: number;
}

function makePad(config: PadConfig = {}): Gamepad {
  const count = config.buttonCount ?? 16;
  const pressedSet = new Set(config.pressed ?? []);
  const buttons: GamepadButton[] = Array.from({ length: count }, (_, i) => ({
    pressed: pressedSet.has(i),
    touched: pressedSet.has(i),
    value: pressedSet.has(i) ? 1 : 0,
  }));
  return {
    id: `pad-${config.index ?? 0}`,
    index: config.index ?? 0,
    connected: config.connected ?? true,
    mapping: config.mapping ?? 'standard',
    axes: [...(config.axes ?? [0, 0, 0, 0])],
    buttons,
    timestamp: 0,
    hapticActuators: [],
    vibrationActuator: null as unknown as GamepadHapticActuator,
  } as Gamepad;
}

describe('Gamepads', () => {
  const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  afterEach(() => {
    if (origNavigator) Object.defineProperty(globalThis, 'navigator', origNavigator);
    else delete (globalThis as { navigator?: Navigator }).navigator;
  });

  it('maps standard buttons and D-pad to game keys, with action buttons firing once per press', () => {
    let pads: (Gamepad | null)[] = [makePad()];
    const gp = new Gamepads(() => pads);
    expect(gp.active).toBe(false);
    expect(gp.poll(0)).toEqual([]);

    const cases: readonly (readonly [number, string])[] = [
      [0, 'Enter'],
      [1, 'Escape'],
      [2, 'r'],
      [3, ' '],
      [4, '['],
      [5, ']'],
      [9, 'Pause'],
      [12, 'ArrowUp'],
      [13, 'ArrowDown'],
      [14, 'ArrowLeft'],
      [15, 'ArrowRight'],
    ];

    let t = 100;
    for (const [btn, expected] of cases) {
      pads = [makePad({ pressed: [btn] })];
      expect(gp.poll(t)).toEqual([{ key: expected, shift: false }]);
      expect(gp.active).toBe(true);

      // Action buttons must never repeat while held.
      if (btn < 12) {
        expect(gp.poll(t + 500)).toEqual([]);
        expect(gp.poll(t + 1000)).toEqual([]);
      }

      pads = [makePad()];
      expect(gp.poll(t + 1100)).toEqual([]);
      t += 1200;
    }

    gp.idle();
    expect(gp.active).toBe(false);
  });

  it('repeats D-pad and left stick after 350 ms and then every 110 ms', () => {
    let pads: (Gamepad | null)[] = [makePad()];
    const gp = new Gamepads(() => pads);
    gp.poll(0);

    // D-pad Right
    pads = [makePad({ pressed: [15] })];
    expect(gp.poll(100)).toEqual([{ key: 'ArrowRight', shift: false }]);
    expect(gp.poll(449)).toEqual([]);
    expect(gp.poll(450)).toEqual([{ key: 'ArrowRight', shift: false }]);
    expect(gp.poll(559)).toEqual([]);
    expect(gp.poll(560)).toEqual([{ key: 'ArrowRight', shift: false }]);
    expect(gp.poll(670)).toEqual([{ key: 'ArrowRight', shift: false }]);

    // Release resets repeat timer
    pads = [makePad()];
    expect(gp.poll(700)).toEqual([]);

    // Left stick Up
    pads = [makePad({ axes: [0, -0.8] })];
    expect(gp.poll(800)).toEqual([{ key: 'ArrowUp', shift: false }]);
    expect(gp.poll(1149)).toEqual([]);
    expect(gp.poll(1150)).toEqual([{ key: 'ArrowUp', shift: false }]);
    expect(gp.poll(1260)).toEqual([{ key: 'ArrowUp', shift: false }]);
  });

  it('applies a 0.5 dead zone with hysteresis on the left stick', () => {
    let pads: (Gamepad | null)[] = [makePad()];
    const gp = new Gamepads(() => pads);
    gp.poll(0);

    // Below 0.5 does not trigger
    pads = [makePad({ axes: [0.49, 0] })];
    expect(gp.poll(10)).toEqual([]);

    // At 0.5 engages
    pads = [makePad({ axes: [0.5, 0] })];
    expect(gp.poll(20)).toEqual([{ key: 'ArrowRight', shift: false }]);

    // Dropping to 0.40 stays engaged due to hysteresis, so repeat still fires at 370 ms
    pads = [makePad({ axes: [0.4, 0] })];
    expect(gp.poll(370)).toEqual([{ key: 'ArrowRight', shift: false }]);

    // Dropping below hysteresis release threshold releases the direction
    pads = [makePad({ axes: [0.3, 0] })];
    expect(gp.poll(400)).toEqual([]);

    // Back to 0.45 must not re-engage (must cross 0.5 again)
    pads = [makePad({ axes: [0.45, 0] })];
    expect(gp.poll(420)).toEqual([]);

    // Crossing -0.5 triggers ArrowLeft
    pads = [makePad({ axes: [-0.5, 0] })];
    expect(gp.poll(440)).toEqual([{ key: 'ArrowLeft', shift: false }]);
  });

  it('follows the way the stick leans most, so a push that is not quite straight stays one direction', () => {
    let pads: (Gamepad | null)[] = [makePad()];
    const gp = new Gamepads(() => pads);
    const lean = (x: number, y: number, now: number): string[] => {
      pads = [makePad({ axes: [x, y] })];
      return gp.poll(now).map(({ key }) => key);
    };
    lean(0, 0, 0);
    expect(lean(0.6, 0.3, 10)).toEqual(['ArrowRight']);
    expect(lean(0.85, 0.52, 20)).toEqual([]);
    expect(lean(0.85, 0.52, 370)).toEqual(['ArrowRight']);
    // Rolled on to straight down, trembling around the diagonal on the way.
    expect(lean(0.68, 0.72, 380)).toEqual(['ArrowDown']);
    expect(lean(0.72, 0.68, 390)).toEqual([]);
    expect(lean(0.68, 0.72, 400)).toEqual([]);
    expect(lean(0.3, 0.95, 410)).toEqual([]);
    expect(lean(0, 0, 420)).toEqual([]);
  });

  it('ignores buttons and directions already held when the pad first appears until released once', () => {
    let pads: (Gamepad | null)[] = [makePad({ pressed: [0, 14], axes: [0, 0.9] })];
    const gp = new Gamepads(() => pads);

    expect(gp.poll(0)).toEqual([]);
    expect(gp.poll(500)).toEqual([]);
    expect(gp.active).toBe(false);

    // Release all
    pads = [makePad()];
    expect(gp.poll(600)).toEqual([]);

    // Now pressing fires normally
    pads = [makePad({ pressed: [0, 14], axes: [0, 0.9] })];
    expect(gp.poll(700)).toEqual([
      { key: 'Enter', shift: false },
      { key: 'ArrowDown', shift: false },
      { key: 'ArrowLeft', shift: false },
    ]);
    expect(gp.active).toBe(true);
  });

  it('leaves nothing stuck when a pad is unplugged while a button or direction is held', () => {
    let pads: (Gamepad | null)[] = [makePad()];
    const gp = new Gamepads(() => pads);
    gp.poll(0);

    pads = [makePad({ pressed: [0, 15] })];
    expect(gp.poll(100)).toEqual([
      { key: 'Enter', shift: false },
      { key: 'ArrowRight', shift: false },
    ]);

    // Unplug while held
    pads = [null];
    expect(gp.poll(500)).toEqual([]);
    expect(gp.poll(700)).toEqual([]);

    // Re-plugging with button still held does not fire until released
    pads = [makePad({ pressed: [0, 15] })];
    expect(gp.poll(800)).toEqual([]);
    expect(gp.poll(1200)).toEqual([]);
  });

  it('supports multiple gamepads simultaneously with independent state', () => {
    let pads: (Gamepad | null)[] = [makePad({ index: 0 }), makePad({ index: 1 })];
    const gp = new Gamepads(() => pads);
    gp.poll(0);

    pads = [makePad({ index: 0, pressed: [0] }), makePad({ index: 1, pressed: [12] })];
    expect(gp.poll(100)).toEqual([
      { key: 'Enter', shift: false },
      { key: 'ArrowUp', shift: false },
    ]);

    // Pad 1 repeats at 450 ms while Pad 0 presses X
    pads = [makePad({ index: 0, pressed: [0, 2] }), makePad({ index: 1, pressed: [12] })];
    expect(gp.poll(450)).toEqual([
      { key: 'r', shift: false },
      { key: 'ArrowUp', shift: false },
    ]);
  });

  it('handles non-standard mappings and missing/broken entries without crashing', () => {
    const broken = {
      index: 0,
      connected: true,
      mapping: '' as GamepadMappingType,
      buttons: [undefined, { pressed: true }, null] as unknown as readonly GamepadButton[],
      axes: [Number.NaN, Number.POSITIVE_INFINITY],
    } as unknown as Gamepad;

    let pads: (Gamepad | null)[] = [makePad({ index: 0, mapping: '', buttonCount: 2, axes: [] })];
    const gp = new Gamepads(() => pads);
    expect(() => gp.poll(0)).not.toThrow();

    pads = [broken];
    expect(gp.poll(100)).toEqual([{ key: 'Escape', shift: false }]);

    // Pad with completely missing buttons/axes arrays
    const empty = { index: 2, connected: true, mapping: '' } as unknown as Gamepad;
    pads = [empty];
    expect(() => gp.poll(200)).not.toThrow();
  });

  it('reads navigator.getGamepads safely when missing or blocked by permissions policy and allocates nothing when idle', () => {
    // Missing navigator.getGamepads
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
    });
    expect(readNavigatorGamepads()).toEqual([]);

    // Throwing navigator.getGamepads (e.g. iframe Permissions-Policy)
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        getGamepads: () => {
          throw new DOMException('Blocked by permissions policy', 'SecurityError');
        },
      },
      configurable: true,
    });
    const gp = createGamepads();
    const first = gp.poll(0);
    const second = gp.poll(16);
    expect(first).toEqual([]);
    expect(second).toBe(first);
  });
});

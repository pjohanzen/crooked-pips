import type { Player } from './player';

/** A standard gamepad behind a stubbed `navigator.getGamepads`. */

const BUTTONS = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;
export type PadButton = keyof typeof BUTTONS;

interface StubPad {
  index: number;
  connected: boolean;
  axes: number[];
  buttons: { pressed: boolean; touched: boolean; value: number }[];
}
interface PadWindow {
  pads: (StubPad | null)[];
}

/** Plugs in gamepad number `index`, with nothing pressed. */
export async function plugPad(p: Player, index = 0): Promise<void> {
  await p.page.evaluate((i) => {
    const w = window as unknown as PadWindow;
    w.pads ??= [null, null, null, null];
    w.pads[i] = {
      index: i,
      connected: true,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [...w.pads], configurable: true });
  }, index);
  await p.wait(100);
}

export const unplugPad = (p: Player, index = 0): Promise<void> =>
  p.page.evaluate((i) => {
    const w = window as unknown as PadWindow;
    w.pads[i]!.connected = false;
    w.pads[i] = null;
  }, index);

const hold = (p: Player, button: PadButton, down: boolean, index: number): Promise<void> =>
  p.page.evaluate(
    ([i, b, d]) => {
      Object.assign((window as unknown as PadWindow).pads[i]!.buttons[b]!, { pressed: d, touched: d, value: d ? 1 : 0 });
    },
    [index, BUTTONS[button], down] as const,
  );

/** Holds a button for `ms`, then lets go and waits. */
export async function press(p: Player, button: PadButton, settle = 200, ms = 70, index = 0): Promise<void> {
  await hold(p, button, true, index);
  await p.wait(ms);
  await hold(p, button, false, index);
  await p.wait(settle);
}

/** Several short presses, written as in `'DOWN DOWN A'`. */
export async function presses(p: Player, buttons: string, settle = 130): Promise<void> {
  for (const button of buttons.split(' ')) await press(p, button as PadButton, settle);
}

export const stick = (p: Player, x: number, y: number): Promise<void> =>
  p.page.evaluate(([ax, ay]) => {
    (window as unknown as PadWindow).pads[0]!.axes = [ax, ay, 0, 0];
  }, [x, y] as const);

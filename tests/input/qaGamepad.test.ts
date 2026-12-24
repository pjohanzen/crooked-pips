import { describe, expect, it } from 'vitest';
import { Gamepads } from '../../src/input/gamepad';

interface FakePad {
  index: number;
  connected: boolean;
  mapping: string;
  axes: number[];
  buttons: { pressed: boolean }[];
}
const pad = (index = 0, held: number[] = [], axes = [0, 0]): FakePad => ({
  index,
  connected: true,
  mapping: 'standard',
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i) })),
});

function rig(): { show: (...pads: (FakePad | null)[]) => void; keys: (now: number) => string[] } {
  let pads: (FakePad | null)[] = [];
  const poller = new Gamepads(() => pads as unknown as (Gamepad | null)[]);
  return { show: (...next) => (pads = next), keys: (now) => poller.poll(now).map((k) => k.key) };
}

describe('QA: gamepad', () => {
  it('stays silent when a held pad vanishes and comes back at another index', () => {
    const { show, keys } = rig();
    show(pad());
    keys(0);
    show(pad(0, [2, 15]));
    expect(keys(16)).toEqual(['r', 'ArrowRight']);
    show(null, null);
    expect(keys(32)).toEqual([]);
    show(null, pad(1, [2, 15]));
    for (let t = 48; t < 2000; t += 16) expect(keys(t)).toEqual([]);
    show(null, pad(1));
    keys(2000);
    show(null, pad(1, [2]));
    expect(keys(2016)).toEqual(['r']);
  });

  it('presses once whether the browser hands out snapshots or one live object', () => {
    const { show, keys } = rig();
    const live = pad();
    show(live);
    keys(0);
    live.buttons[0]!.pressed = true;
    expect(keys(16)).toEqual(['Enter']);
    expect(keys(32)).toEqual([]);
    live.buttons[0]!.pressed = false;
    keys(48);
    live.buttons[0]!.pressed = true;
    expect(keys(64)).toEqual(['Enter']);
  });

  it('gives one repeat, not a burst, after a minute in the background', () => {
    const { show, keys } = rig();
    show(pad());
    keys(0);
    show(pad(0, [13]));
    expect(keys(16)).toEqual(['ArrowDown']);
    expect(keys(60_000)).toEqual(['ArrowDown']);
    expect(keys(60_016)).toEqual([]);
    expect(keys(60_109)).toEqual([]);
    expect(keys(60_110)).toEqual(['ArrowDown']);
  });

  it('counts stick and D-pad in one direction as one press', () => {
    const { show, keys } = rig();
    show(pad());
    keys(0);
    show(pad(0, [15], [1, 0]));
    expect(keys(16)).toEqual(['ArrowRight']);
    show(pad(0, [], [1, 0]));
    expect(keys(32)).toEqual([]);
  });

  it('ignores drift, broken axes and empty slots', () => {
    const { show, keys } = rig();
    show(null, pad(1));
    keys(0);
    let t = 0;
    for (const axes of [[0.3, -0.45], [NaN, NaN], [Infinity, -Infinity], [], [-0.49, 0.49]]) {
      show(null, pad(1, [], axes), null);
      expect(keys((t += 500))).toEqual([]);
    }
  });
});

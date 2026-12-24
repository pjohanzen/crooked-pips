import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ChimeKind, type Mood, type SfxName, SoundEngine } from '../../src/audio/soundEngine';
import type { CanvasHost } from '../../src/render/canvasHost';
import { Input } from '../../src/render/input';

interface ParamCall {
  method: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime' | 'setTargetAtTime';
  value: number;
  time: number;
}

class MockParam {
  value = 1;
  readonly calls: ParamCall[] = [];

  setValueAtTime(value: number, time: number): void {
    this.value = value;
    this.calls.push({ method: 'setValueAtTime', value, time });
  }

  linearRampToValueAtTime(value: number, time: number): void {
    this.calls.push({ method: 'linearRampToValueAtTime', value, time });
  }

  exponentialRampToValueAtTime(value: number, time: number): void {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(`Invalid exponential ramp target: ${value}`);
    }
    this.calls.push({ method: 'exponentialRampToValueAtTime', value, time });
  }

  setTargetAtTime(value: number, time: number): void {
    this.calls.push({ method: 'setTargetAtTime', value, time });
  }
}

class MockNode {
  readonly connectedTo: MockNode[] = [];
  connect(dest: MockNode): MockNode {
    this.connectedTo.push(dest);
    return dest;
  }
}

class MockGainNode extends MockNode {
  readonly gain = new MockParam();
}

class MockBiquadFilterNode extends MockNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new MockParam();
  readonly Q = new MockParam();
}

class MockCompressorNode extends MockNode {
  readonly threshold = new MockParam();
  readonly knee = new MockParam();
  readonly ratio = new MockParam();
  readonly attack = new MockParam();
  readonly release = new MockParam();
}

class MockOscillatorNode extends MockNode {
  type: OscillatorType = 'sine';
  readonly frequency = new MockParam();
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class MockBufferSourceNode extends MockNode {
  buffer: MockAudioBuffer | null = null;
  startedAt: number | null = null;
  duration: number | null = null;

  start(when = 0, _offset?: number, duration?: number): void {
    this.startedAt = when;
    this.duration = duration ?? null;
  }
}

class MockAudioBuffer {
  private readonly data: Float32Array;
  constructor(length: number) {
    this.data = new Float32Array(length);
  }
  getChannelData(_ch: number): Float32Array {
    return this.data;
  }
}

type MockState = AudioContextState | 'interrupted';

class MockAudioContext {
  state: MockState = 'running';
  currentTime = 0;
  readonly sampleRate = 44100;
  readonly destination = new MockNode();
  readonly oscillators: MockOscillatorNode[] = [];
  readonly bufferSources: MockBufferSourceNode[] = [];
  readonly gains: MockGainNode[] = [];
  readonly filters: MockBiquadFilterNode[] = [];
  readonly compressors: MockCompressorNode[] = [];
  resumeCalls = 0;
  suspendCalls = 0;
  resumeImpl: () => Promise<void> = () => {
    this.state = 'running';
    return Promise.resolve();
  };
  suspendImpl: () => Promise<void> = () => {
    this.state = 'suspended';
    return Promise.resolve();
  };

  createOscillator(): MockOscillatorNode {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createBufferSource(): MockBufferSourceNode {
    const node = new MockBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }

  createGain(): MockGainNode {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }

  createBiquadFilter(): MockBiquadFilterNode {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createDynamicsCompressor(): MockCompressorNode {
    const node = new MockCompressorNode();
    this.compressors.push(node);
    return node;
  }

  createBuffer(_channels: number, length: number, _sampleRate: number): MockAudioBuffer {
    return new MockAudioBuffer(length);
  }

  resume(): Promise<void> {
    this.resumeCalls++;
    return this.resumeImpl();
  }

  suspend(): Promise<void> {
    this.suspendCalls++;
    return this.suspendImpl();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
}

interface AudioGlobals {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  document?: Document;
}

const ALL_SFX: readonly SfxName[] = [
  'hover',
  'click',
  'denied',
  'rattle',
  'land',
  'lock',
  'unlock',
  'cheat',
  'coin',
  'crit',
  'shatter',
  'curse',
  'relic',
  'buy',
  'jam',
  'heart',
  'clear',
  'bust',
  'victory',
  'audit',
  'unlock_feat',
  'goal_break',
  'tick',
  'forge',
  'heat',
  'bribe',
  'skip',
  'stash',
];

const ALL_KINDS: readonly ChimeKind[] = ['pips', 'mult', 'xmult'];
const ALL_MOODS: readonly Mood[] = ['menu', 'table', 'deep', 'boss', 'shop'];

/** Verifies every path from `source` to `dest` passes through `lowpass` before `limiter`. */
function reachesOnlyThroughMaster(
  source: MockNode,
  dest: MockNode,
  lowpass: MockBiquadFilterNode,
  limiter: MockCompressorNode,
): boolean {
  let reachedDest = false;
  const dfs = (node: MockNode, seenLowpass: boolean, seenLimiter: boolean): boolean => {
    if (node === dest) {
      reachedDest = true;
      return seenLowpass && seenLimiter;
    }
    const nextLowpass = seenLowpass || node === lowpass;
    const nextLimiter = seenLimiter || (nextLowpass && node === limiter);
    if (node.connectedTo.length === 0) return false;
    for (const next of node.connectedTo) {
      if (!dfs(next, nextLowpass, nextLimiter)) return false;
    }
    return true;
  };
  return dfs(source, false, false) && reachedDest;
}

describe('SoundEngine', () => {
  const globals = globalThis as AudioGlobals;
  const origAudioContext = globals.AudioContext;
  const origWebkit = globals.webkitAudioContext;
  const origDocument = globals.document;
  const engines: SoundEngine[] = [];

  afterEach(() => {
    for (const e of engines) e.dispose();
    engines.length = 0;
    vi.useRealTimers();
    if (origAudioContext === undefined) delete globals.AudioContext;
    else globals.AudioContext = origAudioContext;
    if (origWebkit === undefined) delete globals.webkitAudioContext;
    else globals.webkitAudioContext = origWebkit;
    if (origDocument === undefined) delete globals.document;
    else globals.document = origDocument;
  });

  function installMock(options?: {
    webkitOnly?: boolean;
    initialState?: MockState;
    hidden?: boolean;
    onCreate?: (ctx: MockAudioContext) => void;
  }): {
    getCtx: () => MockAudioContext;
    setHidden: (hidden: boolean) => void;
    fireVisibility: () => void;
  } {
    let instance: MockAudioContext | null = null;
    let hidden = options?.hidden ?? false;
    const listeners = new Map<string, Set<() => void>>();

    class HarnessContext extends MockAudioContext {
      constructor() {
        super();
        if (options?.initialState) this.state = options.initialState;
        options?.onCreate?.(this);
        instance = this;
      }
    }

    if (options?.webkitOnly) {
      delete globals.AudioContext;
      globals.webkitAudioContext = HarnessContext as unknown as typeof AudioContext;
    } else {
      globals.AudioContext = HarnessContext as unknown as typeof AudioContext;
      delete globals.webkitAudioContext;
    }

    globals.document = {
      get hidden() {
        return hidden;
      },
      addEventListener: (type: string, fn: () => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, fn: () => void) => {
        listeners.get(type)?.delete(fn);
      },
    } as unknown as Document;

    return {
      getCtx: () => {
        if (!instance) throw new Error('AudioContext not constructed');
        return instance;
      },
      setHidden: (next: boolean) => {
        hidden = next;
      },
      fireVisibility: () => {
        for (const fn of listeners.get('visibilitychange') ?? []) fn();
      },
    };
  }

  function makeEngine(): { engine: SoundEngine; ctx: MockAudioContext } {
    vi.useFakeTimers();
    const { getCtx } = installMock();
    const engine = new SoundEngine();
    engines.push(engine);
    engine.unlock();
    return { engine, ctx: getCtx() };
  }

  it('never throws for any play() name or chime 0..200 with every kind', () => {
    const { engine } = makeEngine();
    for (const sfx of ALL_SFX) {
      expect(() => engine.play(sfx)).not.toThrow();
    }
    for (const kind of ALL_KINDS) {
      for (let i = 0; i <= 200; i++) {
        expect(() => engine.chime(i, kind)).not.toThrow();
      }
    }
  });

  it('keeps every cascade oscillator at or below 1320 Hz, sweeps included, with at most 12 ladder steps', () => {
    const { engine, ctx } = makeEngine();
    const leadPitches: number[] = [];

    for (let i = 0; i <= 200; i++) {
      for (const kind of ALL_KINDS) {
        const before = ctx.oscillators.length;
        engine.chime(i, kind);
        if (kind === 'pips') {
          leadPitches.push(ctx.oscillators[before]!.frequency.calls[0]!.value);
        }
        for (let o = before; o < ctx.oscillators.length; o++) {
          for (const call of ctx.oscillators[o]!.frequency.calls) {
            expect(call.value, `chime(${i}, ${kind}) exceeded 1320 Hz`).toBeLessThanOrEqual(1320);
          }
        }
      }
    }

    const distinct = new Set(leadPitches.map((p) => Math.round(p * 100)));
    expect(distinct.size).toBeLessThanOrEqual(12);
    expect(distinct.size).toBe(12);

    // Strictly ascending through the 12 steps and never falls before the top.
    for (let i = 1; i < 12; i++) {
      expect(leadPitches[i]!).toBeGreaterThan(leadPitches[i - 1]!);
    }
    // Stays at the top pitch from step 12 onward.
    const topPitch = leadPitches[11]!;
    for (let i = 12; i <= 200; i++) {
      expect(leadPitches[i]!).toBeCloseTo(topPitch, 6);
    }
  });

  it('keeps xmult bass growing with a cap and routes every source only through master LPF -> gain -> limiter', () => {
    const { engine, ctx } = makeEngine();

    // Check xmult bass grows and caps.
    const bassPeak = (step: number): number => {
      const before = ctx.gains.length;
      const beforeOsc = ctx.oscillators.length;
      engine.chime(step, 'xmult');
      const bassOsc = ctx.oscillators.slice(beforeOsc).find((o) => o.type === 'sine')!;
      const env = bassOsc.connectedTo[0] as MockGainNode;
      expect(ctx.gains.slice(before)).toContain(env);
      return env.gain.calls.find((c) => c.method === 'linearRampToValueAtTime')!.value;
    };
    const p0 = bassPeak(0);
    const p5 = bassPeak(5);
    const p50 = bassPeak(50);
    const p200 = bassPeak(200);
    expect(p5).toBeGreaterThan(p0);
    expect(p50).toBeGreaterThan(p5);
    expect(p200).toBe(p50);
    expect(p200).toBeLessThanOrEqual(0.85);

    // Master chain structure.
    const masterFilter = ctx.filters[0]!;
    const limiter = ctx.compressors[0]!;
    expect(masterFilter.type).toBe('lowpass');
    expect(masterFilter.frequency.value).toBeGreaterThanOrEqual(2800);
    expect(masterFilter.frequency.value).toBeLessThanOrEqual(3600);
    expect(masterFilter.Q.value).toBeLessThanOrEqual(1);
    expect(limiter.connectedTo).toEqual([ctx.destination]);

    // Trigger every SFX, chimes, testSound, and every music mood.
    for (const sfx of ALL_SFX) engine.play(sfx);
    engine.testSound();
    for (const mood of ALL_MOODS) {
      engine.setMood(mood);
      ctx.currentTime += 0.25;
      vi.advanceTimersByTime(80);
    }

    expect(ctx.oscillators.length).toBeGreaterThan(0);
    expect(ctx.bufferSources.length).toBeGreaterThan(0);

    for (const osc of ctx.oscillators) {
      expect(reachesOnlyThroughMaster(osc, ctx.destination, masterFilter, limiter)).toBe(true);
    }
    for (const src of ctx.bufferSources) {
      expect(reachesOnlyThroughMaster(src, ctx.destination, masterFilter, limiter)).toBe(true);
    }
  });

  it('keeps previously shrill sounds (hover, click, lock, shatter, forge, heat) below 2500 Hz', () => {
    const { engine, ctx } = makeEngine();
    const targets: readonly SfxName[] = ['hover', 'click', 'lock', 'shatter', 'forge', 'heat'];

    for (const sfx of targets) {
      const o0 = ctx.oscillators.length;
      const f0 = ctx.filters.length;
      engine.play(sfx);
      for (let i = o0; i < ctx.oscillators.length; i++) {
        for (const call of ctx.oscillators[i]!.frequency.calls) {
          expect(call.value, `${sfx} oscillator above 2500 Hz`).toBeLessThanOrEqual(2500);
        }
      }
      for (let i = f0; i < ctx.filters.length; i++) {
        expect(ctx.filters[i]!.frequency.value, `${sfx} filter above 2500 Hz`).toBeLessThanOrEqual(2500);
      }
    }
  });

  it('plays a short filtered-noise rattle and a double-tap wooden land thud', () => {
    const { engine, ctx } = makeEngine();

    const o0 = ctx.oscillators.length;
    const b0 = ctx.bufferSources.length;
    engine.play('rattle');
    expect(ctx.oscillators.length - o0).toBe(0);
    expect(ctx.bufferSources.length - b0).toBeGreaterThanOrEqual(3);

    const o1 = ctx.oscillators.length;
    const b1 = ctx.bufferSources.length;
    engine.play('land');
    const landOscs = ctx.oscillators.slice(o1);
    const landNoise = ctx.bufferSources.slice(b1);
    expect(landOscs).toHaveLength(2);
    expect(landNoise).toHaveLength(2);
    expect(landOscs[1]!.startedAt!).toBeGreaterThan(landOscs[0]!.startedAt!);
  });

  it('handles unlock with webkitAudioContext, suspended, Safari interrupted, rejecting/hanging resume, rapid calls, and visibility changes', async () => {
    vi.useFakeTimers();

    // 1. webkitAudioContext fallback + starts suspended
    {
      const env = installMock({ webkitOnly: true, initialState: 'suspended' });
      const engine = new SoundEngine();
      engines.push(engine);
      expect(() => engine.unlock()).not.toThrow();
      const ctx = env.getCtx();
      expect(ctx.resumeCalls).toBe(1);
      expect(ctx.state).toBe('running');
      await Promise.resolve();

      // Safari 'interrupted' state
      ctx.state = 'interrupted';
      engine.unlock();
      expect(ctx.resumeCalls).toBe(2);
      expect(ctx.state).toBe('running');
      await Promise.resolve();

      // Hidden tab suspends; returning resumes
      env.setHidden(true);
      env.fireVisibility();
      expect(ctx.suspendCalls).toBe(1);
      expect(ctx.state).toBe('suspended');
      await Promise.resolve();

      env.setHidden(false);
      env.fireVisibility();
      expect(ctx.resumeCalls).toBe(3);
      expect(ctx.state).toBe('running');
    }

    // 2. resume() rejects without unhandled rejection
    {
      const env = installMock({
        initialState: 'suspended',
        onCreate: (ctx) => {
          ctx.resumeImpl = () => Promise.reject(new Error('not allowed'));
        },
      });
      const engine = new SoundEngine();
      engines.push(engine);
      expect(() => engine.unlock()).not.toThrow();
      await Promise.resolve();
      expect(env.getCtx().resumeCalls).toBe(1);
      // Subsequent gesture after rejection can retry cleanly.
      engine.unlock();
      await Promise.resolve();
      expect(env.getCtx().resumeCalls).toBe(2);
    }

    // 3. resume() never settles + rapid calls in quick succession
    {
      const env = installMock({
        initialState: 'suspended',
        onCreate: (ctx) => {
          ctx.resumeImpl = () => new Promise<void>(() => {});
        },
      });
      const engine = new SoundEngine();
      engines.push(engine);
      engine.unlock();
      engine.unlock();
      engine.unlock();
      expect(env.getCtx().resumeCalls).toBe(1);

      // After cooldown, a later gesture may retry.
      vi.advanceTimersByTime(250);
      engine.unlock();
      expect(env.getCtx().resumeCalls).toBe(2);
    }
  });

  it('plays testSound, unlocks audio, and prevents piling up when pressed rapidly', () => {
    vi.useFakeTimers();
    const { getCtx } = installMock({ initialState: 'suspended' });
    const engine = new SoundEngine();
    engines.push(engine);

    engine.testSound();
    const ctx = getCtx();
    expect(ctx.state).toBe('running');
    const oscCount = ctx.oscillators.length;
    const noiseCount = ctx.bufferSources.length;
    expect(oscCount).toBeGreaterThanOrEqual(8);
    expect(noiseCount).toBeGreaterThanOrEqual(6);

    // Pressing many times quickly must not pile up sound.
    for (let i = 0; i < 10; i++) engine.testSound();
    expect(ctx.oscillators.length).toBe(oscCount);
    expect(ctx.bufferSources.length).toBe(noiseCount);

    // Once the phrase finishes, it can play again.
    ctx.currentTime += 1.0;
    engine.testSound();
    expect(ctx.oscillators.length).toBeGreaterThan(oscCount);
  });

  it('produces no sound while muted', () => {
    const { engine, ctx } = makeEngine();
    engine.configure(0.8, 0.5, true);
    ctx.oscillators.length = 0;
    ctx.bufferSources.length = 0;

    for (const sfx of ALL_SFX) engine.play(sfx);
    engine.chime(0, 'pips');
    engine.chime(5, 'mult');
    engine.chime(12, 'xmult');
    engine.testSound();
    ctx.currentTime = 0.5;
    vi.advanceTimersByTime(200);

    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.bufferSources).toHaveLength(0);
  });

  it('counts touchstart and touchend as unlock gestures in Input', () => {
    const canvasListeners = new Map<string, (() => void)[]>();
    const fakeCanvas = {
      addEventListener: (type: string, fn: () => void) => {
        const list = canvasListeners.get(type) ?? [];
        list.push(fn);
        canvasListeners.set(type, list);
      },
      setPointerCapture: vi.fn(),
    };
    const fakeHost = {
      canvas: fakeCanvas,
      toLogical: (x: number, y: number) => ({ x, y }),
    } as unknown as CanvasHost;

    const origWindow = globalThis.window;
    globalThis.window = {
      addEventListener: vi.fn(),
    } as unknown as Window & typeof globalThis;

    try {
      const onGesture = vi.fn();
      new Input(fakeHost, onGesture);
      expect(canvasListeners.get('touchstart')?.length).toBe(1);
      expect(canvasListeners.get('touchend')?.length).toBe(1);
      canvasListeners.get('touchstart')![0]!();
      canvasListeners.get('touchend')![0]!();
      expect(onGesture).toHaveBeenCalledTimes(2);
    } finally {
      if (origWindow === undefined) delete (globalThis as { window?: Window }).window;
      else globalThis.window = origWindow;
    }
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ChimeKind, type Mood, type SfxName, SoundEngine } from '../../src/audio/soundEngine';

// -----------------------------------------------------------------------------------------------
// Fake Web Audio API
// -----------------------------------------------------------------------------------------------

interface ParamCall {
  method: 'setValueAtTime' | 'linearRampToValueAtTime' | 'exponentialRampToValueAtTime' | 'setTargetAtTime';
  value: number;
  time: number;
  timeConstant?: number;
}

class FakeAudioParam {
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
      throw new RangeError(`exponentialRampToValueAtTime requires positive finite value, got ${value}`);
    }
    this.calls.push({ method: 'exponentialRampToValueAtTime', value, time });
  }

  setTargetAtTime(value: number, time: number, timeConstant: number): void {
    this.calls.push({ method: 'setTargetAtTime', value, time, timeConstant });
  }
}

class FakeNode {
  readonly connectedTo: FakeNode[] = [];
  connect(dest: FakeNode): FakeNode {
    this.connectedTo.push(dest);
    return dest;
  }
}

class FakeGainNode extends FakeNode {
  readonly gain = new FakeAudioParam();
}

class FakeBiquadFilterNode extends FakeNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new FakeAudioParam();
  readonly Q = new FakeAudioParam();
}

class FakeCompressorNode extends FakeNode {
  readonly threshold = new FakeAudioParam();
  readonly ratio = new FakeAudioParam();
}

class FakeOscillatorNode extends FakeNode {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeAudioParam();
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(when = 0): void {
    this.startedAt = when;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class FakeBufferSourceNode extends FakeNode {
  buffer: FakeAudioBuffer | null = null;
  startedAt: number | null = null;
  offset: number | null = null;
  duration: number | null = null;
  stoppedAt: number | null = null;

  start(when = 0, offset?: number, duration?: number): void {
    this.startedAt = when;
    this.offset = offset ?? null;
    this.duration = duration ?? null;
  }

  stop(when = 0): void {
    this.stoppedAt = when;
  }
}

class FakeAudioBuffer {
  private readonly channel: Float32Array;
  constructor(length: number) {
    this.channel = new Float32Array(length);
  }
  getChannelData(_ch: number): Float32Array {
    return this.channel;
  }
}

class FakeAudioContext {
  state: AudioContextState = 'running';
  currentTime = 0;
  readonly sampleRate = 44100;
  readonly destination = new FakeNode();
  readonly oscillators: FakeOscillatorNode[] = [];
  readonly bufferSources: FakeBufferSourceNode[] = [];
  readonly gains: FakeGainNode[] = [];
  readonly filters: FakeBiquadFilterNode[] = [];

  createOscillator(): FakeOscillatorNode {
    const osc = new FakeOscillatorNode();
    this.oscillators.push(osc);
    return osc;
  }

  createBufferSource(): FakeBufferSourceNode {
    const src = new FakeBufferSourceNode();
    this.bufferSources.push(src);
    return src;
  }

  createGain(): FakeGainNode {
    const g = new FakeGainNode();
    this.gains.push(g);
    return g;
  }

  createBiquadFilter(): FakeBiquadFilterNode {
    const f = new FakeBiquadFilterNode();
    this.filters.push(f);
    return f;
  }

  createDynamicsCompressor(): FakeCompressorNode {
    return new FakeCompressorNode();
  }

  createBuffer(_channels: number, length: number, _sampleRate: number): FakeAudioBuffer {
    return new FakeAudioBuffer(length);
  }

  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }

  suspend(): Promise<void> {
    this.state = 'suspended';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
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

const ALL_MOODS: readonly Mood[] = ['menu', 'table', 'deep', 'boss', 'shop'];

// -----------------------------------------------------------------------------------------------
// Tests
// -----------------------------------------------------------------------------------------------

describe('QA 4: soundEngine', () => {
  const origAudioContext = globalThis.AudioContext;
  const origDocument = globalThis.document;
  const createdEngines: SoundEngine[] = [];

  afterEach(() => {
    for (const engine of createdEngines) engine.dispose();
    createdEngines.length = 0;
    vi.useRealTimers();
    if (origAudioContext === undefined) {
      delete (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    } else {
      globalThis.AudioContext = origAudioContext;
    }
    if (origDocument === undefined) {
      delete (globalThis as { document?: Document }).document;
    } else {
      globalThis.document = origDocument;
    }
  });

  function installFakeAudio(): { getCtx: () => FakeAudioContext } {
    let instance: FakeAudioContext | null = null;
    class HarnessAudioContext extends FakeAudioContext {
      constructor() {
        super();
        instance = this;
      }
    }
    globalThis.AudioContext = HarnessAudioContext as unknown as typeof AudioContext;
    globalThis.document = {
      hidden: false,
      addEventListener: vi.fn(),
    } as unknown as Document;
    return {
      getCtx: () => {
        if (!instance) throw new Error('AudioContext was not constructed');
        return instance;
      },
    };
  }

  function makeUnlockedEngine(): { engine: SoundEngine; ctx: FakeAudioContext } {
    vi.useFakeTimers();
    const { getCtx } = installFakeAudio();
    const engine = new SoundEngine();
    createdEngines.push(engine);
    engine.unlock();
    return { engine, ctx: getCtx() };
  }

  it('never throws before a user gesture or when AudioContext is unavailable', () => {
    delete (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    const engine = new SoundEngine();
    createdEngines.push(engine);

    expect(() => engine.configure(0.8, 0.5, false)).not.toThrow();
    expect(() => engine.setMood('boss')).not.toThrow();
    expect(() => engine.chime(0, 'pips')).not.toThrow();
    expect(() => engine.chime(10, 'xmult')).not.toThrow();
    for (const sfx of ALL_SFX) {
      expect(() => engine.play(sfx)).not.toThrow();
    }
    // Calling unlock without AudioContext must safely no-op.
    expect(() => engine.unlock()).not.toThrow();
    expect(() => engine.dispose()).not.toThrow();
  });

  it('rises in pitch on consecutive cascade hits and resets on a new hand (hit 0)', () => {
    const { engine, ctx } = makeUnlockedEngine();

    const pitches: number[] = [];
    for (let hit = 0; hit < 20; hit++) {
      const before = ctx.oscillators.length;
      engine.chime(hit, 'pips');
      const osc = ctx.oscillators[before]!;
      const freq = osc.frequency.calls[0]!.value;
      pitches.push(freq);
    }

    // Strictly ascending through the entire ladder up to the B7 cap (hit 19).
    for (let i = 1; i < pitches.length; i++) {
      expect(pitches[i]!, `hit ${i} should be higher than hit ${i - 1}`).toBeGreaterThan(pitches[i - 1]!);
    }

    // Resetting for a new hand (index 0) returns to the exact starting pitch (C5 = 523.25 Hz).
    const beforeReset = ctx.oscillators.length;
    engine.chime(0, 'pips');
    const resetFreq = ctx.oscillators[beforeReset]!.frequency.calls[0]!.value;
    expect(resetFreq).toBeCloseTo(pitches[0]!, 6);
    expect(resetFreq).toBeCloseTo(440 * 2 ** ((72 - 69) / 12), 4);
  });

  it('plays a lower bass punch for xMult chimes', () => {
    const { engine, ctx } = makeUnlockedEngine();

    const before = ctx.oscillators.length;
    const beforeNoise = ctx.bufferSources.length;
    engine.chime(3, 'xmult');
    const addedOscs = ctx.oscillators.slice(before);
    const addedNoise = ctx.bufferSources.slice(beforeNoise);

    // Chime root is >= 523 Hz; xMult must add a low sine punch sweeping down (130 Hz -> 40 Hz).
    const bass = addedOscs.find((osc) => osc.type === 'sine');
    expect(bass).toBeDefined();
    const startFreq = bass!.frequency.calls.find((c) => c.method === 'setValueAtTime')!.value;
    const endFreq = bass!.frequency.calls.find((c) => c.method === 'exponentialRampToValueAtTime')!.value;
    expect(startFreq).toBeLessThan(200);
    expect(endFreq).toBeLessThan(startFreq);
    expect(endFreq).toBeGreaterThanOrEqual(20);
    expect(addedNoise.length).toBeGreaterThanOrEqual(1);
  });

  it('schedules no music notes when muted or musicVolume is 0', () => {
    const { engine, ctx } = makeUnlockedEngine();
    engine.configure(0.8, 0, false);
    ctx.oscillators.length = 0;
    ctx.bufferSources.length = 0;

    ctx.currentTime = 0.5;
    vi.advanceTimersByTime(200);
    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.bufferSources).toHaveLength(0);

    engine.configure(0.8, 0.5, true);
    ctx.currentTime = 1.0;
    vi.advanceTimersByTime(200);
    expect(ctx.oscillators).toHaveLength(0);
    expect(ctx.bufferSources).toHaveLength(0);
  });

  it.fails('DEFECT: muted or sfxVolume 0 still schedules audible SFX nodes while sfx.gain decays from 1.0', () => {
    const { engine, ctx } = makeUnlockedEngine();
    engine.configure(0, 0, true);
    ctx.oscillators.length = 0;
    ctx.bufferSources.length = 0;

    engine.play('click');
    engine.chime(0, 'xmult');

    // Either no SFX nodes should be scheduled when muted/volume 0,
    // or sfx.gain must be synchronously set to 0 (not decaying from 1.0 via setTargetAtTime).
    expect(ctx.oscillators.length + ctx.bufferSources.length).toBe(0);
  });

  it('never targets <= 0 with exponentialRampToValueAtTime and keeps all frequencies finite in [20, 20000] Hz even at hit 200', () => {
    const { engine, ctx } = makeUnlockedEngine();
    engine.configure(0.8, 0.5, false);

    // Every SFX
    for (const sfx of ALL_SFX) {
      expect(() => engine.play(sfx)).not.toThrow();
    }

    // Every ChimeKind up to hit 200
    const kinds: readonly ChimeKind[] = ['pips', 'mult', 'xmult'];
    for (const kind of kinds) {
      for (const hit of [0, 1, 5, 12, 19, 50, 200]) {
        expect(() => engine.chime(hit, kind)).not.toThrow();
      }
    }

    // Every music mood
    for (const mood of ALL_MOODS) {
      engine.setMood(mood);
      ctx.currentTime += 0.25;
      vi.advanceTimersByTime(80);
    }

    expect(ctx.oscillators.length).toBeGreaterThan(50);

    for (const osc of ctx.oscillators) {
      for (const call of osc.frequency.calls) {
        expect(Number.isFinite(call.value), `non-finite freq ${call.value}`).toBe(true);
        expect(call.value).toBeGreaterThanOrEqual(20);
        expect(call.value).toBeLessThanOrEqual(20000);
        if (call.method === 'exponentialRampToValueAtTime') {
          expect(call.value).toBeGreaterThan(0);
        }
      }
    }

    for (const g of ctx.gains) {
      for (const call of g.gain.calls) {
        expect(Number.isFinite(call.value), `non-finite gain ${call.value}`).toBe(true);
        if (call.method === 'exponentialRampToValueAtTime') {
          expect(call.value).toBeGreaterThan(0);
        }
      }
    }

    for (const f of ctx.filters) {
      const freqs = [f.frequency.value, ...f.frequency.calls.map((c) => c.value)].filter(
        (v) => v !== 1, // default unconfigured param value
      );
      for (const v of freqs) {
        expect(Number.isFinite(v), `non-finite filter freq ${v}`).toBe(true);
        expect(v).toBeGreaterThanOrEqual(20);
        expect(v).toBeLessThanOrEqual(20000);
      }
    }
  });

  it('stops every scheduled oscillator and bounds every buffer source so nodes never pile up', () => {
    const { engine, ctx } = makeUnlockedEngine();

    for (const sfx of ALL_SFX) engine.play(sfx);
    for (let i = 0; i < 20; i++) engine.chime(i, i % 3 === 0 ? 'xmult' : 'pips');

    expect(ctx.oscillators.length).toBeGreaterThan(0);
    for (const osc of ctx.oscillators) {
      expect(osc.startedAt).not.toBeNull();
      expect(osc.stoppedAt).not.toBeNull();
      expect(Number.isFinite(osc.stoppedAt!)).toBe(true);
      expect(osc.stoppedAt!).toBeGreaterThan(osc.startedAt!);
    }

    expect(ctx.bufferSources.length).toBeGreaterThan(0);
    for (const src of ctx.bufferSources) {
      expect(src.startedAt).not.toBeNull();
      const boundedByDuration = src.duration !== null && Number.isFinite(src.duration) && src.duration > 0;
      const boundedByStop = src.stoppedAt !== null && Number.isFinite(src.stoppedAt) && src.stoppedAt > src.startedAt!;
      expect(boundedByDuration || boundedByStop).toBe(true);
    }
  });
});

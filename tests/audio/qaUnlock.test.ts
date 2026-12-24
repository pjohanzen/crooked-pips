import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundEngine } from '../../src/audio/soundEngine';

/** Just enough Web Audio: counts what starts, and lets a test decide when the context runs. */
class Param {
  value = 1;
  setValueAtTime(): void {}
  linearRampToValueAtTime(): void {}
  exponentialRampToValueAtTime(): void {}
  setTargetAtTime(): void {}
}
class Node_ {
  gain = new Param();
  frequency = new Param();
  Q = new Param();
  threshold = new Param();
  knee = new Param();
  ratio = new Param();
  attack = new Param();
  release = new Param();
  to: unknown[] = [];
  constructor(private readonly onStart: () => void = () => {}) {}
  connect(next: Node_): Node_ {
    this.to.push(next);
    return next;
  }
  start(): void {
    this.onStart();
  }
  stop(): void {}
}

let made: Context[] = [];
/** What a new context is like in this test. */
let setup: (ctx: Context) => void = () => {};

class Context {
  state = 'suspended';
  currentTime = 0;
  sampleRate = 100;
  destination = new Node_();
  started = 0;
  resumes = 0;
  gains: Node_[] = [];
  onstatechange: (() => void) | null = null;
  resume: () => Promise<void> = () => {
    this.resumes++;
    return Promise.resolve().then(() => this.become('running'));
  };
  suspend: () => Promise<void> = () => Promise.resolve().then(() => this.become('suspended'));
  createDynamicsCompressor?: () => Node_ = () => new Node_();
  constructor() {
    made.push(this);
    setup(this);
  }
  become(state: string): void {
    this.state = state;
    this.onstatechange?.();
  }
  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
  private source = (): Node_ => new Node_(() => this.started++);
  createOscillator = this.source;
  createBufferSource = this.source;
  createBiquadFilter = (): Node_ => new Node_();
  createGain = (): Node_ => {
    const node = new Node_();
    this.gains.push(node);
    return node;
  };
  createBuffer = (): { getChannelData: () => Float32Array } => ({ getChannelData: () => new Float32Array(100) });
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('QA: unlocking and life cycle', () => {
  let hidden = false;
  let onVisibility: () => void = () => {};
  let engine: SoundEngine;

  beforeEach(() => {
    vi.useFakeTimers();
    made = [];
    setup = () => {};
    hidden = false;
    vi.stubGlobal('AudioContext', Context);
    vi.stubGlobal('document', {
      get hidden() {
        return hidden;
      },
      addEventListener: (_: string, run: () => void) => (onVisibility = run),
      removeEventListener: () => {},
    });
    engine = new SoundEngine();
  });
  afterEach(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('plays the test sound of the very first tap once the context runs, and only once', async () => {
    engine.testSound();
    expect(made[0]!.started).toBe(0);
    await settle();
    const phrase = made[0]!.started;
    expect(phrase).toBeGreaterThanOrEqual(14);
    made[0]!.become('running');
    await settle();
    expect(made[0]!.started).toBe(phrase);
  });

  it('plays the waiting test sound also when only a statechange tells that the context runs', async () => {
    setup = (ctx) => (ctx.resume = () => new Promise<void>(() => {}));
    engine.testSound();
    vi.advanceTimersByTime(30);
    made[0]!.become('running');
    expect(made[0]!.started).toBeGreaterThanOrEqual(14);
  });

  it('forgets a test sound that could not play in time, and one that was muted meanwhile', async () => {
    setup = (ctx) => (ctx.resume = () => new Promise<void>(() => {}));
    engine.configure(0.8, 0, false);
    engine.testSound();
    vi.advanceTimersByTime(5000);
    made[0]!.become('running');
    expect(made[0]!.started).toBe(0);
    made[0]!.become('suspended');
    engine.testSound();
    engine.configure(0.8, 0, true);
    made[0]!.become('running');
    expect(made[0]!.started).toBe(0);
  });

  it('retries on finger up when finger down was refused 50 ms earlier', async () => {
    // iOS: a resume() outside a user activation stays pending for good.
    let allowed = false;
    setup = (ctx) =>
      (ctx.resume = () => (allowed ? Promise.resolve().then(() => ctx.become('running')) : new Promise(() => {})));
    engine.unlock();
    vi.advanceTimersByTime(50);
    allowed = true;
    engine.unlock();
    await settle();
    expect(made).toHaveLength(1);
    expect(made[0]!.state).toBe('running');
  });

  it('makes no context while the browser says that the page was not activated yet', () => {
    const userActivation = { hasBeenActive: false };
    vi.stubGlobal('navigator', { userActivation });
    engine.unlock();
    expect(made).toHaveLength(0);
    userActivation.hasBeenActive = true;
    engine.unlock();
    expect(made).toHaveLength(1);
  });

  it('comes back when the tab is shown before suspend() has finished', async () => {
    engine.unlock();
    await settle();
    let finish = (): void => {};
    made[0]!.suspend = () =>
      new Promise((done) => {
        finish = () => {
          made[0]!.become('suspended');
          done();
        };
      });
    hidden = true;
    onVisibility();
    hidden = false;
    onVisibility();
    finish();
    await settle();
    expect(made[0]!.state).toBe('running');
  });

  it('plays without a limiter when the browser has none', async () => {
    setup = (ctx) => delete ctx.createDynamicsCompressor;
    expect(() => engine.unlock()).not.toThrow();
    engine.unlock();
    await settle();
    expect(made).toHaveLength(1);
    engine.play('land');
    expect(made[0]!.started).toBeGreaterThan(0);
    expect(made[0]!.gains.some((g) => g.to.includes(made[0]!.destination))).toBe(true);
  });

  it('gives up quietly, with one closed context, when the graph cannot be built', () => {
    setup = (ctx) =>
      (ctx.createBiquadFilter = () => {
        throw new Error('no filters');
      });
    for (let i = 0; i < 5; i++) expect(() => engine.testSound()).not.toThrow();
    expect(made).toHaveLength(1);
    expect(made[0]!.state).toBe('closed');
  });

  it('starts at the chosen volume instead of fading down from full', () => {
    engine.configure(0.25, 0.25, false);
    engine.unlock();
    const levels = made[0]!.gains.map((g) => g.gain.value);
    expect(levels.some((v) => Math.abs(v - 0.125) < 1e-9)).toBe(true);
    expect(levels.some((v) => Math.abs(v - 0.125 * 0.55) < 1e-9)).toBe(true);
  });

  it('survives a constructor that throws, and no AudioContext at all', () => {
    vi.stubGlobal('AudioContext', class {
      constructor() {
        throw new Error('too many contexts');
      }
    });
    expect(() => engine.testSound()).not.toThrow();
    vi.stubGlobal('AudioContext', undefined);
    expect(() => engine.testSound()).not.toThrow();
  });
});

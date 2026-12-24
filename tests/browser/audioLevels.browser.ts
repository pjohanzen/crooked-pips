import { resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChimeKind, Mood, SfxName } from '../../src/audio/soundEngine';
import { cascadeDelay } from '../../src/render/cascade';
import { launch, quit } from './player';

/**
 * Renders the real SoundEngine offline in Chromium and measures what comes out, because no test can listen.
 * AUDIO_REPORT=1 prints the whole table. AUDIO_ENGINE=<file> measures another version of the engine.
 */
const REPORT = process.env.AUDIO_REPORT === '1';
const ENGINE = resolve(process.env.AUDIO_ENGINE ?? 'src/audio/soundEngine.ts');

const SFX: readonly SfxName[] = [
  'hover', 'click', 'denied', 'rattle', 'land', 'lock', 'unlock', 'cheat', 'coin', 'crit', 'shatter', 'curse', 'relic',
  'buy', 'jam', 'heart', 'clear', 'bust', 'victory', 'audit', 'unlock_feat', 'goal_break', 'tick', 'forge', 'heat',
  'bribe', 'skip', 'stash',
];
const KINDS: readonly ChimeKind[] = ['pips', 'mult', 'xmult'];
const MOODS: readonly Mood[] = ['menu', 'table', 'deep', 'boss', 'shop'];

/** Something the game does at a moment, in seconds: an effect, or a cascade hit. */
type Cue = { t: number; play: SfxName } | { t: number; chime: number; kind: ChimeKind };

interface Job {
  id: string;
  seconds: number;
  cues: Cue[];
  sfx?: number;
  music?: number;
  mood?: Mood;
  /** Leaves the limiter out, to see how hard it works. */
  dry?: boolean;
  /** Seconds between which to measure. The whole render without it. */
  from?: number;
  to?: number;
}

interface Level {
  id: string;
  peak: number;
  rms: number;
  /** The loudest 50 ms in dBFS, plain and A-weighted (closer to what an ear hears), and when it is. */
  loud: number;
  loudA: number;
  loudAt: number;
  over3200: number;
  over6000: number;
  /** Strongest frequency in Hz. */
  tone: number;
  /** The highest sample in the first 0.2 ms of sound. A click starts high, everything else near zero. */
  onset: number;
  last: number;
  /** RMS per 5 ms. */
  envelope: number[];
}

let page: Page;

beforeAll(async () => {
  const built = await build({
    configFile: false,
    logLevel: 'error',
    build: { write: false, minify: false, lib: { entry: ENGINE, formats: ['iife'], name: 'engine', fileName: 'engine' } },
  });
  const output = (Array.isArray(built) ? built[0]! : built) as { output: { code?: string }[] };
  page = await (await launch()).newPage();
  await page.goto('about:blank');
  await page.addScriptTag({ content: output.output[0]!.code! });
}, 60_000);

afterAll(async () => {
  await page?.close();
  await quit();
});

function measure(jobs: Job[]): Promise<Level[]> {
  return page.evaluate(async (list) => {
    const RATE = 44100;
    const { SoundEngine } = (window as unknown as { engine: { SoundEngine: new () => import('../../src/audio/soundEngine').SoundEngine } })
      .engine;
    const globals = window as unknown as { AudioContext: unknown };

    /** In-place radix-2 FFT. */
    const fft = (re: Float64Array, im: Float64Array): void => {
      const n = re.length;
      for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
          [re[i], re[j]] = [re[j]!, re[i]!];
          [im[i], im[j]] = [im[j]!, im[i]!];
        }
      }
      for (let size = 2; size <= n; size *= 2) {
        const half = size / 2;
        for (let k = 0; k < half; k++) {
          const c = Math.cos((-2 * Math.PI * k) / size);
          const s = Math.sin((-2 * Math.PI * k) / size);
          for (let a = k; a < n; a += size) {
            const b = a + half;
            const x = re[b]! * c - im[b]! * s;
            const y = re[b]! * s + im[b]! * c;
            re[b] = re[a]! - x;
            im[b] = im[a]! - y;
            re[a]! += x;
            im[a]! += y;
          }
        }
      }
    };
    const aWeight = (f: number): number => {
      const q = f * f;
      return (
        (1.2589 * 12194 ** 2 * q * q) /
        ((q + 20.6 ** 2) * Math.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2))
      );
    };
    const db = (x: number): number => 20 * Math.log10(Math.max(x, 1e-6));
    const loudest = (x: ArrayLike<number>, length: number): [number, number] => {
      const size = Math.round(RATE * 0.05);
      let sum = 0;
      let best = 0;
      let at = 0;
      for (let i = 0; i < length; i++) {
        sum += x[i]! ** 2 - (i >= size ? x[i - size]! ** 2 : 0);
        if (sum > best) {
          best = sum;
          at = Math.max(0, i - size) / RATE;
        }
      }
      return [db(Math.sqrt(best / size)), at];
    };

    const results: Level[] = [];
    for (const job of list) {
      // The same dice on every run: a level test may not depend on luck.
      let seed = 7;
      Math.random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      let clock = 0;
      let tick = (): void => {};
      let made: OfflineAudioContext | null = null;
      globals.AudioContext = class extends OfflineAudioContext {
        constructor() {
          super(1, Math.ceil(job.seconds * RATE), RATE);
          made = this;
        }
        override get state(): AudioContextState {
          return 'running';
        }
        override get currentTime(): number {
          return clock;
        }
        override createDynamicsCompressor(): DynamicsCompressorNode {
          if (!job.dry) return super.createDynamicsCompressor();
          const param = { value: 0 };
          const stub = { threshold: param, knee: param, ratio: param, attack: param, release: param };
          return Object.assign(this.createGain(), stub) as unknown as DynamicsCompressorNode;
        }
      };
      const realInterval = window.setInterval;
      window.setInterval = ((run: () => void) => {
        tick = run;
        return 0;
      }) as unknown as typeof window.setInterval;
      const engine = new SoundEngine();
      engine.configure(job.sfx ?? 0.75, job.mood ? (job.music ?? 0.5) : 0, false);
      engine.setMood(job.mood ?? 'menu');
      engine.unlock();
      window.setInterval = realInterval;

      const cues = [...job.cues].sort((a, b) => a.t - b.t);
      for (let i = 0; i * 0.04 < job.seconds; i++) {
        const until = i * 0.04;
        while (cues.length > 0 && cues[0]!.t <= until) {
          const cue = cues.shift()!;
          clock = cue.t;
          if ('play' in cue) engine.play(cue.play);
          else engine.chime(cue.chime, cue.kind);
        }
        clock = until;
        tick();
      }
      const whole = (await made!.startRendering()).getChannelData(0);
      const x = whole.subarray(Math.floor((job.from ?? 0) * RATE), Math.floor((job.to ?? job.seconds) * RATE));

      let peak = 0;
      let first = -1;
      let last = 0;
      for (let i = 0; i < x.length; i++) {
        const v = Math.abs(x[i]!);
        if (v > peak) peak = v;
        if (v > 1e-7 && first < 0) first = i;
        if (v > 1e-3) last = i;
      }
      let energy = 0;
      for (let i = Math.max(0, first); i <= last; i++) energy += x[i]! ** 2;
      let onset = 0;
      for (let i = Math.max(0, first); i < first + 9; i++) onset = Math.max(onset, Math.abs(x[i] ?? 0));

      let n = 1;
      while (n < x.length) n *= 2;
      const re = new Float64Array(n);
      const im = new Float64Array(n);
      re.set(x);
      fft(re, im);
      let total = 0;
      let over3200 = 0;
      let over6000 = 0;
      let top = 0;
      let tone = 0;
      for (let k = 1; k <= n / 2; k++) {
        const f = (k * RATE) / n;
        const p = re[k]! ** 2 + im[k]! ** 2;
        total += p;
        if (f > 3200) over3200 += p;
        if (f > 6000) over6000 += p;
        if (p > top) {
          top = p;
          tone = f;
        }
        // Weighted, and conjugated, so that a second forward FFT turns it back into sound.
        const w = aWeight(f) / n;
        re[k]! *= w;
        im[k]! *= -w;
        if (k < n / 2) {
          re[n - k] = re[k]!;
          im[n - k] = -im[k]!;
        }
      }
      re[0] = im[0] = 0;
      fft(re, im);

      const envelope: number[] = [];
      const step = Math.round(RATE * 0.005);
      for (let i = 0; i + step <= x.length; i += step) {
        let sum = 0;
        for (let j = i; j < i + step; j++) sum += x[j]! ** 2;
        envelope.push(Math.sqrt(sum / step));
      }
      const [loud, loudAt] = loudest(x, x.length);
      results.push({
        id: job.id,
        peak,
        rms: db(Math.sqrt(energy / Math.max(1, last - first + 1))),
        loud,
        loudA: loudest(re, x.length)[0],
        loudAt,
        over3200: over3200 / total,
        over6000: over6000 / total,
        tone,
        onset,
        last: Math.abs(x[x.length - 1]!),
        envelope,
      });
    }
    return results;
  }, jobs);
}

function report(title: string, levels: Level[]): void {
  if (!REPORT) return;
  const rows = levels.map((l) =>
    [
      l.id.padEnd(24),
      l.peak.toFixed(3),
      l.peak >= 1 ? 'CLIP' : '  ok',
      l.rms.toFixed(1).padStart(6),
      l.loud.toFixed(1).padStart(6),
      l.loudA.toFixed(1).padStart(6),
      l.loudAt.toFixed(2).padStart(5),
      `${(l.over3200 * 100).toFixed(2)}%`.padStart(7),
      `${(l.over6000 * 100).toFixed(3)}%`.padStart(8),
      l.tone.toFixed(0).padStart(5),
      l.onset.toFixed(4),
    ].join(' '),
  );
  console.log(`${title}\nid                       peak  clip   rms   loud  loudA    at   >3.2k     >6k    Hz  onset\n${rows.join('\n')}`);
}

/** A hand of `hits` at the pace of the game, a coin on every fourth, and the CRIT! that ends it. */
function cascade(hits: number, start = 0.1, speed = 1): { cues: Cue[]; end: number } {
  const cues: Cue[] = [{ t: start, chime: 0, kind: 'pips' }];
  let t = start + 0.36 / speed;
  for (let hit = 0; hit < hits; hit++) {
    cues.push({ t, chime: hit, kind: KINDS[hit < hits / 2 ? 0 : hit % 3]! });
    if (hit % 4 === 3) cues.push({ t, play: 'coin' });
    t += cascadeDelay(hit) / 1000 / speed;
  }
  t += 0.18 / speed;
  cues.push({ t, play: 'crit' });
  return { cues, end: t + 0.8 };
}

const one = (name: SfxName, extra: Partial<Job> = {}): Job => ({ id: name, seconds: 1.8, cues: [{ t: 0.1003, play: name }], ...extra });

const DEFAULT_TIME = 90_000;
const byId = (levels: Level[]): Map<string, Level> => new Map(levels.map((l) => [l.id, l]));

/** Separate bursts: how often the 5 ms envelope climbs over half its top after it was under a quarter of it. */
function bursts(level: Level, floor = 0.35): number {
  const top = Math.max(...level.envelope);
  let count = 0;
  let low = true;
  for (const v of level.envelope) {
    if (low && v > top * 0.5) {
      count++;
      low = false;
    } else if (v < top * floor) low = true;
  }
  return count;
}

describe('levels', () => {
  it('effects', async () => {
    const levels = await measure(SFX.map((name) => one(name)));
    report('EFFECTS', levels);
    if (REPORT) for (const n of ['land', 'rattle']) console.log(n, 'bursts', bursts(byId(levels).get(n)!), byId(levels).get(n)!.envelope.slice(19, 50).map((v) => v.toFixed(3)).join(' '));
    expect(levels).toHaveLength(SFX.length);
  }, DEFAULT_TIME);

  it('chimes', async () => {
    const jobs = KINDS.flatMap((kind) =>
      Array.from({ length: 21 }, (_, i): Job => ({ id: `${kind} ${i}`, seconds: 0.6, cues: [{ t: 0.1003, chime: i, kind }] })),
    );
    report('CHIMES', await measure(jobs));
  }, DEFAULT_TIME);

  it('scenes', async () => {
    const c = cascade(20);
    const dice = (t: number): Cue[] => [0, 1, 2, 3, 4].map((i) => ({ t: t + i * 0.045, play: 'land' }));
    const jobs: Job[] = [];
    for (const v of [0.75, 1]) {
      jobs.push({ id: `cascade 20 @${v}`, seconds: c.end, cues: c.cues, sfx: v });
      jobs.push({ id: `cascade 4X @${v}`, seconds: 3, cues: cascade(20, 0.1, 4).cues, sfx: v });
      jobs.push({ id: `five land @${v}`, seconds: 0.8, cues: dice(0.1), sfx: v });
      jobs.push({ id: `five land+music @${v}`, seconds: 0.8, cues: dice(0.1), sfx: v, mood: 'boss', music: v === 1 ? 1 : 0.5 });
      jobs.push({ id: `cascade+music @${v}`, seconds: c.end, cues: c.cues, sfx: v, mood: 'boss', music: v === 1 ? 1 : 0.5 });
    }
    report('SCENES', await measure(jobs));
  }, DEFAULT_TIME);

  it('music', async () => {
    report('MUSIC', await measure([0.5, 1].flatMap((music) => MOODS.map((mood): Job => ({ id: `${mood} @${music}`, seconds: 6, cues: [], mood, music })))));
  }, DEFAULT_TIME);

  it.each([[0.75, 0.5], [1, 1]] as const)('pump %d/%d', async (sfx, music) => {
    const c = cascade(20, 2);
    const seconds = 7;
    const sc: [string, Cue[]][] = [
      ['roll+5land', [{ t: 2, play: 'rattle' }, ...[0, 1, 2, 3, 4].map((i): Cue => ({ t: 2.5 + i * 0.045, play: 'land' }))]],
      ['locks', [0, 1, 2, 3].map((i): Cue => ({ t: 2 + i * 0.3, play: 'lock' }))],
      ['coins', [0, 1, 2, 3].map((i): Cue => ({ t: 2 + i * 0.3, play: 'coin' }))],
      ['cascade pips', c.cues.map((q): Cue => ('chime' in q ? { ...q, kind: 'pips' } : q)).filter((q) => 'chime' in q)],
      ['cascade mixed+crit', c.cues],
      ['stress', [...c.cues, { t: 2 + c.end - 3, play: 'victory' }, ...[0, 0.05, 0.1, 0.26].flatMap((d): Cue[] => [{ t: 4.4 + d, play: 'crit' }, { t: 4.4 + d, play: 'land' }, { t: 4.4 + d, play: 'goal_break' }, { t: 4.4 + d, play: 'bust' }])]],
    ];
    {
      for (const mood of ['boss', 'menu'] as const) {
        for (const [id, cues] of sc) {
          const base = { id, seconds, cues, mood, sfx, music };
          const [wet, dry] = await measure([base, { ...base, dry: true }]);
          // The limiter looks 6 ms ahead, so compare smoothed envelopes.
          const smooth = (e: number[]): number[] => e.map((_, i) => { let s = 0; for (let j = Math.max(0, i - 4); j <= Math.min(e.length - 1, i + 4); j++) s += e[j]! ** 2; return Math.sqrt(s); });
          const w = smooth(wet!.envelope), d = smooth(dry!.envelope);
          const g = w.map((v, i) => (d[i]! > 1e-3 ? 20 * Math.log10(v / d[i]!) : NaN));
          const all = g.filter((v) => !Number.isNaN(v)).sort((a, b) => b - a);
          const makeup = all[Math.floor(all.length * 0.05)]!;
          const red = g.map((v) => (Number.isNaN(v) ? 0 : makeup - v));
          const max = Math.max(...red);
          console.log(`${sfx}/${music} ${mood} ${id.padEnd(20)} peak ${wet!.peak.toFixed(3)} dry ${dry!.peak.toFixed(3)} makeup ${makeup.toFixed(1)} maxduck ${max.toFixed(1)}dB at ${(red.indexOf(max) * 0.005).toFixed(2)}s  >3dB for ${(red.filter((v) => v > 3).length * 5)}ms >1dB ${(red.filter((v) => v > 1).length * 5)}ms`);
        }
      }
    }
  }, 60_000);
});

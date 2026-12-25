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

const byId = (levels: Level[]): Map<string, Level> => new Map(levels.map((l) => [l.id, l]));
const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/** Separate knocks: how often the 5 ms envelope climbs over a third of its top after it was under a sixth of it. */
function knocks(level: Level): number {
  const top = Math.max(...level.envelope);
  let count = 0;
  let low = true;
  for (const v of level.envelope) {
    if (low && v > top / 3) {
      count++;
      low = false;
    } else if (v < top / 6) low = true;
  }
  return count;
}

const fiveDice = (t: number): Cue[] => [0, 1, 2, 3, 4].map((i) => ({ t: t + i * 0.045, play: 'land' }));

describe('what the sound engine puts out', () => {
  it('plays every effect without clipping, clicks or shrillness', async () => {
    const levels = await measure(SFX.map((name) => one(name)));
    report('EFFECTS', levels);
    for (const l of levels) {
      expect(l.peak, `${l.id} peak`).toBeGreaterThan(0.01);
      expect(l.peak, `${l.id} peak`).toBeLessThan(0.95);
      expect(l.onset, `${l.id} starts with a click`).toBeLessThan(0.1);
      expect(l.last, `${l.id} never ends`).toBeLessThan(1e-3);
      expect(l.over6000, `${l.id} above 6 kHz`).toBeLessThan(0.02);
    }
    expect(knocks(byId(levels).get('land')!)).toBe(2);
    expect(knocks(byId(levels).get('rattle')!)).toBeGreaterThanOrEqual(3);
  });

  it('keeps the sounds that carry the game above the music, at the default volumes', async () => {
    const music = await measure(MOODS.map((mood): Job => ({ id: `${mood} @0.5`, seconds: 6, cues: [], mood })));
    report('MUSIC', music);
    const full = await measure(MOODS.map((mood): Job => ({ id: `${mood} @1`, seconds: 6, cues: [], mood, music: 1 })));
    report('MUSIC, FULL', full);
    for (const l of [...music, ...full]) expect(l.peak, l.id).toBeLessThan(0.95);
    // The mean and not the loudest beat: the rattle has little under 1 kHz, where the music has nearly everything.
    const under = Math.max(...music.map((l) => l.loudA));
    const main = await measure([
      ...(['rattle', 'land', 'lock', 'coin'] as const).map((name) => one(name)),
      { id: 'chime 0', seconds: 0.6, cues: [{ t: 0.1, chime: 0, kind: 'pips' }] },
    ]);
    for (const l of main) expect(l.loudA, `${l.id} against music at ${under.toFixed(1)}`).toBeGreaterThan(under - 3);
  });

  it('climbs for twelve hits, stays under 1320 Hz, and keeps every later hit an event', async () => {
    const chimes = await measure(
      KINDS.flatMap((kind) =>
        Array.from({ length: 21 }, (_, i): Job => ({ id: `${kind} ${i}`, seconds: 0.6, cues: [{ t: 0.1003, chime: i, kind }] })),
      ),
    );
    report('CHIMES', chimes);
    for (const l of chimes) {
      expect(l.peak, l.id).toBeLessThan(0.95);
      expect(l.tone, l.id).toBeLessThan(1330);
    }
    for (let i = 1; i < 12; i++) expect(chimes[i]!.tone, `hit ${i}`).toBeGreaterThan(chimes[i - 1]!.tone * 1.05);

    const only = cascade(21).cues.filter((c) => 'chime' in c);
    const [run] = await measure([{ id: 'chimes only', seconds: 4.5, cues: only }]);
    const rises = only.slice(1).map(({ t }) => {
      const at = Math.round(t / 0.005);
      const before = Math.min(...run!.envelope.slice(at - 3, at + 2));
      return 20 * Math.log10(Math.max(...run!.envelope.slice(at, at + 8)) / before);
    });
    if (REPORT) console.log('RISE PER HIT, dB', rises.map((v) => v.toFixed(1)).join(' '));
    for (const [hit, rise] of rises.entries()) expect(rise, `hit ${hit}`).toBeGreaterThan(3);
  });

  it('never clips at full volume, also in the busiest second', async () => {
    const c = cascade(20);
    const pile = [0, 0.05, 0.1, 0.26].flatMap((d) =>
      (['crit', 'land', 'goal_break', 'bust', 'victory'] as const).map((play): Cue => ({ t: 2 + d, play })),
    );
    const jobs: Job[] = [
      { id: 'cascade 20', seconds: c.end, cues: c.cues },
      { id: 'cascade 20 at 4X', seconds: 3, cues: cascade(20, 0.1, 4).cues },
      { id: 'five dice', seconds: 0.8, cues: fiveDice(0.1) },
      { id: 'pile-up', seconds: c.end, cues: [...c.cues, ...pile] },
    ].flatMap((job): Job[] => [
      job,
      { ...job, id: `${job.id} + music` , mood: 'boss' },
      { ...job, id: `${job.id}, full`, sfx: 1 },
      { ...job, id: `${job.id} + music, full`, sfx: 1, mood: 'boss', music: 1 },
    ]);
    const levels = await measure(jobs);
    report('SCENES', levels);
    for (const l of levels) expect(l.peak, l.id).toBeLessThan(1);
  });

  it.each([[0.75, 0.5], [1, 1]] as const)('does not pump the music away at %d / %d', async (sfx, music) => {
    const c = cascade(20, 1);
    const scenes: [string, Cue[], number][] = [
      ['roll and five dice', [{ t: 1, play: 'rattle' }, ...fiveDice(1.5)], 3],
      ['coins', [0, 1, 2, 3].map((i) => ({ t: 1 + i * 0.3, play: 'coin' })), 3],
      ['cascade and crit', c.cues, 5.5],
    ];
    for (const [id, cues, seconds] of scenes) {
      const job: Job = { id, seconds, cues, mood: 'boss', sfx, music };
      // The limiter looks 6 ms ahead and so delays the sound: line both up.
      const [wet, dry] = await measure([{ ...job, from: 0.506 }, { ...job, dry: true, from: 0.5, to: seconds - 0.006 }]);
      const smooth = (e: number[], i: number): number => Math.sqrt(sum(e.slice(Math.max(0, i - 2), i + 3).map((v) => v * v)));
      const gain = wet!.envelope.flatMap((_, i) => {
        const before = smooth(dry!.envelope, i);
        return before > 0.02 ? [20 * Math.log10(smooth(wet!.envelope, i) / before)] : [];
      });
      const rest = [...gain].sort((a, b) => b - a)[Math.floor(gain.length * 0.05)]!;
      const duck = gain.map((v) => rest - v);
      const deep = duck.filter((v) => v > 6).length * 5;
      if (REPORT) {
        console.log(
          `${sfx}/${music} ${id}: makeup ${rest.toFixed(1)} dB, deepest ${Math.max(...duck).toFixed(1)} dB,`,
          `mean ${(sum(duck) / duck.length).toFixed(1)} dB, over 3 dB for ${duck.filter((v) => v > 3).length * 5} ms, over 6 dB for ${deep} ms`,
        );
      }
      expect(sum(duck) / duck.length, id).toBeLessThan(3);
      expect(deep, id).toBeLessThan(300);
    }
  });

  it('lets go of thousands of finished effects', async () => {
    const cdp = await page.context().newCDPSession(page);
    const alive = new Set<string>();
    let created = 0;
    cdp.on('WebAudio.audioNodeCreated', ({ node }) => {
      created++;
      alive.add(node.nodeId);
    });
    cdp.on('WebAudio.audioNodeWillBeDestroyed', ({ nodeId }) => alive.delete(nodeId));
    await cdp.send('WebAudio.enable');
    // A live context, and not the offline stand-in: this is about what stays behind while it runs.
    const ran = await page.evaluate(async () => {
      const frame = document.body.appendChild(document.createElement('iframe'));
      const Live = (frame.contentWindow as unknown as { AudioContext: typeof AudioContext }).AudioContext;
      (window as unknown as { AudioContext: unknown }).AudioContext = Live;
      const { SoundEngine } = (window as unknown as { engine: { SoundEngine: new () => import('../../src/audio/soundEngine').SoundEngine } }).engine;
      const engine = new SoundEngine();
      engine.configure(0.01, 0, false);
      engine.unlock();
      const ctx = (engine as unknown as { ctx: AudioContext }).ctx;
      for (let i = 0; i < 100 && ctx.state !== 'running'; i++) await new Promise((r) => setTimeout(r, 50));
      for (let batch = 0; batch < 20; batch++) {
        for (let i = 0; i < 50; i++) {
          engine.play('land');
          engine.chime(i % 20, 'xmult');
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      await new Promise((r) => setTimeout(r, 1500));
      (window as unknown as { kept: unknown }).kept = engine;
      return ctx.state;
    });
    expect(ran).toBe('running');
    for (let i = 0; i < 10 && alive.size > 100; i++) {
      await cdp.send('HeapProfiler.collectGarbage');
      await page.waitForTimeout(300);
    }
    if (REPORT) console.log(`NODES created ${created}, still alive ${alive.size}`);
    expect(created).toBeGreaterThan(10_000);
    expect(alive.size).toBeLessThan(100);
  });
});

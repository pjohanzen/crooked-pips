export type SfxName =
  | 'hover'
  | 'click'
  | 'denied'
  | 'rattle'
  | 'land'
  | 'lock'
  | 'unlock'
  | 'cheat'
  | 'coin'
  | 'crit'
  | 'shatter'
  | 'curse'
  | 'relic'
  | 'buy'
  | 'jam'
  | 'heart'
  | 'clear'
  | 'bust'
  | 'victory'
  | 'audit'
  | 'unlock_feat'
  | 'goal_break'
  | 'tick'
  | 'forge'
  | 'heat'
  | 'bribe'
  | 'skip'
  | 'stash';

export type ChimeKind = 'pips' | 'mult' | 'xmult';

export type Mood = 'menu' | 'table' | 'deep' | 'boss' | 'shop';

/** Major pentatonic, in semitones. The scoring cascade climbs this. */
const PENTATONIC = [0, 2, 4, 7, 9];
/** C4 (261.63 Hz); 12 pentatonic steps top out at D6 (1174.66 Hz), under 1320 Hz. */
const CHIME_ROOT = 60;
const CHIME_STEPS = 12;
/** MIDI 88 (E6 = 1318.51 Hz): hard ceiling for every cascade note, added fifth included. */
const CHIME_MAX_MIDI = 88;

const MASTER_CUTOFF_HZ = 3200;
const MASTER_Q = Math.SQRT1_2;
const MASTER_GAIN = 0.85;
/** For a browser without a compressor: a full cascade must fit by itself. */
const UNLIMITED_GAIN = 0.5;
/** Finger down fires several events at once, and one resume() is enough. Finger up comes later and must try again. */
const RESUME_COOLDOWN_MS = 20;
const TEST_SOUND_COOLDOWN_S = 0.78;
/** A test sound that waited longer than this for the context to run would only startle. */
const TEST_SOUND_WAIT_MS = 1000;

interface AudioGlobals {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

interface Song {
  bpm: number;
  /** One bass note and one arpeggio chord per bar, as MIDI notes. */
  bars: { bass: number; chord: number[] }[];
  cutoff: number;
}

const SONGS: Record<Mood, Song> = {
  menu: {
    bpm: 76,
    cutoff: 900,
    bars: [
      { bass: 38, chord: [62, 65, 69, 72] },
      { bass: 43, chord: [59, 62, 65, 69] },
      { bass: 36, chord: [60, 64, 67, 71] },
      { bass: 33, chord: [61, 64, 67, 70] },
    ],
  },
  table: {
    bpm: 84,
    cutoff: 1000,
    bars: [
      { bass: 33, chord: [57, 60, 64, 67] },
      { bass: 38, chord: [60, 62, 65, 69] },
      { bass: 31, chord: [59, 62, 65, 67] },
      { bass: 36, chord: [59, 60, 64, 67] },
    ],
  },
  deep: {
    bpm: 90,
    cutoff: 950,
    bars: [
      { bass: 40, chord: [59, 62, 64, 67] },
      { bass: 36, chord: [59, 60, 64, 67] },
      { bass: 33, chord: [57, 60, 64, 67] },
      { bass: 35, chord: [57, 59, 63, 66] },
    ],
  },
  boss: {
    bpm: 100,
    cutoff: 1200,
    bars: [
      { bass: 37, chord: [56, 61, 64, 68] },
      { bass: 38, chord: [57, 62, 65, 69] },
      { bass: 37, chord: [56, 61, 64, 67] },
      { bass: 32, chord: [56, 60, 63, 66] },
    ],
  },
  shop: {
    bpm: 80,
    cutoff: 1100,
    bars: [
      { bass: 41, chord: [57, 60, 64, 65] },
      { bass: 40, chord: [55, 59, 62, 64] },
      { bass: 38, chord: [57, 60, 62, 65] },
      { bass: 36, chord: [55, 59, 60, 64] },
    ],
  },
};
const STEPS_PER_BAR = 8;
/** Arpeggio order over eight eighth-notes. -1 rests. */
const ARP = [0, 2, 1, 3, -1, 2, 1, -1];

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

function audioContextCtor(): typeof AudioContext | undefined {
  const globals = globalThis as AudioGlobals;
  return globals.AudioContext ?? globals.webkitAudioContext;
}

function setParam(param: AudioParam | undefined, value: number): void {
  if (param) param.value = value;
}

/** False only when the browser says that nobody has touched the page yet: a context made now would start blocked. */
function pageActivated(): boolean {
  return typeof navigator === 'undefined' || navigator.userActivation?.hasBeenActive !== false;
}

function swallow(promise: Promise<void> | undefined): void {
  if (promise && typeof promise.catch === 'function') {
    void promise.catch(() => {});
  }
}

interface Tone {
  type: OscillatorType;
  from: number;
  to?: number;
  at?: number;
  length: number;
  gain: number;
}

/** All sound is synthesised. Nothing plays until the first user gesture unlocks the context. */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;
  private sfxVolume = 0.8;
  private musicVolume = 0.5;
  private muted = false;
  private mood: Mood = 'menu';
  private step = 0;
  private nextStepAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private onVisibility: (() => void) | null = null;
  private resuming = false;
  private lastResumeAt = -Infinity;
  private testSoundUntil = -Infinity;
  /** Until when, in Date.now() time, a test sound waits for the context to run. */
  private testSoundWaits = -Infinity;
  /** The browser made a context but no graph. Trying again would only use up more contexts. */
  private broken = false;
  private disposed = false;

  /** Call from a real input event: browsers refuse audio before one. */
  unlock(): void {
    if (this.disposed || this.broken) return;
    if (this.ctx) {
      this.safeResume(this.ctx);
      return;
    }
    const Ctor = audioContextCtor();
    if (!Ctor || !pageActivated()) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return;
    }

    try {
      this.build(ctx);
    } catch {
      this.broken = true;
      try {
        swallow(ctx.close());
      } catch {
        // Nothing left to clean up.
      }
      return;
    }

    this.nextStepAt = ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 40);

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this.onVisibility = () => {
        if (this.isHidden()) this.safeSuspend(ctx);
        else this.safeResume(ctx);
      };
      document.addEventListener('visibilitychange', this.onVisibility);
    }

    ctx.onstatechange = () => this.playWaitingTestSound();
    this.safeResume(ctx);
  }

  /** Builds everything that stays: the two buses, the master chain, and a second of noise. */
  private build(ctx: AudioContext): void {
    const masterFilter = ctx.createBiquadFilter();
    masterFilter.type = 'lowpass';
    masterFilter.frequency.value = MASTER_CUTOFF_HZ;
    masterFilter.Q.value = MASTER_Q;

    const masterGain = ctx.createGain();
    masterGain.gain.value = MASTER_GAIN;
    masterFilter.connect(masterGain);

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const limiter = ctx.createDynamicsCompressor();
      setParam(limiter.threshold, -12);
      setParam(limiter.knee, 12);
      setParam(limiter.ratio, 12);
      setParam(limiter.attack, 0.003);
      setParam(limiter.release, 0.1);
      masterGain.connect(limiter).connect(ctx.destination);
    } else {
      masterGain.gain.value = UNLIMITED_GAIN;
      masterGain.connect(ctx.destination);
    }

    const sfx = ctx.createGain();
    // Set at once: a new gain is 1, and fading down from there would blare.
    sfx.gain.value = this.sfxLevel;
    sfx.connect(masterFilter);
    const music = ctx.createGain();
    music.gain.value = this.musicLevel;
    music.connect(masterFilter);
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.connect(music);

    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.ctx = ctx;
    this.sfx = sfx;
    this.music = music;
    this.musicFilter = musicFilter;
    this.noise = noise;
  }

  configure(sfx: number, music: number, muted: boolean): void {
    this.sfxVolume = sfx;
    this.musicVolume = music;
    this.muted = muted;
    this.applyVolumes();
  }

  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.step = 0;
  }

  /** Short Options preview: rattle, thud, three rising chimes, and a coin. */
  testSound(): void {
    this.unlock();
    const { ctx, sfx } = this;
    if (!ctx || !sfx || this.silent(sfx)) return;
    if (ctx.state !== 'running') {
      // The first tap: resume() takes a moment.
      this.testSoundWaits = Date.now() + TEST_SOUND_WAIT_MS;
      return;
    }
    this.testSoundWaits = -Infinity;
    if (ctx.currentTime < this.testSoundUntil) return;
    this.testSoundUntil = ctx.currentTime + TEST_SOUND_COOLDOWN_S;

    this.playRattle(0);
    this.playLand(0.16);
    this.playChime(5, 'pips', 0.26);
    this.playChime(7, 'pips', 0.34);
    this.playChime(9, 'mult', 0.42);
    this.playCoin(0.54);
  }

  private playWaitingTestSound(): void {
    if (this.disposed || this.ctx?.state !== 'running' || this.testSoundWaits === -Infinity) return;
    const inTime = Date.now() <= this.testSoundWaits;
    this.testSoundWaits = -Infinity;
    if (inTime) this.testSound();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.onVisibility && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.onVisibility);
      this.onVisibility = null;
    }
    try {
      swallow(this.ctx?.close());
    } catch {
      // Closing an already broken context must never throw.
    }
  }

  /** One link in the scoring cascade: higher `index`, higher note. */
  chime(index: number, kind: boolean | ChimeKind = false): void {
    this.playChime(index, kind, 0);
  }

  play(name: SfxName): void {
    switch (name) {
      case 'hover':
        this.tone({ type: 'triangle', from: 660, length: 0.025, gain: 0.055 });
        break;
      case 'click':
        this.tone({ type: 'square', from: 520, to: 260, length: 0.05, gain: 0.13 });
        this.hiss(1900, 0.02, 0.1);
        break;
      case 'denied':
        this.tone({ type: 'square', from: 160, length: 0.07, gain: 0.14 });
        this.tone({ type: 'square', from: 120, at: 0.08, length: 0.1, gain: 0.14 });
        break;
      case 'rattle':
        this.playRattle(0);
        break;
      case 'land':
        this.playLand(0);
        break;
      case 'lock':
        this.tone({ type: 'square', from: 960, length: 0.02, gain: 0.13 });
        this.tone({ type: 'square', from: 620, at: 0.035, length: 0.05, gain: 0.16 });
        this.hiss(2100, 0.03, 0.16, 0.03);
        break;
      case 'unlock':
        this.tone({ type: 'square', from: 700, to: 1050, length: 0.05, gain: 0.12 });
        break;
      case 'cheat':
        this.tone({ type: 'sawtooth', from: 220, to: 880, length: 0.18, gain: 0.12 });
        this.tone({ type: 'triangle', from: 1320, at: 0.13, length: 0.2, gain: 0.22 });
        break;
      case 'coin':
        this.playCoin(0);
        break;
      case 'crit':
        this.tone({ type: 'sine', from: 170, to: 36, length: 0.55, gain: 0.95 });
        this.tone({ type: 'sawtooth', from: 110, to: 40, length: 0.25, gain: 0.25 });
        this.hiss(900, 0.4, 0.5);
        break;
      case 'shatter':
        for (let i = 0; i < 7; i++) {
          this.tone({
            type: 'triangle',
            from: 1100 + Math.random() * 1200,
            at: i * 0.025,
            length: 0.12,
            gain: 0.11,
          });
        }
        this.hiss(2200, 0.22, 0.28);
        this.hiss(1400, 0.14, 0.2, 0.03);
        break;
      case 'curse':
        this.hiss(700, 0.6, 0.35);
        this.tone({ type: 'sawtooth', from: 180, to: 62, length: 0.6, gain: 0.16 });
        this.tone({ type: 'sawtooth', from: 191, to: 58, length: 0.6, gain: 0.12 });
        break;
      case 'relic':
        this.tone({ type: 'triangle', from: 660, length: 0.08, gain: 0.2 });
        this.tone({ type: 'triangle', from: 990, at: 0.05, length: 0.14, gain: 0.2 });
        break;
      case 'buy':
        this.playCoin(0);
        this.tone({ type: 'triangle', from: 1568, at: 0.13, length: 0.25, gain: 0.2 });
        break;
      case 'jam':
        this.tone({ type: 'square', from: 140, to: 70, length: 0.18, gain: 0.3 });
        this.hiss(600, 0.1, 0.4);
        break;
      case 'heart':
        [0, 0.16].forEach((at) =>
          this.tone({ type: 'sine', from: 95, to: 50, at, length: 0.14, gain: 0.9 }),
        );
        [0, 4, 7, 12].forEach((n, i) =>
          this.tone({ type: 'triangle', from: hz(69 + n), at: 0.4 + i * 0.07, length: 0.3, gain: 0.22 }),
        );
        break;
      case 'clear':
        [0, 4, 7, 12, 16].forEach((n, i) =>
          this.tone({ type: 'square', from: hz(72 + n), at: i * 0.075, length: 0.18, gain: 0.11 }),
        );
        break;
      case 'bust':
        [0, -2, -5, -10].forEach((n, i) =>
          this.tone({ type: 'sawtooth', from: hz(57 + n), at: i * 0.18, length: 0.3, gain: 0.16 }),
        );
        this.tone({ type: 'sine', from: 120, to: 30, at: 0.54, length: 0.8, gain: 0.7 });
        break;
      case 'victory':
        [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => {
          this.tone({ type: 'square', from: hz(67 + n), at: i * 0.1, length: 0.24, gain: 0.1 });
          this.tone({ type: 'triangle', from: hz(55 + n), at: i * 0.1, length: 0.3, gain: 0.2 });
        });
        break;
      case 'audit':
        this.tone({ type: 'sawtooth', from: 520, to: 260, length: 0.14, gain: 0.2 });
        this.tone({ type: 'sawtooth', from: 520, to: 220, at: 0.16, length: 0.18, gain: 0.22 });
        this.tone({ type: 'sine', from: 120, to: 42, at: 0.16, length: 0.26, gain: 0.65 });
        break;
      case 'unlock_feat':
        [0, 4, 7, 11, 12, 16].forEach((n, i) => {
          this.tone({ type: 'triangle', from: hz(72 + n), at: i * 0.065, length: 0.22, gain: 0.22 });
          this.tone({ type: 'square', from: hz(72 + n), at: i * 0.065, length: 0.08, gain: 0.07 });
        });
        break;
      case 'goal_break':
        this.tone({ type: 'sine', from: 110, to: 55, length: 0.18, gain: 0.55 });
        [0, 7, 12, 14, 19].forEach((n, i) =>
          this.tone({ type: 'triangle', from: hz(67 + n), at: i * 0.06, length: 0.26, gain: 0.22 }),
        );
        this.hiss(2400, 0.16, 0.14, 0.12);
        break;
      case 'tick':
        this.tone({ type: 'triangle', from: 1100, to: 800, length: 0.018, gain: 0.035 });
        break;
      case 'forge':
        this.tone({ type: 'sine', from: 220, to: 80, length: 0.09, gain: 0.45 });
        this.tone({ type: 'square', from: 980, length: 0.14, gain: 0.11 });
        this.tone({ type: 'triangle', from: 1480, length: 0.2, gain: 0.14 });
        this.tone({ type: 'triangle', from: 2120, at: 0.01, length: 0.12, gain: 0.07 });
        this.hiss(2200, 0.05, 0.16);
        break;
      case 'heat':
        [900, 1400, 1900, 2400].forEach((freq, i) => this.hiss(freq, 0.08, 0.14, i * 0.045));
        this.tone({ type: 'sawtooth', from: 180, to: 420, length: 0.22, gain: 0.07 });
        break;
      case 'bribe':
        this.playCoin(0);
        this.tone({ type: 'triangle', from: 220, to: 130, at: 0.1, length: 0.22, gain: 0.24 });
        break;
      case 'skip':
        this.hiss(900, 0.08, 0.18);
        this.hiss(2200, 0.09, 0.15, 0.04);
        this.tone({ type: 'triangle', from: 280, to: 640, length: 0.12, gain: 0.14 });
        break;
      case 'stash':
        this.tone({ type: 'sine', from: 140, to: 48, length: 0.14, gain: 0.55 });
        this.hiss(700, 0.05, 0.2);
        [0, 7, 12, 16].forEach((n, i) =>
          this.tone({ type: 'triangle', from: hz(76 + n), at: 0.12 + i * 0.055, length: 0.18, gain: 0.18 }),
        );
        break;
    }
  }

  private playChime(index: number, kind: boolean | ChimeKind, offset: number): void {
    const step = Math.max(0, Math.floor(index));
    const clamped = Math.min(step, CHIME_STEPS - 1);
    const note = Math.min(
      CHIME_ROOT + 12 * Math.floor(clamped / PENTATONIC.length) + PENTATONIC[clamped % PENTATONIC.length]!,
      CHIME_MAX_MIDI,
    );
    const resolved: ChimeKind = typeof kind === 'boolean' ? (kind ? 'mult' : 'pips') : kind;
    const over = step >= CHIME_STEPS;
    const breathe = over ? (step % 2 === 0 ? 1 : 0.84) : 1;

    this.tone({ type: 'triangle', from: hz(note), at: offset, length: 0.22, gain: 0.3 * breathe });
    this.tone({ type: 'square', from: hz(note), at: offset, length: 0.07, gain: 0.07 * breathe });
    if (over) {
      // Keep long combos alive without pushing above the ceiling.
      const lowNote = step % 2 === 0 ? note - 12 : note - 17;
      this.tone({ type: 'triangle', from: hz(lowNote), at: offset + 0.02, length: 0.24, gain: 0.14 });
    }
    if (resolved === 'mult') {
      const fifth = note + 7 <= CHIME_MAX_MIDI ? note + 7 : note - 5;
      this.tone({ type: 'triangle', from: hz(fifth), at: offset + 0.04, length: 0.24, gain: 0.2 * breathe });
    } else if (resolved === 'xmult') {
      const punch = Math.min(0.85, 0.55 + step * 0.025);
      const snap = Math.min(0.35, 0.18 + step * 0.01);
      this.tone({ type: 'sine', from: 130, to: 40, at: offset, length: 0.22, gain: punch });
      this.hiss(900, 0.06, snap, offset);
    }
  }

  private playRattle(offset: number): void {
    for (let i = 0; i < 4; i++) {
      this.hiss(1100 + Math.random() * 1000, 0.02, 0.5, offset + i * 0.032 + Math.random() * 0.012);
    }
  }

  private playLand(offset: number): void {
    const pitch = 0.88 + Math.random() * 0.24;
    const bounce = 0.038 + Math.random() * 0.016;
    this.tone({ type: 'triangle', from: 240 * pitch, to: 95 * pitch, at: offset, length: 0.055, gain: 0.55 });
    this.hiss(950 * pitch, 0.02, 0.35, offset);
    this.tone({ type: 'triangle', from: 290 * pitch, to: 120 * pitch, at: offset + bounce, length: 0.04, gain: 0.36 });
    this.hiss(1250 * pitch, 0.015, 0.22, offset + bounce);
  }

  private playCoin(offset: number): void {
    this.tone({ type: 'square', from: 988, at: offset, length: 0.06, gain: 0.13 });
    this.tone({ type: 'square', from: 1319, at: offset + 0.055, length: 0.2, gain: 0.13 });
  }

  private isHidden(): boolean {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  }

  private safeResume(ctx: AudioContext): void {
    if (this.disposed || this.isHidden()) return;
    const state: string = ctx.state;
    if (state !== 'suspended' && state !== 'interrupted') return;
    const now = Date.now();
    if (this.resuming && now - this.lastResumeAt < RESUME_COOLDOWN_MS) return;
    this.resuming = true;
    this.lastResumeAt = now;
    try {
      const pending = ctx.resume();
      if (pending && typeof pending.then === 'function') {
        void pending.then(
          () => {
            this.resuming = false;
            this.playWaitingTestSound();
          },
          () => {
            this.resuming = false;
          },
        );
      } else {
        this.resuming = false;
      }
    } catch {
      this.resuming = false;
    }
  }

  private safeSuspend(ctx: AudioContext): void {
    if (this.disposed || ctx.state === 'closed') return;
    try {
      // The tab may be shown again before this is done, when there was nothing to resume yet.
      swallow(ctx.suspend()?.then(() => this.safeResume(ctx)));
    } catch {
      // Ignore suspend failures when the browser already paused the tab.
    }
  }

  private get sfxLevel(): number {
    return this.muted ? 0 : this.sfxVolume ** 1.5;
  }

  private get musicLevel(): number {
    return this.muted ? 0 : this.musicVolume ** 1.5 * 0.55;
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.sfx || !this.music) return;
    const now = this.ctx.currentTime;
    this.sfx.gain.setTargetAtTime(this.sfxLevel, now, 0.01);
    this.music.gain.setTargetAtTime(this.musicLevel, now, 0.05);
  }

  /** Turned down to nothing: do not even start the notes. Music checks for itself in schedule(). */
  private silent(bus: AudioNode): boolean {
    return bus === this.sfx && (this.muted || this.sfxVolume <= 0);
  }

  private tone(tone: Tone, bus: AudioNode | null = this.sfx, start?: number): void {
    const { ctx } = this;
    if (!ctx || !bus || ctx.state !== 'running' || this.silent(bus)) return;
    const at = (start ?? ctx.currentTime) + (tone.at ?? 0);
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.from, at);
    if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to, at + tone.length);
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(tone.gain, at + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0008, at + tone.length);
    osc.connect(env).connect(bus);
    osc.start(at);
    osc.stop(at + tone.length + 0.02);
  }

  private hiss(
    frequency: number,
    length: number,
    gain: number,
    delay = 0,
    bus: AudioNode | null = this.sfx,
    start?: number,
  ): void {
    const { ctx } = this;
    if (!ctx || !bus || !this.noise || ctx.state !== 'running' || this.silent(bus)) return;
    const at = (start ?? ctx.currentTime) + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = 0.9;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, at);
    env.gain.exponentialRampToValueAtTime(0.0008, at + length);
    source.connect(filter).connect(env).connect(bus);
    source.start(at, Math.random() * 0.5, length + 0.02);
  }

  /** Look-ahead scheduler: timers jitter, the audio clock does not. */
  private schedule(): void {
    const { ctx, musicFilter } = this;
    if (!ctx || !musicFilter || ctx.state !== 'running') return;
    if (this.nextStepAt < ctx.currentTime) this.nextStepAt = ctx.currentTime + 0.05;
    while (this.nextStepAt < ctx.currentTime + 0.12) {
      const song = SONGS[this.mood];
      const eighth = 60 / song.bpm / 2;
      if (!this.muted && this.musicVolume > 0) this.playStep(song, this.nextStepAt, eighth);
      this.step = (this.step + 1) % (song.bars.length * STEPS_PER_BAR);
      // Swing: long-short pairs.
      this.nextStepAt += eighth * (this.step % 2 === 1 ? 1.16 : 0.84);
    }
  }

  private playStep(song: Song, at: number, eighth: number): void {
    const bus = this.musicFilter!;
    bus.frequency.setTargetAtTime(song.cutoff, at, 0.4);
    const bar = song.bars[Math.floor(this.step / STEPS_PER_BAR)]!;
    const beat = this.step % STEPS_PER_BAR;

    if (beat === 0 || beat === 3 || beat === 6) {
      const note = beat === 6 ? bar.bass + 7 : bar.bass;
      this.tone({ type: 'triangle', from: hz(note), length: eighth * 2.2, gain: 0.7 }, bus, at);
    }
    const voice = ARP[beat]!;
    if (voice >= 0) {
      const from = hz(bar.chord[voice]!);
      this.tone({ type: 'square', from, length: eighth * 1.7, gain: 0.13 }, bus, at);
      this.tone({ type: 'triangle', from: from * 1.004, length: eighth * 2, gain: 0.14 }, bus, at);
    }
    if (beat % 2 === 1) this.hiss(6000, 0.03, 0.1, 0, this.music, at);
    if (beat === 4) this.hiss(1700, 0.09, 0.22, 0, this.music, at);
    if (beat === 0) {
      this.tone({ type: 'sine', from: 110, to: 42, length: 0.16, gain: 0.7 }, this.music, at);
    }
  }
}

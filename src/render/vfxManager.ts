import type { Assets } from '../assets/assetLoader';
import type { BitmapFont } from '../assets/bitmapFont';
import { type Ctx, animDuration, drawAnim } from '../assets/spriteAnim';
import { C } from './palette';

export type BadgeTone = 'pips' | 'mult' | 'gold' | 'good' | 'bad' | 'curse' | 'dull';

const TONES: Record<BadgeTone, { fill: string; edge: string; text: string }> = {
  pips: { fill: C.blue700, edge: C.blue, text: C.iceHi },
  mult: { fill: C.red700, edge: C.red, text: C.bone100 },
  gold: { fill: C.amber900, edge: C.gold, text: C.goldHi },
  good: { fill: C.green900, edge: C.mint, text: C.mintHi },
  bad: { fill: C.blood, edge: C.red, text: C.redHi },
  curse: { fill: C.violet900, edge: C.violet, text: C.violetHi },
  dull: { fill: C.slate900, edge: C.slate500, text: C.slate100 },
};

/** Labels the pack ships as finished badge sprites. */
const BADGE_SPRITES: Record<string, string> = {
  '+100': 'badge_plus_100',
  '+250': 'badge_plus_250',
  '+500': 'badge_plus_500',
  '×2': 'badge_x2',
  '×3.5': 'badge_x3_5',
  '×5': 'badge_x5',
  'LOCK!': 'badge_lock',
  'CRIT!': 'badge_crit',
  'BUST!': 'badge_bust',
};

/** How long a badge takes to pop up. */
const RISE_MS = 140;

interface Strip {
  name: string;
  x: number;
  y: number;
  t: number;
  under: boolean;
}
interface Badge {
  label: string;
  tone: BadgeTone;
  x: number;
  y: number;
  /** Where the stack it belongs to starts, and its place in it. */
  from: number;
  row: number;
  t: number;
  life: number;
}
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
  size: number;
  color: string;
}

/** Everything transient on the table: strips, floating badges, particles, shake and hitstop. */
export class VfxManager {
  shakeEnabled = true;
  private strips: Strip[] = [];
  private badges: Badge[] = [];
  private particles: Particle[] = [];
  private shakePower = 0;
  private shakeTimer = 0;
  private freeze = 0;
  offsetX = 0;
  offsetY = 0;

  constructor(
    private readonly assets: Assets,
    private readonly font: BitmapFont,
  ) {}

  /** Plays a strip centred on (x, y). A negative start time delays it. */
  play(name: string, x: number, y: number, options: { delay?: number; under?: boolean } = {}): void {
    this.strips.push({ name, x, y, t: -(options.delay ?? 0), under: options.under ?? false });
  }

  badge(label: string, tone: BadgeTone, x: number, y: number, life = 750): void {
    // Several badges from one spot take the next free row below, up to three.
    const near = this.badges.filter((b) => b.from === y && Math.abs(b.x - x) < 16 && b.t < 400);
    const row = [0, 1, 2].find((n) => !near.some((b) => b.row === n)) ?? 0;
    this.badges.push({ label, tone, x, y: y + row * 12, from: y, row, t: 0, life });
  }

  /** A badge that takes the place of any it would cover, for a row with no room to stack. */
  swapBadge(label: string, tone: BadgeTone, x: number, y: number, life = 750): void {
    const reach = (text: string): number => this.font.measure(text) / 2 + 4;
    this.badges = this.badges.filter(
      (b) => b.from !== y || Math.abs(b.x - x) >= reach(b.label) + reach(label),
    );
    // It starts already risen: popping up from below would cross what the row must not cover.
    this.badges.push({ label, tone, x, y, from: y, row: 0, t: RISE_MS, life: life + RISE_MS });
  }

  burst(x: number, y: number, count: number, colors: readonly string[], power = 60): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = power * (0.35 + Math.random() * 0.65);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - power * 0.4,
        t: 0,
        life: 350 + Math.random() * 350,
        size: Math.random() < 0.3 ? 2 : 1,
        color: colors[i % colors.length]!,
      });
    }
  }

  shake(power: number): void {
    if (this.shakeEnabled) this.shakePower = Math.min(6, Math.max(this.shakePower, power));
  }

  hitstop(ms: number): void {
    this.freeze = Math.max(this.freeze, ms);
  }

  clear(): void {
    this.strips = [];
    this.badges = [];
    this.particles = [];
    this.shakePower = 0;
    this.freeze = 0;
    this.offsetX = 0;
    this.offsetY = 0;
  }

  /** Advances effects and returns the time left for the scene after any hitstop. */
  update(dt: number): number {
    this.shakeTimer -= dt;
    if (this.shakePower > 0.4) {
      if (this.shakeTimer <= 0) {
        this.shakeTimer = 28;
        this.offsetX = Math.round((Math.random() * 2 - 1) * this.shakePower);
        this.offsetY = Math.round((Math.random() * 2 - 1) * this.shakePower);
        this.shakePower *= 0.82;
      }
    } else {
      this.shakePower = 0;
      this.offsetX = 0;
      this.offsetY = 0;
    }

    const frozen = Math.min(this.freeze, dt);
    this.freeze -= frozen;
    const live = dt - frozen;

    for (const s of this.strips) s.t += live;
    this.strips = this.strips.filter((s) => s.t < animDuration(this.assets.anim(s.name)));
    for (const b of this.badges) b.t += live;
    this.badges = this.badges.filter((b) => b.t < b.life);
    for (const p of this.particles) {
      p.t += live;
      p.vy += 190 * (live / 1000);
      p.x += p.vx * (live / 1000);
      p.y += p.vy * (live / 1000);
    }
    this.particles = this.particles.filter((p) => p.t < p.life);
    return live;
  }

  drawUnder(g: Ctx): void {
    this.drawStrips(g, true);
  }

  drawOver(g: Ctx): void {
    this.drawStrips(g, false);
    for (const p of this.particles) {
      g.fillStyle = p.color;
      g.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    for (const b of this.badges) {
      // Pop up fast, hang, then blink out: alpha fades would leave the palette.
      if (b.life - b.t < 160 && Math.floor(b.t / 40) % 2 === 0) continue;
      const rise = 10 * Math.min(1, b.t / RISE_MS) + 5 * (b.t / b.life);
      this.drawBadge(g, b.label, b.tone, b.x, b.y - rise);
    }
  }

  /** Draws a score badge centred on x, using the pack's sprite when one exists. */
  drawBadge(g: Ctx, label: string, tone: BadgeTone, x: number, y: number): void {
    const sprite = BADGE_SPRITES[label];
    if (sprite) {
      const image = this.assets.sprite(sprite);
      g.drawImage(image, Math.round(x - image.width / 2), Math.round(y));
      return;
    }
    const { fill, edge, text } = TONES[tone];
    const w = this.font.measure(label) + 8;
    const left = Math.round(x - w / 2);
    const top = Math.round(y);
    g.fillStyle = C.ink;
    g.fillRect(left, top + 1, w, 11);
    g.fillRect(left + 1, top, w - 2, 13);
    g.fillStyle = edge;
    g.fillRect(left + 1, top + 1, w - 2, 11);
    g.fillStyle = fill;
    g.fillRect(left + 2, top + 2, w - 4, 9);
    this.font.draw(g, label, left + 4, top + 3, { color: text });
  }

  private drawStrips(g: Ctx, under: boolean): void {
    for (const s of this.strips) {
      if (s.under !== under || s.t < 0) continue;
      const def = this.assets.anim(s.name);
      drawAnim(g, def, s.t, s.x - def.frameWidth / 2, s.y - def.frameHeight / 2);
    }
  }
}

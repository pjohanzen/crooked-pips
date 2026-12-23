import type { AnimDef, Assets } from './assetLoader';

export type Ctx = CanvasRenderingContext2D;

export const animDuration = (def: AnimDef): number => (def.frames / def.fps) * 1000;

/** Frame index at `t` ms. One-shot strips hold their last frame. */
export function frameAt(def: AnimDef, t: number): number {
  const frame = Math.floor((Math.max(0, t) / 1000) * def.fps);
  return def.loop ? frame % def.frames : Math.min(frame, def.frames - 1);
}

export function drawFrame(g: Ctx, def: AnimDef, frame: number, x: number, y: number): void {
  const { frameWidth: w, frameHeight: h } = def;
  g.drawImage(def.image, frame * w, 0, w, h, Math.round(x), Math.round(y), w, h);
}

export function drawAnim(g: Ctx, def: AnimDef, t: number, x: number, y: number): void {
  drawFrame(g, def, frameAt(def, t), x, y);
}

/** Plays a strip once, then rests on frame 0: keeps idle relics alive without being noisy. */
export function drawIdleAnim(
  g: Ctx,
  def: AnimDef,
  t: number,
  restMs: number,
  x: number,
  y: number,
): void {
  const length = animDuration(def);
  const phase = t % (length + restMs);
  drawFrame(g, def, phase < length ? Math.floor((phase / length) * def.frames) : 0, x, y);
}

/** A 48x48 character that plays named states and settles back to idle. */
export class Actor {
  private state = 'idle';
  private t = 0;
  private after: string | null = null;

  constructor(
    private readonly assets: Assets,
    readonly name: string,
  ) {}

  /** `after` names the state to fall back to; null loops or holds the last frame. */
  play(state: string, after: string | null = 'idle'): void {
    this.state = state;
    this.t = 0;
    this.after = after;
  }

  update(dt: number): void {
    this.t += dt;
    if (this.after && this.t >= animDuration(this.assets.anim(`${this.name}_${this.state}`))) {
      this.play(this.after, null);
    }
  }

  draw(g: Ctx, x: number, y: number): void {
    drawAnim(g, this.assets.anim(`${this.name}_${this.state}`), this.t, x, y);
  }
}

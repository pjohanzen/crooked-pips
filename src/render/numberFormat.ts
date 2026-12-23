export { formatCompact } from '../engine/endless';

const HALF_LIFE_MS = 70;
const MAX_DURATION_MS = 580;
const LOG_RATIO_THRESHOLD = 1000;

function sanitize(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/** Smooth, frame-rate independent number roller for scores, gold and multipliers. */
export class Odometer {
  private current: number;
  private target: number;
  private elapsed = 0;
  private _settled = true;

  constructor(value = 0) {
    const clean = sanitize(value);
    this.current = clean;
    this.target = clean;
  }

  set(target: number): void {
    const clean = sanitize(target);
    if (clean === this.target) return;
    this.target = clean;
    this.elapsed = 0;
    this._settled = this.current === clean;
  }

  snap(value: number): void {
    const clean = sanitize(value);
    this.current = clean;
    this.target = clean;
    this.elapsed = 0;
    this._settled = true;
  }

  update(dt: number): void {
    if (this._settled || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsed += dt;
    if (this.elapsed >= MAX_DURATION_MS) {
      this.current = this.target;
      this._settled = true;
      return;
    }

    const decay = 0.5 ** (dt / HALF_LIFE_MS);
    let next: number;

    const hi = Math.max(this.current, this.target);
    const lo = Math.min(this.current, this.target);
    const useLog = lo >= 0 && hi / Math.max(1, lo) > LOG_RATIO_THRESHOLD;

    if (useLog) {
      // Ease in log10(1 + x) space so multi-decade jumps visibly climb across digits.
      const u = Math.log10(1 + this.current);
      const v = Math.log10(1 + this.target);
      const logNext = v + (u - v) * decay;
      next = 10 ** logNext - 1;
    } else {
      next = this.target + (this.current - this.target) * decay;
    }

    // Clamp to [lo, hi] so floating-point rounding never overshoots or reverses direction.
    if (!Number.isFinite(next)) {
      next = this.target;
    } else if (this.target >= this.current) {
      next = Math.min(this.target, Math.max(this.current, next));
    } else {
      next = Math.max(this.target, Math.min(this.current, next));
    }

    const absEps = Number.isInteger(this.target) ? 0.45 : 0.0045;
    const relEps = Math.abs(this.target) * 1e-12;
    if (Math.abs(this.target - next) <= Math.max(absEps, relEps)) {
      this.current = this.target;
      this._settled = true;
    } else {
      this.current = next;
    }
  }

  get value(): number {
    if (this._settled) return this.target;
    if (Number.isInteger(this.target)) {
      const rounded = Math.round(this.current);
      return this.target >= this.current
        ? Math.min(this.target, rounded)
        : Math.max(this.target, rounded);
    }
    const rounded = Math.round(this.current * 100) / 100;
    return this.target >= this.current
      ? Math.min(this.target, rounded)
      : Math.max(this.target, rounded);
  }

  get settled(): boolean {
    return this._settled;
  }
}

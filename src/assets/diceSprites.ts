import type { Face, Material } from '../types';
import { MATERIAL_ORDER } from '../engine/catalog';
import { C } from '../render/palette';
import type { Assets } from './assetLoader';
import { type Ctx, drawFrame } from './spriteAnim';

const SIZE = 24;
/** Vertical bob of the die body in each frame of the pack's strips. */
const LOCK_BOB = [0, -1, -1, 0, 1, 0];
const POP_BOB = [0, -2, -1, -1, 1, 0];
const FACES: readonly Face[] = [1, 2, 3, 4, 5, 6, 'special'];

/**
 * The pack's roll, lock and pop strips have one face baked in (lock shows a 5, pop and the end of
 * roll show a 6). These composites keep the authored motion, brackets and flashes but carry the
 * face the die actually has.
 */
export class DiceSprites {
  private readonly lock = new Map<string, HTMLCanvasElement>();
  private readonly pop = new Map<string, HTMLCanvasElement>();
  private readonly land = new Map<string, HTMLCanvasElement>();

  constructor(private readonly assets: Assets) {
    for (const material of MATERIAL_ORDER) {
      for (const face of FACES) {
        const key = `${material}_${face}`;
        this.lock.set(key, this.buildLock(material, face));
        this.pop.set(key, this.buildPop(material, face));
        this.land.set(key, this.buildLand(material, face));
      }
    }
  }

  static(g: Ctx, material: Material, face: Face, x: number, y: number): void {
    g.drawImage(this.assets.sprite(`die_${material}_${face}`), Math.round(x), Math.round(y));
  }

  drawLock(g: Ctx, material: Material, face: Face, t: number, x: number, y: number): void {
    const def = this.assets.anim(`die_${material}_lock`);
    const frame = Math.floor((t / 1000) * def.fps) % def.frames;
    this.blit(g, this.lock.get(`${material}_${face}`)!, frame, x, y);
  }

  /** How far the body of a locked die is lifted at `t`, for marks that must ride on it. */
  lockBob(material: Material, t: number): number {
    const def = this.assets.anim(`die_${material}_lock`);
    return LOCK_BOB[Math.floor((t / 1000) * def.fps) % def.frames] ?? 0;
  }

  drawPop(g: Ctx, material: Material, face: Face, t: number, x: number, y: number): boolean {
    const def = this.assets.anim(`die_${material}_pop`);
    const frame = Math.floor((t / 1000) * def.fps);
    if (frame >= def.frames) return false;
    this.blit(g, this.pop.get(`${material}_${face}`)!, frame, x, y);
    return true;
  }

  /** Tumble frames 0-4, then the landing frames with the real face. False once finished. */
  drawRoll(g: Ctx, material: Material, face: Face, t: number, x: number, y: number): boolean {
    const def = this.assets.anim(`die_${material}_roll`);
    const frame = Math.floor((t / 1000) * def.fps);
    if (frame >= def.frames) return false;
    if (frame < 5) drawFrame(g, def, frame, x, y);
    else this.blit(g, this.land.get(`${material}_${face}`)!, frame - 5, x, y);
    return true;
  }

  private blit(g: Ctx, strip: HTMLCanvasElement, frame: number, x: number, y: number): void {
    g.drawImage(strip, frame * SIZE, 0, SIZE, SIZE, Math.round(x), Math.round(y), SIZE, SIZE);
  }

  private strip(frames: number, paint: (g: Ctx, frame: number, x: number) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE * frames;
    canvas.height = SIZE;
    const g = canvas.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    for (let i = 0; i < frames; i++) {
      g.save();
      g.beginPath();
      g.rect(i * SIZE, 0, SIZE, SIZE);
      g.clip();
      paint(g, i, i * SIZE);
      g.restore();
    }
    return canvas;
  }

  private buildLock(material: Material, face: Face): HTMLCanvasElement {
    const def = this.assets.anim(`die_${material}_lock`);
    const die = this.assets.sprite(`die_${material}_${face}`);
    return this.strip(def.frames, (g, i, x) => {
      const bob = LOCK_BOB[i] ?? 0;
      drawFrame(g, def, i, x, 0);
      g.clearRect(x + 2, 2 + bob, 20, 20);
      g.drawImage(die, x, bob);
    });
  }

  private buildPop(material: Material, face: Face): HTMLCanvasElement {
    const def = this.assets.anim(`die_${material}_pop`);
    const die = this.assets.sprite(`die_${material}_${face}`);
    return this.strip(def.frames, (g, i, x) => {
      const bob = POP_BOB[i] ?? 0;
      if (i === 2) {
        // The authored frame is a larger body: keep it and swap only the face artwork.
        drawFrame(g, def, i, x, 0);
        g.drawImage(die, 4, 5, 16, 14, x + 4, 4, 16, 14);
        return;
      }
      g.drawImage(die, x, bob);
      if (i === 1 || i === 3) {
        g.fillStyle = i === 1 ? C.bone100 : C.goldHi;
        g.fillRect(x + 4, 3 + bob, 16, 18);
        g.fillRect(x + 3, 4 + bob, 18, 16);
      }
    });
  }

  private buildLand(material: Material, face: Face): HTMLCanvasElement {
    const def = this.assets.anim(`die_${material}_roll`);
    const die = this.assets.sprite(`die_${material}_${face}`);
    return this.strip(3, (g, i, x) => {
      if (i === 0) {
        // Squash frame: authored wide body, real face on top.
        drawFrame(g, def, 5, x, 0);
        g.drawImage(die, 4, 6, 16, 12, x + 4, 7, 16, 12);
      } else {
        g.drawImage(die, x, i === 1 ? -1 : 0);
      }
    });
  }
}

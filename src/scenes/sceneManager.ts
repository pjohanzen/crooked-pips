import type { Mood } from '../audio/soundEngine';
import { VIEW_H, VIEW_W } from '../render/canvasHost';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Game } from './game';

export interface Scene {
  readonly mood: Mood;
  update(dt: number): void;
  /** Draws and handles input: widgets are immediate-mode. */
  draw(ui: Ui): void;
  /** Escape or right click. */
  back(): void;
  /** The gamepad's X and Y roll and keep here. */
  readonly dicePad?: boolean;
}

export interface Overlay {
  /** Where the keyboard starts. */
  readonly focus?: string;
  draw(ui: Ui): void;
  back(): void;
  /** The gamepad's Start. Without it, Start does nothing here. */
  start?(): void;
}

const WIPE_MS = 190;
const CELL = 20;

/** Runs one scene, a stack of modal overlays above it, and the wipe between scenes. */
export class SceneManager {
  private scene: Scene | null = null;
  private overlays: { overlay: Overlay; focus: string | null }[] = [];
  private pending: (() => Scene) | null = null;
  private wipe = 0;
  private wiping: 'out' | 'in' | null = null;

  constructor(private readonly game: Game) {}

  get hasOverlay(): boolean {
    return this.overlays.length > 0;
  }

  isTop(overlay: Overlay): boolean {
    return this.overlays.at(-1)?.overlay === overlay;
  }

  go(create: () => Scene): void {
    if (this.pending) return;
    this.pending = create;
    this.wiping = 'out';
    this.wipe = 0;
  }

  open(overlay: Overlay): void {
    this.overlays.push({ overlay, focus: this.game.ui.focusId });
    this.game.ui.focusId = overlay.focus ?? null;
    this.dropKeys();
  }

  close(): void {
    const closed = this.overlays.pop();
    if (closed) this.game.ui.focusId = closed.focus;
    this.dropKeys();
  }

  /** Keys pressed in the very frame a layer opens or closes were not meant for the other layer. */
  private dropKeys(): void {
    this.game.input.keys = [];
  }

  closeAll(): void {
    this.overlays = [];
  }

  frame(dt: number): void {
    const { ui, input, host } = this.game;
    // Also in the frame the next scene appears: it was typed while the old one was going.
    if (this.wiping === 'out') input.drop();
    input.tapNow = null;
    this.updateWipe(dt);
    if (!this.hasOverlay) this.scene?.update(dt);

    if (input.takePad('Pause')) this.start();
    // Only the table rolls and keeps. A seed being typed must not get an R from the pad.
    if (this.hasOverlay || !this.scene?.dicePad) input.takePad('r', ' ');
    if (input.takeKey('Escape') || input.cancelled) {
      const top = this.overlays.at(-1);
      if (ui.cancelDrag() || (input.cancelled && ui.inspectAtPointer())) input.cancelled = false;
      else if (top) top.overlay.back();
      else this.scene?.back();
    }

    ui.begin(host.g, dt);
    if (this.hasOverlay) input.withoutKeys(() => this.scene?.draw(ui));
    else this.scene?.draw(ui);
    // Copy: an overlay may close itself or open another while it draws.
    for (const { overlay } of [...this.overlays]) {
      ui.modal(() => {
        ui.dim();
        overlay.draw(ui);
      });
    }
    // The scene underneath may have turned arrow navigation off for itself.
    if (this.hasOverlay) ui.navEnabled = true;
    ui.end();
    this.game.toasts.update(dt);
    this.game.toasts.draw(ui);
    this.drawWipe();
  }

  /** Start pauses wherever there is a gear to click, closing any pop-up on the way, and resumes. */
  private start(): void {
    const top = this.overlays.at(-1);
    if (top) {
      top.overlay.start?.();
      return;
    }
    if (!this.game.ui.has('pause')) return;
    for (let i = 0; i < 3 && !this.hasOverlay; i++) this.scene?.back();
  }

  private updateWipe(dt: number): void {
    if (!this.wiping) return;
    this.wipe += dt / WIPE_MS;
    if (this.wipe < 1) return;
    if (this.wiping === 'in') {
      this.wiping = null;
      return;
    }
    const create = this.pending;
    this.pending = null;
    this.closeAll();
    this.game.ui.reset();
    this.game.toasts.held = false;
    if (create) {
      this.scene = create();
      this.game.audio.setMood(this.scene.mood);
    }
    this.wiping = 'in';
    this.wipe = 0;
  }

  /** Diagonal wave of growing squares, like dice tumbling over the screen. */
  private drawWipe(): void {
    if (!this.wiping) return;
    const g = this.game.host.g;
    const progress = this.wiping === 'out' ? this.wipe : 1 - this.wipe;
    g.fillStyle = C.ink;
    for (let y = 0; y < VIEW_H; y += CELL) {
      for (let x = 0; x < VIEW_W; x += CELL) {
        const lag = ((x + y) / (VIEW_W + VIEW_H)) * 0.5;
        const size = Math.round(CELL * Math.max(0, Math.min(1, (progress - lag) * 2)));
        if (size > 0) {
          const inset = (CELL - size) >> 1;
          g.fillRect(x + inset, y + inset, size, size);
        }
      }
    }
  }
}

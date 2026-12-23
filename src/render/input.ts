import type { CanvasHost } from './canvasHost';

export interface KeyPress {
  key: string;
  shift: boolean;
}

/** Collects DOM events between frames. The frame loop reads them, then calls endFrame. */
export class Input {
  x = -1;
  y = -1;
  down = false;
  pressed = false;
  released = false;
  cancelled = false;
  moved = false;
  keys: KeyPress[] = [];
  pasted = '';
  private left = false;
  private readonly heldKeys = new Set<string>();

  constructor(host: CanvasHost, onGesture: () => void) {
    const track = (e: PointerEvent): void => {
      const p = host.toLogical(e.clientX, e.clientY);
      if (Math.abs(p.x - this.x) + Math.abs(p.y - this.y) > 0.2) this.moved = true;
      this.x = p.x;
      this.y = p.y;
      this.left = false;
    };
    const canvas = host.canvas;
    canvas.addEventListener('pointermove', track);
    canvas.addEventListener('pointerdown', (e) => {
      onGesture();
      track(e);
      if (e.button === 2) {
        this.cancelled = true;
        return;
      }
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      this.down = true;
      this.pressed = true;
    });
    canvas.addEventListener('pointerup', (e) => {
      track(e);
      if (e.button !== 0) return;
      this.down = false;
      this.released = true;
    });
    canvas.addEventListener('pointercancel', () => (this.down = false));
    // A lifted finger leaves in the same instant, before a frame has seen where the tap was.
    canvas.addEventListener('pointerleave', () => (this.left = !this.down));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      // Leave browser and system shortcuts alone.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      onGesture();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Tab', 'Backspace'].includes(e.key)) {
        e.preventDefault();
      }
      // Held keys may repeat for navigation and typing, never for actions.
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (e.repeat && !/^(Arrow|Backspace)/.test(e.key)) return;
      this.heldKeys.add(key);
      this.keys.push({ key, shift: e.shiftKey });
    });
    window.addEventListener('keyup', (e) =>
      this.heldKeys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key),
    );
    window.addEventListener('paste', (e) => (this.pasted = e.clipboardData?.getData('text') ?? ''));
    window.addEventListener('blur', () => {
      this.down = false;
      this.heldKeys.clear();
    });
  }

  hasKey(...names: string[]): boolean {
    return this.keys.some((k) => names.includes(k.key));
  }

  /** Whether a key is being held down right now. */
  isHeld(key: string): boolean {
    return this.heldKeys.has(key);
  }

  /** Reads a key and removes it, so nothing further down the stack reacts to it. */
  takeKey(...names: string[]): boolean {
    const index = this.keys.findIndex((k) => names.includes(k.key));
    if (index < 0) return false;
    this.keys.splice(index, 1);
    return true;
  }

  /** Runs `use` as if nothing was typed: what lies under an overlay must not react to its keys. */
  withoutKeys(use: () => void): void {
    const typed = this.keys;
    this.keys = [];
    use();
    this.keys = typed;
  }

  endFrame(): void {
    if (this.left) {
      this.left = false;
      this.x = -1;
      this.y = -1;
    }
    this.pressed = false;
    this.released = false;
    this.cancelled = false;
    this.moved = false;
    this.keys = [];
    this.pasted = '';
  }
}

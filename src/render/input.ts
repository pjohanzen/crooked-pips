import type { CanvasHost } from './canvasHost';
import type { Rect } from './tooltipRenderer';

export interface KeyPress {
  key: string;
  shift: boolean;
  /** Pressed on a gamepad. The table gives some keys another meaning there. */
  pad?: true;
}

interface PointerStep {
  /** The left button or a finger goes down. */
  press: boolean;
  run: () => void;
}

const inside = ({ x, y, w, h }: Rect, p: { x: number; y: number }): boolean =>
  p.x >= x && p.x < x + w && p.y >= y && p.y < y + h;

const focusCanvas = (canvas: HTMLCanvasElement): void => {
  try {
    canvas.focus({ preventScroll: true });
  } catch {
    try {
      canvas.focus();
    } catch {
      // A canvas that cannot take focus is still playable by pointer.
    }
  }
};

const isTypingTarget = (target: EventTarget | null): boolean =>
  (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement) ||
  (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement);

/** Collects DOM events between frames. The frame loop reads them, then calls endFrame. */
export class Input {
  x = -1;
  y = -1;
  /** No pointer over the game: a lifted finger, or a mouse that left. */
  away = true;
  down = false;
  pressed = false;
  released = false;
  /** Where the last press and release were. By the next frame a quick pointer is already somewhere else. */
  pressedAt = { x: -1, y: -1 };
  releasedAt = { x: -1, y: -1 };
  cancelled = false;
  moved = false;
  keys: KeyPress[] = [];
  pasted = '';
  /** On web builds F11 toggles fullscreen through the game, caught if the frame refuses. */
  onFullscreen?: () => void;
  /** Asked first about every press, in window coordinates. Returns true to keep it, and its release, from the game. */
  claim: ((clientX: number, clientY: number) => boolean) | null = null;
  private claimedId: number | null = null;
  /**
   * Runs during the event that ends a tap on `rect`, before any frame sees it. Safari lets a page copy text
   * only then. The scene on screen sets it again every frame.
   */
  tapNow: { rect: Rect; run: () => void } | null = null;
  /** The press now down began on that `rect`. One that began before it was there is meant for something else. */
  private onTapNow = false;
  private left = false;
  private readonly heldKeys = new Set<string>();

  /** What happened after a tap ended in this frame. A frame shows one tap, so the next one waits for its turn. */
  private waiting: PointerStep[] = [];

  constructor(host: CanvasHost, onGesture: () => void) {
    const { canvas } = host;
    const track = (e: PointerEvent): void => {
      const p = host.toLogical(e.clientX, e.clientY);
      if (Math.abs(p.x - this.x) + Math.abs(p.y - this.y) > 0.2) this.moved = true;
      this.x = p.x;
      this.y = p.y;
      this.away = false;
      this.left = false;
    };
    const press = (e: PointerEvent): void =>
      this.step(e.button === 0, () => {
        track(e);
        if (e.button === 2) this.cancelled = true;
        if (e.button !== 0) return;
        this.down = true;
        this.pressed = true;
        this.pressedAt = { x: this.x, y: this.y };
      });
    const release = (e: PointerEvent): void =>
      this.step(false, () => {
        track(e);
        if (e.button !== 0) return;
        this.down = false;
        this.released = true;
        this.releasedAt = { x: this.x, y: this.y };
      });
    const letGo = (): void => this.step(false, () => (this.down = false));

    canvas.addEventListener('pointermove', (e) => {
      if (this.isClaimed(e)) return;
      // While one mouse button is down, browsers report the others as a move.
      if (e.button === 0) (e.buttons & 1 ? press : release)(e);
      else if (e.button === 2 && e.buttons & 2) press(e);
      else this.step(false, () => track(e));
    });
    canvas.addEventListener('pointerdown', (e) => {
      focusCanvas(canvas);
      onGesture();
      this.claimedId = null;
      if (e.button === 0 && this.claim?.(e.clientX, e.clientY)) {
        this.claimedId = e.pointerId;
        return;
      }
      if (e.button === 0) {
        canvas.setPointerCapture(e.pointerId);
        this.onTapNow = this.tapNow !== null && inside(this.tapNow.rect, host.toLogical(e.clientX, e.clientY));
      }
      press(e);
    });
    canvas.addEventListener(
      'touchstart',
      () => {
        focusCanvas(canvas);
        onGesture();
      },
      { passive: true },
    );
    canvas.addEventListener('touchend', () => onGesture(), { passive: true });
    canvas.addEventListener('pointerup', (e) => {
      if (this.isClaimed(e)) {
        this.claimedId = null;
        return;
      }
      release(e);
      const { tapNow, onTapNow } = this;
      if (e.button === 0 && onTapNow && tapNow && inside(tapNow.rect, host.toLogical(e.clientX, e.clientY))) tapNow.run();
    });
    canvas.addEventListener('pointercancel', () => {
      this.claimedId = null;
      letGo();
    });
    // A lifted finger leaves in the same instant, before a frame has seen where the tap was.
    canvas.addEventListener('pointerleave', () => this.step(false, () => (this.left = !this.down)));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (isTypingTarget(e.target)) return;
      if (e.key === 'F11') {
        e.preventDefault();
        this.onFullscreen?.();
        return;
      }
      // Leave browser and system shortcuts alone.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      onGesture();
      if (
        [
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          ' ',
          'Spacebar',
          'PageUp',
          'PageDown',
          'Tab',
          'Backspace',
        ].includes(e.key)
      ) {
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
      this.claimedId = null;
      letGo();
      this.heldKeys.clear();
    });
  }

  private isClaimed(e: PointerEvent): boolean {
    return this.claimedId !== null && this.claimedId === e.pointerId;
  }

  private step(press: boolean, run: () => void): void {
    this.waiting.push({ press, run });
    this.catchUp();
  }

  private catchUp(): void {
    while (this.waiting.length > 0 && !(this.released && this.waiting[0]!.press)) this.waiting.shift()!.run();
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

  /** Adds what a gamepad pressed. Only the first counts, so one frame never does two things. Buttons come before directions. */
  pushPad(presses: readonly KeyPress[]): void {
    const first = presses[0];
    if (first) this.keys.push({ ...first, pad: true });
  }

  /** The gamepad's key among `names`, removed. Every key when none are named. */
  takePad(...names: string[]): string | null {
    const index = this.keys.findIndex((k) => k.pad && (names.length === 0 || names.includes(k.key)));
    return index < 0 ? null : this.keys.splice(index, 1)[0]!.key;
  }

  /** Runs `use` as if nothing was typed: what lies under an overlay must not react to its keys. */
  withoutKeys(use: () => void): void {
    const typed = this.keys;
    this.keys = [];
    use();
    this.keys = typed;
  }

  /** Forgets this frame's input and everything waiting: the screen is changing. */
  drop(): void {
    this.waiting = [];
    this.endFrame();
  }

  endFrame(): void {
    if (this.left) {
      this.left = false;
      this.away = true;
      this.x = -1;
      this.y = -1;
    }
    this.pressed = false;
    this.released = false;
    this.cancelled = false;
    this.moved = false;
    this.keys = [];
    this.pasted = '';
    this.catchUp();
  }
}

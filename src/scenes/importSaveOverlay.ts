import { decodeSave } from '../platform/saveCodec';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

const PANEL = { x: 42, y: 28, w: 236, h: 124 };
const PROMPT = 'Paste Crooked Pips save code (CP1:...):';
const BLOCKED_DESKTOP = 'PASTE BLOCKED: USE CTRL+V / CMD+V';
const BLOCKED_TOUCH = 'PASTE BLOCKED: LONG-PRESS TO PASTE';

interface PolicyDocument extends Document {
  readonly featurePolicy?: { allowsFeature(name: string): boolean };
}

/** Asking for the clipboard where a frame forbids it logs a console error, so check the policy first. */
const clipboardReadAllowed = (): boolean => {
  try {
    if (typeof document === 'undefined') return true;
    return (document as PolicyDocument).featurePolicy?.allowsFeature('clipboard-read') ?? true;
  } catch {
    return true;
  }
};

const isTouchScreen = (): boolean => {
  try {
    if (typeof window !== 'undefined' && window.matchMedia?.('(any-pointer: coarse)').matches) return true;
  } catch {
    // Fall through to touch points.
  }
  return typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
};

/** Reads a `CP1:` backup code from the clipboard, a paste event, or a fallback prompt. */
export class ImportSaveOverlay implements Overlay {
  readonly focus = 'import-paste';
  private code = '';
  private error = '';
  private blocked = false;
  /** A pointer tap on PASTE already ran during its pointerup event. */
  private tapPasted = false;

  constructor(private readonly game: Game) {}

  back(): void {
    this.game.scenes.close();
  }

  draw(ui: Ui): void {
    if (ui.input.pasted.length > 0) this.setCode(ui.input.pasted);
    if (ui.popup('import-save', PANEL)) {
      this.back();
      return;
    }
    ui.text('IMPORT SAVE', 160, 38, { color: C.goldHi, align: 'center' });
    ui.text('PASTE CP1:... CODE (CTRL+V)', 160, 50, { color: C.bone500, align: 'center' });
    this.drawPreview(ui);
    if (this.error) {
      ui.text('INVALID SAVE', 160, 97, { color: C.redHi, align: 'center' });
      ui.text(this.error, 160, 108, { color: C.redHi, align: 'center' });
    } else if (this.blocked) {
      ui.text(isTouchScreen() ? BLOCKED_TOUCH : BLOCKED_DESKTOP, 160, 108, {
        color: C.redHi,
        align: 'center',
      });
    }
    const pasteRect = { x: 56, y: 124, w: 64, h: 18 };
    const paste = ui.button('import-paste', 'PASTE', pasteRect.x, pasteRect.y, pasteRect.w, 'slate');
    if (this.game.scenes.isTop(this)) {
      ui.input.tapNow = {
        rect: pasteRect,
        run: () => {
          this.tapPasted = true;
          this.paste();
        },
      };
    }
    const alreadyPasted = this.tapPasted;
    this.tapPasted = false;
    if (paste.clicked && !alreadyPasted) this.paste();
    if (ui.button('import-apply', 'IMPORT', 128, 124, 64, 'mint').clicked) this.importCode();
    if (ui.button('import-cancel', 'CANCEL', 200, 124, 64, 'dark').clicked) this.back();
  }

  private drawPreview(ui: Ui): void {
    ui.panel('panel_dark_9s', 58, 62, 204, 26);
    const code = this.code.trim();
    if (code.length === 0) {
      ui.text('WAITING FOR PASTE...', 160, 71, { color: C.slate300, align: 'center' });
      return;
    }
    const head = code.slice(0, 18);
    const tail = code.length > 22 ? code.slice(-4) : '';
    ui.text(`${head}${tail ? `...${tail}` : ''}`, 160, 66, { color: C.goldHi, align: 'center' });
    ui.text(`${code.length} CHARS`, 160, 76, { color: C.slate300, align: 'center' });
  }

  private setCode(raw: string): void {
    this.code = raw;
    this.error = '';
    this.blocked = false;
  }

  private acceptText(text: unknown): boolean {
    if (typeof text !== 'string' || text.trim().length === 0) return false;
    this.setCode(text);
    return true;
  }

  private paste(): void {
    this.blocked = false;
    let clipboard: Clipboard | undefined;
    try {
      clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    } catch {
      clipboard = undefined;
    }
    if (clipboard && typeof clipboard.readText === 'function' && clipboardReadAllowed()) {
      try {
        const read: unknown = clipboard.readText();
        if (read && typeof (read as PromiseLike<unknown>).then === 'function') {
          void Promise.resolve(read).then(
            (text) => {
              if (!this.acceptText(text)) this.promptFallback();
            },
            () => this.promptFallback(),
          );
          return;
        }
        if (typeof read === 'string') {
          if (this.acceptText(read)) return;
          this.promptFallback();
          return;
        }
      } catch {
        // A refused or missing clipboard falls through to the prompt.
      }
    }
    this.promptFallback();
  }

  private promptFallback(): void {
    try {
      if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
        const text = window.prompt(PROMPT);
        if (this.acceptText(text)) return;
      }
    } catch {
      // Some frames forbid the prompt as well; the paste event still works.
    }
    this.blocked = true;
  }

  private importCode(): void {
    this.blocked = false;
    const result = decodeSave(this.code);
    if (!result.ok) {
      this.error = result.error;
      return;
    }
    const { game } = this;
    Object.assign(game.profile, result.profile);
    game.save.saveProfile(game.profile);
    game.toasts.push({
      title: 'SAVE IMPORTED',
      text: `${result.profile.runs} runs restored`,
      tone: 'unlock',
      icon: 'icon_check',
    });
    game.audio.play('unlock_feat');
    this.back();
  }
}

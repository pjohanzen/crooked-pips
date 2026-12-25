import { decodeSave } from '../platform/saveCodec';
import { C } from '../render/palette';
import type { Ui } from '../render/ui';
import type { Game } from './game';
import type { Overlay } from './sceneManager';

const PANEL = { x: 42, y: 28, w: 236, h: 124 };
const PROMPT = 'Paste Crooked Pips save code (CP1:...):';

/** Reads a `CP1:` backup code from the clipboard, a paste event, or a fallback prompt. */
export class ImportSaveOverlay implements Overlay {
  readonly focus = 'import-paste';
  private code = '';
  private error = '';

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
    }
    if (ui.button('import-paste', 'PASTE', 56, 124, 64, 'slate').clicked) this.paste();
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
  }

  private paste(): void {
    let clipboard: Clipboard | undefined;
    try {
      clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    } catch {
      clipboard = undefined;
    }
    if (clipboard && typeof clipboard.readText === 'function') {
      try {
        const read: unknown = clipboard.readText();
        if (read && typeof (read as PromiseLike<unknown>).then === 'function') {
          void Promise.resolve(read).then(
            (text) => {
              if (typeof text === 'string' && text.trim().length > 0) this.setCode(text);
              else this.promptFallback();
            },
            () => this.promptFallback(),
          );
          return;
        }
        if (typeof read === 'string') {
          if (read.trim().length > 0) this.setCode(read);
          else this.promptFallback();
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
      if (typeof window === 'undefined' || typeof window.prompt !== 'function') return;
      const text = window.prompt(PROMPT);
      if (typeof text === 'string') this.setCode(text);
    } catch {
      // Some frames forbid the prompt as well; the paste event still works.
    }
  }

  private importCode(): void {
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

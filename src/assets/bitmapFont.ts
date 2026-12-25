import { C } from '../render/palette';
import type { Assets, FontMeta } from './assetLoader';
import type { Ctx } from './spriteAnim';

/** Glyphs the pack's font lacks, drawn on its own 5x7 grid into the atlas's unused cells. */
const EXTRA_GLYPHS: Record<string, string[]> = {
  "'": ['..#..', '..#..'],
  '"': ['.#.#.', '.#.#.'],
  '×': ['.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  '·': ['.....', '.....', '.....', '..#..'],
  '=': ['.....', '.....', '####.', '.....', '####.'],
  '#': ['.....', '.#.#.', '#####', '.#.#.', '#####', '.#.#.'],
  '<': ['.....', '...#.', '..#..', '.#...', '..#..', '...#.'],
  '>': ['.....', '.#...', '..#..', '...#.', '..#..', '.#...'],
  _: ['.....', '.....', '.....', '.....', '.....', '.....', '#####'],
};

export const LINE_HEIGHT = 9;

/** ^x switches colour inline. ^0 returns to the colour the text started with. */
const INLINE: Record<string, string> = {
  y: C.goldHi,
  g: C.mintHi,
  r: C.redHi,
  b: C.ice,
  v: C.violetHi,
  w: C.bone100,
  d: C.slate300,
};

export type Align = 'left' | 'center' | 'right';

export interface TextOptions {
  color?: string;
  align?: Align;
  /** Drop shadow colour, or null for none. */
  shadow?: string | null;
  outline?: boolean;
}

export const stripCodes = (text: string): string => text.replace(/\^[a-z0]/g, '');

export class BitmapFont {
  private readonly meta: FontMeta;
  private readonly cells = new Map<string, number>();
  private readonly atlas: HTMLCanvasElement;
  private readonly tints = new Map<string, HTMLCanvasElement>();

  constructor(assets: Assets) {
    this.meta = assets.font;
    const source = assets.sprite('bitmap_font_6x8');
    this.atlas = document.createElement('canvas');
    this.atlas.width = source.width;
    this.atlas.height = source.height;
    const g = this.atlas.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(source, 0, 0);
    this.meta.order.forEach((char, i) => this.cells.set(char, i));

    let cell = this.meta.order.length;
    g.fillStyle = C.bone100;
    for (const [char, rows] of Object.entries(EXTRA_GLYPHS)) {
      const [sx, sy] = this.cellOrigin(cell);
      rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) if (row[x] === '#') g.fillRect(sx + x, sy + y, 1, 1);
      });
      this.cells.set(char, cell++);
    }
  }

  measure(text: string): number {
    return Math.max(0, stripCodes(text).length * this.meta.cellWidth - 1);
  }

  draw(g: Ctx, text: string, x: number, y: number, options: TextOptions = {}): void {
    const { color = C.bone100, align = 'left', shadow = C.ink, outline = false } = options;
    const width = this.measure(text);
    const left = Math.round(align === 'center' ? x - width / 2 : align === 'right' ? x - width : x);
    const top = Math.round(y);
    if (outline) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx || dy) this.run(g, text, left + dx, top + dy, C.ink, false);
        }
      }
    } else if (shadow) {
      this.run(g, text, left + 1, top + 1, shadow, false);
    }
    this.run(g, text, left, top, color, true);
  }

  /** Greedy word wrap. Inline colours carry over to the next line. */
  wrap(text: string, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      let active = '';
      for (const word of paragraph.split(' ')) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && this.measure(candidate) > maxWidth) {
          lines.push(line);
          line = active + word;
        } else {
          line = candidate;
        }
        const codes = word.match(/\^[a-z0]/g);
        if (codes) active = codes.at(-1) === '^0' ? '' : codes.at(-1)!;
      }
      lines.push(line);
    }
    return lines;
  }

  private run(g: Ctx, text: string, x: number, y: number, color: string, inline: boolean): void {
    const { cellWidth: w, cellHeight: h } = this.meta;
    let tint = this.tint(color);
    let cursor = x;
    const upper = text.toUpperCase();
    for (let i = 0; i < upper.length; i++) {
      const char = upper[i]!;
      if (char === '^') {
        const code = text[++i] ?? '0';
        if (inline) tint = this.tint(INLINE[code] ?? color);
        continue;
      }
      const cell = this.cells.get(char);
      if (cell !== undefined && char !== ' ') {
        const [sx, sy] = this.cellOrigin(cell);
        g.drawImage(tint, sx, sy, w, h, cursor, y, w, h);
      }
      cursor += w;
    }
  }

  private cellOrigin(cell: number): [number, number] {
    const columns = this.atlas.width / this.meta.cellWidth;
    return [
      (cell % columns) * this.meta.cellWidth,
      Math.floor(cell / columns) * this.meta.cellHeight,
    ];
  }

  private tint(color: string): HTMLCanvasElement {
    let canvas = this.tints.get(color);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = this.atlas.width;
      canvas.height = this.atlas.height;
      const g = canvas.getContext('2d')!;
      g.imageSmoothingEnabled = false;
      g.drawImage(this.atlas, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = color;
      g.fillRect(0, 0, canvas.width, canvas.height);
      this.tints.set(color, canvas);
    }
    return canvas;
  }
}

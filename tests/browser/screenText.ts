import type { Player } from './player';

/** One line of text as the game drew it, in capitals, with its place on the 320x180 screen. */
export interface Line {
  text: string;
  x: number;
  y: number;
}
interface Glyph {
  cell: number;
  x: number;
  y: number;
}
type Spy = Window & { glyphs?: Glyph[] };

const CELL = { w: 6, h: 8 };
/** The characters the font file lacks, in the order BitmapFont adds them. */
const EXTRA = ["'", '"', '×', '·', '=', '#', '<', '>', '_'];

/** Notes every letter of a frame. Installed on the running page, so it also works after a reload. */
function spy({ w, h }: { w: number; h: number }): void {
  const page = window as Spy;
  if (page.glyphs) return;
  page.glyphs = [];
  let frame: Glyph[] = [];
  const draw = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void;
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
    const [source, sx, sy, sw, sh, x, y] = args as [HTMLCanvasElement, ...number[]];
    if (args.length === 9 && sw === w && sh === h) {
      frame.push({ cell: (sy! / h) * (source.width / w) + sx! / w, x: x!, y: y! });
    }
    draw.apply(this, args);
  };
  const next = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (run) =>
    next((now) => {
      frame = [];
      run(now);
      page.glyphs = frame;
    });
}

/** All text on the screen. Shadows and outlines show up as copies one pixel away. */
export async function readLines(p: Player): Promise<Line[]> {
  await p.page.evaluate(spy, CELL);
  await p.wait(80);
  const [glyphs, order] = await p.page.evaluate(async () => {
    const font = (await (await fetch('assets/crooked_pips/sprites/ui/font/bitmap_font_6x8.json')).json()) as { order: string[] };
    return [(window as Spy).glyphs ?? [], font.order] as const;
  });
  const chars = [...order, ...EXTRA];
  const rows = new Map<number, Map<number, string>>();
  for (const { cell, x, y } of glyphs) {
    if (!rows.has(y)) rows.set(y, new Map());
    rows.get(y)!.set(x, chars[cell] ?? '?');
  }
  const lines: Line[] = [];
  for (const [y, row] of rows) {
    for (const start of [...row.keys()].sort((a, b) => a - b)) {
      if (row.has(start - CELL.w) || row.has(start - 2 * CELL.w)) continue;
      let text = '';
      for (let x = start; row.has(x) || row.has(x + CELL.w); x += CELL.w) text += row.get(x) ?? ' ';
      lines.push({ text, x: start, y });
    }
  }
  return lines;
}

export const readScreen = async (p: Player): Promise<string[]> => [...new Set((await readLines(p)).map((line) => line.text))].sort();

/** Waits until the screen shows `text`, as a line or a part of one. */
export async function see(p: Player, text: string, ms = 12_000): Promise<string[]> {
  let lines: string[] = [];
  for (const end = Date.now() + ms; Date.now() < end; await p.wait(60)) {
    lines = await readScreen(p);
    if (lines.some((line) => line.includes(text.toUpperCase()))) return lines;
  }
  throw new Error(`Never saw "${text}". On screen: ${lines.join(' | ')}`);
}

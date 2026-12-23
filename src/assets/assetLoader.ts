export interface AnimDef {
  name: string;
  image: CanvasImageSource;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  fps: number;
  loop: boolean;
}

interface AnimJson {
  animations: Record<string, Omit<AnimDef, 'name' | 'image'> & { file: string }>;
}
interface ManifestJson {
  files: { path: string }[];
}

export interface FontMeta {
  cellWidth: number;
  cellHeight: number;
  order: string[];
}

export const ASSET_ROOT = `${import.meta.env.BASE_URL}assets/crooked_pips/`;

/** Reference art, store capsules and packed duplicates of sprites that are loaded one by one. */
const SKIP = /\/(mockups|capsules|sheets)\/|_sheet\.png$|_3state\.png$|_icon_\d+x\d+\.png$/;

export function isRuntimeSprite(path: string): boolean {
  return path.startsWith('sprites/') && path.endsWith('.png') && !SKIP.test(path);
}

export const spriteKey = (path: string): string => path.slice(path.lastIndexOf('/') + 1, -4);

/** Every runtime sprite, keyed by file name without extension, plus the animation table. */
export class Assets {
  readonly images = new Map<string, HTMLImageElement>();
  private readonly anims = new Map<string, AnimDef>();
  font!: FontMeta;

  sprite(name: string): HTMLImageElement {
    const image = this.images.get(name);
    if (!image) throw new Error(`Unknown sprite: ${name}`);
    return image;
  }

  anim(name: string): AnimDef {
    const def = this.anims.get(name);
    if (!def) throw new Error(`Unknown animation: ${name}`);
    return def;
  }

  static async load(onProgress: (done: number, total: number) => void): Promise<Assets> {
    const json = async <T>(path: string): Promise<T> => {
      const response = await fetch(ASSET_ROOT + path);
      if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
      return (await response.json()) as T;
    };
    const [animations, manifest, font] = await Promise.all([
      json<AnimJson>('data/animations.json'),
      json<ManifestJson>('data/manifest.json'),
      json<FontMeta>('sprites/ui/font/bitmap_font_6x8.json'),
    ]);

    const assets = new Assets();
    assets.font = font;
    const paths = manifest.files.map((f) => f.path).filter(isRuntimeSprite);
    let done = 0;
    await Promise.all(
      paths.map(async (path) => {
        const image = new Image();
        image.src = ASSET_ROOT + path;
        try {
          await image.decode();
        } catch {
          throw new Error(`Could not load ${path}`);
        }
        assets.images.set(spriteKey(path), image);
        onProgress(++done, paths.length);
      }),
    );
    for (const [name, def] of Object.entries(animations.animations)) {
      const { file, ...rest } = def;
      assets.anims.set(name, { name, ...rest, image: assets.sprite(spriteKey(file)) });
    }
    return assets;
  }
}

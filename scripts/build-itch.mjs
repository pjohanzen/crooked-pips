import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ITCH = join(ROOT, 'dist-itch');
const ZIP_NAME = 'crooked-pips-web.zip';
const ASSET_PREFIX = 'assets/crooked_pips/';
const REQUIRED_JSON = [
  `${ASSET_PREFIX}data/animations.json`,
  `${ASSET_PREFIX}data/manifest.json`,
  `${ASSET_PREFIX}sprites/ui/font/bitmap_font_6x8.json`,
];

/** Mirrors src/assets/assetLoader.ts so the archive check stays aligned with runtime loading. */
const SKIP_SPRITE = /\/(mockups|capsules|sheets)\/|_sheet\.png$|_3state\.png$|_icon_\d+x\d+\.png$/;
const isRuntimeSprite = (p) => p.startsWith('sprites/') && p.endsWith('.png') && !SKIP_SPRITE.test(p);

const ITCH_MAX_FILES = 1000;
const ITCH_MAX_UNPACKED_BYTES = 500_000_000;
const ITCH_MAX_FILE_BYTES = 200_000_000;
const ITCH_MAX_PATH_CHARS = 240;

// Fixed DOS timestamp (1980-01-01 00:00:00) so identical inputs produce identical archive bytes.
const DOS_TIME = 0x0000;
const DOS_DATE = 0x0021;
const UTF8_FLAG = 0x0800;
const DEFLATE_METHOD = 8;
const ZIP_VERSION = 20;

function collectFiles(rootDir, prefix = '') {
  const files = [];
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const fullPath = join(rootDir, entry.name);
    const relPath = prefix ? posix.join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath, relPath));
    } else if (entry.isFile()) {
      files.push({ name: relPath, fullPath, data: readFileSync(fullPath) });
    }
  }
  return files;
}

function compareNames(a, b) {
  if (a.name < b.name) return -1;
  if (a.name > b.name) return 1;
  return 0;
}

function buildZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = Buffer.from(file.name, 'utf8');
    const crc = crc32(file.data) >>> 0;
    const compressed = deflateRawSync(file.data, { level: 9 });

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(ZIP_VERSION, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(DEFLATE_METHOD, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(ZIP_VERSION, 4);
    central.writeUInt16LE(ZIP_VERSION, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(DEFLATE_METHOD, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBytes);

    offset += local.length + nameBytes.length + compressed.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function collectLocalHtmlRefs(html) {
  const refs = [];
  for (const match of html.matchAll(/(?:src|href)\s*=\s*["']([^"'?#]+)(?:[?#][^"']*)?["']/gi)) {
    const raw = match[1].trim();
    if (!raw || raw.startsWith('/') || /^(?:https?:|data:|mailto:|blob:|javascript:)/i.test(raw)) continue;
    refs.push(raw.replace(/^\.\//, ''));
  }
  return refs;
}

function pruneEmptyDirs(dir, isRoot = true) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    pruneEmptyDirs(join(dir, entry.name), false);
  }
  if (!isRoot && readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
}

function pruneUnusedAssets(stageDir, files) {
  const byName = new Map(files.map((file) => [file.name, file]));
  const manifestFile = byName.get(`${ASSET_PREFIX}data/manifest.json`);
  if (!manifestFile) return files;

  const keep = new Set(REQUIRED_JSON);
  const manifest = JSON.parse(manifestFile.data.toString('utf8'));
  for (const entry of manifest.files) {
    if (isRuntimeSprite(entry.path)) keep.add(`${ASSET_PREFIX}${entry.path}`);
  }
  const animFile = byName.get(`${ASSET_PREFIX}data/animations.json`);
  if (animFile) {
    const anims = JSON.parse(animFile.data.toString('utf8'));
    for (const def of Object.values(anims.animations ?? {})) {
      if (def && typeof def.file === 'string') keep.add(`${ASSET_PREFIX}${def.file}`);
    }
  }
  const indexFile = byName.get('index.html');
  if (indexFile) {
    for (const ref of collectLocalHtmlRefs(indexFile.data.toString('utf8'))) {
      if (ref.startsWith(ASSET_PREFIX)) keep.add(ref);
    }
  }

  for (const file of files) {
    if (file.name.startsWith(ASSET_PREFIX) && !keep.has(file.name)) {
      rmSync(file.fullPath, { force: true });
    }
  }
  pruneEmptyDirs(stageDir);
  return collectFiles(stageDir).sort(compareNames);
}

function replaceDistAtomically(stageDir, zipBytes) {
  const parent = dirname(DIST_ITCH);
  const stamp = `${process.pid}-${Date.now()}`;
  const nextDir = join(parent, `.dist-itch-next-${stamp}`);
  const prevDir = join(parent, `.dist-itch-prev-${stamp}`);
  mkdirSync(nextDir, { recursive: true });
  try {
    cpSync(stageDir, nextDir, { recursive: true });
    writeFileSync(join(nextDir, ZIP_NAME), zipBytes);

    let movedPrev = false;
    if (existsSync(DIST_ITCH)) {
      renameSync(DIST_ITCH, prevDir);
      movedPrev = true;
    }
    try {
      renameSync(nextDir, DIST_ITCH);
    } catch (err) {
      if (movedPrev && existsSync(prevDir)) renameSync(prevDir, DIST_ITCH);
      throw err;
    }
    if (movedPrev) rmSync(prevDir, { recursive: true, force: true });
  } finally {
    rmSync(nextDir, { recursive: true, force: true });
  }
}

function validate(files) {
  const errors = [];
  const byName = new Map(files.map((file) => [file.name, file]));
  let totalBytes = 0;

  if (files.length > ITCH_MAX_FILES) {
    errors.push(`Too many files for itch.io: ${files.length} (limit ${ITCH_MAX_FILES}).`);
  }

  for (const file of files) {
    totalBytes += file.data.length;
    if (file.name.endsWith('.map')) {
      errors.push(`Archive must not contain source maps: ${file.name}`);
    }
    if (/\/(mockups|capsules|sheets)\//.test(file.name)) {
      errors.push(`Archive must not contain non-runtime asset directory file: ${file.name}`);
    }
    if (file.name.includes(' 2.')) {
      errors.push(`Archive contains duplicate-style filename: ${file.name}`);
    }
    if (file.name === ZIP_NAME || file.name.endsWith(`/${ZIP_NAME}`)) {
      errors.push(`Archive must not contain itself: ${file.name}`);
    }
    if (file.name.length > ITCH_MAX_PATH_CHARS) {
      errors.push(`Path exceeds ${ITCH_MAX_PATH_CHARS} chars (${file.name.length}): ${file.name}`);
    }
    if (file.data.length > ITCH_MAX_FILE_BYTES) {
      errors.push(`File exceeds 200 MB limit (${file.data.length} bytes): ${file.name}`);
    }
  }

  if (totalBytes > ITCH_MAX_UNPACKED_BYTES) {
    errors.push(`Unpacked size exceeds 500 MB limit (${totalBytes} bytes).`);
  }

  const indexFile = byName.get('index.html');
  if (!indexFile) {
    errors.push('Missing index.html at archive root.');
  } else {
    const html = indexFile.data.toString('utf8');
    if (/(["'(\s])\/assets(?:\/|["')?#\s])/.test(html)) {
      errors.push('index.html contains an absolute /assets reference.');
    }
    if (/(?:src|href)\s*=\s*["']\/(?!\/)/i.test(html) || /url\(\s*["']?\/(?!\/)/i.test(html)) {
      errors.push('index.html contains a root-relative path reference.');
    }
    if (/(?:src|href)\s*=\s*["'](?:https?:)?\/\//i.test(html) || /url\(\s*["']?(?:https?:)?\/\//i.test(html)) {
      errors.push('index.html contains an external http/protocol-relative file reference.');
    }
    for (const ref of collectLocalHtmlRefs(html)) {
      if (!byName.has(ref)) {
        errors.push(`index.html references missing file (exact case): ${ref}`);
      }
    }
  }

  for (const jsonPath of REQUIRED_JSON) {
    if (!byName.has(jsonPath)) {
      errors.push(`Missing required JSON file (exact case): ${jsonPath}`);
    }
  }

  const manifestFile = byName.get(`${ASSET_PREFIX}data/manifest.json`);
  if (manifestFile) {
    const manifest = JSON.parse(manifestFile.data.toString('utf8'));
    for (const entry of manifest.files) {
      if (!isRuntimeSprite(entry.path)) continue;
      const expected = `${ASSET_PREFIX}${entry.path}`;
      if (!byName.has(expected)) {
        errors.push(`Missing runtime sprite (exact case): ${expected}`);
      }
    }
  }

  const animFile = byName.get(`${ASSET_PREFIX}data/animations.json`);
  if (animFile) {
    const anims = JSON.parse(animFile.data.toString('utf8'));
    for (const def of Object.values(anims.animations ?? {})) {
      if (!def || typeof def.file !== 'string') continue;
      const expected = `${ASSET_PREFIX}${def.file}`;
      if (!byName.has(expected)) {
        errors.push(`Missing animation sprite (exact case): ${expected}`);
      }
    }
  }

  return { errors, totalBytes };
}

function formatBytes(bytes) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${bytes} B`;
}

function main() {
  const stageDir = mkdtempSync(join(tmpdir(), 'crooked-pips-itch-'));
  try {
    const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
    execFileSync(
      process.execPath,
      [viteBin, 'build', '--outDir', stageDir, '--emptyOutDir', '--logLevel', 'warn'],
      {
        cwd: ROOT,
        env: { ...process.env, BUILD_TARGET: 'itch', NODE_ENV: 'production' },
        stdio: 'inherit',
      },
    );

    const files = pruneUnusedAssets(stageDir, collectFiles(stageDir).sort(compareNames));
    const { errors, totalBytes } = validate(files);
    if (errors.length > 0) {
      for (const err of errors) process.stderr.write(`build-itch: ${err}\n`);
      process.exitCode = 1;
      return;
    }

    const zipBytes = buildZip(files);
    replaceDistAtomically(stageDir, zipBytes);
    const zipPath = join(DIST_ITCH, ZIP_NAME);

    process.stdout.write(
      `itch build: ${files.length} files, ${formatBytes(totalBytes)} unpacked, ${formatBytes(zipBytes.length)} zip -> ${zipPath}\n`,
    );
  } finally {
    rmSync(stageDir, { recursive: true, force: true });
  }
}

main();

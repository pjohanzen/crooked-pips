import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ZIP_NAME = 'crooked-pips-web.zip';
const MOUNT_PREFIX = '/nested/game/';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export interface ItchServers {
  /** Base URL ending with `/nested/game/`. */
  gameBaseUrl: string;
  /** Cross-origin parent server hosting iframe wrapper pages. */
  parentOrigin: string;
  /** Requests outside `/nested/game/` (answered 404). */
  outOfScope: string[];
  /** Requests inside `/nested/game/` that returned 404. */
  notFound: string[];
  close(): Promise<void>;
}

/** Unpacks a ZIP archive using node:zlib, verifying CRCs, sizes, and safe relative paths. */
function unpackZip(zipPath: string, destDir: string): Set<string> {
  const buf = readFileSync(zipPath);
  const minEocd = Math.max(0, buf.length - 65_557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error(`Invalid ZIP archive (missing EOCD): ${zipPath}`);

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const files = new Set<string>();

  for (let i = 0; i < totalEntries; i++) {
    if (buf.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory entry at ${cdOffset}`);
    }
    const method = buf.readUInt16LE(cdOffset + 10);
    const expectedCrc = buf.readUInt32LE(cdOffset + 16);
    const compressedSize = buf.readUInt32LE(cdOffset + 20);
    const uncompressedSize = buf.readUInt32LE(cdOffset + 24);
    const nameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const localOffset = buf.readUInt32LE(cdOffset + 42);
    const name = buf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    const safe = normalize(name).replaceAll('\\', '/');
    if (safe.startsWith('/') || safe.startsWith('../') || safe.includes('/../')) {
      throw new Error(`Unsafe ZIP entry path: ${name}`);
    }

    if (buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local header for ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compressedSize);
    const data =
      method === 8
        ? inflateRawSync(compressed)
        : method === 0
          ? compressed
          : (() => {
              throw new Error(`Unsupported ZIP method ${method} for ${name}`);
            })();

    if (data.length !== uncompressedSize) {
      throw new Error(`Size mismatch for ${name}: expected ${uncompressedSize}, got ${data.length}`);
    }
    const actualCrc = crc32(data) >>> 0;
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC mismatch for ${name}: expected ${expectedCrc}, got ${actualCrc}`);
    }

    const target = join(destDir, safe);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
    files.add(name);
  }

  return files;
}

function listen(server: Server, host: string): Promise<number> {
  return new Promise((resolvePort, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address() as AddressInfo | null;
      if (!address) reject(new Error('Server did not bind a port.'));
      else resolvePort(address.port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((done) => server.close(() => done()));
}

function escapeAttr(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function renderFramePage(src: string, sandbox: boolean): string {
  const sandboxAttr = sandbox ? ' sandbox="allow-scripts"' : '';
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Cross-Origin Host</title>
    <style>
      html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }
      iframe { display: block; width: 100%; height: 100%; border: 0; }
    </style>
  </head>
  <body>
    <iframe id="game-frame" src="${escapeAttr(src)}"${sandboxAttr} allow="autoplay; fullscreen; gamepad"></iframe>
  </body>
</html>`;
}

/**
 * Builds the itch ZIP (unless ITCH_DIST is set), unpacks the ZIP itself into a temp folder,
 * serves it under /nested/game/ with exact-case matching, and starts a second cross-origin host.
 */
export async function startItchServers(): Promise<ItchServers> {
  const distDir = process.env.ITCH_DIST;
  if (!distDir) {
    execFileSync(process.execPath, [join(ROOT, 'scripts/build-itch.mjs')], { cwd: ROOT, stdio: 'pipe' });
  }
  const zipPath = join(distDir ?? join(ROOT, 'dist-itch'), ZIP_NAME);
  const extractDir = mkdtempSync(join(tmpdir(), 'crooked-pips-unzip-'));
  const files = unpackZip(zipPath, extractDir);

  const outOfScope: string[] = [];
  const notFound: string[] = [];

  const gameServer = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://localhost');
    const pathname = reqUrl.pathname;
    if (!pathname.startsWith(MOUNT_PREFIX)) {
      outOfScope.push(pathname);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Outside /nested/game/');
      return;
    }

    const rawRel = pathname.slice(MOUNT_PREFIX.length);
    let relPath: string;
    try {
      relPath = decodeURIComponent(rawRel || 'index.html');
    } catch {
      notFound.push(pathname);
      res.writeHead(404);
      res.end('Bad path');
      return;
    }

    if (!files.has(relPath)) {
      notFound.push(pathname);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Not found: ${relPath}`);
      return;
    }

    const contentType = MIME[extname(relPath).toLowerCase()] ?? 'application/octet-stream';
    const body = readFileSync(join(extractDir, relPath));
    // Opaque-origin sandboxed iframes (allow-scripts without allow-same-origin) send Origin: null on module and fetch requests.
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': body.length,
      'Access-Control-Allow-Origin': '*',
    });
    res.end(body);
  });

  const parentServer = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const src = reqUrl.searchParams.get('src') ?? '';
    if (reqUrl.pathname === '/embed' || reqUrl.pathname === '/sandbox') {
      const html = renderFramePage(src, reqUrl.pathname === '/sandbox');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  const gamePort = await listen(gameServer, 'localhost');
  const parentPort = await listen(parentServer, '127.0.0.1');

  return {
    gameBaseUrl: `http://localhost:${gamePort}${MOUNT_PREFIX}`,
    parentOrigin: `http://127.0.0.1:${parentPort}`,
    outOfScope,
    notFound,
    async close() {
      await Promise.all([closeServer(gameServer), closeServer(parentServer)]);
      rmSync(extractDir, { recursive: true, force: true });
    },
  };
}

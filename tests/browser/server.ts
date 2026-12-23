import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preview } from 'vite';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    gameUrl: string;
  }
}

/**
 * Builds the game and serves it on a free port for as long as the suite runs. Not from dist/: another
 * build, or a cloud folder syncing it, would take files away in the middle of a run. GAME_DIST names a
 * finished build to serve instead, so several parts of the suite can run at the same time.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const finished = process.env.GAME_DIST;
  const outDir = finished ?? mkdtempSync(join(tmpdir(), 'crooked-pips-'));
  // A process of its own, because Vitest's NODE_ENV would make this a test build.
  if (!finished) {
    execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'], {
      env: { ...process.env, NODE_ENV: 'production' },
      stdio: 'inherit',
    });
  }
  const server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 5290, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('The preview server did not start.');
  project.provide('gameUrl', url);
  return async () => {
    await server.close();
    if (!finished) rmSync(outDir, { recursive: true, force: true });
  };
}

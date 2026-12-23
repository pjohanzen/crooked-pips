import { preview } from 'vite';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    gameUrl: string;
  }
}

/** Serves dist/ on a free port for as long as the suite runs. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const server = await preview({ logLevel: 'error', preview: { port: 5290, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('The preview server did not start.');
  project.provide('gameUrl', url);
  return () => server.close();
}

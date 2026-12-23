import { defineConfig } from 'vitest/config';

/** Plays the production build in headless Chromium. Run with `npm run test:browser`. */
export default defineConfig({
  test: {
    include: ['tests/browser/**/*.browser.ts'],
    globalSetup: ['tests/browser/server.ts'],
    environment: 'node',
    testTimeout: 45_000,
    // Each scenario is a whole browser page: more at once would starve the frame loop.
    maxConcurrency: 8,
    fileParallelism: false,
  },
});

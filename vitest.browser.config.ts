import { defineConfig } from 'vitest/config';

/** Plays the production build in headless Chromium. Run with `npm run test:browser`. */
export default defineConfig({
  test: {
    include: ['tests/browser/**/*.browser.ts'],
    globalSetup: ['tests/browser/server.ts'],
    environment: 'node',
    // Only there to end a scenario that hangs. The longest take 45 s, and twice that on a busy computer.
    testTimeout: 180_000,
    // Starting a browser or closing it under load can take longer than the 10 s default.
    hookTimeout: 120_000,
    // Each scenario is a whole browser page: more at once would starve the frame loop.
    maxConcurrency: 8,
    fileParallelism: false,
  },
});

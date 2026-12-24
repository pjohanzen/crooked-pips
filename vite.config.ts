import { defineConfig } from 'vitest/config';

// Relative base so the built bundle also runs from a Tauri / file-like origin.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0 },
  server: { port: 5173 },
  // Not the default 5 s: on a busy computer that fails tests that take a tenth of it.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});

import { defineConfig } from 'vitest/config';

// Relative base so the built bundle also runs from a Tauri / file-like origin.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 0 },
  server: { port: 5173 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});

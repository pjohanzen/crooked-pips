import { defineConfig } from 'vitest/config';

// Relative base for itch.io sub-path / archive builds; root base for normal dev and web builds.
export default defineConfig({
  base: process.env.BUILD_TARGET === 'itch' ? './' : '/',
  build: { target: 'es2022', assetsInlineLimit: 0 },
  server: { port: 5173 },
  // Not the default 5 s: on a busy computer that fails tests that take a tenth of it.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000 },
});

# Crooked Pips V2.5 — Roadmap (Cycle 1)

Branch: `feat/crooked-pips-v2.5`

## P0 — Stability & Build Health
- Consolidate `v25-m2` (`58eed58`) and `t3/v25-fin-table` fixes onto `feat/crooked-pips-v2.5`.
- Verify `npm run typecheck` (`tsconfig.json` + `tsconfig.engine.json`), `npm test` (full Vitest suite including 7x4x300 `stakeBalance.test.ts`), `npm run build`, and `npm run build:itch`.

## P1 — Core V2.5 QA & Ship Gates (M3)
- Run & pass all table browser suites (`v25Table.browser.ts`, `qaTable.browser.ts`, `qaRecheck.browser.ts`, `qaRecheck2.browser.ts`) on desktop (`1280x720`) and touch (`412x915`), fixing any real game or test defects.
- Run & pass whole-run, V2 save migration, and itch.io nested subpath browser suites (`v25Run.browser.ts`, `itch.browser.ts`), verifying `dist-itch/crooked-pips-web.zip` has zero 404s, zero console errors, zero non-runtime assets, and zero leaked secrets.

## P2 — UI/UX, Responsive & Gamepad Polish
- Confirm zero regressions across menu/gamepad/audio suites (`v25Pad.browser.ts`, `v25Menus.browser.ts`, `qaMenus.browser.ts`, `smoke.browser.ts`, `audioLevels.browser.ts`).
- Confirm zero text overflow, crisp `320x180` integer pixel scaling, and working dismissible portrait rotate hint.

## P3 — Final Gate, Documentation & Hygiene
- Run final gate `npx tsc --noEmit && npm test && npm run build && npm run build:itch` with exit 0.
- Update `docs/V2_5_SWARM_STATE.md` to `ALL_GATES_PASSED` with exact real logs and commit cleanly.

# Crooked Pips V2.5 — Roadmap (Cycle 1–3, ALL_GATES_PASSED)

Branch: `feat/crooked-pips-v2.5`

## P0 — Stability & Build Health
- [x] Consolidate `v25-m2` (`58eed58`) and `t3/v25-fin-table` fixes onto `feat/crooked-pips-v2.5` — merged in `f184548`, `88e8ab2`, `fb3ef77`.
- [x] Verify `npm run typecheck` (`tsconfig.json` + `tsconfig.engine.json`), `npm test` (full Vitest suite including 7x4x300 `stakeBalance.test.ts`), `npm run build`, and `npm run build:itch` — all exit 0 on merged `7fd33d9`: typecheck clean; 41 files / 679 tests passed in 78.64s; `dist` JS 217.16 kB (gzip 75.35 kB); itch zip 250,397 bytes (274 files, 387.9 KB unpacked).

## P1 — Core V2.5 QA & Ship Gates (M3)
- [x] Run & pass all table browser suites (`v25Table.browser.ts`, `qaTable.browser.ts`, `qaRecheck.browser.ts`, `qaRecheck2.browser.ts`) on desktop (`1280x720`) and touch (`412x915`), fixing any real game or test defects — `v25Table` 64/64 (`3d6162a`), qaTable + qaRecheck + qaRecheck2 124/124.
- [x] Run & pass whole-run, V2 save migration, and itch.io nested subpath browser suites (`v25Run.browser.ts`, `itch.browser.ts`), verifying `dist-itch/crooked-pips-web.zip` has zero 404s, zero console errors, zero non-runtime assets, and zero leaked secrets — `v25Run` 14/14 (`877fb1f`), `itch` 9/9 re-verified on final merged build; hygiene scan clean (no `.env*`, `.map`, keys, or root `/assets/` paths).

## P2 — UI/UX, Responsive & Gamepad Polish
- [x] Confirm zero regressions across menu/gamepad/audio suites (`v25Pad.browser.ts`, `v25Menus.browser.ts`, `qaMenus.browser.ts`, `smoke.browser.ts`, `audioLevels.browser.ts`) — 160/160 passed on `58eed58`, identical `src/` to merged tree.
- [x] Confirm zero text overflow, crisp `320x180` integer pixel scaling, and working dismissible portrait rotate hint — covered by `v25Menus` 32/32, `smoke` 42/42, and `v25Pad` 31/31 on `58eed58`.

## P3 — Final Gate, Documentation & Hygiene
- [x] Run final gate `npx tsc --noEmit && npm test && npm run build && npm run build:itch` with exit 0 — verified on `7fd33d9` (typecheck 0, 41 files / 679 tests, build 0, itch build 0, itch browser 9/9).
- [x] Update `docs/V2_5_SWARM_STATE.md` to `ALL_GATES_PASSED` with exact real logs and commit cleanly — `docs/V2_5_SWARM_STATE.md` updated with `ALL_GATES_PASSED`, M0–M3 `COMPLETED`, final gate logs and 371/371 browser summary; committed with `.agents/roadmap.md` and `.agents/progress.md`.

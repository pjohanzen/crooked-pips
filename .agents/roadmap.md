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

## itch.io Launch Polish Pass

Branch: `feat/crooked-pips-itch-launch` (from `feat/crooked-pips-v2.5` at `341dafe`). State doc: `docs/ITCH_LAUNCH_SWARM_STATE.md`.

- [x] **M0 — Branch, swarm state, frozen contracts:** created `feat/crooked-pips-itch-launch` from `341dafe`; recorded swarm state, milestone table (M0 COMPLETED, M1 IN_PROGRESS, M2 PENDING), model routing, and frozen contracts for M1/M2 in `docs/ITCH_LAUNCH_SWARM_STATE.md`.
- [x] **M1 — Web UX/save + art/copy + independent peer QA:** Worker A (Web UX / Save Backup: pure headless `src/platform/saveCodec.ts` `CP1:` backup codec; web Main Menu `QUIT` → `HOW TO PLAY`; iframe focus/fullscreen/scroll prevention; `Options → GAME` export/import UI + `ImportSaveOverlay`; update only `tests/browser/smoke.browser.ts` and `tests/browser/v25Pad.browser.ts`); Worker B (deterministic pure-Node storefront art kit `scripts/buildItchArt.mjs` / `npm run build:itch-art` + copy/listing polish); independent peer QA of both.
- [x] **M2 — Build, screenshots, nested-iframe QA, final gate:** `npm run build` + `npm run build:itch`; 4 crisp `1280x720` screenshots in `release-kit/itch/screenshots/` (`01_main_menu.png`, `02_active_combo_heat.png`, `03_broker_shop_forge.png`, `04_boss_encounter.png`); nested-iframe / itch.io subpath QA; final gate and state update.

Frozen contracts for this pass are recorded in `docs/ITCH_LAUNCH_SWARM_STATE.md`:
1. `src/platform/saveCodec.ts`: headless, `SAVE_BACKUP_VERSION = 1`, `SAVE_BACKUP_PREFIX = 'CP1:'`, `encodeSave(profile)` → Base64 of compact `{ v: 1, profile }` with prefix, `decodeSave(raw)` strict non-throwing validation + catalog sanitization against `MATERIAL_ORDER`/`RELIC_ORDER`/`CHEAT_ORDER`/`DECK_ORDER`/`STAKE_ORDER`/`HAND_ORDER`.
2. Web Main Menu row 5 (`y = 156`, `w = 88, h = 18`) is `HOW TO PLAY` (`ui.button('how-to-play', 'HOW TO PLAY', MENU_X, y, 88, 'slate')`, `ui.menuCursors`, opens `new HelpOverlay(game)`) when `!('__TAURI_INTERNALS__' in window)`; desktop Tauri keeps `QUIT`; only `smoke.browser.ts` and `v25Pad.browser.ts` tests updated accordingly.
3. Iframe focus/fullscreen/scroll: `<canvas id="game" tabindex="0">` (`outline: none`), canvas `pointerdown`/`touchstart` focuses with `{ preventScroll: true }`, `window` `keydown` prevents default on arrows/`' '`/`Spacebar`/`PageUp`/`PageDown`/`Tab`/`Backspace` outside inputs and handles `F11` via `toggleFullscreen()`, which checks `document.fullscreenEnabled !== false` and swallows sync/Promise failures.
4. `Options → GAME` backup UI preserves test coordinates `OPTIONS.game [208, 44]`, `OPTIONS.unlockAll [214, 101]`, `RESET_HINTS [160, 122]`, `OPTIONS.done [160, 147]`, and `'HINTS WILL SHOW AGAIN'`; panel `y: 16, h: 161`; `RESET HINTS` `(115, 111, 90, 16)`; `EXPORT SAVE` `(76, 128, 82, 16)` gold + `IMPORT SAVE` `(162, 128, 82, 16)` slate; `DONE` `(128, 145, 64, 18)`; status line `y: 165`. Export uses `input.tapNow` + `copyText(encodeSave(profile))` + `SAVE COPIED` toast; import opens `ImportSaveOverlay` supporting `Ctrl+V`/`Cmd+V` (`input.pasted`), `PASTE` button (`clipboard.readText()` with `window.prompt` fallback), strict `decodeSave`, in-place save + `SAVE IMPORTED` toast, `INVALID SAVE` without corrupting state.
5. Storefront art kit: `scripts/buildItchArt.mjs` / `npm run build:itch-art`, pure Node `node:zlib`, deterministic nearest-neighbor compositor from `public/assets/crooked_pips/` + `palette/ink_gambler_34.hex` → `release-kit/itch/itch_cover_630x500.png` (`630x500`), `itch_banner_960x320.png` (`960x320`), `itch_icon_256x256.png` (`256x256` from `logo_crooked_pips_icon_512x512.png`), plus M2 `1280x720` captures in `release-kit/itch/screenshots/`.

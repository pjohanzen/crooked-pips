# Crooked Pips V2.5 — Progress Log

## Cycle 0 — Audit findings
- `feat/crooked-pips-v2.5` was at `8de83f5` (swarm state update) and diverged from `v25-m2`: `v25-m2` (`58eed58`) contained the M2 final fixes, browser suites, itch packaging, and the row-by-row gamepad navigation change (`f5c445c`).
- `t3/v25-fin-table` carried `9741a94` (boss banner detection and gear overlap tests), not yet on `feat/crooked-pips-v2.5`.
- `tests/browser/v25Table.browser.ts` still used the pre-`f5c445c` gamepad traversal (DOWN to START RUN, and a single DOWN+RIGHT to the cheat row); it needed to follow row-by-row UP/DOWN navigation.
- `universal_multi_agent_orchestration_prompt.md` is untracked and must stay untracked.
- The machine has 8 GB RAM; concurrent heavy jobs previously caused a freeze, so all heavy commands must be serialized through `.git/heavy.sh`.

## Cycle 1 — Consolidation & verification
- Verified branch `feat/crooked-pips-v2.5`.
- Merged `v25-m2` cleanly (no conflict); `docs/V2_5_SWARM_STATE.md` kept the newer `feat/crooked-pips-v2.5` entries (defect 12 + 09:02/14:16 logs) while preserving all gate results and defects.
- Cherry-picked `9741a94` (now `88e8ab2`) onto `feat/crooked-pips-v2.5`.
- Updated `tests/browser/v25Table.browser.ts` for row-by-row gamepad UP/DOWN navigation and committed as `fb3ef77`.
- Decision: consolidate branches first before starting parallel QA worktrees, so all workers test the same tree.
- Decision: serialize all heavy commands through `bash .git/heavy.sh <cmd>` on the 8 GB Mac.
- Typecheck (`bash .git/heavy.sh npm run typecheck`): exit 0 (`tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.engine.json`).
- Vitest excluding `stakeBalance*` (`bash .git/heavy.sh npx vitest run --exclude '**/stakeBalance*'`): exit 0, 40 test files passed, 669 tests passed (7.45s).

## Remaining for Cycle 2
- P0: Full `npm test` including the 7x4x300 `stakeBalance.test.ts`, `npm run build`, `npm run build:itch`.
- P1: Table browser suites on desktop and touch; whole-run, V2 save migration, and itch nested-subpath suites with artifact audit.
- P2: Menu/gamepad/audio regression suites; overflow, pixel scaling, and portrait rotate hint checks.
- P3: Final gate, real logs, and `docs/V2_5_SWARM_STATE.md` update to `ALL_GATES_PASSED`.

## Cycle 2 — Browser QA and branch fixes
- Worker B (`t3/table-browser-qa-cycle2`): table browser QA complete on `ab0cc46`; aligned the gamepad resume test and made timing waits steady in `tests/browser/v25Table.browser.ts`, committed as `3d6162a`. `v25Table.browser.ts` 64/64 and `qaTable` + `qaRecheck` + `qaRecheck2` 124/124 passed.
- Worker C (`t3/cycle-2-whole-run-itch-qa`): audited the whole-run/itch suites and found noisy reload comparisons (transient tooltips and unlock toasts) in `v25Run.browser.ts`, committed as `aede187`.
- Architect review catch: the review of Worker C's patch caught that denied reload checks still ran against noisy comparisons; Worker C2 fixed this in `877fb1f` on `t3/v25-run-browser-review-fixes` ("stop denied reload checks and noisy comparisons"). `v25Run.browser.ts` 14/14.
- Regression suites on `58eed58` with identical `src/`: `v25Pad` 31, `v25Menus` 32, `qaMenus` 48, `smoke` 42, `audioLevels` 7 — 160/160 passed.

## Cycle 3 — Final merge, gate and checkpoint
- Verified `feat/crooked-pips-v2.5` at `ab0cc46` with only untracked `universal_multi_agent_orchestration_prompt.md`.
- Fast-forward merged `t3/table-browser-qa-cycle2` (`ab0cc46..3d6162a`, `tests/browser/v25Table.browser.ts` +47/-15).
- Merged `t3/v25-run-browser-review-fixes` (`877fb1f`) as merge commit `7fd33d9` (`tests/browser/v25Run.browser.ts` +8/-4).
- `git diff ab0cc46..HEAD --stat`: only the two browser test files changed; zero `src/` regressions.
- Final gate on `7fd33d9` via `bash .git/heavy.sh`:
  - `npm run typecheck`: exit 0.
  - `npm test`: exit 0, 41 test files passed, 679 tests passed, `Duration 78.64s (tests 97%, import 2%)`; includes the full 7x4x300 `stakeBalance.test.ts`.
  - `npm run build`: exit 0; `dist/index.html` 1.02 kB (gzip 0.60 kB), `dist/assets/index-Oe-j9Uki.js` 217.16 kB (gzip 75.35 kB).
  - `npm run build:itch`: exit 0; 274 files, 387.9 KB unpacked, 250.4 KB zip; actual `dist-itch/crooked-pips-web.zip` 250,397 bytes.
  - `npx vitest run --config vitest.browser.config.ts tests/browser/itch.browser.ts`: exit 0, 1 file, 9/9 tests passed, `Duration 24.87s`.
  - Hygiene: zero `.env*`, zero `.map`, zero API keys/secrets, zero root-absolute `/assets/` paths in `dist-itch/`.
- Browser QA total: 10 suites, 371/371 tests passed.
- Updated `docs/V2_5_SWARM_STATE.md` to `ALL_GATES_PASSED`, marked M0–M3 `COMPLETED`, updated `.agents/roadmap.md` (all P0–P3 `[x]`), and committed with this log. `universal_multi_agent_orchestration_prompt.md` left untracked; `dist/` and `dist-itch/` ignored and uncommitted.

## itch.io Launch Polish Pass — M0

- Verified base branch `feat/crooked-pips-v2.5` at `341dafe` with only `universal_multi_agent_orchestration_prompt.md` untracked; left untouched.
- Created and checked out `feat/crooked-pips-itch-launch` from `feat/crooked-pips-v2.5` (`git checkout -b feat/crooked-pips-itch-launch feat/crooked-pips-v2.5`).
- Created `docs/ITCH_LAUNCH_SWARM_STATE.md` (`Status: IN_PROGRESS`) with model routing (Orchestrator / Lead Architect: Gemini Neon High, zero direct file edits; Builders & Independent Peer QA: DeepSeek V4.1 Flash 1214 High via OpenCode Go, fallback Gemini Neon Medium), milestone table (M0 COMPLETED upon this commit, M1 IN_PROGRESS, M2 PENDING), and all five frozen contracts (save codec, web Main Menu `HOW TO PLAY`, iframe focus/fullscreen/scroll prevention, Options GAME save backup UI coordinates, storefront art kit + M2 screenshots).
- M1 split: Worker A Web UX/Save (`src/platform/saveCodec.ts`, Main Menu web row, iframe focus/fullscreen/scroll, Options GAME export/import + `ImportSaveOverlay`, update only `tests/browser/smoke.browser.ts` and `tests/browser/v25Pad.browser.ts`); Worker B Art/Copy (`scripts/buildItchArt.mjs` / `npm run build:itch-art` + storefront copy); then Independent Peer QA.
- M2 pending: build, 4x `1280x720` Playwright screenshots into `release-kit/itch/screenshots/`, nested-iframe QA, final gate.
- Guardrails: do not touch or commit `universal_multi_agent_orchestration_prompt.md`; do not commit `dist/`, `dist-itch/`, or `release-kit/` yet.

## Lead takeover

- 2026-12-25 15:55 +0800: Opus 5.5 High took over as active lead from Gemini Neon High (standby) on branch `feat/crooked-pips-itch-launch` at `7ad5e87`.
- itch-launch M1 Worker B (storefront art kit, branch `t3/itch-storefront-art-kit` at `170ac7f`) is done and awaiting independent peer QA.
- Worker A (web UX, iframe focus, save export/import) is in flight in the `t3-17acce19-228fa4b11b397d91` worktree.
- State moved to `.agents/handoff.md`, `.agents/orchestration-prompt.md`; next: review Worker A, peer QA, merge both branches, then M2.

## itch-launch M1/M2 complete

- Merged storefront art kit (`t3/itch-storefront-art-kit`, `170ac7f`, fixes `8129b6f`), web UX/save backup (`76e887a`, fixes `ed41035`, `fd978a5`, `fdcb140`, `c868cc7`), and the QA test fixes (`80e0960`) into `feat/crooked-pips-itch-launch`.
- Independent QA gate on `c868cc7`: `npm run typecheck` exit 0; `npm test` exit 0, 45 files / 720 tests in 111.44 s (7x4x300 balance table unchanged from V2.5); `npm run build` exit 0, JS 227.13 kB (gzip 79.10 kB); `npm run build:itch` exit 0, 274 files, 398,248 B unpacked, 254,298 B zip, no `.map`/`.env`/absolute `/assets/`/release-kit/test files; `npm run build:itch-art` exit 0 (cover 630x500, banner 960x320, icon 256x256); `npm run capture:itch` exit 0 (four 1280x720 screenshots, main menu shows HOW TO PLAY); 11 browser suites 376/376 with no flakes (`audioLevels` 7, `itch` 14, `qaMenus` 48, `qaRecheck` 63, `qaRecheck2` 17, `qaTable` 44, `smoke` 42, `v25Menus` 32, `v25Pad` 31, `v25Run` 14, `v25Table` 64); WebKit 2359 on the final zip under `/nested/embed/` in a cross-origin iframe at 844x390 touch passed menu, HOW TO PLAY, a round, EXPORT SAVE, and IMPORT through the touch paste box with 548 requests, 0 console errors, 0 failed requests, 0 404s.
- State updated to `ALL_GATES_PASSED`; status READY_TO_SHIP. Nothing pushed; repository has no remote. Build upload artifacts (`dist-itch/crooked-pips-web.zip`, `release-kit/itch/`) generated locally and ignored by git.

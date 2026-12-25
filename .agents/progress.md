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

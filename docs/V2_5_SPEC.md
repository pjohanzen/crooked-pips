# TASK
Build **Crooked Pips Version 2.5 (Polish, Replayability, Balance & Web Demo Release)** on branch `feat/crooked-pips-v2.5` (branched from `feat/crooked-pips-v2`) using a **multi-model swarm** (`Opus 5.6`, `Gemini Neon`, and `Gemini Helium`) with automatic rate-limit failover, independent peer QA, and crash-proof checkpoints in `docs/V2_5_SWARM_STATE.md`.

---

# OBJECTIVE
Elevate the completed V2 build from feature-complete to genuinely addictive, balanced, and ready to share with real players by delivering:
1. Rebalanced `House Cursed` deck + restored Round 6 Boss + 10 rotating Boss Rules so runs stay unpredictable.
2. 3 unlockable starter decks (7 decks total), a Daily Rigged Run mode, and a screenshot-worthy Post-Run Build Summary.
3. Refined Web Audio (non-fatiguing pitch ceiling, warm low-pass filter, tactile dice rattle/thud), 60-second interactive first-run onboarding, living Heat table atmosphere, Web Gamepad support, and a dismissible mobile portrait rotation hint.
4. A clean, relative-path **itch.io Web Build** (`npm run build:itch`) packaged and verified in headless Chromium with zero broken asset paths.

---

# CURRENT STATE
- `feat/crooked-pips-v2` (commit `77726c6`) has all V2 systems passing: 411 Vitest tests (26 files), 214/214 Playwright browser tests (desktop `1280×720` + touch `412×915`), `npx tsc --noEmit`, and `npm run build` (184.87 kB JS / 63.65 kB gzipped).
- Complete 324-file pixel asset pack lives at `public/assets/crooked_pips/` (`palette/ink_gambler_34.hex`, `data/animations.json`, `bitmap_font_6x8`).
- **Known Open Issues from V2:**
  - Two final fixes in commit `b1eb4a9` passed tests but were not reviewed by a second agent (audit first).
  - `House Cursed` deck is overtuned in bot simulations (96.0% Ivory / 67.7% Cursed vs. `Street Hustler` 66.3% / 19.0%).
  - Round 6 is currently not a Boss round (only Round 4 and Round 8 have bosses).
  - Web Audio has not been tuned against harsh high-combo synth frequencies or cross-browser unlock quirks.
  - Default Vite build uses root-relative paths that break on itch.io iframe hosting unless configured with `base: './'`.

---

# REQUIREMENTS

## 1. Multi-Model Routing, Failover & QA Discipline
Track model health and milestones in `docs/V2_5_SWARM_STATE.md`. On every start or resume, inspect `git branch`, `git status`, `git worktree list`, and `docs/V2_5_SWARM_STATE.md`, skipping already verified `COMPLETED` milestones.

| Tier | Scope | Primary | Fallback 1 | Fallback 2 |
|---|---|---|---|---|
| **Tier 1: Orchestrator & Gate** | Planning, audit of `b1eb4a9`, frozen `src/types/`, merges, balance adjudication, final QA | `Opus 5.6 (Extra High)` | `Gemini Neon (High / Extra High)` | Highest reasoning model available |
| **Tier 2: Builders & Peer QA** | Boss rules, deck balance, Daily Run, Audio DSP, UI scenes, Gamepad, Playwright QA | `Gemini Neon (Medium)` | `Opus 5.6 (Medium)` / `Gemini Neon (High)` | `Gemini Helium` (single-file scope + mandatory peer QA) |
| **Tier 3: Fast / Bulk** | Catalog entries, unit test expansion, itch build script, state file updates | `Gemini Helium` | `Gemini Neon (Low / Medium)` | Any available fast model |

- **Failover:** If any model hits a usage/rate limit, mark it in cooldown in `docs/V2_5_SWARM_STATE.md` and immediately dispatch pending tasks to its next fallback.
- **Independent Peer QA:** Every builder worktree must be reviewed and stress-tested by a different sub-agent before merging. Max 3 fix cycles per defect; if unresolved, mark `BLOCKED` with root cause.
- **No Fabricated Results:** Never mark any milestone `COMPLETED` without real `0`-exit shell logs recorded in `docs/V2_5_SWARM_STATE.md`.

## 2. Audit `b1eb4a9`, Rebalance `House Cursed` & Restore Round 6 Boss
- **Code Audit:** Inspect `git show b1eb4a9` in Milestone 0; fix any subtle edge cases found and log findings in `docs/V2_5_SWARM_STATE.md`.
- **Rebalance `House Cursed` Starter Deck:** Remove starting `skull_token` (replace with starting `paradox_chip` + `mercury_vial`, keeping 3 Ivory + 1 Gold + 1 Cursed die and `$4`) so players must hunt for Skull inversion or Wax Seal in the Shop instead of starting with a free `+50 Pips & ×2.0 Mult` engine.
- **Restore Round 6 Boss:** Standard 8-round runs now feature 3 Boss encounters: **Round 4** (Mini-Boss), **Round 6** (Mid-Boss), and **Round 8** (Final Boss hosted by `the_croupier_skull`).
- **Balance Target (`tests/engine/stakeBalance.test.ts`):** Run 300 deterministic bot runs per cell across all 7 decks × 4 stakes:
  - Maintain strict monotonic difficulty (`Ivory > Mint > Gold > Cursed`) on **every** deck.
  - Bring `House Cursed` Cursed-stake win rate down into line with the other starter decks (no deck exceeding `2×` the lowest non-unlockable deck's Cursed win rate, and `House Cursed` Cursed win rate `<= 45%`).

## 3. 10 Rotating Boss Rules (No Repeats Per Run)
Implement 10 deterministic Boss rules stored in `src/engine/catalog.ts` and sampled without replacement across Rounds 4, 6, 8, and Endless bosses (preview the upcoming Boss Rule clearly on the Pre-Round stage screen and in the Shop header so players can counter-build):
1. `boss_loaded_house`: First roll of every hand force-locks 1 die low.
2. `boss_tax_collector`: Rerolls cost `$1` after the first free reroll each hand.
3. `boss_croupier_curse`: Every hand starts by cursing 1 random die (`vfx_curse_smoke_8f.png`).
4. `boss_even_ban`: Even numeric faces (`2, 4, 6`) contribute `0` base pips (still count for hand rank).
5. `boss_odd_ban`: Odd numeric faces (`1, 3, 5`) contribute `0` base pips (still count for hand rank).
6. `boss_cold_start`: Active Relics do not trigger on Hand 1 of this round.
7. `boss_short_leash`: `-1` Reroll per hand during this Boss round (minimum `1`).
8. `boss_hot_table`: Every Reroll adds `+15%` Heat.
9. `boss_silenced_high`: The highest-value numeric die in the tray is silenced and does not score.
10. `boss_no_repeats`: Scoring a Hand Rank already played during this Boss round cuts that hand's Mult in half (`×0.5`)—show a clear indicator in the live Hand Preview when a hand is flagged as a repeat.

## 4. Three Unlockable Starter Decks (7 Total)
Keep the 4 base decks unlocked by default and add 3 unlockable decks to `NewRunScene` (cleanly paginated/navigable with left/right steppers + touch swipe inside `320×180`, zero text overflow):
5. **`the_forger` ("THE FORGER"):** Unlocked by sculpting 4 identical faces on 1 die (or `UNLOCK ALL`). Starts with 5 Ivory dice, `$0`, and **1 free Forge action** every Shop visit.
6. **`six_shooter` ("SIX-SHOOTER"):** Unlocked by winning any run on Mint Stake or higher. Rolls **6 dice** per hand (fits cleanly in tray alongside Splitter up to 7 dice), `-1` Hand per round (`3` Hands).
7. **`high_roller` ("HIGH ROLLER"):** Unlocked by holding `$40+` in a run. Starts with `$20` and `tax_haven`, but all Round Goals are multiplied by `1.2×`.

## 5. Daily Rigged Run & Post-Run Build Summary
- **Daily Rigged Run:**
  - Add a **DAILY** entry button on Main Menu / New Run (`menu_btn_blank_gold` or dedicated card) using a deterministic seed derived from local calendar date `YYYY-MM-DD`, which also deterministically selects that day's Deck and Stake (playable even if that deck isn't unlocked yet).
  - Persist daily records in `localStorage` (`bestScore`, `cleared`, `roundReached`, `dailyStreak`) and display today's Daily badge/status without network calls.
- **Screenshot-Ready Run Summary (`summaryScene.ts`):**
  - Display a clean, zero-overflow breakdown on Victory and Bust screens: *Best Single Hand*, *Most-Played Hand*, *Total Forges*, *Audits Survived*, *Run Seed* (with 1-click **COPY SEED** button), and the row of final Relic icons owned.

## 6. Audio Polish, First-Run Onboarding, Living Table & Gamepad
- **Audio DSP Polish (`src/audio/soundEngine.ts`):**
  - Route procedural synth voices through a warm master low-pass filter (`~3200 Hz`) + soft limiter/gain stage so long sessions never sound harsh or clip.
  - Cap the escalating cascade pitch ladder at **12 steps** (pentatonic scale, max frequency ceiling `~1320 Hz`) so 15+ hit combos stay musical rather than piercing.
  - Layer tactile dice sounds: short filtered noise rattle on roll start + crisp wooden double-tap thud when dice settle.
  - Ensure `AudioContext.resume()` triggers reliably on first `pointerdown`, `touchstart`, or `keydown` (Chrome, Safari, Firefox) and add a safe **TEST SFX** button inside `Options → AUDIO`.
- **Interactive 60-Second First-Run Onboarding:**
  - On a fresh profile's first run (`onboardingDone: false`), display lightweight, non-blocking pixel banner hints at key moments:
    1. First Roll: `TAP DICE TO LOCK, THEN ROLL OR KEEP`
    2. First Keep/Cascade: `RELICS TRIGGER LEFT TO RIGHT`
    3. First Shop: `BUY RELICS, PLAYBOOKS OR FORGE FACES`
  - Auto-completes after the first Shop exit; never blocks input or covers score/gold; add a `RESET HINTS` toggle in `Options → GAME`.
- **Living Table Atmosphere:**
  - Modulate background diamond tile scroll speed smoothly by Heat tier (`1.0×` Cool → `1.6×` Hot Hand → `2.4×` Blazing / Audit).
  - Add a subtle 1px inner border pulse around the play viewport using palette colors (`#E8B54A` at Hot Hand, `#D84735` at Blazing/Audit) respecting the existing Screen Shake / visual comfort settings.
- **Gamepad API + Mobile Portrait Hint:**
  - Add `src/input/gamepad.ts` polling standard Web Gamepad mapping (`D-pad`/Left Stick navigation, `A` confirm/lock, `B` back/cancel, `X` roll, `Y` keep, `LB/RB` reorder selected die/relic, `Start` pause).
  - On narrow portrait viewports (`window.innerWidth / window.innerHeight < 0.8`), render a small, dismissible pixel bar at the top/bottom letterbox area: `ROTATE FOR FULL SCREEN`.

## 7. itch.io Playable Web Build (`npm run build:itch`)
- Support configurable base path in `vite.config.ts` (`base: process.env.BUILD_TARGET === 'itch' ? './' : '/'`) and verify every asset fetch (`animations.json`, PNGs, bitmap font) uses `import.meta.env.BASE_URL` so zero hard-coded `/assets/...` paths break inside an itch.io subdirectory/iframe.
- Add `npm run build:itch` script that builds cleanly with `BUILD_TARGET=itch` into `dist-itch/` and packages `dist-itch/crooked-pips-web.zip` ready for direct itch.io upload.
- Add a Playwright verification test serving `dist-itch/` from a nested subpath (e.g. `http://localhost:<port>/nested/game/`) to prove zero 404s or broken textures.

---

# CONSTRAINTS
- **Zero New External Art:** Use ONLY existing sprites in `public/assets/crooked_pips/` + palette-locked procedural tints (`palette/ink_gambler_34.hex`).
- **Zero Regressions:** Preserve all 411 existing tests (updating only expectations intentionally changed by balance/R6 boss), touch tap/drag, unspoiled score preview, relic/dice drag-reorder, text bounds, and `schemaVersion: 2` save compatibility (bump safely to `schemaVersion: 3` or keep backwards-compatible defaults when loading v2 saves).
- **Pure Headless Engine:** Zero DOM, Canvas, or Audio imports inside `src/engine/`.
- **Strict TypeScript:** `strict: true`, zero `any`, `imageSmoothingEnabled = false`, zero console errors or warnings.
- **No Premature Complexity:** No backend, no multiplayer, no Tauri/Rust build in this pass—keep it focused on V2.5 gameplay, polish, and itch.io web build.
- **Do not touch unrelated systems or files outside this project directory.**

---

# IMPLEMENTATION

Execute in atomic milestones on branch `feat/crooked-pips-v2.5`, updating `docs/V2_5_SWARM_STATE.md` and committing after each verified gate:

- **Milestone 0 — Branch, `b1eb4a9` Audit & Frozen Types (`Tier 1: Opus 5.6` → fallback `Neon High`):**
  - Checkout `feat/crooked-pips-v2.5` from `feat/crooked-pips-v2`; initialize `docs/V2_5_SWARM_STATE.md`.
  - Audit `git show b1eb4a9` and resolve any defect if found.
  - Freeze `src/types/` additions (`BossRuleId` × 10, 7 decks, `DailyRunState`, `RunSummaryStats`, `onboardingDone`).
  - Commit `v2.5(m0)`.

- **Milestone 1 — Parallel Engine & Audio Swarm (Isolated Worktrees):**
  - `Worker-A` (`Tier 2: Neon Medium`): Implement all 10 Boss Rules, Round 6 Boss restoration, and `House Cursed` rebalance + 3 unlockable starter decks in `src/engine/`.
  - `Worker-B` (`Tier 3: Gemini Helium`): Implement Daily Rigged Run seed/schedule/streak (`src/engine/dailyRun.ts`), `RunSummaryStats` tracking, and comprehensive unit tests for Boss rules, new decks, and Daily Run.
  - `Worker-C` (`Tier 2: Neon Medium`): Upgrade `src/audio/soundEngine.ts` (warm low-pass filter, capped 12-step cascade ladder, tactile dice rattle/thud, cross-browser resume) + `src/input/gamepad.ts`.
  - **Cross-QA Gate (`Tier 2: Independent Peer QA`):** Audits A+B+C, runs 300-run/cell `stakeBalance.test.ts` across all 7 decks × 4 stakes, verifies monotonic difficulty + `House Cursed` balance, and adds edge-case regression tests.
  - Orchestrator merges → verifies `npx tsc --noEmit && npm test` → commits `v2.5(m1)`.

- **Milestone 2 — Parallel Scene Integration & itch.io Build Swarm:**
  - `Worker-D` (`Tier 2: Neon Medium`): Update `newRunScene.ts` (7 decks w/ clean pagination + Daily Run card), `preRoundScene.ts` & `shopScene.ts` (upcoming Boss Rule banner + Forger free Forge counter), and `summaryScene.ts` (full Run Summary breakdown + Copy Seed).
  - `Worker-E` (`Tier 2: Neon Medium`): Update `gameplayScene.ts` (first-run onboarding hints, living Heat scroll/border, `boss_no_repeats` preview flag, Gamepad hook, portrait rotate hint) and `optionsOverlay.ts` (`TEST SFX` + `RESET HINTS`).
  - `Worker-F` (`Tier 3: Gemini Helium`): Wire `import.meta.env.BASE_URL` across all asset loaders, configure `vite.config.ts`, and add `npm run build:itch` zip packaging script.
  - Orchestrator merges → verifies `npx tsc --noEmit && npm test && npm run build && npm run build:itch` → commits `v2.5(m2)`.

- **Milestone 3 — Adversarial Browser QA & Nested Subpath Verification (`Tier 2: Independent QA-UI` + `Tier 1`):**
  - Run full Playwright suite at desktop (`1280×720`) and touch (`412×915`, checking dismissible portrait hint) covering all 10 Boss rules, 7 decks, Daily Run, first-run onboarding hints, Run Summary + Copy Seed, `TEST SFX`, and zero text overflow.
  - Serve `dist-itch/` under a nested subpath (`/nested/game/`) in Playwright and verify zero 404s, zero missing textures, and a clean playable loop.
  - Run final `npx tsc --noEmit && npm test && npm run build && npm run build:itch` → commit `v2.5(m3)` and mark `docs/V2_5_SWARM_STATE.md` = `ALL_GATES_PASSED`.

---

# TESTING
- All existing 411 unit tests updated and passing, plus new Vitest suites:
  - `tests/engine/bossRules.test.ts`: All 10 Boss rules individually + no-repeat selection across R4, R6, R8, and Endless.
  - `tests/engine/decksAndDaily.test.ts`: All 3 new decks (`the_forger`, `six_shooter`, `high_roller`) + unlock conditions + deterministic `YYYY-MM-DD` Daily Run generation & streak persistence.
  - `tests/engine/stakeBalance.test.ts`: 7 decks × 4 stakes (300 runs/cell) confirming monotonic `Ivory > Mint > Gold > Cursed` and rebalanced `House Cursed` win rate.
  - `tests/audio/soundEngine.test.ts`: Verify cascade pitch clamping ceiling and zero throws under mocked AudioContext.
- Playwright browser tests on both dev/prod build AND `dist-itch/` served under a nested subpath (`/nested/game/`).
- Final command gate: `npx tsc --noEmit && npm test && npm run build && npm run build:itch` exits `0`.

---

# ACCEPTANCE CRITERIA
- [ ] `b1eb4a9` audited and verified clean; zero regressions across existing V1/V2 features.
- [ ] All 10 rotating Boss Rules work across R4, R6, R8, and Endless with clear Pre-Round/Shop previews and zero duplicate rules in a single 8-round run.
- [ ] `House Cursed` deck is rebalanced and `stakeBalance.test.ts` proves monotonic difficulty across all 7 decks × 4 stakes.
- [ ] All 3 unlockable starter decks, Daily Rigged Run, and the Post-Run Build Summary (+ Copy Seed) work with zero text overflow on desktop & touch.
- [ ] Audio uses a warm low-pass filter, capped cascade pitch ceiling, dice rattle/thud SFX, and `TEST SFX` button.
- [ ] First-run onboarding hints, living Heat background/border, Web Gamepad polling, and dismissible portrait rotate hint are wired cleanly.
- [ ] `npm run build:itch` produces `dist-itch/crooked-pips-web.zip` verified under a nested URL subpath with zero 404s or console errors.
- [ ] `docs/V2_5_SWARM_STATE.md` records real passing outputs for every milestone and is marked `ALL_GATES_PASSED`.

---

# DELIVERABLE SUMMARY
Write the final report (and mirror it in `docs/V2_5_SWARM_STATE.md`) covering:
1. Milestone commit history on `feat/crooked-pips-v2.5`, result of the `b1eb4a9` audit, and the exact model routing / failover log.
2. Exact verification results (`npx tsc --noEmit`, Vitest file/test counts, `npm run build`, `npm run build:itch` zip size, and Playwright desktop + touch + nested-subpath results).
3. Updated 7-deck × 4-stake balance simulation table confirming monotonic stakes and fixed `House Cursed` dominance.
4. Defects caught and resolved by independent QA sub-agents, plus any `BLOCKED` items (if any).


Universal Resume Prompt (If Session Stops Hard on a Quota Limit)

Resume the Crooked Pips V2.5 multi-model swarm on branch `feat/crooked-pips-v2.5`. Read `docs/V2_5_SWARM_STATE.md`, `git status`, and `git worktree list` first. Check the Model Health table, route tasks dynamically across whichever of Opus 5.6, Gemini Neon, and Gemini Helium currently have quota (never skipping independent QA or automated gates), skip all verified `COMPLETED` milestones, and finish until `ALL_GATES_PASSED`.

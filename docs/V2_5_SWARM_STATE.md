# Crooked Pips V2.5: swarm state

Spec: [V2_5_SPEC.md](V2_5_SPEC.md). Branch: `feat/crooked-pips-v2.5`, from `feat/crooked-pips-v2` at `77726c6`. Orchestrator: Opus 5.6 (Extra High).

**Status: ALL_GATES_PASSED**

**To resume:** read this file, `git branch`, `git status` and `git worktree list`. Skip every milestone marked `COMPLETED`, continue at the first one that is not.

| Milestone | Status | Commit |
|---|---|---|
| M0 Branch, audit of `b1eb4a9`, frozen types | COMPLETED | `f719998`, audit `074c09a` |
| M1 Engine and audio (A, B, C), cross-QA, balance | COMPLETED | `bcb3bbf` |
| M2 Scenes and itch build (D, E, F) | COMPLETED | `f184548` (merges `58eed58`, `9d2205b`, `d8301f5`) |
| M3 Browser QA, nested subpath | COMPLETED | `7fd33d9` (merges `3d6162a`, `877fb1f`), docs commit follows |

## Model Health

Times are local (UTC+8). Update on every usage limit, re-check a model after its reset.

| Model | Status | Cooldown until | Last error |
|---|---|---|---|
| Opus 5.6 (orchestrator only) | ACTIVE since 20:50 | - | 16:35 "You've hit your 5-hour limit", resets 20:50 |
| Opus 5.5, Claude provider (subagents) | ACTIVE | - | none |
| Gemini Helium, Neon, Carbon, Hydrogen (one shared quota) | COOLDOWN | 2026-12-30 14:00 | 02:08 "Individual quota reached. Resets in 131h47m32s." |
| Opus 5.5 through Antigravity | COOLDOWN | 2026-12-31 02:40 | 20:50 "Third-party quota reached. Resets in 149h51m30s." |

**Subagents** (user, 25 December 02:10): Opus 5.6 High only. This replaces the earlier rules (Helium, else Opus 5.5).

## Model routing

| Task | Ran on | Outcome |
|---|---|---|
| Spec, frozen types and catalog, merges, balance, gates | Opus 5.6 Extra High | running |
| Audit of `b1eb4a9` | Neon High, because the orchestrator wrote that commit | done: no defect, 17 tests added |
| Worker A: seven boss rules, free Forge, bot | Neon Medium | done 15:25 (`a072a93`), reviewed, merged |
| Worker B: Daily, run summary, profile, deck tests | Helium | done 15:21 (`6fa5d5b`), reviewed, merged |
| Worker C: audio, gamepad | Neon Medium | done 15:25 (`e8ae75a`), reviewed, merged |
| Worker F: itch build and nested subpath test | Helium | done 15:32 (`9d2205b`), reviewed, merged |
| Peer QA of A and B (engine, Daily, saves) | Neon High | stopped by the limit at 15:34 with its 17 tests written; the orchestrator ran them, made the fixes and finished it |
| Peer QA of C (sound measured, unlock, gamepad) | Neon High | stopped by the limit at 15:35, nothing written |
| Peer QA of C, again | Opus 5.6 Medium (failover), two agents because of the limits | done 20:51 (`0332428`): merge; 8 faults fixed, sound levels measured |
| Worker D: New Run, Daily, previews, summary | Opus 5.6 Medium (failover) | code done 16:17 (`3363367`); stopped 20:52 by the new model rule, the orchestrator finished its last checks |
| Worker E: hints, living table, boss marks, gamepad | Opus 5.6 Medium (failover), two agents because of the limits | code done 16:11 (`63642d3`), its unit tests first run by the orchestrator |
| Peer QA of F (itch build) | Helium | done 20:19 (`d8301f5`): merge; 6 faults fixed. A second review on Opus 5.6 found the same main fault on its own |
| Peer QA of D (menus) | Opus 5.5, then Helium (both stopped by limits) | done 02:08: 122 browser tests passed, 1 fault found and fixed |
| Peer QA of E, part 1: boss rules, hints, old table suites | Opus 5.6 High | running since 02:15 |
| Peer QA of E, part 2: gamepad, options, portrait hint, touch | Opus 5.6 High | running since 02:15 |
| Final play-through (M3): saves, whole runs, Daily, itch build, Safari's engine | Opus 5.6 High | running since 02:15 |
| Balance | Opus 5.6 Extra High | tuned 15:41 |
| Cycle 1–3 consolidation, final gate | Gemini Neon High Lead Architect + DeepSeek V4.1 Flash 1214 High (OpenCode Go) | done: Cycle 1 merged `v25-m2` + table fix (`f184548`, `88e8ab2`, `fb3ef77`); Cycle 2 table QA (`3d6162a`) and whole-run/itch QA (`877fb1f`); Cycle 3 merged both onto `feat/crooked-pips-v2.5` (`7fd33d9`), all gates passed |
| Table browser QA (Cycle 2) | DeepSeek V4.1 Flash 1214 High (OpenCode Go) | done `3d6162a`: `v25Table.browser.ts` 64/64, table QA suites 124/124 |
| Whole-run and itch QA (Cycle 2) | DeepSeek V4.1 Flash 1214 High (OpenCode Go) | done `877fb1f`: `v25Run.browser.ts` 14/14; itch nested-subpath re-verified 9/9 on final merged build |
| Final gate (Cycle 3) | DeepSeek V4.1 Flash 1214 High (OpenCode Go) | done: typecheck, full `npm test` (41 files, 679 tests), `build`, `build:itch`, itch browser test, bundle hygiene — all exit 0; `ALL_GATES_PASSED` |

## Decisions

Points the spec leaves open, or where it meets the code as it is.

- **Repository place.** The spec expects it outside Documents. It was still there at the start, with the user's dev server and this T3 project pointing at it, so it was not moved. Builds that tests rely on go to temporary folders, because iCloud renamed files in `dist/` before.
- **The 14 old worktrees** were removed after checking that each was merged and clean. Their branches remain.
- **Default base path.** The spec says the default build uses root-relative paths. It already used `./`, and every asset already goes through `BASE_URL`. The spec's setting is applied as written: `/` normally, `./` for itch.
- **Boss order** is a shuffle of all ten rules, drawn once per run from a random stream of its own: rounds 4, 6, 8, 11, 14 and so on take the next one. None repeats before the eleventh boss.
- **Saves** are schema 3. Version 2 runs are carried over: they get a boss order, keep the boss of a round that has begun, and a skippable round 6 loses its skip tag.
- **Deck unlocks** use feats that exist already (`four_faces`, a win on Mint or higher, `high_roller`), so players who have done it get the deck at once.
- **Daily** offers all 30 relics to everybody, so that the same day is the same run for all.
- **Balance.** The new House Cursed loadout alone still won 49% on Cursed. Its goals are now 15% higher, Street Hustler (the weakest starter) begins with $10 instead of $6, Six-Shooter with $6.
- **Cold Start** covers everything a relic does on the first Keep: score, growth, Glass Foundry's payout. What works outside Keep (Hourglass rerolls, Magnet, Loaded Heart) goes on.
- **Unit test time limit** is 30 s instead of Vitest's 5 s: on a busy computer five tests that take a tenth of a second failed at 5 s.
- **Skull Curse** is the display name of `boss_croupier_curse`: "Croupier's" is too wide for the shop's boss box.

## Gate results

### M0 (15:24)

`npx tsc --noEmit` exit 0, `npx tsc --noEmit -p tsconfig.engine.json` exit 0, `npx vitest run --exclude '**/stakeBalance*'`: 26 files, 423 tests passed. `stakeBalance.test.ts` is left out here on purpose: the new decks have no balance yet, that is part of M1.

**Audit of `b1eb4a9`** (double-tap and refused presses): clean. No defect a player can reach. The auditor followed both changes through `ui.ts`, the table, shop, Forge, payout card and scene changes, and checked that no screen uses the same button name twice on one layer. 17 tests were added (`tests/render/auditB1eb4a9.test.ts`).

### M1, engine half (15:44)

`npx tsc --noEmit` exit 0; all tests without the balance test: 29 files, 477 tests passed; `npx vitest run stakeBalance`: 10 of 10 passed, exit 0 (7 decks x 4 stakes x 300 runs, 139 s on the busy computer). The random-play test also ran with 6,000 runs. Waiting for the review of the sound and gamepad half.

### M1, complete (20:54): COMPLETED

`npx tsc --noEmit && npm test` on the main checkout with the sound engine, the gamepad and their review merged:

```
tsc exit 0
 Test Files  35 passed (35)
      Tests  522 passed (522)
   Duration  159.46s
gate exit 0
```

The balance test (7 decks x 4 stakes x 300 runs) is part of it.

### Balance (21:01, `RUNS=300 npm run sim`, 8,400 runs of the test bot)

| Deck | Ivory | Mint | Gold | Cursed |
|---|---|---|---|---|
| Street Hustler | 78.0% | 68.3% | 41.7% | 28.0% |
| Heavy Metal | 91.7% | 83.7% | 60.0% | 42.3% |
| Glass Cannon | 75.0% | 68.3% | 47.0% | 30.0% |
| House Cursed | 93.0% | 90.7% | 73.0% | 39.7% |
| The Forger (unlock) | 56.0% | 40.7% | 18.3% | 10.0% |
| Six-Shooter (unlock) | 64.3% | 54.0% | 29.7% | 22.0% |
| High Roller (unlock) | 84.7% | 76.3% | 46.7% | 33.7% |

House Cursed on Cursed: 39.7% (at most 45%, and at most twice the weakest starter's 28.0%). Every deck is strictly harder from Ivory to Cursed. These are the bot's win rates, people will differ.

### M2 & M3 Final Gate: COMPLETED

Merged both approved Cycle 2 QA branches onto `feat/crooked-pips-v2.5` at `ab0cc46`:

- `git merge --no-edit t3/table-browser-qa-cycle2`: fast-forward `ab0cc46..3d6162a`, `tests/browser/v25Table.browser.ts` +47/-15.
- `git merge --no-edit t3/v25-run-browser-review-fixes`: merge commit `7fd33d9` (from `877fb1f`), `tests/browser/v25Run.browser.ts` +8/-4.
- `git diff ab0cc46..HEAD --stat`: only `tests/browser/v25Run.browser.ts` (12 lines: 8 insertions, 4 deletions) and `tests/browser/v25Table.browser.ts` (62 lines: 47 insertions, 15 deletions); zero `src/` regressions.

Final gate on `7fd33d9` (all through `bash .git/heavy.sh`):

- `npm run typecheck` — exit 0: `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.engine.json`, no errors.
- `npm test` — exit 0: `Test Files 41 passed (41)`, `Tests 679 passed (679)`, `Duration 78.64s (tests 97%, import 2%)`. Includes the full 7x4x300 `tests/engine/stakeBalance.test.ts` (8,400 simulated runs); the default reporter printed no per-file balance summary beyond the aggregate.
- `npm run build` — exit 0: `dist/index.html 1.02 kB | gzip: 0.60 kB`, `dist/assets/index-Oe-j9Uki.js 217.16 kB | gzip: 75.35 kB`; 70 modules transformed, built in 592ms.
- `npm run build:itch` — exit 0: `itch build: 274 files, 387.9 KB unpacked, 250.4 KB zip -> .../dist-itch/crooked-pips-web.zip`; actual zip size 250,397 bytes (unzip: 274 files, 387,892 bytes).
- `npx vitest run --config vitest.browser.config.ts tests/browser/itch.browser.ts` — exit 0: `Test Files 1 passed (1)`, `Tests 9 passed (9)`, `Duration 24.87s (tests 99%, import 1%)`.
- Hygiene on `dist/` and `dist-itch/`: zero `.env*` files, zero `.map` files, zero API-key/token/private-key patterns; `dist-itch/index.html` uses `./assets/index-mN-VHN0x.js` and `./assets/crooked_pips/...` with zero root-absolute `/assets/` references; 306 files in `dist/`, 275 files in `dist-itch/` (274 packaged files plus the zip).

Browser QA summary — 10 suites, 371/371 browser tests passed:

| Suite | Passed | Tree |
|---|---|---|
| `v25Table.browser.ts` | 64/64 | Cycle 2/3 on `ab0cc46`+ (merged `3d6162a`) |
| `qaTable.browser.ts` + `qaRecheck.browser.ts` + `qaRecheck2.browser.ts` | 124/124 | Cycle 2/3 on `ab0cc46`+ |
| `v25Run.browser.ts` | 14/14 | Cycle 2/3 on `ab0cc46`+ (merged `877fb1f`) |
| `itch.browser.ts` | 9/9 | Re-verified on final merged build `7fd33d9` |
| `v25Pad.browser.ts` (31) + `v25Menus.browser.ts` (32) + `qaMenus.browser.ts` (48) + `smoke.browser.ts` (42) + `audioLevels.browser.ts` (7) | 160/160 | Ran on `58eed58`, identical `src/` |
| **Total** | **371/371** | **10 suites** |

## Defects

| # | Found by | Severity | Defect | Status |
|---|---|---|---|---|
| 1 | QA A+B (Neon High) | high, rare | When the last die shattered on the hand that cleared the round, the bag was empty and a reload threw the save away: the run was lost. Since V2. | fixed: the House lends the Ivory die at once |
| 2 | QA A+B | medium | The Daily offered only the relics the caller passed in, so two players could get different runs | fixed in `createRun` |
| 3 | QA A+B | medium | Cold Start silenced relics in the score, but they still grew and Glass Foundry still paid on that hand | fixed |
| 4 | QA A+B | low | A damaged Daily streak stayed at 0 for the day; an Endless result without an entry counted 0 attempts | fixed |
| 5 | QA A+B | low | A best hand worth 0 points showed as none | fixed |
| 6 | QA 1 (Opus 5.6 High) | medium | A tap on the boss banner reached the dice under it; a double-click on PLAY took the banner away unread | fixed, `9cbedfb` |
| 7 | QA 1 | low | The score bar showed points that a Skull or No Repeats took away again; tooltips counted a Skull Token asleep under Cold Start | fixed, `9cbedfb` |
| 8 | QA 2 (Opus 5.6 High) | medium | Gamepad: a slightly slanted stick moved two ways at once; the focus got lost after closing a shop dialog and on the summary | fixed, `ad71f21` |
| 9 | QA 2 | low | COPY SEED in Pause did not report a failure; the gear was too small for a finger; the portrait hint also showed in a narrow desktop window | fixed, `ad71f21` |
| 10 | QA 3 (Opus 5.6 High) | low | A V2 save in the middle of round 6 could get Cold Start on a later hand; V2 players who had been in the shop got the first-steps hints | fixed, `bbc6c58` |
| 11 | QA 3 | low | New Run did not say that it ends a saved run | fixed, `36085f1` |
| 12 | Final 2 (Opus 5.6 High) | medium | UP and DOWN on a gamepad or keyboard skipped controls: RESUME to SAVE & QUIT in Pause, past both sliders in Options, sideways in the Forge | fixed, `58eed58` |

## Quota log

- 15:34 Gemini Neon: usage limit, resets about 20:15. Its two running reviews stopped. Next in the routing table for Tier 2: Opus 5.6 Medium, which took over the review of C and Workers D and E.
- 15:50 Opus 5.6: 5-hour limit (reset due 20:10). Two agents stopped. The user reset the limit at 15:52, work went on at once.
- 15:56 Gemini Helium: same limit as Neon, one shared quota. The review of F went to Opus 5.6 Medium.
- 16:01 and 16:08 The Mac (8 GB, about 23 agents of six projects, Firefox 2.8 GB) ran out of memory, froze and was force-reset. No committed or uncommitted work lost; T3 Code resumed the four agents by itself. Since 16:12 every heavy command of this swarm (tests, builds, browsers) waits in one queue: `bash .git/heavy.sh <command>`, one at a time over all worktrees (the lock is in `/private/tmp`, it goes with the process or a reboot; if the script is missing, it is a `shlock` loop around the command).
- 16:35 Opus 5.6: 5-hour limit, all agents stopped until 20:50. 20:14 to 20:20 Antigravity's quota came back and was used up again (the reviews of A+B and of F finished on it); next reset about 01:15.
- 20:50 New rule from the user: subagents run on Gemini Helium only, or on Opus 5.5 when Helium is not available. Checked: Helium has no quota until about 01:15, Opus 5.5 through Antigravity none for six days. So Opus 5.5 of the Claude provider. T3 Code had restarted three old Opus 5.6 workers at 20:50; all stopped, their work was committed.
- 21:10 Claude 5-hour limit (reset 01:50): orchestrator and both Opus 5.5 reviewers stopped. Helium's quota came back at 01:15; both reviews continue on Helium.
- 01:14 iCloud evicted 644 files of the repository (Git's own files too) because the disk is 93% full; Git reported a broken pack and unreadable commits. Nothing was lost: all fetched back with `brctl download`, `git fsck` clean, a mirror copy made outside iCloud. `.git/heavy.sh` now fetches evicted files before every job. The repository should leave Documents (iCloud).
- 02:08 Helium: weekly quota used up, out until 30 December. Before that the menu review finished its suites (qaMenus 48, smoke 42, v25Menus 32 passed) and found one fault: a tap that skipped the counting on the summary could copy the seed. Fixed by the orchestrator with a test. The table review goes to Opus 5.5, starting from a baseline run by the orchestrator.
- 02:38 Claude 5-hour limit (reset 06:50): all three Opus 5.6 High reviewers stopped, T3 Code resumed two of them at 06:58. From 07:01 the Mac was on battery and slept between short wake-ups, so both runs failed (07:35 and 08:07). iCloud also removed the Git index of one worktree; rebuilt, no file lost.
- 09:00 The fixes of all three are merged into `v25-m2` (tsc exit 0). `.git/heavy.sh` now keeps the Mac awake during a command. Three new Opus 5.6 High agents finish the browser suites on the merged code.
- 09:02 to about 13:55 The Mac's lid was closed on battery: it woke only for seconds. The table and whole-run agents failed ("computer went to sleep"), their timeouts in that time do not count. Restarted at 14:20.
- 14:16 Gamepad, options and menus suites green on `58eed58`: v25Pad 31, v25Menus 32, qaMenus 48, smoke 42, audioLevels 7, all exit 0. Diff read by the orchestrator, merged into `v25-m2`.

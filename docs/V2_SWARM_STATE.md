# Crooked Pips V2: swarm state

Spec: [V2_SPEC.md](V2_SPEC.md). Branch: `feat/crooked-pips-v2`. Orchestrator: Opus 5.6 (Extra High). Builders and QA: Neon Medium, with failover (below).

**Status: ALL_GATES_PASSED** (2026-12-24). The final report is at the bottom.

**To resume:** read this file, `git status` and `git worktree list`. Skip every milestone marked `COMPLETED`, continue at the first one that is not.

| Milestone | Status | Commit |
|---|---|---|
| M0 Branch, state file, frozen types | COMPLETED | `419f0b5`; types frozen in `43521f2` |
| M1 Engine, render, audio | COMPLETED | `4613746`; builds `7f3b302` (A), `bd73f0d` (B), `bfa66d0` (C); QA `cea7c81`, `517361e` |
| M2 Scenes | COMPLETED | `6df1c7c`; builds `453620a` (D1), `af85066` (D2), `6f89acd` (D3); QA `f4c5b3a`, `01a21a4` |
| M3 Browser QA at 1280x720 and 412x915, polish | COMPLETED | `b1eb4a9`; QA `b2e7163`, `449c8bf`, `93c543b`, `9ef9f6a` |

## Model Health

Times are local (UTC+8). Update this table on every usage limit, and re-check a model after its reset.

| Model | Status | Cooldown until | Last error |
|---|---|---|---|
| Opus 5.6 | ACTIVE | - | none |
| Gemini Neon (every level: one shared quota) | ACTIVE since 05:48 | - | "Individual quota reached", 02:17 and 02:18 |
| Gemini Helium | not used yet | - | none |

## Model routing

The user's third prompt (2026-12-24 02:38) added routing by difficulty. Its game rules are the same as in the spec; every number was compared.

| Tier | Work | First | Then | Last |
|---|---|---|---|---|
| 1 | Planning, merging, balance, final gate | Opus 5.6 Extra High | Neon High or Extra High | best model there is |
| 2 | Engine, scenes, independent QA | Neon Medium | Neon High or Opus 5.6 Medium | Helium, one file at a time, with a second QA agent |
| 3 | Catalog, formatters, extra tests, text fit | Helium | Neon Low or Medium | any fast model |

On a usage limit: note it above, give the task to the next model, never skip QA. If all are out: save progress here, commit, retry after the first reset.

| Task | Ran on | Outcome |
|---|---|---|
| Spec, types, merges, fixes, gates, balance | Opus 5.6 Extra High | done |
| Builders A, B, C, D1, D2, D3 | Neon Medium | done, before routing by tier existed |
| QA-Engine, QA-Render | Neon Medium | done, with reports |
| QA-UI-Menus, QA-UI-Table | Neon Medium | tests done, quota ran out before the reports; finished by the orchestrator |
| Re-check of the fixes in `ea73aab` and `6df1c7c` | Opus 5.6 Medium | failover from Neon Medium; done, 8 defects, suite `bbf6fa5` |
| Re-check of the fixes in `5276f21` (input, layers, focus) | Neon Medium | done, 7 defects, suite `d4bf8fd` |
| Re-check of the fixes in `ce8bf88` (input order, cancelled presses) | Neon Medium | done, 2 defects, suite `cdda496` |
| Check of the last two input fixes, `565aa64` and `74ecea7` | Neon Medium | done, 2 defects and 1 kept on purpose, suite `27a5a94` |

## Starting point

V2 was built on `main` before this branch existed, by six Neon Medium builders in separate worktrees, and merged up to `e8701c4`. This branch starts there, so `main` already holds V2 and is not touched from here on. Nothing is rebuilt. What the first run did not have, and this one adds: a separate QA agent for every builder's work, this state file, a browser suite kept in the repository, and the 412x915 portrait viewport.

## Gate results

### Baseline, `e8701c4`

`npx tsc --noEmit && npm test && npm run build` exited 0:

```
 Test Files  16 passed (16)
      Tests  267 passed (267)
   Duration  8.40s
✓ 57 modules transformed.
dist/index.html                  1.02 kB │ gzip:  0.60 kB
dist/assets/index-C5TH9aYb.js  183.03 kB │ gzip: 62.73 kB
```

### M1, `4613746`

`npx tsc --noEmit && npm test && npm run build` exited 0:

```
 Test Files  21 passed (21)
      Tests  330 passed (330)
   Duration  10.34s
✓ 58 modules transformed.
dist/assets/index-7hJaIE8T.js  183.29 kB │ gzip: 62.93 kB
```

`npm run test:browser` (production build, headless Chromium): `Tests  42 passed (42)`, 21 scenarios at each of the two viewports.

### M2, `6df1c7c`

`npx tsc --noEmit && npm test && npm run build` exited 0:

```
 Test Files  22 passed (22)
      Tests  348 passed (348)
   Duration  8.57s
✓ 58 modules transformed.
dist/assets/index-se5vuJMq.js  183.57 kB │ gzip: 63.19 kB
```

`npm run test:browser` exited 0:

```
 Test Files  3 passed (3)
      Tests  132 passed (132)
   Duration  200.80s
```

66 scenarios at each of the two viewports. The run before it, on the same code, failed 67 of 132: the project folder syncs with iCloud Drive, which renamed files in `dist/` while the tests were served from there (`index 2.html`, answers of `<!doctype` where JSON was expected). The suite now builds into a temporary folder of its own.

### After re-check 1, `8cfa538`

`npx tsc --noEmit && npm test && npm run build` exited 0 on `5276f21` (since then only test time limits changed):

```
 Test Files  23 passed (23)
      Tests  353 passed (353)
   Duration  11.14s
✓ 58 modules transformed.
dist/assets/index-WOpWnGeU.js  183.90 kB │ gzip: 63.34 kB
```

Browser suite on `8cfa538`, as two halves of 4 pages at the same time, both exited 0: `Tests  90 passed (90)` and `Tests  105 passed (105)`, 195 together. Two runs before it, with 15 and 12 pages at once, overloaded the computer (load 24 to 31 on 6 cores; another project was compiling too). They had 12 and 8 failures: 17 ran into the time limit, and 3 in the first run came from taps that landed late (`taps during a roll` twice, `15-round endurance` once). All pass with 8 pages. Time limits are longer now, checks are the same.

### M3, `b1eb4a9`

`npx tsc --noEmit && npm test && npm run build` exited 0:

```
 Test Files  26 passed (26)
      Tests  411 passed (411)
   Duration  9.24s
✓ 58 modules transformed.
dist/assets/index-C7eGluzq.js  184.87 kB │ gzip: 63.65 kB
```

Browser suite on the same commit, as two halves of 4 pages at the same time, both exited 0:

```
      Tests  134 passed (134)   qaTable, qaMenus, smoke
   Duration  384.71s
      Tests  80 passed (80)     qaRecheck, qaRecheck2
   Duration  315.91s
```

214 tests: 107 scenarios at each of the two viewports, no console errors or warnings.

The gate run again on `a9580bf`, the commit that adds this report, failed once: a QA test of 200,000 hand labels took 5.06 s, over the limit of 5 s per test. The game was unchanged. The test now makes the same checks in 0.1 s, and three faults put into `handLabel` on purpose were all caught. After that the gate exits 0 again with 411 tests.

Runs on the way there, all on the same two halves: `ce8bf88` 210 of 212 (one scenario, on both viewports, still counted four Tabs in Options after defect 35 was fixed), `565aa64` 211 of 212 (found defect 38), `74ecea7` 214 of 214.

## Defects

Small fixes were made by the orchestrator directly. QA proves each defect with a test, which stays in the suite.

| # | Found by | Severity | Defect | Status |
|---|---|---|---|---|
| 1 | Browser suite | blocker | Beating an Endless boss (R11, R14, ...) froze the game: the skull host has no `lose` strip | fixed `e4bc019` |
| 2 | QA-Engine | major | `FORGE` with an unknown face index threw instead of being refused | fixed `4613746` |
| 3 | QA-Engine | minor | Of two Paradox tags in a row, the second was lost | fixed `4613746` |
| 4 | QA-Render | major | Compact numbers rounded up, so 44,950 read as the 45.0K goal | fixed `4613746` |
| 5 | QA-Render | minor | Sound effects were still scheduled while muted | fixed `4613746` |
| 6 | QA-Render | minor | An unknown best hand in a damaged profile would crash the Collection | fixed `4613746` |
| 7 | QA-Render | minor | A version 2 save with missing fields was accepted | fixed `4613746` |
| 8 | QA-Render | minor | Four off-screen canvases did not switch smoothing off | fixed `4613746` |
| 9 | QA-Render | rejected | `console.error` in `main.ts`: it runs only when the game cannot start at all, and is the only trace left then | kept on purpose |
| 10 | QA-UI-Menus | major | FULLSCREEN in Options also pressed the main menu's button of the same id underneath: it toggled twice and logged a browser error. Now only the topmost layer answers | fixed `ea73aab` |
| 11 | QA-UI-Menus | minor | Escape in the Forge closed it instead of dropping the unfinished choice | fixed `ea73aab` |
| 12 | QA-UI-Menus | minor | A tap outside closed Bag and Hands but not Pause, Options and Help | fixed `ea73aab` |
| 13 | QA-UI-Menus | minor | The bag left out odds rows for a die with an edition and many notes | fixed `ea73aab` |
| 14 | QA-UI-Menus | rejected | Six dice overflow the shop's bag panel: the bag holds five, so it cannot happen | - |
| 15 | QA-UI-Menus | rejected | Shown odds add up to 102% (six times 17%): each side shows its own true chance, rounded | - |
| 16 | QA-UI-Menus | rejected | WEIGHT FREE has 4.5 px of margin instead of 5: it fits | - |
| 17 | QA-UI-Table | minor | The line above the dice did not show the hand's level, which the spec asks for | fixed `6df1c7c` |
| 18 | QA-UI-Table | rejected | "Hot Hand flames are invisible": they show in every screenshot of a loaded table. The proof compared pictures of the main menu, because the suite tapped CONTINUE too early | now a normal test |
| 19 | Orchestrator, from that suite's screenshots | major | The red frame of a confiscated relic or a watched cheat covered its icon, so nobody could see which relic was taken | fixed `6df1c7c` |
| 20 | QA re-check | major | In the shop, a second tap on ► of the relic pop-up sold the relic: the pop-up followed the relic and SELL slid under the finger. It now stays put | fixed `5276f21` |
| 21 | QA re-check | major | Pause, Options, Help, Bag and Hands ignored the keyboard when opened on the table | fixed `5276f21` |
| 22 | QA re-check | minor | Keyboard focus was lost when an overlay closed | fixed `5276f21` |
| 23 | QA re-check | minor | At high levels the level was missing before KEEP (first at Crooked Flush 18). Hands now have short names for that | fixed `5276f21` |
| 24 | QA re-check | minor | A tap between the two faces of the Vial put the Vial away | fixed `5276f21` |
| 25 | QA re-check | minor | On a portrait phone, a tap on the black area did not close a pop-up | fixed `5276f21` |
| 26 | QA re-check | minor | A right click during a drag did not put the relic back | fixed `5276f21` |
| 27 | QA re-check | minor | The hand's name blinked out and back in during a cascade | fixed `5276f21` |
| 28 | Orchestrator, from a flaky test of that suite | major | A quick flick on a relic or die was ignored, because a press was matched to where the pointer was one frame later. 8 of 8 loops failed before, 0 of 16 after | fixed `5276f21` |
| 29 | QA re-check 2 | major | A click on an Options slider within one frame, or its last movement before the release, was ignored | fixed `ce8bf88` |
| 30 | QA re-check 2 | major | After a cancelled touch or a window that lost focus, a pressed button or slider stayed held and a drag could start by itself | fixed `ce8bf88` |
| 31 | QA re-check 2 | major | The hand's name could get longer again during a cascade | fixed `ce8bf88` |
| 32 | QA re-check 2 | major | A key pressed in the very frame an overlay opens or closes reached the other layer: H and Space together opened Hands and kept the hand | fixed `ce8bf88` |
| 33 | QA re-check 2 | minor | Two taps within one frame: both were lost. The second now waits one frame | fixed `ce8bf88` |
| 34 | QA re-check 2 | minor | A long press still fired after the finger had slid off | fixed `ce8bf88` |
| 35 | QA re-check 2 | minor | Options had no starting focus for the keyboard | fixed `ce8bf88` |
| 36 | QA re-check 3 | major | Letting go of a die or relic and moving the mouse away within the same frame lost the click and dropped it as if dragged. The slot a relic or die lands on was also read too late (found by the orchestrator while fixing) | fixed `565aa64` |
| 37 | QA re-check 3 | minor | A key or right click in the last frame of a scene change reached the new scene | fixed `565aa64` |
| 38 | Browser suite, desktop double-tap scenario | major | Double-tapping ROLL at 1x could spend two rerolls: the second press hurried the dice and was let go when ROLL was live again. Reproduced in 2 of 2 runs with a 160 ms press; it was there before this branch | fixed `74ecea7` |
| 39 | QA final check | minor | The fix of 38 missed a second press in the very next frame, which a stutter makes possible | fixed `b1eb4a9` |
| 40 | QA final check | minor | Enter in the frame a refused mouse press was let go did nothing | fixed `b1eb4a9` |
| 41 | QA final check | rejected | A relic pressed during scoring can be dragged once scoring ends: a drag is deliberate, it shows, and it can be undone. Dice do the same | now a normal test |

## Quota log

- 2026-12-24 02:17: the Neon quota ran out during QA-UI-Menus, after its last green run and before its report. The orchestrator committed its files, read the findings from its tests and merged. Quota back around 05:46; Neon worked again at 05:48.
- 2026-12-24 02:18: the same quota ended QA-UI-Table before its last run finished, so it has no report either. The orchestrator committed its files. 23 of its 42 tests failed at first: the suite continued runs before the menu was ready, and one scenario tapped so often that later taps were real moves. Both were faults of the suite and are fixed in it.

## Final report

### Commits

| Milestone | Closing commit | QA merged |
|---|---|---|
| M0 Branch, spec, state file | `419f0b5` | - |
| M1 Engine, render, audio | `4613746` | `cea7c81`, `517361e` |
| M2 Scenes | `712bfb6` (code `6df1c7c`) | `f4c5b3a`, `01a21a4` |
| M3 Browser QA, polish | the commit `v2(m3)` that adds this report (code `b1eb4a9`) | `b2e7163`, `449c8bf`, `93c543b`, `9ef9f6a` |

### Models

| Model | Tasks |
|---|---|
| Opus 5.6 Extra High | spec, types, merges, all fixes after QA, balance, gates |
| Opus 5.6 Medium | re-check 1, taken over from Neon |
| Neon Medium | builders A, B, C, D1, D2, D3; QA-Engine, QA-Render, QA-UI-Menus, QA-UI-Table; re-checks 2 and 3; final check |
| Helium | none: no separate Tier 3 work was left when routing by tier arrived |

One limit was hit: Neon at 02:17 and 02:18, back at 05:48. Both UI testers had written their tests but no report, so the orchestrator finished those two.

### Balance

Bot win rate over 8 rounds, 300 runs per cell, engine as of 02:45 (since then only display names of hands were added):

| Deck | Ivory | Mint | Gold | Cursed |
|---|---|---|---|---|
| Street Hustler | 66.3% | 51.7% | 26.0% | 19.0% |
| Heavy Metal | 90.0% | 79.0% | 59.3% | 43.3% |
| Glass Cannon | 77.3% | 69.3% | 49.7% | 33.0% |
| House Cursed | 96.0% | 93.0% | 81.3% | 67.7% |

Cursed is below Gold on every deck. QA-Engine's own 100 runs per cell agree: Gold 22 / 54 / 43 / 76, Cursed 14 / 44 / 24 / 64.

### Defects

41 findings: 35 fixed, 6 rejected with a reason, 0 `BLOCKED`. Three repairs left a gap that the next check found (27 and 31, 28 and 36, 38 and 39). None came near the limit of three cycles.

The fixes in `b1eb4a9` are covered by the tests QA wrote for them, which failed before and pass now. No agent looked at them again after that.

### Not tested

- Sound: only the scheduling is tested, nobody has listened to it.
- Real phones and other browsers: touch is emulated, everything ran in Chromium.
- Difficulty for people: the win rates are a bot's.

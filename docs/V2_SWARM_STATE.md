# Crooked Pips V2: swarm state

Spec: [V2_SPEC.md](V2_SPEC.md). Branch: `feat/crooked-pips-v2`. Orchestrator: Opus 5.6 (Extra High). Builders and QA: Neon Medium.

**To resume:** read this file, `git status` and `git worktree list`. Skip every milestone marked `COMPLETED`, continue at the first one that is not.

| Milestone | Status | Commit |
|---|---|---|
| M0 Branch, state file, frozen types | COMPLETED | `419f0b5`; types frozen in `43521f2` |
| M1 Engine, render, audio | COMPLETED | `4613746`; builds `7f3b302` (A), `bd73f0d` (B), `bfa66d0` (C); QA `cea7c81`, `517361e` |
| M2 Scenes | IN_PROGRESS: built and merged, independent QA running | builds `453620a` (D1), `af85066` (D2), `6f89acd` (D3) |
| M3 Browser QA at 1280x720 and 412x915, polish | IN_PROGRESS: suite in `tests/browser`, QA running | |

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
| 10 | QA-UI-Menus | major | FULLSCREEN in Options also pressed the main menu's button of the same id underneath: it toggled twice and logged a browser error. Now only the topmost layer answers | fixed, see log |
| 11 | QA-UI-Menus | minor | Escape in the Forge closed it instead of dropping the unfinished choice | fixed |
| 12 | QA-UI-Menus | minor | A tap outside closed Bag and Hands but not Pause, Options and Help | fixed |
| 13 | QA-UI-Menus | minor | The bag left out odds rows for a die with an edition and many notes | fixed |
| 14 | QA-UI-Menus | rejected | Six dice overflow the shop's bag panel: the bag holds five, so it cannot happen | - |
| 15 | QA-UI-Menus | rejected | Shown odds add up to 102% (six times 17%): each side shows its own true chance, rounded | - |
| 16 | QA-UI-Menus | rejected | WEIGHT FREE has 4.5 px of margin instead of 5: it fits | - |

## Quota log

- 2026-12-24 02:17: the Neon quota ran out during QA-UI-Menus, after its last green run and before its report. The orchestrator committed its files, read the findings from its tests and merged. Quota back around 05:46.

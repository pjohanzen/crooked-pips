# Crooked Pips V2: swarm state

Spec: [V2_SPEC.md](V2_SPEC.md). Branch: `feat/crooked-pips-v2`. Orchestrator: Opus 5.6 (Extra High). Builders and QA: Neon Medium.

**To resume:** read this file, `git status` and `git worktree list`. Skip every milestone marked `COMPLETED`, continue at the first one that is not.

| Milestone | Status | Commit |
|---|---|---|
| M0 Branch, state file, frozen types | COMPLETED | this commit; types frozen in `43521f2` |
| M1 Engine, render, audio | IN_PROGRESS: built and merged, independent QA outstanding | builds `7f3b302` (A), `bd73f0d` (B), `bfa66d0` (C) |
| M2 Scenes | IN_PROGRESS: built and merged, independent QA outstanding | builds `453620a` (D1), `af85066` (D2), `6f89acd` (D3) |
| M3 Browser QA at 1280x720 and 412x915, polish | PENDING | |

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

## Defects

| # | Found by | Defect | Attempts | Status |
|---|---|---|---|---|

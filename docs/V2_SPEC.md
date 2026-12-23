<!-- The Version 2 brief, kept word for word. Progress is in V2_SWARM_STATE.md. -->

# TASK
Execute the complete **Crooked Pips Version 2 (The Addictive Loop Update)** autonomously overnight using **Opus 5.6 (Extra High)** as Orchestrator/Gatekeeper and **Neon Medium** sub-agents in parallel isolated git worktrees. Plan, build, cross-QA, test, and verify every V2 system end-to-end with zero regressions, atomic git checkpoints, and automatic state-file resume support across any rate-limit pauses or restarts.

---

# OBJECTIVE
Deliver a fully verified, playable, high-addiction Version 2 of **Crooked Pips** on branch `feat/crooked-pips-v2` (leaving `main` untouched until all gates pass) featuring:
1. Literal 6-face dice sculpting (Carve, Clone, Stamp, Weight) + Bag Inspector.
2. Strict left-to-right `+Pips → +Mult → ×Mult` scoring across 30 relics, drag-to-reorder relics & dice, and 4 palette-locked procedural Editions.
3. The **Heat & House Audit** push-your-luck gauge with High-Roller Stashes, Honest-Hand venting, and Bribe.
4. Upgradeable Hand-Level Playbooks, Pre-Round Skip Tags, Overkill/Sweep bonuses, Endless Mode (Rounds 9+), Escalating Cascade juice, Quick Restart, and 14 Meta-Unlocks.
5. Rebalanced **Cursed Stake** mathematically proven harder than **Gold Stake** across all 4 starter decks.
6. Independent peer QA (separate Neon Medium QA agents auditing code, math, edge cases, and live desktop + touch browser runs) before any milestone is marked `COMPLETED`.

---

# CURRENT STATE
- **Working V1 + Early V2 Baseline on `main` (DO NOT REGRESS):**
  - 115 engine tests, `npx tsc --noEmit`, and `npm run build` pass with zero browser console errors.
  - Touch tap and drag input work end-to-end.
  - Text cutoff/overflow fixes applied across How to Play, Hand Ranks, Options, Shop, Deck Cards, Bust Screen, and Collection tabs (`Stats`).
  - Combo legibility fixes: tooltips stay hidden during roll/score, dice score labels stack downward, gold count draws above flames.
  - Unspoiled score preview implemented: table shows only the hand's own `Pips × Mult` before `KEEP`.
  - Drag-to-reorder relics works at table and shop (slide preview, `Esc` cancel, click opens arrows + shop sell button).
- **Assets:** Complete 324-file pixel pack at `public/assets/crooked_pips/` (`palette/ink_gambler_34.hex`, `data/animations.json`, `bitmap_font_6x8`).
- **Known Open Issue:** Simulated runs show `Cursed` stake is currently easier than `Gold` stake across all 4 decks.

---

# AUTONOMOUS SWARM, RESUME & ANTI-MISTAKE PROTOCOL (READ FIRST)

## 1. Crash-Proof Checkpoint & Resume Protocol
- **First Action on Every Start or Resume:** Check `git branch`, `git status`, `git worktree list`, and read `docs/V2_SWARM_STATE.md` (create it on first run).
- **Never Redo Completed Work:** If `docs/V2_SWARM_STATE.md` shows a milestone as `COMPLETED` with a valid commit SHA and passing gate, skip straight to the next `IN_PROGRESS` or `PENDING` milestone.
- **Branch Safety:** Work exclusively on `feat/crooked-pips-v2`. Never force-push or rewrite `main`. Commit atomically after every verified milestone (`git commit -m "v2(mX): <summary>"`) and immediately update `docs/V2_SWARM_STATE.md` with:
  - Status (`COMPLETED`, `IN_PROGRESS`, `BLOCKED`, `PENDING`)
  - Exact commit SHA
  - Exact shell command outputs (test counts, `tsc`, `build`) — never fabricate or estimate results.
- **Rate-Limit Resilience:** Keep sub-agent prompts concise (pass exact file paths, frozen types, and target tests—not bloated logs). If any sub-agent hits a rate limit, pause/retry with backoff if supported; otherwise flush current verified progress to `docs/V2_SWARM_STATE.md`, cleanly close/preserve worktrees, and exit cleanly so the next resume continues at the exact next task.

## 2. Multi-Agent Collaboration & Adversarial QA Rules
- **Opus 5.6 (Extra High) — Orchestrator & Final Judge:**
  - Owns `docs/V2_SWARM_STATE.md`, `src/types/` frozen contracts, worktree dispatch, merges, balance adjudication, and final verification.
  - Must independently run `npx tsc --noEmit && npm test && npm run build` after EVERY merge before updating a milestone to `COMPLETED`.
- **Neon Medium — Specialized Builders & Independent QA Reviewers:**
  - **Builder Worktrees (Strict Non-Overlapping File Ownership):** No two builders may edit the same file simultaneously.
  - **Mandatory Cross-QA (Separation of Duties):** Every builder worktree MUST be audited by a **different** `Neon Medium` QA sub-agent before Opus 5.6 merges it. The QA agent actively tries to break the implementation, adds edge-case regression tests, and reports exact pass/fail evidence.
  - **Bounded Self-Healing Loop:** If QA finds bugs, Opus 5.6 logs them in `docs/V2_SWARM_STATE.md`, dispatches a focused `Neon Medium` fix pass, and re-runs QA (max 3 retries per defect; if still unresolved after 3 attempts, log root cause as `BLOCKED` rather than burning quota in an infinite loop).
  - **Zero Hallucinated Completion:** Never mark any item `COMPLETED` unless real tests/checks ran and exited `0`.

---

# REQUIREMENTS (COMPLETE V2 SPECIFICATION)

## 1. Literal Dice Sculpting ("Shave, Stamp & Weight")
- **6-Face Data Model:** Upgrade `Die` to store `faces: DieFace[6]`:
  ```ts
  export interface DieFace {
    value: 1 | 2 | 3 | 4 | 5 | 6 | 'special';
    materialOverride?: DieMaterial;
    weight: 1 | 2;
  }

 * Weighted Roll: Roll each die via seeded weighted random draw across its 6 DieFace slots. Render rolled faces using die_<face.materialOverride ?? die.material>_<face.value>.png.
 * Shop Forge Station (in The Broker's Shop): Add a FORGE tab/button opening a 320×180 6-face die net modal with 4 permanent upgrades:
   * Carve ($4): Pick 1 die + 1 face slot → set numeric value (1–6).
   * Clone ($5): Copy any face (including special/materialOverride) onto another slot of the same die.
   * Stamp ($6): Set 1 face slot to 'special' with chosen material (ivory Wild Star, steel X2, gold Crown, glass Crack, mint Clover, cursed Skull).
   * Weight ($5): Set weight = 2 on 1 face slot (max 2 weighted faces per die; show a crisp 2×2 gold corner pip in inspector).
 * Bag & Die Inspector: Right-click/long-press any die or tap BAG HUD button to view all 6 faces and live roll percentages (e.g., 6: 43%). Must stay hidden during active roll/score animations.
2. Strict +Pips / +Mult / ×Mult Pipeline, Dice Reordering, Editions & 30 Relics
 * Strict Calculation Order (Total = Math.floor(Pips × Mult)):
   * Hand Rank base Pips & Mult (scaled by Hand Level).
   * Scoring Dice left-to-right (face values, material effects, edition bonuses, retriggers).
   * Active Relics strictly left-to-right (+Pips, +Mult, ×Mult apply in exact slot order).
   * Heat Multiplier (×1.5 Hot Hand, ×2.5 Blazing).
 * Reordering: Preserve existing relic drag-to-reorder (table & shop, slide preview, Esc cancel, touch support) and add matching drag + arrow reordering for Dice in the tray before KEEP.
 * Procedural Zero-Art Editions (Relics & Dice): Cached offscreen-canvas sprite tinter strictly using palette/ink_gambler_34.hex (~15% combined shop drop rate):
   * brass (#E8B54A corner glint): +40 Pips.
   * gilded (#FFE380 rim shimmer): +8 Mult.
   * paradox (#9D5CE0 1px aura outline): ×1.5 Mult.
   * smuggled (#58A8C9 rim outline, Relics only): +1 Max Relic Slot (net zero slot cost; handle selling safely without stranding excess relics).
 * 30 Relics Total: Keep/tune all 12 v1 relics into strict +Pips / +Mult / ×Mult steps and add 18 new relics (reusing existing icons in relics_and_cheats/ or ui/icons/ with distinct palette frame/badge tints):
   13. blood_ledger: Starts ×1.0; permanently +0.35× when a Glass die shatters or die is destroyed.
   14. loaded_sleeve: Permanently +3 Mult per Cheat activated.
   15. compound_interest: +12 Pips per $1 currently held.
   16. echo_chamber: Copies and triggers the Relic immediately to its left (no-op if slot 0; prevent infinite recursion if duplicated).
   17. double_down_coin: Permanently +4 Mult per Hand-1 round clear.
   18. heat_sink: +1.5 Mult per 10% Heat; once per round absorbs a 100% House Audit and vents Heat to 60%.
   19. rigged_magnet: Each scored die containing a sculpted or weighted face grants +35 Pips and +2 Mult.
   20. pair_engine: Pairs and Two Pairs retrigger all scoring dice once.
   21. straight_shooter: Starts ×1.5; permanently +0.5× per Small or Large Straight scored.
   22. boxcars_bell: Every 6 scored grants +25 Pips & +3 Mult; 2+ sixes also grant ×1.5 Mult.
   23. snake_eyes_charm: Every 1 scored grants +45 Pips & +5 Mult.
   24. bribe_pouch: Bribe costs $1 (instead of $3) and grants +6 Mult for the current round.
   25. glass_foundry: Glass dice multiply ×2.5 (instead of ×2.0); shattering pays +$8 and adds a fresh Ivory die to bag.
   26. steel_press: Locked Steel dice trigger twice and permanently gain +0.15× each round cleared while locked.
   27. lucky_penny: Permanently +10 Pips per Reroll used.
   28. tax_haven: Raises shop interest cap from $5 to $15; skipping a round pays +$5.
   29. croupiers_cut: During Boss rounds or at >=50% Heat, every ×Mult trigger gains +0.5×.
   30. chaos_die_charm: At round start, spawns 1 random Cheat if a dock slot is open.
 * Display live accumulated scaling values in relic hover tooltips (e.g., CURRENT: X2.40).
3. Heat & House Audit Push-Your-Luck System
 * Heat Gauge (0–100%): Render cleanly using bar_frame_64x10.png + bar_fill_gold.png (50–79%) / bar_fill_vermilion.png (80%+) labeled HEAT XX% without covering score or gold.
 * Heat Gains: Cheat used +18%; sculpted/weighted face scored +6% each; 5+ trigger chain or Overkill (>=2× Goal) +10% (+25% faster on Cursed Stake).
 * Tiers:
   * 0–49% (COOL): Normal.
   * 50–79% (HOT HAND): Final score ×1.5 Mult; subtle vfx_mult_flame_loop_8f.png behind Mult box (gold always drawn above flames).
   * 80–99% (BLAZING): Final score ×2.5 Mult + +$2 on round clear; full flame loop + pulsing vermilion border.
   * 100% (HOUSE AUDIT): Immediate shake + vfx_curse_smoke_8f.png + Dealer/Boss reaction + 1 deterministic complication for remainder of round: Audited Goal (+25% Goal), Confiscated Relic (1 random relic disabled w/ panel_slot_locked.png), or Watched Hands (Cheats disabled this round).
 * High-Roller Stash: Surviving & clearing a round under active Audit resets Heat to 25% and offers a choice: +$12 Gold OR 1 free Paradox/Gilded Relic.
 * Cool Down: Honest hand (no Cheats used & no sculpted/weighted faces scored) vents -15% Heat. Once-per-round BRIBE ($3, $1 w/ bribe_pouch) HUD button vents -35% Heat.
4. Hand-Level Playbooks & Pre-Round Skip Tags
 * Playbooks (handLevels: Record<HandRank, number>, all start 1):
   * Per-level base scaling: High Die/Pair +15/+1.0; Two Pair/3oaK +20/+1.5; Small Straight/Full House/Large Straight +30/+2.0; 4oaK/5oaK/House Break +45/+3.0.
   * Shop offers 2 Playbooks ($3–$4); HANDS modal shows Level, upgraded base Pips × Mult, and play count (zero text overflow).
 * Pre-Round Stage Select: Before non-boss rounds (R1, R2, R3, R5, R6, R7 & non-boss Endless), show 320×180 Play vs. Skip screen with 1 visible seeded Skip Tag (Boss rounds non-skippable):
   * tag_paradox: Next Shop includes 1 free Paradox Relic.
   * tag_vault: Double current Gold (cap +$25).
   * tag_forge: Immediate free 2-action Die Forge modal.
   * tag_clearance: All items in next Shop cost $1.
   * tag_playbook: Upgrade your 2 most-played Hand Ranks by +2 levels.
   * tag_cooloff: Vent Heat to 0% and gain +2 random Cheats.
5. Cursed Stake Rebalance, Overkill & Endless Mode (Rounds 9+)
 * Monotonic Stake Difficulty (Ivory < Mint < Gold < Cursed):
   * stake_ivory: 1.0× goals, 4 Hands, 3 Rerolls, $3 Shop reroll.
   * stake_mint: 1.25× goals, $4 Shop reroll.
   * stake_gold: 1.5× goals, $4 Shop reroll, -1 base Reroll per hand (2 Rerolls).
   * stake_cursed: 1.95× goals, inherits $4 Shop reroll AND -1 base Reroll per hand, starts with 1 Cursed die (tune Cursed die: ×2.0 on 4–6 and ×0.65 Skull penalty), +25% Heat gain, Boss curses on Rounds 4, 6, and 8.
   * Verify via deterministic simulation (tests/engine/stakeBalance.test.ts) across all 4 decks × 4 stakes that Cursed win rate is strictly lower than Gold win rate for every deck (tune Cursed multiplier/goal up slightly if needed until simulation proves strict ordering).
 * Overkill & Sweep: Hand-1 clear (FIRST-HAND SWEEP) → vfx_coin_fountain_8f.png + +$3; >=2× Goal in 1 hand (OVERKILL) → vfx_crit_explosion_8f.png + badge_crit.png + hitstop + +$4.
 * Endless Mode (R9+): Round 8 Victory Summary adds ENTER ENDLESS (ROUND 9). Goals: 45K (R9), 120K (R10), 350K (R11), 1.2M (R12), 5M (R13), 25M (R14), then ×4.5/round. Boss (the_croupier_skull + rotating Boss rule) every 3rd Endless round (R11, R14, R17...). Compact pixel-safe formatter (12.4K, 1.85M, 4.20B, 1.2E12) everywhere.
6. Escalating Cascade Juice, Quick Restart & Meta-Unlocks
 * Keep Unspoiled Preview Intact (Hand Rank + Level + Base Pips × Mult only before KEEP).
 * Escalating Cascade: Start at 280ms (divided by 1X/2X/4X), accelerate -8%/hit down to 75ms floor; pitch chimes upward each hit; ×Mult hits add bass punch + 45ms hitstop + micro screen shake; odometer interpolation on Pips/Mult/Score; mid-cascade goal break triggers vfx_mult_flame_loop_8f.png + chime.
 * Quick Restart: Hold R for 0.6s (with pixel progress indicator) or tap QUICK RESTART in Pause/Summary.
 * Meta-Unlocks (localStorage): 16 Relics unlocked initially; 14 Relics unlock via 14 Feats with pixel unlock toasts (UNLOCKED: <NAME>), locked silhouettes + requirements in Collection, and an UNLOCK ALL toggle under Options → GAME.
 * Save Migration: Bump RunState to schemaVersion: 2; safely discard v1 saves without crashing.
CONSTRAINTS
 * Zero New External Assets: Use ONLY public/assets/crooked_pips/ + palette-locked procedural tints (palette/ink_gambler_34.hex).
 * Zero Regressions: Preserve touch tap/drag, text bounds (Stats tab, all modals), unspoiled score preview, relic drag-to-reorder, and combo legibility.
 * Pure Headless Engine: Zero DOM, Canvas, or Audio imports in src/engine/.
 * Strict TypeScript: strict: true, zero any, imageSmoothingEnabled = false, zero console errors/warnings.
 * Do not touch unrelated systems or files outside this project directory.
IMPLEMENTATION (MILESTONE SWARM PLAN)
Execute in exact milestone order, updating docs/V2_SWARM_STATE.md and committing atomically after each milestone gate passes:
 * Milestone 0 — Branch, State File & Frozen Types (Opus 5.6):
   * Create/checkout feat/crooked-pips-v2 and initialize docs/V2_SWARM_STATE.md.
   * Freeze src/types/ (schemaVersion: 2, DieFace[6], Edition, HeatState, SkipTag, Playbooks, MetaProfile).
   * Gate: npx tsc --noEmit (or verify types compile cleanly) → Commit v2(m0).
 * Milestone 1 — Parallel Engine & Render/Audio Swarm (Neon Medium A, B, C in isolated worktrees):
   * Neon-A: src/engine/diceForge.ts, heat.ts, endless.ts, metaProfile.ts + unit tests.
   * Neon-B: src/engine/catalog.ts (30 relics), scoring.ts, shop.ts, runMachine.ts + stakeBalance.test.ts + unit tests.
   * Neon-C: src/render/editionSprites.ts, numberFormat.ts, toastOverlay.ts, src/audio/soundEngine.ts (escalating cascade pitch ladder + Audit/Unlock SFX).
   * Cross-QA Gate (Neon-QA-Engine): Separate Neon Medium sub-agent audits Neon-A + Neon-B for edge cases, verifies Cursed < Gold across all 4 decks in stakeBalance.test.ts, and adds regression tests.
   * Opus 5.6 merges A + B + C + QA fixes → verifies npx tsc --noEmit && npm test → Commit v2(m1).
 * Milestone 2 — Parallel Scene Integration Swarm (Neon Medium D & E):
   * Neon-D: src/scenes/preRoundScene.ts, forgeModal.ts, handLevelsModal.ts, shopScene.ts (Forge tab, Playbooks, Editions).
   * Neon-E: src/scenes/gameplayScene.ts (Heat gauge, Bribe, Dice drag-reorder, Bag inspector, escalating cascade, Hold-R restart — preserving all V1 touch/relic-drag/legibility fixes), collectionScene.ts (30 relics + feats), optionsOverlay.ts (UNLOCK ALL), summaryScene.ts (ENTER ENDLESS + Quick Restart).
   * Opus 5.6 merges D + E → verifies npx tsc --noEmit && npm test && npm run build → Commit v2(m2).
 * Milestone 3 — Adversarial Browser QA & Polish Pass (Neon-QA-UI + Opus 5.6):
   * Neon-QA-UI launches the built app in headless Chromium/Playwright at BOTH desktop (1280×720) and touch (412×915) viewports.
   * Verifies zero console/page errors, zero missing assets, zero text clipping/overflow in all old & new screens, touch tap/drag on dice & relics, Pre-Round Skip, Die Forge, Heat/Audit/Stash, Playbooks, Endless Mode transition, Hold-R restart, and localStorage save/reload + v1 save migration.
   * If any defect is found, Opus 5.6 dispatches targeted Neon Medium fixers and re-verifies (max 3 cycles).
   * Final Gate: npx tsc --noEmit && npm test && npm run build + clean Playwright pass → Commit v2(m3) and mark docs/V2_SWARM_STATE.md = ALL_GATES_PASSED.
TESTING
 * All 115 existing V1 engine tests updated and passing, plus:
   * tests/engine/diceForge.test.ts
   * tests/engine/relicOrderAndEditions.test.ts
   * tests/engine/heatAndAudit.test.ts
   * tests/engine/playbooksAndSkipTags.test.ts
   * tests/engine/stakeBalance.test.ts (proving Cursed < Gold win rate for all 4 decks)
   * tests/engine/endlessAndMeta.test.ts
 * Real browser smoke + touch verification via Playwright/Chromium on npm run build output.
 * Final command gate: npx tsc --noEmit && npm test && npm run build exits 0.
ACCEPTANCE CRITERIA
 * [ ] All 6-face sculpting tools (Carve, Clone, Stamp, Weight) + Bag Inspector work accurately.
 * [ ] All 30 relics, 4 palette-locked Editions, and strict left-to-right +Pips → +Mult → ×Mult order work with drag-to-reorder on both Relics and Dice.
 * [ ] Heat (0–100%), Hot Hand/Blazing, House Audits, High-Roller Stashes, Honest-Hand vent, and Bribe work with clean HUD legibility.
 * [ ] Hand Playbooks and Pre-Round Skip Tags work with zero text clipping on desktop & touch.
 * [ ] stakeBalance.test.ts proves Cursed stake is strictly harder than Gold stake across all 4 starter decks.
 * [ ] Endless Mode (R9+), Overkill/Sweep bonuses, escalating cascade audio/juice, Hold-R Quick Restart, and 14 Meta-Unlocks are wired and verified.
 * [ ] Zero regressions on V1 touch input, unspoiled preview, relic drag-reorder, and text bounds.
 * [ ] docs/V2_SWARM_STATE.md records real passing outputs for every milestone, and tsc, vitest, vite build, and headless browser QA all pass with zero errors.
DELIVERABLE SUMMARY
Write the final report (and mirror it at the bottom of docs/V2_SWARM_STATE.md) covering:
 * Milestone commit history on feat/crooked-pips-v2 and exact worktrees run (Opus 5.6 Extra High + Neon Medium builders & QA reviewers).
 * Exact verification results (npx tsc --noEmit, Vitest file/test counts, npm run build, Playwright desktop + touch smoke test).
 * Stake balance simulation table across all 4 decks × 4 stakes confirming Cursed < Gold.
 * Bugs caught and fixed by the independent QA sub-agents during overnight execution, plus any BLOCKED items (if any).

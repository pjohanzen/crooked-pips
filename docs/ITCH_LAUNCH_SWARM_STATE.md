# Crooked Pips: itch.io Launch Polish Pass (Swarm State)

Base: `feat/crooked-pips-v2.5` (`341dafe`) → Branch: `feat/crooked-pips-itch-launch`

**Status: IN_PROGRESS**

**To resume:** read this file, `.agents/roadmap.md`, `.agents/progress.md`, `git branch`, `git status` and `git worktree list`. Skip every milestone marked `COMPLETED`, continue at the first one that is not.

## Model Routing

| Role | Model |
|---|---|
| Orchestrator / Lead Architect (zero direct file edits) | Opus 5.5 High (active) ⇄ Gemini Neon High (standby) |
| Builders & Independent Peer QA | DeepSeek V4.1 Flash 1214 (High) via OpenCode Go (no fallback to Gemini or Opus for coding) |

## Milestones

| Milestone | Status | Scope |
|---|---|---|
| M0 Branch, swarm state, frozen contracts | COMPLETED | Branch created from `feat/crooked-pips-v2.5` at `341dafe`; docs + `.agents` log updated in the M0 commit |
| M1 Web UX/save, art/copy, peer QA | IN_PROGRESS | Worker A: Web UX / Save Backup (`saveCodec`, Main Menu web `HOW TO PLAY`, iframe focus/fullscreen/scroll, Options GAME backup UI + `ImportSaveOverlay`, update only the 2 tests targeting Main Menu `QUIT`); Worker B: Storefront art kit (`scripts/buildItchArt.mjs`, `npm run build:itch-art`) + copy/listing polish; Independent Peer QA of both |
| M2 Build, screenshots, nested iframe QA, final gate | PENDING | `npm run build` + `npm run build:itch`, 4 crisp `1280x720` Playwright captures in `release-kit/itch/screenshots/`, nested-iframe QA (itch.io subpath), final gate and state update |

## Frozen Contracts

These interfaces and coordinates are frozen for M1/M2; changing them requires an explicit orchestrator decision recorded here.

### 1. `src/platform/saveCodec.ts`

- Pure headless module (zero DOM/Canvas/Audio imports).
- `SAVE_BACKUP_VERSION = 1`, `SAVE_BACKUP_PREFIX = 'CP1:'`.
- `encodeSave(profile: Profile): string` → compact JSON `{ v: 1, profile }` → UTF-8 → standard Base64 prefixed with `'CP1:'`.
- `decodeSave(raw: string): { ok: true; profile: Profile } | { ok: false; error: string }` → trims input, rejects empty / oversized (>65536 chars) / wrong prefix / invalid base64 / invalid JSON / wrong `v` / missing or wrong-typed required sections (`meta`, `daily`, `cleared`, arrays, non-negative finite counts), sanitizes catalog IDs against `MATERIAL_ORDER`/`RELIC_ORDER`/`CHEAT_ORDER`/`DECK_ORDER`/`STAKE_ORDER`/`HAND_ORDER`, never throws or mutates caller state.

### 2. Main Menu `QUIT` → `HOW TO PLAY` on web builds

- When `!('__TAURI_INTERNALS__' in window)`, row 5 (`y = 156`, `w = 88, h = 18`) renders `HOW TO PLAY` using `ui.button('how-to-play', 'HOW TO PLAY', MENU_X, y, 88, 'slate')` with `ui.menuCursors` on hover, opening `new HelpOverlay(game)`. Desktop Tauri keeps `QUIT`.
- Update only the 2 tests targeting Main Menu `QUIT`: `tests/browser/smoke.browser.ts` and `tests/browser/v25Pad.browser.ts`.

### 3. Iframe Focus, Fullscreen & Scroll Prevention

- `<canvas id="game" tabindex="0">` (`outline: none`).
- Canvas `pointerdown`/`touchstart` calls `canvas.focus({ preventScroll: true })` safely.
- `window` `keydown` calls `e.preventDefault()` on `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`, `' '`, `'Spacebar'`, `PageUp`, `PageDown`, `Tab`, `Backspace` when target is not an `HTMLInputElement`/`HTMLTextAreaElement`, and handles `F11` safely via `toggleFullscreen()`.
- `Game.toggleFullscreen()` checks `document.fullscreenEnabled !== false` and catches both sync throws and rejected Promises.

### 4. `Options → GAME` Save Backup UI

- Preserve ALL existing test coordinates: `OPTIONS.game [208, 44]`, `OPTIONS.unlockAll [214, 101]`, `RESET_HINTS [160, 122]`, `OPTIONS.done [160, 147]`, and `'HINTS WILL SHOW AGAIN'` text check.
- Panel `y: 16, h: 161` (`16..177`). `RESET HINTS` at `x: 115, y: 111, w: 90, h: 16`; `EXPORT SAVE` at `x: 76, y: 128, w: 82, h: 16` (gold) + `IMPORT SAVE` at `x: 162, y: 128, w: 82, h: 16` (slate); `DONE` at `x: 128, y: 145, w: 64, h: 18`; status line at `y: 165`.
- `EXPORT SAVE`: synchronous tap copy via `input.tapNow` + `copyText(encodeSave(profile))` + pixel toast `SAVE COPIED`.
- `IMPORT SAVE`: opens clean in-canvas `ImportSaveOverlay` modal supporting `Ctrl+V`/`Cmd+V` (`input.pasted`), `PASTE` button (`clipboard.readText()` with `window.prompt` fallback), strict `decodeSave` validation, in-place profile update + `save.saveProfile` + `SAVE IMPORTED` toast on success, and `INVALID SAVE` inline/toast error without corrupting state on failure.

### 5. Storefront Art Kit (`scripts/buildItchArt.mjs`, `npm run build:itch-art`)

- Pure Node (`node:zlib`) deterministic nearest-neighbor compositor using ONLY `public/assets/crooked_pips/` + `palette/ink_gambler_34.hex` into `release-kit/itch/`:
  - `itch_cover_630x500.png` (exact `630x500`)
  - `itch_banner_960x320.png` (exact `960x320`)
  - `itch_icon_256x256.png` (exact `256x256` from `logo_crooked_pips_icon_512x512.png`)
- Plus Milestone 2 captures 4 crisp `1280x720` Playwright screenshots into `release-kit/itch/screenshots/`: `01_main_menu.png`, `02_active_combo_heat.png`, `03_broker_shop_forge.png`, `04_boss_encounter.png`.

## Guardrails

- Do NOT touch or commit `universal_multi_agent_orchestration_prompt.md` (untracked).
- Do NOT commit `dist/`, `dist-itch/`, or `release-kit/` yet.
- Keep changes consistent with the existing structure, naming, and style of the codebase.

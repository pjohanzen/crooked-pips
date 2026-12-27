# Crooked Pips

<p align="center">
  <img src="public/assets/crooked_pips/sprites/logo/logo_crooked_pips_main.png" width="360" alt="Crooked Pips logo">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-7.1-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Vite-8.4-646CFF?logo=vite&logoColor=white" alt="Vite">
  <img src="https://img.shields.io/badge/HTML5_Canvas-2D-E34F26?logo=html5&logoColor=white" alt="HTML5 Canvas">
  <img src="https://img.shields.io/badge/Web_Audio_API-Procedural-6D4AFF" alt="Web Audio API">
  <img src="https://img.shields.io/badge/Vitest-5.1-6E9F18?logo=vitest&logoColor=white" alt="Vitest">
  <img src="https://img.shields.io/badge/Playwright-1.63-2EAD33?logo=playwright&logoColor=white" alt="Playwright">
</p>

**Crooked Pips** is a minimalist, rules-breaking dice gambling roguelike that runs entirely in the browser. It pairs a `320×180` pixel-art HTML5 Canvas presentation and procedural Web Audio with a pure, deterministic TypeScript rules engine.

## Key Features

- **Six-face dice sculpting:** Every die has six editable faces. At the Die Forge, **Carve**, **Clone**, **Stamp**, and **Weight** (up to two weighted faces per die) change faces, materials, and draw odds. Six dice materials — **Ivory**, **Steel**, **Gold**, **Glass**, **Mint**, and **Cursed** — each carry a distinct special face, from wild Stars to shattering Glass and punishing Skulls.
- **30 relics, 4 editions, 6 cheats:** A 30-relic pool (16 available from the start, 14 unlocked through feats) with permanent in-run scaling on several relics, a drag-to-reorder loadout (5 base slots; the Smuggled edition brings its own slot), four procedural relic editions — **Brass**, **Gilded**, **Paradox**, and **Smuggled** (dice roll Brass, Gilded, or Paradox) — and six active Cheats, with up to four carried at once.
- **Heat, House Audits, Bribes, and Stash:** A push-your-luck Heat meter pays **1.5×** at **50% Hot** and **2.5×** at **80% Blazing**. At **100%** the House runs a random Audit: a 25% higher goal, a confiscated relic, or no Cheats for the round. Honest hands vent Heat; Cheats and sculpted faces add it. Bribe once per round to vent 35% Heat, clear an Audit to open a Stash choice (`$12` or a Paradox/Gilded relic), and score Overkill hands (at least 2× the goal) for a bonus payout.
- **10 rotating Boss Rules:** Boss rounds land on Rounds 4, 6, 8, and periodically in Endless (starting Round 11, every third round). Each run draws a seeded order without replacement, so all 10 rules appear before any repeats. Upcoming rules are previewed before the round and in the shop.
- **Decks, Stakes, and progression:** 7 decks (4 starter, 3 unlocked through feats), 4 escalating Stakes (**Ivory**, **Mint**, **Gold**, **Cursed**), 10 hand ranks upgradeable through Hand Playbooks, 14 feats that each unlock a relic (5 of them also gate the three unlockable decks), and 6 Pre-Round Skip Tags. Runs span 8 rounds before **Endless Mode** starts at Round 9 with escalating goals.
- **Daily Rigged Run:** A deterministic daily seed, deck, and stake derived from the local calendar date, with local best-score records and streak tracking. No network calls.
- **Presentation and input:** A `320×180` internal canvas integer-scaled to the window (with fit-to-screen fallback below 1×), a strict 34-color palette (`ink_gambler_34.hex`), a custom `6×8` bitmap font, sprite animations, VFX, and an optional CRT overlay. All audio is synthesized at runtime with Web Audio — no audio files — including five music moods and 28 sound effects. Supports mouse, touch, keyboard, and Web Gamepad, plus a portrait rotate hint and reduced-motion default for screen shake.
- **Saves and itch.io packaging:** `localStorage` autosave for runs, settings, and profile (`schemaVersion: 3`, with migration from v2 saves), versioned `CP1:` clipboard backup codes for export and import, and a validated relative-path itch.io web bundle produced by `npm run build:itch`.

## Tech Stack & Architecture

| Layer | Implementation |
| --- | --- |
| Language | TypeScript 7.1 (`strict`, ESM) |
| Build and dev server | Vite 8.4 |
| Rendering | HTML5 Canvas 2D, fixed `320×180` buffer, integer scaling, `imageSmoothingEnabled = false` |
| Audio | Web Audio API — oscillators, filtered noise, low-pass master (~3200 Hz), compressor limiter, look-ahead step scheduler; zero audio assets |
| Game rules | Pure TypeScript engine with a seeded Mulberry32 PRNG whose state serializes with the run |
| Persistence | `localStorage` keys `crooked-pips.run`, `crooked-pips.settings`, `crooked-pips.profile`, plus `CP1:` save-code codec |
| Testing | Vitest 5.1 (unit suites in Node) and Playwright Core 1.63 (headless Chromium scenarios) |
| Packaging | Vite relative-path build + deterministic zip writer in `scripts/build-itch.mjs` |

The codebase keeps game rules strictly separate from browser APIs:

- **`src/engine/`** contains the headless rules: the content catalog, scoring, Heat and Audits, dice forging, bosses, shop, daily setup, meta progression, and the run state machine. It imports no DOM, Canvas, or Audio APIs. `tsconfig.engine.json` enforces this by compiling `src/engine` and `src/types` with `lib: ["ES2023"]` and `types: []`; `npm run typecheck` checks both the app config and the engine config.
- **Determinism:** Runs use a seeded Mulberry32 PRNG (`src/engine/rng.ts`) with FNV-1a seed hashing, 8-character seeds, and a versioned run serializer (`schemaVersion: 3`) that still accepts v2 saves.
- **Presentation and platform layers:** `src/scenes/` holds screens and overlays; `src/render/` owns the canvas host, palette, UI primitives, input collection, VFX, and CRT overlay; `src/assets/` loads manifest-driven sprites, animations, and the bitmap font through `import.meta.env.BASE_URL`; `src/audio/` synthesizes music and effects; `src/input/` polls standard Web Gamepads; `src/platform/` encodes and validates `CP1:` backup codes; `src/save/` normalizes and persists profiles.

## Preview / Visuals

Tracked preview GIFs from `crooked_pips_pixel_asset_pack/previews/gifs/` show the pixel-art direction of the asset pack. They are asset-pack previews of the art kit rather than captures of the current build; run `npm run dev` to play the live game.

| Main menu preview | Gameplay preview |
| --- | --- |
| ![Main menu preview: pixel-art title screen with Play, Continue, Collection, Options, and Quit](crooked_pips_pixel_asset_pack/previews/gifs/main_menu_demo.gif) | ![Gameplay preview: pixel-art dice table with relics, cheats, and Roll and Keep buttons](crooked_pips_pixel_asset_pack/previews/gifs/gameplay_loop_demo.gif) |

## Getting Started

### Prerequisites

- **Node.js** `^22.12.0 || ^24.0.0 || >=26.0.0` (required by Vitest 5.1; developed with Node 26.13.1 and npm 11.20.0)
- **npm**
- For `npm run test:browser` and `npm run capture:itch` only: a Chromium binary available to Playwright

There is no backend and no `.env` file to configure. **Zero environment variables are required** to install, run, build, or test the game. (`BUILD_TARGET=itch` is set internally by the itch build script.)

### Run Locally

```bash
git clone https://github.com/pjohanzen/crooked-pips.git
cd crooked-pips
npm install
npm run dev
```

The dev server listens on port `5173` (`http://localhost:5173`). To check the production build:

```bash
npm run build
npm run preview
```

For the itch.io bundle, see [docs/ITCH_RELEASE.md](docs/ITCH_RELEASE.md):

```bash
npm run build:itch
```

## Controls

| Action | Mouse / Touch | Keyboard | Web Gamepad |
| --- | --- | --- | --- |
| Lock or select a die | Click / tap a die | `1`–`7` | `A` (button 0) |
| Roll dice | Click / tap ROLL | `R` | `X` (button 2) |
| Keep hand | Click / tap KEEP | `Space` | `Y` (button 3) |
| Reorder dice or relics | Drag | `Arrow` keys (dice) | `LB` / `RB` (buttons 4 / 5) |
| Use a Cheat | Click / tap a Cheat, then its target | `Z` `X` `C` `V` | `A` (button 0) |
| Inspect a die | Right-click, or press and hold | — | — |
| Hand ranks | — | `H` | — |
| Open bag | — | `B` | — |
| Start a new run | — | Hold `R` | — |
| Pause / back | On-screen buttons | `Esc` | `Start` (button 9) / `B` (button 1) |
| Toggle fullscreen | — | `F11` | — |
| Navigate menus | Click / tap | `Arrow` keys + `Enter` | D-pad / left stick + `A` / `B` |

Gamepad input uses the standard Web Gamepad mapping (`navigator.getGamepads()`): D-pad and left stick with deadzone and repeat handling, plus face buttons, shoulders, and Start.

## Project Structure

```text
.
├── src/
│   ├── engine/        # Pure rules: catalog, scoring, Heat, Forge, bosses, shop, run machine
│   ├── types/         # Shared domain types
│   ├── scenes/        # Screens, overlays, gameplay, shop, forge, collection, menus
│   ├── render/        # 320×180 canvas host, palette, UI primitives, input, VFX, CRT overlay
│   ├── assets/        # Manifest-driven sprite/animation loader and bitmap font
│   ├── audio/         # Procedural Web Audio engine
│   ├── input/         # Web Gamepad polling and mapping
│   ├── platform/      # Versioned CP1: save-code codec
│   └── save/          # localStorage persistence and profile normalization
├── public/assets/crooked_pips/    # Palette, data manifests, bitmap font, runtime sprites
├── crooked_pips_pixel_asset_pack/ # Source pixel-art pack, previews, mockups, sheets
├── scripts/           # itch.io bundle, storefront art, and screenshot scripts
├── tests/             # Vitest unit suites and Playwright browser scenarios
├── sim/               # Bot balance simulation
├── docs/              # Design specs and itch.io release notes
├── index.html         # Canvas host page
├── vite.config.ts
├── vitest.browser.config.ts
├── vitest.sim.config.ts
├── tsconfig.json
└── tsconfig.engine.json
```

## Scripts & Quality Checks

| Script | Command | What it does |
| --- | --- | --- |
| `dev` | `vite` | Start the Vite dev server on port 5173 |
| `build` | `npm run typecheck && vite build` | Typecheck both configs and emit the production web build |
| `build:itch` | `npm run typecheck && node scripts/build-itch.mjs` | Build with relative `./` asset paths, prune non-runtime assets, validate the archive, and write a deterministic itch.io web zip ready for upload |
| `build:itch-art` | `node scripts/buildItchArt.mjs` | Generate the itch.io storefront art kit from tracked sprites (gitignored output) |
| `capture:itch` | `node scripts/captureItchScreenshots.mjs` | Capture four `1280×720` store screenshots from the built itch bundle (gitignored output) |
| `preview` | `vite preview` | Serve the production build locally |
| `typecheck` | `tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.engine.json` | Strict typecheck of the app, tests, and sim plus the DOM-free engine config |
| `test` | `vitest run` | Run the unit test suites in `tests/**/*.test.ts` |
| `test:watch` | `vitest` | Run unit tests in watch mode |
| `test:browser` | `vitest run --config vitest.browser.config.ts` | Build the game and run Playwright scenarios in headless Chromium at `1280×720` desktop and `412×915` touch |
| `sim` | `vitest run --config vitest.sim.config.ts` | Run bot balance simulations across decks and stakes (default 200 runs per row) |

Typical verification pass:

```bash
npm run typecheck
npm test
npm run test:browser
npm run sim
```

Optional test-time overrides: `sim` reads `RUNS`, `DECKS`, `STAKES`, and `CORES`; the browser suite can serve an existing build via `GAME_DIST`; `capture:itch` honors `ITCH_DIST`.

## License

No `LICENSE` file is included in this repository. All rights reserved.

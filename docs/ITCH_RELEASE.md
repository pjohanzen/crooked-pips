# itch.io Web Release

## Build

Run:

```bash
npm run build:itch
```

This typechecks the project, builds with `BUILD_TARGET=itch` (relative `./` base) into a temporary OS folder, prunes non-runtime asset pack files (mockups, store capsules, packed sheets, unused icons, palette sources), validates the output, atomically replaces `dist-itch/`, and writes a deterministic `dist-itch/crooked-pips-web.zip` with `index.html` at the archive root.

To test an existing build without rebuilding (add `--maxConcurrency=2` on low-RAM machines; `ITCH_DIST` must contain `crooked-pips-web.zip`):

```bash
ITCH_DIST=/abs/path/to/dist-itch npx vitest run --config vitest.browser.config.ts itch --maxConcurrency=2
```

## First-Time Upload Steps

1. Log in to itch.io and open **Dashboard → Create new project**.
2. Fill in title, short description, cover image (`630 x 500` recommended), and pricing.
3. Under **Kind of project**, select **HTML**.
4. Under **Uploads**, click **Upload files** and select `dist-itch/crooked-pips-web.zip`. Do not zip the `dist-itch/` folder itself—`index.html` (lowercase) must stay at the archive root.
5. Check **This file will be played in the browser**.
6. Configure **Embed options** and **Frame options** (below).
7. Leave visibility on **Draft** first, click **Save & view page**, and test the embedded game (audio unlocks on first click/tap/key press). Switch to **Public** when ready.

To update an existing release, rebuild with `npm run build:itch`, replace the uploaded zip on the project edit page, and save.

## itch.io Project Settings

- **Kind of project:** HTML
- **Embed options:**
  - **Viewport dimensions:** `1280 x 720` (clean 4× scale of `320 x 180`) or `960 x 540` (3× scale). Keep a 16:9 ratio.
  - **Manually set size:** leave default for desktop embedding.
  - **Automatically start on page load:** optional (off gives players a "Run game" button that also serves as an audio gesture).
  - **Mobile friendly:** enable, orientation **Landscape**.
- **Frame options:**
  - **Fullscreen button:** enable.
  - **Scrollbars:** leave unchecked.
  - **SharedArrayBuffer support:** leave unchecked (this game does not use threads or WASM).
- **Saves:** progress is stored in browser `localStorage` inside the iframe origin; if a browser blocks third-party storage, the game still plays cleanly without crashing.

## Checks

The build script prunes unused asset-pack files and checks:

- `index.html` at archive root, no root-relative (`/assets`, `/...`) or external `http` / protocol-relative file links, and every local file link exists with exact case
- no `.map` source maps, no `" 2."` duplicate filenames, no leftover mockups/capsules/sheets, and the zip does not contain itself
- all runtime sprites from `data/manifest.json`, all animation files from `data/animations.json`, and required JSON files present with exact case
- itch.io limits: at most 1000 files, 500 MB unpacked, 200 MB per file, paths up to 240 characters

`tests/browser/itch.browser.ts` unpacks the zip and verifies desktop (`1280x720`) and touch (`412x915`) boot under `/nested/game/`, playable loop with reload and CONTINUE, cross-origin iframe play with clicks and keys, and sandboxed iframe play with storage blocked.

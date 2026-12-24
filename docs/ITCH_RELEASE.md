# itch.io Web Release

## Build

Run:

```bash
npm run build:itch
```

This typechecks the project, builds with `BUILD_TARGET=itch` (relative `./` base) into a temporary OS folder, validates the output, replaces `dist-itch/`, and writes `dist-itch/crooked-pips-web.zip` with `index.html` at the archive root.

To test an existing build without rebuilding:

```bash
ITCH_DIST=/abs/path/to/dist-itch npx vitest run --config vitest.browser.config.ts itch
```

## Upload

Upload `dist-itch/crooked-pips-web.zip` to itch.io. Do not zip the `dist-itch/` folder itself.

## itch.io Project Settings

- **Kind of project:** HTML
- **Embed options:** check **This file will be played in the browser**
- **Viewport dimensions:** `1280 x 720` (or `960 x 540`)
- **Frame options:** enable **Fullscreen button**
- **Mobile friendly:** enable, orientation **Landscape**

## Checks

The build script checks:

- `index.html` at archive root, no `/assets` or external `http` file links, relative links present
- all runtime sprites from `data/manifest.json` and required JSON files present with exact case
- no `" 2."` duplicate filenames and the zip does not contain itself
- itch.io limits: at most 1000 files, 500 MB unpacked, 200 MB per file, paths up to 240 characters

`tests/browser/itch.browser.ts` unpacks the zip and verifies desktop (`1280x720`) and touch (`412x915`) boot under `/nested/game/`, playable loop with reload and CONTINUE, cross-origin iframe play with clicks and keys, and sandboxed iframe play with storage blocked.

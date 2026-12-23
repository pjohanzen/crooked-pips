# Crooked Pips — Complete Minimalist Dice Roguelike Pixel Asset Pack (v2)

A complete, zero-mixel, palette-locked 2D pixel art asset pack for **Crooked Pips** — a rules-breaking tabletop / dice gambling roguelike built for crisp integer-scaled rendering (`320×180` base viewport).

Every native sprite is authored on a strict 1× integer pixel grid with hard alpha transparency (0 or 255) and our curated 34-color **Ink Gambler** palette (`palette/ink_gambler_34.gpl`).

---

## What's Inside

### 1. Game Logo & Steam Capsules (`sprites/logo/`) — *NEW in v2*
* **`logo_crooked_pips_main.png`** (200×72 native): Hero stacked chunky 3D-extruded title logo with flanking tilted ivory 5-die & cursed red skull die
* **`logo_crooked_pips_anim_8f.png`** (8-frame seamless loop): Gleaming specular sweep, staggered wave-bob, floating dice, and twinkling pixel stars
* **`logo_crooked_pips_wordmark.png`** (200×72) & **`logo_crooked_pips_compact.png`** (132×48): Transparent text-only & compact HUD/pause logo variants
* **App / Store Icons:** `logo_crooked_pips_icon_64x64.png`, `256x256`, and `512x512` (nearest-neighbor crisp)
* **Steam Header Capsules (`sprites/logo/capsules/`):** Native `230×108`, Steam Standard `460×215`, and HD `920×430`

### 2. Main Menu & Options UI Kit (`sprites/menu/`) — *NEW in v2*
* **Wide Menu Buttons (88×18, 3-state: `normal`, `hover`, `pressed` + `_3state` strips):**
  * Labeled: `PLAY` (vermilion), `CONTINUE` (mint), `COLLECTION` (gold), `OPTIONS` (slate), `QUIT` (dark)
  * Blank templates in all 5 color schemes for custom labels or localization
* **Square Utility Icon Buttons (18×18, `normal` & `hover`):** `audio_on`, `audio_off`, `fullscreen`, `trophy`, `credits`, `back`
* **Animated Menu Cursors & Divider (`sprites/menu/cursors/`):**
  * `cursor_arrow_4f.png` (12×12 bouncing gold pointer)
  * `cursor_die_spin_6f.png` (12×12 spinning mini-die selector)
  * `menu_divider_96x5.png` (ornate pixel divider)
* **Settings & Mode-Select Widgets (`sprites/menu/widgets/`):**
  * On/Off toggles (26×12), Checkboxes (12×12), Sliders (64×8 track + 3 color fills + normal/hover knobs), Steppers (14×14 left/right), Tabs (48×14 active/inactive), Deck/Mode Select Card Frames (64×76 normal/selected)
* **Difficulty Stake Wax-Seal Medals (`sprites/menu/stakes/`):** `stake_ivory`, `stake_mint`, `stake_gold`, `stake_cursed` (16×16)
* **Screen Mockups (`sprites/menu/mockups/`):** `main_menu_mockup_320x180.png` & `options_modal_mockup_320x180.png`

### 3. Dice (`sprites/dice/`) — 24×24 native
* **6 Materials:** `ivory`, `steel`, `gold`, `glass`, `mint`, `cursed`
* **7 Faces per material:** Pips 1–6 + unique special face (Star, X2, Crown, Crack, Clover, Skull) — 42 static PNGs + `dice_master_sheet.png`
* **19 Animation Strips:** `roll_8f`, `pop_6f`, `lock_6f` for all 6 materials + `die_glass_shatter_6f`

### 4. Characters (`sprites/characters/`) — 48×48 native
* **`the_dealer`** (Brass Automaton Pit Boss — `idle`, `deal`, `win`, `lose`)
* **`the_hustler`** (Hooded Gambler Player — `idle`, `roll`, `win`, `lose`)
* **`the_broker`** (Owl Shopkeeper — `idle`, `offer`, `sold`)
* **`the_croupier_skull`** (Final Boss "The House" — `idle`, `curse`, `defeated`)

### 5. Relics & Cheats (`sprites/relics_and_cheats/`) — 24×24 native
* **12 Passive Relics** + **6 Active Cheats** (both transparent & framed) + **5 Dedicated Animation Strips**

### 6. Visual Effects (`sprites/vfx/`) — 32×32 to 48×48 native
* **10 Frame-by-Frame VFX Strips (74 frames)** + `vfx_master_sheet.png`

### 7. In-Game UI Kit, Chips, Icons, Font & Backgrounds (`sprites/ui/`, `sprites/backgrounds/`)
* 9-Slice panels, 3-state gameplay buttons (`ROLL`/`KEEP`/`SHOP`), 16 micro HUD icons (12×12), 5 poker chip colors (single & 3-stack), 9 floating score badges, custom 5×7 bitmap font (`bitmap_font_6x8.png` + JSON), 4 seamless 32×32 geometric table tiles, recessed tray 9-slice, and 320×180 gameplay mockup

### 8. Previews & Engine Metadata (`previews/`, `data/`, `palette/`)
* **10 Animated GIF Previews** (`main_menu_demo.gif`, `logo_crooked_pips_anim.gif`, `gameplay_loop_demo.gif`, `dice_roll_all.gif`, all 4 character state reels, `vfx_showcase_all.gif`, `relics_animated.gif`)
* **High-Res Upscaled Contact Sheets & Mockups** in `previews/sheets_4x/`
* **`data/animations.json`** (51 animation strip definitions) & **`data/manifest.json`**

---

## Engine Import Quickstart

* **Target Base Viewport:** `320×180` (scales cleanly by exact integers: `4×` = 720p, `6×` = 1080p, `8×` = 1440p)
* **Godot 4:** `Default Texture Filter = Nearest`, Stretch Mode = `viewport`, Scale Mode = `integer`
* **Unity:** Filter Mode = `Point (no filter)`, Compression = `None`, Pixels Per Unit = `24`
* **Web / Phaser / Pixi:** `pixelArt: true` / `image-rendering: pixelated`

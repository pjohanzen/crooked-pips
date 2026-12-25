# Crooked Pips — itch.io Store Copy & Launch Settings

Ready-to-paste copy for the itch.io store page, plus the exact dashboard, theme, and upload settings for the web build.

---

## Tagline (under 80 characters)

> Sculpt crooked dice. Cheat the house. Break the bank.

Character count: 53.

## Short Hook (2 sentences)

> Crooked Pips is a minimalist, rules-breaking dice roguelike where you carve, stamp, clone, and weight the faces of your dice. Build a crooked set, ride the Heat without triggering a House Audit, and out-cheat eight rounds of the house's own game.

---

## Store Description

### About This Game

The house always wins. Unless your dice are a little crooked.

Crooked Pips is a compact, run-based dice roguelike played on a crisp 320×180 pixel-art table. You start with five honest dice in the default deck and a goal that climbs every round. Between rounds you take your dice to the Forge and physically rebuild them — carving new numbers onto faces, stamping exotic materials over old sides, and weighting the faces you want to see again. Every change is visible on the die, and every sculpted face that scores in a hand raises your Heat.

Score is **Pips × Mult**. Dice and relics fire left to right, so order matters as much as what you roll. Stack relics, level up your favourite hands, spend Cheats, and decide when to push your luck and when to skip a round for a tag. Win eight rounds to break the house — then keep going in Endless Mode.

### Core Mechanics

- **Literal dice face sculpting & weighting — "Shave, Stamp & Weight":** Every die has six real faces you can edit at the Forge. Carve a face to a new number, stamp a different material over it, clone a face onto another side, or weight up to two faces per die so they land more often. Sculpted faces show on the die and add +6% Heat each when they score in a hand.
- **30 reorderable relics with procedural editions:** Relics trigger left to right, so drag them into the order that multiplies best. Some relics grow over a run — Blood Ledger, Loaded Sleeve, Double Down, Straight Shooter, Lucky Penny, and Steel Press's locked-Steel growth. Editions are not all the same: Brass adds +40 Pips, Gilded +8 Mult, and Paradox ×1.5 Mult when the relic triggers, while Smuggled brings its own relic slot.
- **Heat & House Audit push-your-luck system:** Heat rises +6% for each sculpted face that scores in a hand, +18% per Cheat, and +10% for a big hand (five or more triggers, or a hand that scores at least twice the goal). Hit 50% for HOT (×1.5 score) and 80% for BLAZING (×2.5 score). Reach 100% and the House runs an Audit — a higher goal, a relic that does nothing for the round, or no Cheats. Bribe the gauge down, or play an honest hand (no Cheats and no sculpted faces scoring) to vent 15% Heat, less if the hand is big. Cursed Stake raises every Heat gain by 25%.
- **10 rotating Boss Rules (R4 / R6 / R8 / Endless):** Boss rounds rewrite the rules — banned faces, cursed dice, silenced highs, repeat penalties, paid rerolls, and more. Bosses cannot be skipped, and Endless keeps bringing them back.
- **Upgradeable Hand Playbooks & Pre-Round Skip Tags:** Spend gold in the shop to level up individual poker-style hands, raising their Pips and Mult. Before a non-boss round you can skip the table entirely and claim a Skip Tag instead — two free Forge actions, a free Paradox relic, doubled gold (up to +$25), $1 shop clearance, two levels on your two most played hands, or a full Heat cool-off with two Cheats.
- **7 decks (4 starter decks + 3 unlockable):** Start with Street Hustler, Heavy Metal, Glass Cannon, or House Cursed. Earn The Forger, Six-Shooter, and High Roller by pulling off feats in earlier runs.
- **Daily Rigged Run with streaks:** One fixed, seeded run for everyone each day. Play it, track your best score and round, and keep the streak alive.
- **Endless Mode:** Beat Round 8 and the table keeps going with escalating goals, rotating bosses, and bigger numbers.
- **Browser Save Export/Import backup:** Copy a compact save code from Options → Game and paste it back later to restore your progress on any browser or device.

### Controls

**Mouse**
- Click buttons, dice, relics, and shop offers.
- Drag dice or relics to reorder them.
- Right-click (or hold) a die to inspect it; hover relics and shop offers to see their details in a tooltip.

**Touch**
- Tap and drag for the same actions; long-press a die to inspect it. The game is mobile-friendly and scales to fit your screen.
- A dismissible "ROTATE FOR FULL SCREEN" hint appears when a phone is held upright in a narrow window; dismiss it once and it stays out of the way.

**Keyboard**
- `1–7` — Lock / unlock a die
- `R` — Roll (hold `R` for a new run)
- `Space` / `Enter` — Roll, Keep hand, or collect
- `Z` / `X` / `C` / `V` — Use Cheats
- `H` — Hand ranks / Playbooks
- `Esc` — Pause or go back
- `F11` — Toggle fullscreen
- Arrow keys — Move focus in menus and reorder dice on the table; `B` opens the bag; `-` / `+` bend the chosen die's face while the Mercury Vial cheat is armed on it.

**Gamepad**
- Full Web Gamepad support: D-pad or left stick to navigate, A to confirm / lock, X to roll, Y to keep, LB/RB to reorder, Start to pause, B to go back. Connect a controller and it works in the browser — no setup required.

### Tips for New Players

1. Order matters. Put relics and dice that add Mult before the ones that multiply it.
2. Heat is a tool, not a mistake. Sculpted faces that score add Heat; a little sculpting can carry you to HOT, just keep an eye on the 100% Audit line.
3. Skips are powerful. If a round looks ugly and it is not a boss, take the tag and come back stronger.
4. Inspect dice. Right-click or long-press a die for its full card and live odds; hover relics and shop offers for their tooltips.

### Credits & Tech

- Built as a lightweight HTML5 game with a hand-made Ink Gambler 34 pixel-art palette.
- No installs, no accounts, no external dependencies — runs in the browser.
- Desktop and mobile browsers supported; fullscreen and gamepad supported where the browser allows.

---

## Exact itch.io Dashboard & Theme Settings

| Setting | Value |
|---|---|
| Project kind | **HTML** |
| Upload | `dist-itch/crooked-pips-web.zip` (built with `npm run build:itch`) |
| Embed viewport | **960×540** (exact 3× integer scale of the 320×180 canvas) |
| Fullscreen button | Enabled |
| Mobile friendly | Enabled |
| Scrollbars | Disabled / hidden |
| Pricing | **$0 / Pay What You Want** (free to play; optional tip welcome) |
| Visibility | Public after final QA gate |

### Theme Palette (Custom Theme Hex Codes)

| Role | Hex |
|---|---|
| Background | `#0F131E` |
| Panel / Secondary background | `#171C2C` |
| Body text | `#F7F3E2` |
| Accent / Links / Buttons | `#E8B54A` |
| Hover / Highlight / Danger | `#D84735` |

### Recommended Tags (10)

`Roguelike`, `Roguelite`, `Dice`, `Pixel Art`, `Deckbuilding`, `Strategy`, `Score Attack`, `Retro`, `Singleplayer`, `2D`

### Cover, Banner, Icon, Screenshot & GIF Upload Checklist

- [ ] **Cover image** — `release-kit/itch/itch_cover_630x500.png` (exact 630×500)
- [ ] **Banner / Page image** — `release-kit/itch/itch_banner_960x320.png` (exact 960×320)
- [ ] **Icon / Thumbnail** — `release-kit/itch/itch_icon_256x256.png` (exact 256×256)
- [ ] **Screenshots (4, exact 1280×720)** — `release-kit/itch/screenshots/`:
  - [ ] `01_main_menu.png` — Main Menu with animated logo, Hustler, Dealer, stakes, Daily, and HOW TO PLAY
  - [ ] `02_active_combo_heat.png` — Mid-round table with five relics (including editions), mixed/sculpted dice, and Blazing Heat gauge + border
  - [ ] `03_broker_shop_forge.png` — Broker's Shop with offers, relics, and inventory
  - [ ] `04_boss_encounter.png` — Round 8 boss encounter with the Croupier Skull and Skull Curse rule banner
- [ ] **GIF (optional but recommended)** — 3–6 second loop captured from `02_active_combo_heat.png` or the Forge modal, 640×360 or 960×540, under 10 MB, showing dice rolling / Heat rising
- [ ] **Alt text** — short description on every screenshot for accessibility
- [ ] **Play in browser** — verify the 960×540 embed loads from the uploaded ZIP with zero console errors
- [ ] **Mobile check** — verify touch controls and the dismissible portrait hint on a narrow viewport
- [ ] **Save backup check** — verify Options → Game → EXPORT SAVE / IMPORT SAVE works inside the itch iframe

---

## 3-Question Playtester Feedback Prompt (paste into Comments)

> Thanks for playing Crooked Pips! Three quick questions — one line each is plenty:
>
> 1. **What was the first thing that clicked for you** (and what took too long to understand)?
> 2. **Where did your run end, and did it feel fair** — was it a bad roll, a bad plan, or the Heat/Audit catching up with you?
> 3. **What is one thing you would change** about the dice sculpting, relics, shop, or boss rules?
>
> If you hit any bug, please mention your browser/device and what you were doing right before it happened.

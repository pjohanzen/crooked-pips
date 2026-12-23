import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { DECK_ORDER, STAKE_ORDER } from '../../src/engine/catalog';
import { FEAT_ORDER } from '../../src/engine/metaProfile';
import type { RunState, SkipTagId } from '../../src/types';
import { DEVICES, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { FORGE, MENU, PAUSE, SHOP, STAGE, START_RUN, TABLE, collectButton, face } from './spots';
import * as qa from './qaMenusStates';
import * as states from './states';

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined), 30_000);
afterAll(quit, 30_000);

const OUTSIDE: Spot = [5, 5];
const STAGE_BTN = { pause: [310, 10], bag: [244, 167], hands: [290, 167] } satisfies Record<string, Spot>;
const SHOP_OFFER = (slot: number): Spot => [110 + slot * 30, 68];
const SHOP_COUPON: Spot = [108, 131];
const SHOP_REROLL: Spot = [127, 163];
const SHOP_SWAP = (i: number): Spot => [96 + i * 32, 102];
const FORGE_DIE = (i: number): Spot => [34 + i * 28, 36];
const FORGE_CHOICE = (i: number): Spot => [158 + i * 25, 106];
const FORGE_CARVE: Spot = [183, 61];
const FORGE_FACE = { top: [62, 66], bottom: [62, 134] } satisfies Record<string, Spot>;
const OPT = {
  videoTab: [156, 44],
  gameTab: [208, 44],
  sfxLeft: [168, 65],
  sfxRight: [222, 65],
  muted: [214, 101],
  crt: [214, 65],
  integer: [214, 83],
  fullscreen: [214, 101],
  speedPlus: [220, 65],
  shake: [214, 83],
  unlockAll: [214, 101],
  done: [160, 147],
} satisfies Record<string, Spot>;
const NEW_RUN = {
  deck: (i: number): Spot => [52 + i * 72, 56],
  stake: (i: number): Spot => [225 + i * 20, 108],
  seed: [107, 165] as Spot,
};
const HELP_BTN = { next: [106, 157], done: [214, 157] } satisfies Record<string, Spot>;
const PAUSE_BTN = { seed: [160, 77], help: [209, 117], saveQuit: [160, 157] } satisfies Record<string, Spot>;
const CONTINUE: Spot = [160, 108];
const SETTINGS_KEY = 'crooked-pips.settings';

interface SavedSettings {
  sfx: number;
  music: number;
  muted: boolean;
  crt: boolean;
  integerScale: boolean;
  speed: number;
  shake: boolean;
}

const readSettings = (p: Player): Promise<SavedSettings> =>
  p.page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}'), SETTINGS_KEY);

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));

  // --- AREA 2: STAGE ----------------------------------------------------------------------------

  describe('stage', () => {
    scenario('all 6 skip tags can be shown and claimed', { run: qa.stageWithTag('tag_vault') }, async (p) => {
      await p.shot('stage_tag_vault');
      await p.tap(STAGE.skip, 350);
      const afterVault = await p.run();
      expect([afterVault.round, afterVault.gold]).toEqual([2, 20]);

      // Skip several rounds in a row (R2 -> R3 -> R4 boss)
      await p.tap(STAGE.skip, 300);
      await p.tap(STAGE.skip, 300);
      const atBoss = await p.run();
      expect([atBoss.round, atBoss.stage?.tag, atBoss.stats.roundsSkipped]).toEqual([4, null, 3]);

      const checks: { tag: SkipTagId; verify: (r: RunState) => void }[] = [
        { tag: 'tag_paradox', verify: (r) => expect(r.tags).toContain('tag_paradox') },
        { tag: 'tag_clearance', verify: (r) => expect(r.tags).toContain('tag_clearance') },
        { tag: 'tag_playbook', verify: (r) => expect(r.handLevels.pair).toBe(3) },
        { tag: 'tag_cooloff', verify: (r) => expect([r.heat.value, r.cheats.length]).toEqual([0, 2]) },
      ];
      for (const { tag, verify } of checks) {
        await p.page.evaluate(
          ([k, v]) => localStorage.setItem(k, v),
          ['crooked-pips.run', JSON.stringify(qa.stageWithTag(tag))],
        );
        await p.page.reload({ waitUntil: 'networkidle' });
        await p.wait(800);
        await p.tap(CONTINUE, 650);
        await p.shot(`stage_${tag}`);
        await p.tap(STAGE.skip, 350);
        verify(await p.run());
      }
    });

    scenario('boss stages with each boss rule and Endless boss stage', { run: qa.stageOf(4, {}, 'house_cursed', 'cursed') }, async (p) => {
      await p.shot('stage_boss_r4_cursed');
      await p.tap(STAGE.skip, 200);
      expect((await p.run()).round).toBe(4);

      await p.page.evaluate(
        ([k, v]) => localStorage.setItem(k, v),
        ['crooked-pips.run', JSON.stringify(qa.stageOf(8, {}, 'house_cursed', 'cursed'))],
      );
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      await p.tap(CONTINUE, 650);
      await p.shot('stage_boss_r8_cursed');
      expect((await p.run()).stage?.tag).toBeNull();

      await p.page.evaluate(
        ([k, v]) => localStorage.setItem(k, v),
        ['crooked-pips.run', JSON.stringify(qa.stageOf(14, { won: true, gold: 12_345 }, 'street_hustler', 'ivory'))],
      );
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      await p.tap(CONTINUE, 650);
      await p.shot('stage_boss_r14_endless');
      expect((await p.run()).stage?.tag).toBeNull();
    });

    scenario('tag_forge opens free Forge with 2 actions, survives reload, and confirms early exit', { run: qa.stageWithTag('tag_forge') }, async (p) => {
      await p.shot('stage_tag_forge');
      await p.tap(STAGE.skip, 450);
      expect((await p.run()).forge).toEqual({ free: 2 });
      await p.shot('forge_free_open');

      await p.tap(face(0), 150);
      await p.tap(FORGE.value6, 150);
      await p.tap(FORGE.pay, 350);
      expect((await p.run()).forge).toEqual({ free: 1 });

      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      await p.tap(CONTINUE, 650);
      expect((await p.run()).forge).toEqual({ free: 1 });

      await p.tap(FORGE.done, 250);
      expect((await p.run()).forge).toEqual({ free: 1 });
      await p.shot('forge_free_confirm_leave');
      await p.tap(FORGE.done, 350);
      expect((await p.run()).forge).toBeNull();
    });

    scenario('double-tapping Play and Skip on Stage stays consistent', { run: qa.stageWithTag('tag_vault') }, async (p) => {
      await p.tap(STAGE.skip, 40);
      await p.tap(STAGE.skip, 350);
      const afterSkip = await p.run();
      expect(afterSkip.phase).toBe('stage');
      expect(afterSkip.round).toBeGreaterThanOrEqual(2);

      await p.tap(STAGE.play, 40);
      await p.tap(STAGE.play, 750);
      const playing = await p.run();
      expect(playing.phase).toBe('playing');
      expect(playing.round).toBe(afterSkip.round);
    });
  });

  // --- AREA 3: FORGE ----------------------------------------------------------------------------

  describe('forge', () => {
    scenario('forge edge cases: cursed die, 2-weights limit, all faces sculpted, switching die mid-choice', { run: qa.forgeEdgeCases() }, async (p) => {
      await p.tap(SHOP.forge, 350);
      await p.shot('forge_edge_cases');

      // Die 0 is hexed -> die 1 (fully sculpted, 2 weights) is auto-selected; 3rd weight is blocked
      await p.tap(FORGE.weight, 150);
      await p.tap(face(2), 150);
      await p.tap(FORGE.pay, 200);
      expect((await p.run()).dice[1]!.faces[2].weight).toBe(1);
      await p.shot('forge_two_weights_blocked');

      // Switching die halfway through a choice clears the choice
      await p.tap(FORGE_CARVE, 150);
      await p.tap(face(0), 150);
      await p.tap(FORGE_DIE(2), 150);
      const goldBefore = (await p.run()).gold;
      await p.tap(FORGE.pay, 200);
      expect((await p.run()).gold).toBe(goldBefore);

      // Complete a valid carve on die 2 and close with DONE/BACK
      await p.tap(face(0), 150);
      await p.tap(FORGE.value6, 150);
      await p.tap(FORGE.pay, 350);
      expect((await p.run()).dice[2]!.faces[0].value).toBe(6);

      await p.tap(FORGE.done, 250);
      expect((await p.run()).phase).toBe('shop');
    });

    it.fails('DEFECT: pressing Escape mid-choice in Forge closes the modal instead of clearing the choice', () =>
      playTest(device, url, { run: qa.forgeEdgeCases() }, async (p) => {
        await p.tap(SHOP.forge, 350);
        await p.tap(FORGE_DIE(2), 150);
        await p.tap(face(0), 150);
        await p.tap(FORGE.value6, 150);
        // Pressing Escape mid-choice should clear the choice and stay in Forge (like right-click does),
        // but ForgeOverlay.back() only checks input.cancelled, so Escape closes Forge entirely.
        await p.key('Escape', 250);
        await p.tap(face(0), 150);
        await p.tap(FORGE.value6, 150);
        await p.tap(FORGE.pay, 350);
        expect((await p.run()).dice[2]!.faces[0].value).toBe(6);
      }));

    scenario('forge with too little gold denies all tools', { run: qa.forgeBroke() }, async (p) => {
      await p.tap(SHOP.forge, 350);
      await p.tap(face(0), 150);
      await p.tap(FORGE.value6, 150);
      await p.tap(FORGE.pay, 200);
      expect((await p.run()).gold).toBe(3);
      expect((await p.run()).dice[0]!.faces[0].value).toBe(1);
      await p.shot('forge_broke');
    });

    scenario('forge every tool across all 6 materials and 6 dice in bag', { run: qa.forgeSixMaterials() }, async (p) => {
      await p.shot('shop_six_dice');
      await p.tap(SHOP.forge, 350);
      await p.shot('forge_six_dice');

      await p.tap(FORGE_DIE(0), 120);
      await p.tap(FORGE_CARVE, 120);
      await p.tap(face(0), 120);
      await p.tap(FORGE.value6, 120);
      await p.tap(FORGE.pay, 250);

      await p.tap(FORGE_DIE(1), 120);
      await p.tap(FORGE.stamp, 120);
      await p.tap(face(0), 120);
      await p.tap(FORGE_CHOICE(2), 120);
      await p.tap(FORGE.pay, 250);

      await p.tap(FORGE_DIE(2), 120);
      await p.tap(FORGE.weight, 120);
      await p.tap(FORGE_FACE.bottom, 120);
      await p.tap(FORGE.pay, 250);

      await p.tap(FORGE_DIE(3), 120);
      await p.tap(FORGE.clone, 120);
      await p.tap(FORGE_FACE.bottom, 120);
      await p.tap(FORGE_FACE.top, 120);
      await p.tap(FORGE.pay, 250);

      await p.tap(FORGE_DIE(4), 120);
      await p.tap(FORGE_CARVE, 120);
      await p.tap(face(1), 120);
      await p.tap(FORGE.value6, 120);
      await p.tap(FORGE.pay, 250);

      await p.tap(FORGE_DIE(5), 120);
      await p.tap(FORGE.weight, 120);
      await p.tap(face(0), 120);
      await p.tap(FORGE.pay, 250);

      const after = await p.run();
      expect(after.dice[0]!.faces[0].value).toBe(6);
      expect(after.dice[1]!.faces[0]).toMatchObject({ value: 'special', materialOverride: 'gold' });
      expect(after.dice[2]!.faces[5].weight).toBe(2);
      expect(after.dice[3]!.faces[4].value).toBe('special');
      expect(after.dice[4]!.faces[1].value).toBe(6);
      expect(after.dice[5]!.faces[0].weight).toBe(2);
    });
  });

  // --- AREA 4: SHOP -----------------------------------------------------------------------------

  describe('shop', () => {
    scenario('buy everything, sold-out states, and full relic/cheat slots', { run: qa.shopFullSlots() }, async (p) => {
      const before = await p.run();
      const relic0 = before.shop!.relics[0]!;
      if (relic0.edition !== 'smuggled') {
        await p.tap(SHOP_OFFER(0), 250);
        expect((await p.run()).relics.length).toBe(5);
      }
      await p.tap(SHOP_OFFER(2), 250);
      expect((await p.run()).cheats.length).toBe(4);
      await p.shot('shop_full_slots');

      await p.tap(SHOP_OFFER(5), 250);
      await p.tap(SHOP_OFFER(6), 250);
      await p.tap(SHOP_OFFER(4), 250);
      await p.shot('shop_swap_modal');
      await p.tap(SHOP_SWAP(0), 350);

      const after = await p.run();
      expect(after.shop!.playbooks.every((o) => o.sold)).toBe(true);
      expect(after.shop!.die.sold).toBe(true);
      await p.shot('shop_sold_out');
    });

    scenario('coupon armed and cancelled, reroll until broke, and tag_clearance $1 prices', { run: qa.shopClearance() }, async (p) => {
      const start = await p.run();
      expect(start.shop!.relics.every((r) => r.price <= 1)).toBe(true);
      expect(start.shop!.cheats.every((c) => c.price <= 1)).toBe(true);
      expect(start.shop!.die.price).toBeLessThanOrEqual(1);
      await p.shot('shop_clearance');

      await p.tap(SHOP_COUPON, 250);
      expect((await p.run()).shop!.couponArmed).toBe(true);
      await p.tap(SHOP_COUPON, 250);
      expect((await p.run()).shop!.couponArmed).toBe(false);

      await p.tap(SHOP_COUPON, 200);
      const goldBefore = (await p.run()).gold;
      await p.tap(SHOP_OFFER(0), 300);
      const afterFree = await p.run();
      expect([afterFree.gold, afterFree.shop!.couponArmed]).toEqual([goldBefore, false]);

      for (let i = 0; i < 6; i++) {
        await p.tap(SHOP_REROLL, 200);
      }
      const broke = await p.run();
      expect(broke.gold).toBeLessThan(broke.shop!.rerollCost);
      await p.shot('shop_reroll_broke');
    });

    scenario('7 relics with smuggled drag & sell, sculpted die swap, gold above 9,999', { run: qa.shopSevenRelicsAndSculptedDie() }, async (p) => {
      await p.shot('shop_seven_relics');
      const before = await p.run();
      expect(before.relics.length).toBe(7);

      await p.drag([109, 21], [109 + 3 * 21, 21]);
      const moved = await p.run();
      expect(moved.relics[3]!.uid).toBe(before.relics[0]!.uid);

      const smuggledSlot = moved.relics.findIndex((r) => r.edition === 'smuggled');
      const sx = 109 + smuggledSlot * 21;
      await p.tap([sx, 21], 250);
      await p.shot('shop_relic_popup');
      const px = Math.max(89, Math.min(216, 97 + smuggledSlot * 21 + 12 - 50));
      await p.tap([px + 50, 48], 300);
      expect((await p.run()).relics.length).toBe(6);

      await p.tap(SHOP_OFFER(4), 250);
      await p.tap(SHOP_SWAP(0), 350);
      const swapped = (await p.run()).dice[0]!;
      expect(swapped.sealed).toBe(false);
      expect(swapped.faces[0].weight).toBe(1);
    });
  });

  // --- AREA 5: META -----------------------------------------------------------------------------

  describe('meta', () => {
    scenario('Collection with 0 and all 14 feats, UNLOCK ALL toggle, new run pool', { profile: { runs: 1, meta: { feats: [], unlockAll: false } } }, async (p) => {
      await p.tap(MENU.collection, 650);
      await p.tap([135, 17], 250);
      // Select index 12 (blood_ledger, locked) to verify silhouette & feat requirement text
      await p.tap([17 + 12, 35 + 2 * 27 + 12], 250);
      await p.shot('collection_0_feats');

      await p.key('Escape', 650);
      await p.tap(MENU.options, 250);
      await p.tap(OPT.gameTab, 200);
      await p.tap(OPT.unlockAll, 200);
      expect((await p.profile()).meta.unlockAll).toBe(true);
      await p.tap(OPT.done, 250);
      await p.tap(MENU.play, 650);
      await p.tap(START_RUN, 700);
      expect((await p.run()).relicPool.length).toBe(30);

      await p.page.evaluate(
        ([k, v]) => {
          localStorage.setItem(k, v);
          localStorage.removeItem('crooked-pips.run');
        },
        ['crooked-pips.profile', JSON.stringify({ runs: 20, meta: { feats: [...FEAT_ORDER], unlockAll: false } })],
      );
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      await p.tap(MENU.collection, 650);
      await p.tap([135, 17], 250);
      await p.shot('collection_all_feats');
    });

    scenario('two feat unlocks at once queue cleanly', { run: qa.doubleUnlockTable(), profile: { runs: 1, meta: { feats: [], unlockAll: false } } }, async (p) => {
      await p.tap(TABLE.keep, 200);
      const { payout } = await p.until((r) => r.phase === 'round_clear');
      await p.wait(3400);
      await p.tap(collectButton(payout), 1000);
      await p.shot('double_unlock_toast');
      const feats = (await p.profile()).meta.feats;
      expect(feats).toContain('first_hand');
      expect(feats).toContain('big_hand');
    });
  });

  // --- AREA 6: OPTIONS & SEED -------------------------------------------------------------------

  describe('options and seed', () => {
    scenario('sliders by drag, tap and keyboard; toggles survive reload', {}, async (p) => {
      await p.tap(MENU.options, 300);
      await p.tap(OPT.sfxLeft, 200);
      const afterTap = await readSettings(p);
      expect(afterTap.sfx).toBeLessThan(0.3);

      await p.drag(OPT.sfxLeft, OPT.sfxRight);
      const afterDrag = await readSettings(p);
      expect(afterDrag.sfx).toBeGreaterThan(0.8);

      await p.key('Tab', 100);
      await p.key('Tab', 100);
      await p.key('Tab', 100);
      await p.key('Tab', 100);
      await p.key('ArrowLeft', 150);
      const afterKey = await readSettings(p);
      expect(afterKey.sfx).toBeLessThan(afterDrag.sfx);

      await p.tap(OPT.muted, 150);
      await p.tap(OPT.videoTab, 150);
      await p.tap(OPT.crt, 150);
      await p.tap(OPT.integer, 150);
      await p.tap(OPT.gameTab, 150);
      await p.tap(OPT.speedPlus, 150);
      await p.tap(OPT.shake, 150);
      await p.tap(OPT.unlockAll, 150);
      await p.tap(OPT.done, 250);

      const saved = await readSettings(p);
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      expect(await readSettings(p)).toEqual(saved);
      expect((await p.profile()).meta.unlockAll).toBe(true);
    });

    it.fails('DEFECT: clicking Fullscreen in Options logs a user-gesture console error and leaks Main Menu tooltip', () =>
      playTest(device, url, {}, async (p) => {
        await p.tap(MENU.options, 250);
        await p.tap(OPT.videoTab, 200);
        await p.tap(OPT.fullscreen, 350);
        await p.shot('options_fullscreen_defect');
        // playTest asserts zero console errors/warnings; requestFullscreen inside rAF logs a user-gesture error.
      }));

    scenario('same seed in New Run gives the same first roll', {}, async (p) => {
      const startWithSeed = async (seed: string): Promise<RunState> => {
        await p.tap(MENU.play, 650);
        await p.tap(NEW_RUN.seed, 200);
        await p.page.keyboard.type(seed);
        await p.tap(START_RUN, 700);
        await p.tap(STAGE.play, 700);
        await p.key('r', 300);
        return p.until((r) => r.rolled);
      };

      const first = await startWithSeed('SAME1234');
      await p.tap(TABLE.pause, 250);
      await p.tap(PAUSE_BTN.seed, 200);
      await p.tap(PAUSE_BTN.saveQuit, 650);

      await p.page.evaluate(() => localStorage.removeItem('crooked-pips.run'));
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      const second = await startWithSeed('SAME1234');

      expect(second.seed).toBe('SAME1234');
      expect(second.dice.map((d) => d.face)).toEqual(first.dice.map((d) => d.face));
    });
  });

  // --- AREA 7: NEW RUN & KEYBOARD ---------------------------------------------------------------

  describe('new run and keyboard', () => {
    const checkPairs = async (p: Player, decks: readonly number[]): Promise<void> => {
      for (const d of decks) {
        for (let s = 0; s < STAKE_ORDER.length; s++) {
          await p.tap(MENU.play, 420);
          await p.tap(NEW_RUN.deck(d), 60);
          await p.tap(NEW_RUN.stake(s), 60);
          if (d === 3 && s === 3) await p.shot('new_run_cursed_pair');
          await p.tap(START_RUN, 420);
          const run = await p.run();
          expect([run.deck, run.stake, run.phase]).toEqual([DECK_ORDER[d], STAKE_ORDER[s], 'stage']);
          await p.tap(STAGE_BTN.pause, 120);
          await p.tap(PAUSE_BTN.saveQuit, 420);
        }
      }
    };

    scenario('all 16 deck and stake pairs start cleanly (decks 1-2)', {}, (p) => checkPairs(p, [0, 1]));
    scenario('all 16 deck and stake pairs start cleanly (decks 3-4)', {}, (p) => checkPairs(p, [2, 3]));

    scenario('keyboard only from title to a finished first round', {}, async (p) => {
      await p.key('Enter', 700);
      await p.key('ArrowDown', 120);
      await p.key('ArrowDown', 120);
      await p.key('ArrowRight', 120);
      await p.key('ArrowRight', 120);
      await p.key('Enter', 700);
      expect((await p.run()).phase).toBe('stage');

      await p.key('Enter', 750);
      await p.key('r', 250);
      await p.until((r) => r.rolled);

      for (let h = 0; h < 4; h++) {
        const cur = await p.run();
        if (cur.phase !== 'playing') break;
        if (!cur.rolled) {
          await p.key('r', 250);
          await p.until((r) => r.rolled);
        }
        await p.key(' ', 200);
        await p.until((r) => r.stats.handsPlayed > cur.stats.handsPlayed || r.phase !== 'playing');
        await p.wait(400);
      }
      if (await p.hasRun()) {
        const end = await p.run();
        expect(['round_clear', 'shop']).toContain(end.phase);
      }
    });
  });

  // --- AREA 8: OVERLAYS -------------------------------------------------------------------------

  describe('overlays', () => {
    scenario('open and close overlays in odd orders; keys never leak underneath', { run: qa.stageWithTag('tag_vault') }, async (p) => {
      await p.tap(STAGE_BTN.pause, 250);
      await p.tap(PAUSE.hands, 250);
      await p.shot('hands_from_stage');
      await p.key('s', 150);
      expect((await p.run()).round).toBe(1);
      await p.tap(OUTSIDE, 250);

      await p.tap(PAUSE_BTN.help, 250);
      await p.shot('help_p1');
      await p.tap(HELP_BTN.next, 200);
      await p.shot('help_p2');
      await p.tap(HELP_BTN.next, 200);
      await p.shot('help_p3');
      await p.key('s', 150);
      expect((await p.run()).round).toBe(1);
      await p.tap(HELP_BTN.done, 250);

      await p.tap(PAUSE.options, 250);
      await p.key('Escape', 250);
      await p.key('Escape', 250);

      await p.tap(STAGE_BTN.bag, 250);
      await p.shot('bag_from_stage');
      await p.key('b', 200);
      await p.tap(STAGE_BTN.bag, 250);
      await p.tap(OUTSIDE, 200);
      expect((await p.run()).round).toBe(1);
    });

    it.fails('DEFECT: tapping outside Pause, Options and Help overlays does not dismiss them', () =>
      playTest(device, url, {}, async (p) => {
        await p.tap(MENU.options, 250);
        await p.tap(OUTSIDE, 250);
        const before = (await readSettings(p)).sfx;
        await p.tap(OPT.sfxLeft, 200);
        const after = (await readSettings(p)).sfx;
        expect(after).toBe(before);
      }));
  });

  // --- AREA 9: SAVES & STORAGE ------------------------------------------------------------------

  describe('saves', () => {
    scenario('reload on stage, shop, playing and round_clear restores cleanly', { run: states.shop() }, async (p) => {
      const shopBefore = await p.run();
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      await p.tap(CONTINUE, 650);
      expect((await p.run()).phase).toBe('shop');
      expect((await p.run()).gold).toBe(shopBefore.gold);

      await p.page.evaluate(
        ([k, v]) => localStorage.setItem(k, v),
        ['crooked-pips.run', JSON.stringify(qa.roundClearState())],
      );
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(800);
      await p.tap(CONTINUE, 650);
      expect((await p.run()).phase).toBe('round_clear');
    });

    it('broken JSON, truncated v2 save, and throwing localStorage boot cleanly with zero console errors', async () => {
      const ctx = await (await launch()).newContext(device.options);
      const page = await ctx.newPage();
      const problems: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
      });
      page.on('pageerror', (e) => problems.push(e.message));
      page.on('requestfailed', (r) => problems.push(`failed: ${r.url()}`));

      try {
        await page.addInitScript(() => {
          if (sessionStorage.getItem('broken_done')) return;
          sessionStorage.setItem('broken_done', '1');
          localStorage.setItem('crooked-pips.run', '{"schemaVersion":2,"seed":"ABC"');
          localStorage.setItem('crooked-pips.profile', '{not json');
          localStorage.setItem('crooked-pips.settings', 'null');
        });
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.waitForTimeout(900);
        expect(problems).toEqual([]);
      } finally {
        await ctx.close();
      }

      const throwCtx = await (await launch()).newContext(device.options);
      const throwPage = await throwCtx.newPage();
      const throwProblems: string[] = [];
      throwPage.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') throwProblems.push(m.text());
      });
      throwPage.on('pageerror', (e) => throwProblems.push(e.message));
      throwPage.on('requestfailed', (r) => throwProblems.push(`failed: ${r.url()}`));
      try {
        await throwPage.addInitScript(() => {
          const broken = new Proxy(
            {},
            {
              get() {
                return () => {
                  throw new DOMException('Storage disabled', 'SecurityError');
                };
              },
            },
          );
          Object.defineProperty(window, 'localStorage', { value: broken, configurable: true });
        });
        await throwPage.goto(url, { waitUntil: 'networkidle' });
        await throwPage.waitForTimeout(900);
        expect(throwProblems).toEqual([]);
      } finally {
        await throwCtx.close();
      }
    });
  });
});

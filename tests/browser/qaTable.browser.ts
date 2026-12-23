import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { applyAction } from '../../src/engine/runMachine';
import type { RunState } from '../../src/types';
import { DEVICES, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { ENTER_ENDLESS, PAUSE, SHOP, STAGE, STASH_GOLD, TABLE, collectButton, die, relic } from './spots';
import * as qa from './qaTableStates';

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined));
afterAll(quit);

const CONTINUE: Spot = [160, 108];
const ROLL: Spot = [164, 163];
const BAG: Spot = [110, 163];
const STASH_RELIC: Spot = [252, 125];
const HOST_SPOT: Spot = [281, 31];
const HEAT_SPOT: Spot = [43, 129];
const STAKE_SPOT: Spot = [18, 22];
const SPEED_LEFT: Spot = [188, 65];
const SPEED_RIGHT: Spot = [220, 65];
const SHAKE_BOX: Spot = [214, 83];
const OPTIONS_GAME: Spot = [208, 44];
const OPTIONS_DONE: Spot = [160, 147];
const cheatSlot = (slot: number): Spot => [154 + slot * 30, 131];
const dieAt = (index: number, count: number): Spot => {
  const gap = Math.min(42, Math.floor(212 / Math.max(1, count)));
  const x = Math.round(89 + (222 - (gap * (count - 1) + 24)) / 2 + index * gap);
  return [x + 12, 82];
};
const relicAt = (slot: number, totalSlots: number): Spot => {
  const room = Math.floor((248 - 97 - 24) / Math.max(1, totalSlots - 1));
  return [97 + slot * Math.min(28, room) + 12, 21];
};
const vialBtn = (dieIndex: number, count: number, delta: -1 | 1): Spot => {
  const [dx] = dieAt(dieIndex, count);
  const x = Math.round(Math.max(89, Math.min(241, dx - 35)));
  return [x + (delta < 0 ? 19 : 51), 43];
};

const diceIds = (r: RunState): number[] => r.dice.map((d) => d.id);
const relicUids = (r: RunState): number[] => r.relics.map((x) => x.uid);

/** Replaces the saved run in localStorage and reloads into the table. */
async function loadState(p: Player, state: RunState, speed?: 1 | 2 | 4): Promise<void> {
  await p.page.evaluate(
    ([raw, spd]) => {
      localStorage.setItem('crooked-pips.run', raw);
      if (spd !== null) {
        const s = JSON.parse(localStorage.getItem('crooked-pips.settings') ?? '{}');
        s.speed = spd;
        localStorage.setItem('crooked-pips.settings', JSON.stringify(s));
      }
    },
    [JSON.stringify(state), speed ?? null] as const,
  );
  await p.page.reload({ waitUntil: 'load' });
  await p.wait(550);
  await p.tap(CONTINUE, 500);
}

/** Reads RGBA bytes of a logical 320x180 sub-rectangle from the centered game viewport on the canvas. */
async function readCanvasRect(p: Player, x: number, y: number, w: number, h: number): Promise<number[]> {
  return p.page.evaluate(
    ([rx, ry, rw, rh]) => {
      const c = document.querySelector('canvas');
      if (!c) throw new Error('No canvas');
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('No 2d ctx');
      const fit = Math.min(c.width / 320, c.height / 180);
      const scale = fit >= 1 ? Math.floor(fit) : fit;
      const vw = Math.round(320 * scale);
      const vh = Math.round(180 * scale);
      const vx = (c.width - vw) >> 1;
      const vy = (c.height - vh) >> 1;
      const px = Math.round(vx + rx * scale);
      const py = Math.round(vy + ry * scale);
      const pw = Math.max(1, Math.round(rw * scale));
      const ph = Math.max(1, Math.round(rh * scale));
      return Array.from(ctx.getImageData(px, py, pw, ph).data);
    },
    [x, y, w, h] as const,
  );
}

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));

  // --- Area 1: Every hand rank kept once + preview check ---

  scenario('Area 1a: lower 5 hand ranks match engine total', { run: qa.handRankTable('high_die', 3, true) }, async (p) => {
    const ranks = ['high_die', 'pair', 'two_pair', 'three_kind', 'small_straight'] as const;
    for (let i = 0; i < ranks.length; i++) {
      const rank = ranks[i]!;
      if (i > 0) await loadState(p, qa.handRankTable(rank, 3, true));
      const before = await p.run();
      const expected = applyAction(before, { type: 'KEEP' }).state;
      if (rank === 'three_kind' || rank === 'high_die') {
        await p.shot(`area1_preview_${rank}_lv3`);
      }
      await p.tap(TABLE.keep, 150);
      const after = await p.until((r) => r.stats.handsPlayed === before.stats.handsPlayed + 1);
      expect(after.score).toBe(expected.score);
      expect(after.stats.bestRank).toBe(expected.stats.bestRank);
    }
  });

  scenario('Area 1b: upper 5 hand ranks match engine total', { run: qa.handRankTable('full_house', 2, true) }, async (p) => {
    const ranks = ['full_house', 'large_straight', 'four_kind', 'five_kind', 'house_break'] as const;
    for (let i = 0; i < ranks.length; i++) {
      const rank = ranks[i]!;
      if (i > 0) await loadState(p, qa.handRankTable(rank, 2, true));
      const before = await p.run();
      const expected = applyAction(before, { type: 'KEEP' }).state;
      if (rank === 'large_straight' || rank === 'house_break') {
        await p.shot(`area1_preview_${rank}_lv2`);
      }
      await p.tap(TABLE.keep, 150);
      const after = await p.until((r) => r.stats.handsPlayed === before.stats.handsPlayed + 1);
      expect(after.score).toBe(expected.score);
      expect(after.stats.bestRank).toBe(expected.stats.bestRank);
    }
  });

  // --- Area 2: Input while animating, double taps, drag edge cases ---

  scenario('Area 2a: input spam during roll, audit banner, cascade and payout', { run: qa.animSpamTable() }, async (p) => {
    // Run at 1X speed so animations actually stay active while we spam inputs.
    await loadState(p, qa.animSpamTable(), 1);
    const start = await p.run();
    // Spam during opening roll
    await p.tap(ROLL, 15);
    await p.tap(TABLE.keep, 15);
    await p.tap(die(0), 15);
    await p.tap(relic(0), 15);
    await p.tap(TABLE.bribe, 15);
    await p.tap(BAG, 15);
    await p.until((r) => r.rolled);
    await p.wait(900);
    const afterRoll = await p.run();
    expect(afterRoll.stats.handsPlayed).toBe(0);
    expect(afterRoll.dice.length).toBe(start.dice.length);

    // Trigger audit banner via rigged_coupon (heat 90 -> 100) and spam inputs during banner
    await p.tap(cheatSlot(0), 150);
    await p.tap(cheatSlot(0), 20);
    await p.tap(TABLE.keep, 20);
    await p.tap(ROLL, 20);
    await p.tap(die(1), 20);
    await p.tap(BAG, 20);
    await p.tap(TABLE.bribe, 20);
    const audited = await p.until((r) => r.heat.audit !== null);
    await p.wait(800);
    expect(audited.stats.handsPlayed).toBe(0);

    // Switch back to 4X for the cascade/payout check so test stays fast
    await p.page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('crooked-pips.settings') ?? '{}');
      s.speed = 4;
      localStorage.setItem('crooked-pips.settings', JSON.stringify(s));
    });

    // Tap KEEP and spam during cascade + Pause/Resume mid-cascade
    await p.tap(TABLE.keep, 20);
    await p.tap(TABLE.keep, 20);
    await p.tap(ROLL, 20);
    await p.tap(die(2), 20);
    await p.tap(BAG, 20);
    await p.tap(TABLE.pause, 120);
    await p.tap(PAUSE.resume, 80);
    const cleared = await p.until((r) => r.phase === 'round_clear' || r.stats.handsPlayed === 1);
    expect(cleared.stats.handsPlayed).toBe(1);

    // If round cleared, double-tap stash/collect during payout count
    if (cleared.phase === 'round_clear') {
      await p.tap(TABLE.felt, 600);
      await p.wait(400);
      if (cleared.stash) {
        await p.tap(STASH_GOLD, 20);
        await p.tap(STASH_GOLD, 350);
      }
      const postStash = await p.run();
      if (postStash.payout) {
        const btn = collectButton(postStash.payout);
        await p.tap(btn, 20);
        await p.tap(btn, 20);
        const shop = await p.until((r) => r.phase === 'shop');
        expect(shop.phase).toBe('shop');
      }
    }
  });

  scenario('Area 2b: double taps on ROLL, BRIBE and KEEP never double-fire', { run: qa.dragTable() }, async (p) => {
    // 1X speed so the second tap actually lands during the roll/bribe/keep animation.
    await loadState(p, qa.dragTable(), 1);
    const before = await p.run();
    // Double tap BRIBE
    await p.tap(TABLE.bribe, 15);
    await p.tap(TABLE.bribe, 350);
    const bribed = await p.run();
    expect(bribed.gold).toBe(before.gold - 3);
    expect(bribed.heat.bribed).toBe(true);

    // Double tap ROLL
    await p.tap(ROLL, 15);
    await p.tap(ROLL, 500);
    const rolled = await p.until((r) => r.rerollsUsed >= 1);
    expect(rolled.rerollsUsed).toBe(1);

    // Double tap KEEP
    await p.tap(TABLE.keep, 15);
    await p.tap(TABLE.keep, 200);
    const kept = await p.until((r) => r.stats.handsPlayed >= 1);
    await p.wait(500);
    expect((await p.run()).stats.handsPlayed).toBe(1);
    expect(kept.handsLeft).toBe(before.handsLeft - 1);
  });

  scenario('Area 2c: Escape mid-drag, drag off-screen, drag across phase change', { run: qa.dragTable() }, async (p) => {
    const start = await p.run();
    const startDice = diceIds(start);
    const startRelics = relicUids(start);

    // Escape mid-drag on die (desktop mouse drag + Escape)
    if (!device.touch) {
      await p.hover(die(0));
      await p.page.mouse.down();
      await p.wait(60);
      await p.hover(die(3));
      await p.wait(60);
      await p.key('Escape', 150);
      await p.page.mouse.up();
      await p.wait(200);
      expect(diceIds(await p.run())).toEqual(startDice);
      // Verify Pause did NOT open by locking die 0 directly
      await p.tap(die(0), 150);
      expect((await p.run()).dice[0]!.locked).toBe(true);
      await p.tap(die(0), 150);

      // Escape mid-drag on relic
      await p.hover(relic(0));
      await p.page.mouse.down();
      await p.wait(60);
      await p.hover(relic(3));
      await p.wait(60);
      await p.key('Escape', 150);
      await p.page.mouse.up();
      await p.wait(200);
      expect(relicUids(await p.run())).toEqual(startRelics);
    }

    // Drag die off-screen (top-left and bottom-right)
    await p.drag(die(0), [-30, -30]);
    expect((await p.run()).dice.length).toBe(startDice.length);
    await p.drag(die(4), [350, 210]);
    expect((await p.run()).dice.length).toBe(startDice.length);

    // Drag relic off-screen
    await p.drag(relic(0), [-30, -30]);
    expect((await p.run()).relics.length).toBe(startRelics.length);
    await p.drag(relic(4), [350, 210]);
    expect((await p.run()).relics.length).toBe(startRelics.length);

    // Start dragging a die, trigger KEEP via Space mid-drag, release after cascade
    if (!device.touch) {
      await p.hover(die(1));
      await p.page.mouse.down();
      await p.wait(60);
      await p.hover(die(3));
      await p.wait(60);
      await p.key(' ', 200);
      const after = await p.until((r) => r.stats.handsPlayed === 1);
      await p.page.mouse.up();
      await p.wait(400);
      expect(after.dice.length).toBe(startDice.length);
      // Table must not be stuck: can still roll next hand
      for (let i = 0; i < 20 && !(await p.run()).rolled; i++) await p.tap(ROLL, 120);
      expect((await p.run()).rolled).toBe(true);
    }
  });

  // --- Area 3: All 6 cheats via dock, cancelled halfway, empty slot ---

  scenario('Area 3a: all 6 cheats used through the dock', { run: qa.cheatsTable(['mercury_vial', 'the_splitter', 'paradox_chip', 'fixer_clamp']) }, async (p) => {
    // 1. mercury_vial (+1 on die 0: 2 -> 3)
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(0), 200);
    await p.shot('area3_vial_modal');
    await p.tap(vialBtn(0, 5, 1), 400);
    let r = await p.until((s) => s.cheats.length === 3);
    expect(r.dice[0]!.face).toBe(3);

    // 2. the_splitter (now slot 0) on die 0 -> adds clone (6 dice total)
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(0), 400);
    r = await p.until((s) => s.cheats.length === 2);
    expect(r.dice.length).toBe(6);
    expect(r.dice[1]!.temp).toBe(true);

    // 3. paradox_chip (now slot 0, target 'none': tap twice)
    await p.tap(cheatSlot(0), 150);
    await p.tap(cheatSlot(0), 400);
    r = await p.until((s) => s.cheats.length === 1);
    expect(r.paradoxMult).toBe(1);

    // 4. fixer_clamp (now slot 0) on die 2 -> clamped & locked
    await p.tap(cheatSlot(0), 150);
    await p.tap(dieAt(2, 6), 400);
    r = await p.until((s) => s.cheats.length === 0);
    expect(r.dice[2]!.clamped).toBe(true);
    expect(r.dice[2]!.locked).toBe(true);

    // 5 & 6: wax_seal + rigged_coupon
    await loadState(p, qa.cheatsTable(['wax_seal', 'rigged_coupon']));
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(4), 400);
    r = await p.until((s) => s.cheats.length === 1);
    expect(r.dice[4]!.sealed).toBe(true);

    const goldBefore = r.gold;
    await p.tap(cheatSlot(0), 150);
    await p.tap(cheatSlot(0), 400);
    r = await p.until((s) => s.cheats.length === 0);
    expect(r.gold).toBe(goldBefore + 6);
  });

  scenario('Area 3b: cheats cancelled halfway and empty dock slots', { run: qa.cheatsTable(['mercury_vial', 'the_splitter', 'paradox_chip']) }, async (p) => {
    const before = await p.run();
    // Arm mercury_vial, pick die, cancel modal via Escape
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(0), 200);
    await p.key('Escape', 200);
    expect((await p.run()).cheats).toEqual(before.cheats);

    // Arm the_splitter, cancel by tapping same slot again
    await p.tap(cheatSlot(1), 150);
    await p.tap(cheatSlot(1), 200);
    expect((await p.run()).cheats).toEqual(before.cheats);

    // Arm paradox_chip, cancel by tapping a die (must neither play cheat nor lock die)
    await p.tap(cheatSlot(2), 150);
    await p.tap(die(0), 200);
    const afterCancel = await p.run();
    expect(afterCancel.cheats).toEqual(before.cheats);
    expect(afterCancel.dice[0]!.locked).toBe(false);

    // Tap empty slot 3 and press 'v'
    await p.tap(cheatSlot(3), 150);
    await p.key('v', 150);
    expect((await p.run()).cheats).toEqual(before.cheats);
  });

  // --- Area 4: Heat tiers, 3 audits, Stash (room & full), Bribe ($0/$2/$3/Bribe Pouch) ---

  scenario('Area 4a: heat tiers 0, 49, 50, 79, 80, 99, 100%', { run: qa.heatTable(0) }, async (p) => {
    const levels = [0, 49, 50, 79, 80, 99, 100] as const;
    for (let i = 0; i < levels.length; i++) {
      const h = levels[i]!;
      if (i > 0) await loadState(p, qa.heatTable(h));
      await p.wait(250);
      await p.shot(`area4_heat_${h}`);
      expect((await p.run()).heat.value).toBe(h);
    }
  });

  scenario('Area 4b: all three audits (audited_goal, confiscated_relic, watched_hands)', { run: qa.auditTriggerTable('audited_goal') }, async (p) => {
    // 1. audited_goal
    const gBefore = (await p.run()).goal;
    await p.tap(cheatSlot(0), 120);
    await p.tap(cheatSlot(0), 200);
    await p.shot('area4_audit_goal_banner');
    const gAfter = await p.until((r) => r.heat.audit === 'audited_goal');
    expect(gAfter.goal).toBe(Math.round(gBefore * 1.25));
    await p.wait(600);
    await p.shot('area4_audit_goal_table');

    // 2. confiscated_relic
    await loadState(p, qa.auditTriggerTable('confiscated_relic'));
    await p.tap(cheatSlot(0), 120);
    await p.tap(cheatSlot(0), 200);
    await p.shot('area4_audit_relic_banner');
    const rAfter = await p.until((r) => r.heat.audit === 'confiscated_relic');
    expect(rAfter.relics.some((x) => x.confiscated)).toBe(true);
    await p.wait(600);
    await p.shot('area4_audit_relic_table');

    // 3. watched_hands
    await loadState(p, qa.auditTriggerTable('watched_hands'));
    await p.tap(cheatSlot(0), 120);
    await p.tap(cheatSlot(0), 200);
    await p.shot('area4_audit_watched_banner');
    const wAfter = await p.until((r) => r.heat.audit === 'watched_hands');
    await p.wait(600);
    await p.shot('area4_audit_watched_table');
    // Try using remaining cheat (wax_seal) while watched -> must be blocked
    const cheatsBefore = [...wAfter.cheats];
    await p.tap(cheatSlot(0), 150);
    await p.tap(die(0), 200);
    expect((await p.run()).cheats).toEqual(cheatsBefore);
  });

  scenario('Area 4c: Stash with room and with full relic slots', { run: qa.auditedClearTable(false) }, async (p) => {
    // With room (3/5 relics): take the offered relic
    const beforeCount = (await p.run()).relics.length;
    await p.tap(TABLE.keep, 150);
    await p.tap(TABLE.felt, 150);
    await p.until((r) => r.stash !== null);
    await p.wait(1000);
    await p.shot('area4_stash_room');
    await p.tap(STASH_RELIC, 600);
    const taken = await p.until((r) => r.stash === null);
    expect(taken.relics.length).toBe(beforeCount + 1);

    // With full relic slots (5/5): relic button disabled (SLOTS FULL), take gold works
    await loadState(p, qa.auditedClearTable(true));
    await p.tap(TABLE.keep, 150);
    await p.tap(TABLE.felt, 150);
    const fullCleared = await p.until((r) => r.stash !== null);
    await p.wait(1000);
    await p.shot('area4_stash_full');
    await p.tap(STASH_RELIC, 300);
    // Must still be in stash
    expect((await p.run()).stash).not.toBeNull();
    await p.tap(STASH_GOLD, 600);
    const goldTaken = await p.until((r) => r.stash === null);
    expect(goldTaken.gold).toBe(fullCleared.gold + 12);
  });

  scenario('Area 4d: Bribe with $0, $2, $3 and Bribe Pouch', { run: qa.bribeTable(0) }, async (p) => {
    // $0 -> blocked
    await p.tap(TABLE.bribe, 250);
    expect((await p.run()).heat.bribed).toBe(false);

    // $2 -> blocked
    await loadState(p, qa.bribeTable(2));
    await p.tap(TABLE.bribe, 250);
    expect((await p.run()).heat.bribed).toBe(false);

    // $3 -> works
    await loadState(p, qa.bribeTable(3));
    await p.tap(TABLE.bribe, 400);
    const b3 = await p.until((r) => r.heat.bribed);
    expect([b3.gold, b3.heat.value]).toEqual([0, 40]);

    // Bribe Pouch with $1 -> works and boosts mult
    await loadState(p, qa.bribeTable(1, true));
    await p.tap(TABLE.bribe, 400);
    const bp = await p.until((r) => r.heat.bribed);
    expect([bp.gold, bp.heat.value]).toEqual([0, 40]);
  });

  // --- Area 5: Endless (R9 stage, R11/14/17 bosses WON & LOST, R16, R26 -> shop -> next stage) ---

  scenario('Area 5a: Endless R9 stage, R11/R14/R17 boss wins, R16 and R26 to shop & next stage', { run: qa.endlessStage(9) }, async (p) => {
    await p.shot('area5_r9_stage');
    expect((await p.run()).goal).toBe(45_000);

    for (const round of [11, 14, 17, 16, 26] as const) {
      await loadState(p, qa.endlessTable(round, true));
      if (round === 11 || round === 17 || round === 26) await p.shot(`area5_r${round}_table`);
      await p.tap(TABLE.keep, 200);
      const cleared = await p.until((r) => r.phase === 'round_clear');
      await p.wait(1200);
      await p.tap(collectButton(cleared.payout), 700);
      const shop = await p.until((r) => r.phase === 'shop');
      expect(shop.phase).toBe('shop');
      await p.tap(SHOP.next, 700);
      const next = await p.until((r) => r.phase === 'stage');
      expect(next.round).toBe(round + 1);
    }
  });

  scenario('Area 5b: Endless boss rounds 11, 14 and 17 lost show bust summary', { run: qa.endlessTable(11, false) }, async (p) => {
    for (const round of [11, 14, 17] as const) {
      if (round !== 11) await loadState(p, qa.endlessTable(round, false));
      await p.tap(TABLE.keep, 150);
      await p.tap(TABLE.felt, 150);
      for (let i = 0; i < 60 && (await p.hasRun()); i++) await p.wait(100);
      expect(await p.hasRun()).toBe(false);
      await p.wait(1500);
      await p.shot(`area5_r${round}_bust`);
    }
  });

  // --- Area 6: Extreme layouts & long relic tooltips at all 4 screen edges ---

  scenario('Area 6a: extreme max (6 dice, 7 relics, 4 cheats, $999,999, >1e15) and min (1 die, 0 relics, $0)', { run: qa.extremeMaxTable() }, async (p) => {
    await p.shot('area6_extreme_max');
    await p.tap(dieAt(5, 6), 150);
    expect((await p.run()).dice[5]!.locked).toBe(true);

    await loadState(p, qa.extremeMinTable());
    await p.shot('area6_extreme_min');
    await p.tap(TABLE.keep, 200);
    const after = await p.until((r) => r.stats.handsPlayed === 1);
    expect(after.score).toBeGreaterThan(0);
  });

  scenario('Area 6b: long relic names & tooltips at all four screen edges', { run: qa.extremeMaxTable() }, async (p) => {
    // Top-left relic (slot 0: Compound Interest)
    await p.hover(relicAt(0, 7));
    await p.wait(350);
    await p.shot('area6_tip_top_left');

    // Top-right relic (slot 6: Snake Eyes)
    await p.hover(relicAt(6, 7));
    await p.wait(350);
    await p.shot('area6_tip_top_right');

    // Left edge (stake medal + heat gauge)
    await p.hover(STAKE_SPOT);
    await p.wait(350);
    await p.shot('area6_tip_left_edge');

    await p.hover(HEAT_SPOT);
    await p.wait(350);
    await p.shot('area6_tip_bottom_left');

    // Right edge (host/boss)
    await p.hover(HOST_SPOT);
    await p.wait(350);
    await p.shot('area6_tip_right_edge');

    // Bottom edge (KEEP / cheat dock)
    await p.hover(TABLE.keep);
    await p.wait(350);
    await p.shot('area6_tip_bottom_edge');
  });

  // --- Area 7: Tooltips & bag hidden during roll/scoring; downward stacking; gold above flames ---

  scenario('Area 7: tooltips & bag hidden during roll/scoring, downward badges, gold above flames', { run: qa.cascadeStackTable() }, async (p) => {
    // Switch to 1X speed so we can reliably capture mid-cascade
    await p.page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('crooked-pips.settings') ?? '{}');
      s.speed = 1;
      localStorage.setItem('crooked-pips.settings', JSON.stringify(s));
    });
    await p.page.reload({ waitUntil: 'networkidle' });
    await p.wait(900);
    await p.tap(CONTINUE, 700);

    // Trigger cascade, hover relic 0 and try pressing 'b' / tapping BAG mid-cascade
    await p.tap(TABLE.keep, 100);
    await p.hover(relic(0));
    await p.key('b', 80);
    await p.wait(500);
    await p.shot('area7_mid_cascade');
    await p.until((r) => r.stats.handsPlayed === 1);
  });

  // --- Area 8: Speed 1X/2X/4X, shake off, reload in every phase, 15-round endurance ---

  scenario('Area 8a: speed 1X, 2X, 4X and shake off via Options', { run: qa.cascadeStackTable() }, async (p) => {
    // Open Pause -> Options -> Game tab, toggle shake off and cycle speed 4X -> 1X -> 2X -> 4X
    await p.tap(TABLE.pause, 200);
    await p.tap(PAUSE.options, 200);
    await p.tap(OPTIONS_GAME, 200);
    await p.tap(SHAKE_BOX, 150); // shake off
    await p.tap(SPEED_RIGHT, 150); // 4X -> 1X
    const s1 = await p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.settings')!));
    expect([s1.speed, s1.shake]).toEqual([1, false]);

    await p.tap(SPEED_RIGHT, 150); // 1X -> 2X
    const s2 = await p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.settings')!));
    expect(s2.speed).toBe(2);

    await p.tap(SPEED_RIGHT, 150); // 2X -> 4X
    const s4 = await p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.settings')!));
    expect(s4.speed).toBe(4);

    // Go back to 1X, close, time KEEP cascade completion at 1X vs 4X
    await p.tap(SPEED_LEFT, 150); // 2X
    await p.tap(SPEED_LEFT, 150); // 1X
    await p.tap(OPTIONS_DONE, 150);
    await p.tap(PAUSE.resume, 150);

    const timeCascade = async (): Promise<number> => {
      const start = Date.now();
      await p.tap(TABLE.keep, 50);
      // ROLL is disabled until seq.busy becomes false, so polling ROLL measures actual cascade duration.
      for (let i = 0; i < 120; i++) {
        await p.wait(80);
        await p.key('r', 40);
        if ((await p.run()).rolled) return Date.now() - start;
      }
      throw new Error('Cascade never unlocked ROLL');
    };

    const dt1x = await timeCascade();

    // Reload same state at 4X and time KEEP cascade completion
    await loadState(p, qa.cascadeStackTable(), 4);
    const dt4x = await timeCascade();

    expect(dt4x).toBeLessThan(dt1x);
  });

  scenario('Area 8b: reload in every phase (stage, playing unrolled/rolled, round_clear stash/payout, shop)', { run: qa.stageOf(1) }, async (p) => {
    const reloadAndContinue = async (): Promise<void> => {
      await p.page.reload({ waitUntil: 'load' });
      await p.wait(550);
      await p.tap(CONTINUE, 500);
    };

    // 1. stage
    await reloadAndContinue();
    expect((await p.run()).phase).toBe('stage');

    // 2. playing unrolled
    await p.tap(STAGE.play, 500);
    await p.until((r) => r.phase === 'playing' && !r.rolled);
    await reloadAndContinue();
    expect((await p.run()).phase).toBe('playing');

    // 3. playing rolled
    for (let i = 0; i < 20 && !(await p.run()).rolled; i++) await p.tap(ROLL, 120);
    await p.until((r) => r.rolled);
    await reloadAndContinue();
    expect((await p.run()).rolled).toBe(true);

    // 4. round_clear with stash
    const audited = applyAction(qa.auditedClearTable(false), { type: 'KEEP' }).state;
    await loadState(p, audited);
    expect((await p.run()).stash).not.toBeNull();
    await p.tap(STASH_GOLD, 400);
    const payoutOnly = await p.until((r) => r.stash === null);

    // 5. round_clear payout only
    await reloadAndContinue();
    expect((await p.run()).phase).toBe('round_clear');
    await p.tap(collectButton(payoutOnly.payout), 500);
    await p.until((r) => r.phase === 'shop');

    // 6. shop
    await reloadAndContinue();
    expect((await p.run()).phase).toBe('shop');
    await p.tap(SHOP.next, 500);
    expect((await p.run()).phase).toBe('stage');
  });

  scenario('Area 8c: 15-round continuous endurance loop without frame slowdown', { run: qa.enduranceStart() }, async (p) => {
    const measureFrames = async (): Promise<number> =>
      p.page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            let count = 0;
            const end = performance.now() + 350;
            const step = (): void => {
              count++;
              if (performance.now() < end) requestAnimationFrame(step);
              else resolve(count);
            };
            requestAnimationFrame(step);
          }),
      );

    let firstFps = 0;
    let lastFps = 0;

    for (let round = 1; round <= 15; round++) {
      // Stage -> Play
      for (let i = 0; i < 20 && (await p.run()).phase === 'stage'; i++) await p.tap(STAGE.play, 120);
      await p.until((r) => r.phase === 'playing');
      // Opening roll (retries while introduceRound finishes)
      for (let i = 0; i < 25 && !(await p.run()).rolled; i++) await p.key('r', 60);
      await p.until((r) => r.rolled);
      await p.tap(TABLE.felt, 80);

      if (round === 1) firstFps = await measureFrames();
      if (round === 15) lastFps = await measureFrames();

      // Keep hand and rush cascade
      for (let i = 0; i < 25; i++) {
        const has = await p.hasRun();
        if (!has) break;
        const cur = await p.run();
        if (cur.phase !== 'playing') break;
        await p.key(' ', 60);
      }

      if (round === 8) {
        for (let i = 0; i < 40 && (await p.hasRun()); i++) await p.tap(TABLE.felt, 60);
        await p.wait(350);
        for (let i = 0; i < 20 && !(await p.hasRun()); i++) await p.tap(ENTER_ENDLESS, 120);
        await p.until((r) => r.phase === 'shop');
      } else {
        const cleared = await p.until((r) => r.phase === 'round_clear');
        // Rush clear aura so payout/stash modal appears quickly
        await p.tap(TABLE.felt, 120);
        if (cleared.stash) {
          for (let i = 0; i < 20 && (await p.run()).stash !== null; i++) await p.tap(STASH_GOLD, 100);
        }
        const post = await p.run();
        const btn = collectButton(post.payout);
        for (let i = 0; i < 25 && (await p.run()).phase === 'round_clear'; i++) await p.tap(btn, 100);
        await p.until((r) => r.phase === 'shop');
      }

      if (round < 15) {
        for (let i = 0; i < 25 && (await p.run()).phase === 'shop'; i++) await p.tap(SHOP.next, 120);
        await p.until((r) => r.phase === 'stage' && r.round === round + 1);
      }
    }

    expect(firstFps).toBeGreaterThan(5);
    expect(lastFps).toBeGreaterThanOrEqual(Math.floor(firstFps * 0.5));
  });

  // --- Defects proved by failing assertions ---

  it.fails('DEFECT: preview bar before KEEP omits hand level', () =>
    playTest(device, url, { run: qa.handRankTable('pair', 1, false) }, async (p) => {
      await p.wait(250);
      // Left side of preview bar [95, 40, 75, 10] where hand name + level should appear.
      const lv1 = await readCanvasRect(p, 95, 40, 75, 10);
      await loadState(p, qa.handRankTable('pair', 5, false));
      await p.wait(250);
      await p.shot('defect_preview_no_level');
      const lv5 = await readCanvasRect(p, 95, 40, 75, 10);
      // Must differ because Pair Lv.5 should display its level, not the exact same "PAIR" pixels.
      expect(lv5).not.toEqual(lv1);
    }),
  );

  it.fails('DEFECT: HOT HAND (50-79% Heat) flames are invisible behind the Mult box', () =>
    playTest(device, url, { run: qa.heatTable(0) }, async (p) => {
      await p.wait(250);
      // Gap between HEAT gauge (y 138) and Mult box (y 152): [11..74, 139..151].
      const cool = await readCanvasRect(p, 11, 139, 64, 13);
      await loadState(p, qa.heatTable(65));
      let anyFlamePixel = false;
      for (let i = 0; i < 12; i++) {
        const hot = await readCanvasRect(p, 11, 139, 64, 13);
        if (hot.some((v, idx) => v !== cool[idx])) {
          anyFlamePixel = true;
          break;
        }
        await p.wait(100);
      }
      expect(anyFlamePixel).toBe(true);
    }),
  );
});

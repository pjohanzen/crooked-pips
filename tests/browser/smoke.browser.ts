import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Payout, RunState } from '../../src/types';
import { DEVICES, Player, launch, quit, type Spot } from './player';
import * as states from './states';

/** Where things are on the 320x180 screen. */
const STAGE = { play: [83, 146], skip: [237, 146] } satisfies Record<string, Spot>;
const TABLE = { keep: [232, 163], bribe: [110, 141], pause: [310, 10], cheat: [154, 131], cheatUp: [140, 43], felt: [5, 90] } satisfies Record<string, Spot>;
const SHOP = { playbook: [260, 65], forge: [199, 163], next: [272, 163] } satisfies Record<string, Spot>;
const FORGE = { clone: [261, 61], stamp: [183, 81], weight: [261, 81], value6: [283, 106], mint: [258, 106], pay: [189, 155], done: [268, 155] } satisfies Record<string, Spot>;
const PAUSE = { resume: [160, 97], hands: [111, 117], options: [111, 137], restart: [209, 137] } satisfies Record<string, Spot>;
const MENU = { play: [160, 89], collection: [160, 127], options: [160, 146], quit: [160, 165] } satisfies Record<string, Spot>;
const OPTIONS = { game: [208, 44], unlockAll: [214, 101], done: [160, 147] } satisfies Record<string, Spot>;
const STASH_GOLD: Spot = [148, 125];
const ENTER_ENDLESS: Spot = [160, 145];
const START_RUN: Spot = [244, 165];
const die = (i: number): Spot => [116 + 42 * i, 82];
const relic = (i: number): Spot => [109 + 28 * i, 21];
const face = (i: number): Spot => [34 + 28 * i, 100];

/** The payout card grows with its rows, and its button sits at the bottom. */
function collectButton(payout: Payout | null): Spot {
  if (!payout) throw new Error('No payout to collect.');
  const { total: _, ...rows } = payout;
  const height = 68 + Object.values(rows).filter((gold) => gold > 0).length * 13;
  return [200, Math.round((180 - height) / 2) + height - 15];
}

const diceIds = (run: RunState): number[] => run.dice.map((d) => d.id);
const relicIds = (run: RunState): string[] => run.relics.map((r) => r.id);
function moved<T>(list: T[], from: number, to: number): T[] {
  const copy = [...list];
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}

const url = inject('gameUrl');
beforeAll(() => launch().then(() => undefined));
afterAll(quit);

describe.each(DEVICES)('$name', (device) => {
  /** Plays a scenario and fails it on any console error, warning, crash or missing file. */
  function scenario(name: string, saves: Parameters<typeof Player.open>[2], play: (p: Player) => Promise<void>): void {
    it.concurrent(name, async () => {
      const p = await Player.open(device, url, saves);
      try {
        await play(p);
        expect(p.problems).toEqual([]);
      } finally {
        await p.close();
      }
    });
  }

  describe('stage', () => {
    scenario('skipping a round claims the tag, playing opens the table', { run: states.stageOne() }, async (p) => {
      await p.shot('stage');
      await p.tap(STAGE.skip, 500);
      const skipped = await p.run();
      expect([skipped.round, skipped.phase, skipped.stats.roundsSkipped]).toEqual([2, 'stage', 1]);
      await p.shot('skip_toast');
      await p.tap(STAGE.play, 900);
      expect((await p.run()).phase).toBe('playing');
    });

    scenario('a boss round cannot be skipped', { run: states.bossStage() }, async (p) => {
      await p.shot('boss_stage');
      await p.tap(STAGE.skip);
      await p.key('s');
      const run = await p.run();
      expect([run.round, run.phase]).toEqual([4, 'stage']);
    });
  });

  describe('table', () => {
    scenario('dice and relics drag into a new order, taps still lock', { run: states.table() }, async (p) => {
      const before = await p.run();
      await p.drag(die(0), [die(2)[0], 84]);
      expect(diceIds(await p.run())).toEqual(moved(diceIds(before), 0, 2));
      await p.drag(relic(0), [relic(2)[0], 24]);
      expect(relicIds(await p.run())).toEqual(moved(relicIds(before), 0, 2));
      await p.tap(die(1));
      expect((await p.run()).dice[1].locked).toBe(true);
      await p.shot('table');
      await p.inspect(die(3));
      await p.shot('bag');
      await p.tap(TABLE.felt);
      await p.tap(TABLE.keep, 400);
      await p.until((r) => r.stats.handsPlayed === 1);
    });

    scenario('a bribe vents Heat once', { run: states.hotTable() }, async (p) => {
      const before = await p.run();
      await p.shot('hot');
      await p.tap(TABLE.bribe, 600);
      await p.tap(TABLE.bribe, 300);
      const { heat, gold } = await p.run();
      expect([heat.value, heat.bribed, gold]).toEqual([before.heat.value - 35, true, before.gold - 3]);
    });

    scenario('a cheat at 95% Heat starts a House Audit', { run: states.nearAudit() }, async (p) => {
      await p.tap(TABLE.cheat);
      await p.tap(die(0));
      await p.tap(TABLE.cheatUp, 500);
      const { heat } = await p.run();
      expect(heat.value).toBe(100);
      expect(heat.audit).not.toBeNull();
      await p.wait(700);
      await p.shot('audit');
    });

    scenario('surviving an audit opens the Stash, then the payout, then the shop', { run: states.auditedTable() }, async (p) => {
      await p.tap(TABLE.keep);
      const survived = await p.until((r) => r.stash !== null);
      expect([survived.heat.value, survived.heat.audit]).toEqual([25, null]);
      await p.wait(3500);
      await p.shot('stash');
      await p.tap(STASH_GOLD, 1200);
      const claimed = await p.run();
      expect([claimed.gold, claimed.stash]).toEqual([survived.gold + 12, null]);
      await p.shot('payout');
      await p.tap(collectButton(claimed.payout), 900);
      expect((await p.run()).phase).toBe('shop');
    });

    scenario('sweep and overkill pay, and feats unlock', { run: states.sweepTable() }, async (p) => {
      await p.tap(TABLE.keep);
      const { payout } = await p.until((r) => r.phase === 'round_clear');
      expect(payout).toMatchObject({ sweep: 3, overkill: 4 });
      await p.wait(3600);
      await p.tap(collectButton(payout), 1100);
      await p.shot('unlock_toast');
      expect((await p.profile()).meta.feats).toContain('first_hand');
    });

    scenario('losing the last hand ends the run', { run: states.losingTable() }, async (p) => {
      await p.tap(TABLE.keep, 4500);
      await p.shot('bust');
      expect(await p.hasRun()).toBe(false);
    });
  });

  describe('shop', () => {
    scenario('the Forge carves, weights, stamps and clones', { run: states.shop() }, async (p) => {
      const { gold } = await p.run();
      const sculpted = async (): Promise<RunState['dice'][number]['faces']> => (await p.run()).dice[0].faces;
      await p.tap(SHOP.forge, 400);
      await p.tap(face(0));
      await p.tap(FORGE.value6);
      await p.tap(FORGE.pay, 500);
      expect((await sculpted())[0].value).toBe(6);
      await p.tap(FORGE.weight);
      await p.tap(face(0));
      await p.tap(FORGE.pay, 500);
      expect((await sculpted())[0].weight).toBe(2);
      await p.tap(FORGE.stamp);
      await p.tap(face(1));
      await p.tap(FORGE.mint);
      await p.tap(FORGE.pay, 500);
      expect((await sculpted())[1]).toMatchObject({ value: 'special', materialOverride: 'mint' });
      await p.tap(FORGE.clone);
      await p.tap(face(1));
      await p.tap(face(2));
      await p.tap(FORGE.pay, 500);
      expect((await sculpted())[2]).toMatchObject({ value: 'special', materialOverride: 'mint' });
      expect((await p.run()).gold).toBe(gold - 4 - 5 - 6 - 5);
      await p.shot('forge');
      await p.tap(FORGE.done);
      await p.shot('shop');
    });

    scenario('a playbook levels its hand, relics reorder, the next round opens', { run: states.shop() }, async (p) => {
      const before = await p.run();
      const [offer] = before.shop!.playbooks;
      await p.tap(SHOP.playbook, 400);
      const bought = await p.run();
      expect(bought.handLevels[offer.id]).toBe(before.handLevels[offer.id] + 1);
      expect(bought.gold).toBe(before.gold - offer.price);
      await p.drag(relic(0), relic(1));
      expect(relicIds(await p.run())).toEqual(moved(relicIds(before), 0, 1));
      await p.tap(SHOP.next, 900);
      const next = await p.run();
      expect([next.phase, next.round]).toEqual(['stage', before.round + 1]);
    });
  });

  describe('runs', () => {
    scenario('beating round 8 leads into Endless', { run: states.winningTable() }, async (p) => {
      await p.tap(TABLE.keep, 6500);
      await p.shot('victory');
      await p.tap(ENTER_ENDLESS, 900);
      const shop = await p.run();
      expect([shop.phase, shop.won]).toEqual(['shop', true]);
      await p.tap(SHOP.next, 900);
      const nine = await p.run();
      expect([nine.round, nine.goal]).toEqual([9, 45_000]);
      expect((await p.profile()).wins).toBe(1);
      await p.shot('endless_stage');
    });

    scenario('beating a boss of Endless leads on to the shop', { run: states.endlessBossTable() }, async (p) => {
      await p.shot('endless_boss');
      await p.tap(TABLE.keep, 200);
      const { payout } = await p.until((r) => r.phase === 'round_clear');
      await p.wait(4500);
      await p.shot('endless_boss_beaten');
      await p.tap(collectButton(payout), 900);
      expect((await p.run()).phase).toBe('shop');
    });

    scenario('the largest numbers still play', { run: states.lateTable() }, async (p) => {
      await p.shot('late');
      await p.tap(TABLE.keep, 3000);
      await p.shot('late_scored');
      expect((await p.run()).score).toBeGreaterThan(770e12);
    });

    scenario('holding R restarts with the same deck and stake', { run: states.cursedRun() }, async (p) => {
      const before = await p.run();
      await p.hold('r', 300);
      expect((await p.run()).seed).toBe(before.seed);
      await p.wait(400);
      await p.hold('r', 750);
      await p.wait(800);
      const fresh = await p.run();
      expect([fresh.round, fresh.deck, fresh.stake]).toEqual([1, before.deck, before.stake]);
      expect(fresh.seed).not.toBe(before.seed);
    });

    scenario('Pause restarts after a second tap', { run: states.table() }, async (p) => {
      await p.tap(TABLE.pause);
      await p.tap(PAUSE.restart);
      expect((await p.run()).round).toBe(2);
      await p.shot('restart_confirm');
      await p.tap(PAUSE.restart, 900);
      const run = await p.run();
      expect([run.round, run.phase]).toEqual([1, 'stage']);
    });

    scenario('nothing leaks through Pause, Hands and Options', { run: states.table() }, async (p) => {
      const before = await p.run();
      await p.tap(TABLE.pause);
      await p.shot('pause');
      await p.tap(PAUSE.hands);
      await p.shot('hands');
      await p.key('Escape');
      await p.tap(PAUSE.options);
      await p.tap(OPTIONS.done);
      expect(await p.run()).toEqual(before);
      await p.tap(PAUSE.resume);
      await p.tap(die(1));
      expect((await p.run()).dice[1].locked).toBe(true);
    });

    scenario('a reload continues the same run', { run: states.table() }, async (p) => {
      await p.tap(die(2));
      const before = await p.run();
      await p.page.reload({ waitUntil: 'networkidle' });
      await p.wait(1200);
      await p.tap([160, 108], 900);
      expect(await p.run()).toEqual(before);
      await p.tap(die(2));
      expect((await p.run()).dice[2].locked).toBe(false);
    });

    scenario('a version 1 save is dropped and a new run starts', { run: { version: 1, phase: 'playing', round: 3, dice: [{ id: 1 }] } }, async (p) => {
      await p.tap(MENU.play, 800);
      await p.shot('new_run');
      await p.tap(START_RUN, 900);
      const run = await p.run();
      expect([run.schemaVersion, run.phase]).toEqual([2, 'stage']);
    });
  });

  describe('menus', () => {
    scenario('UNLOCK ALL is saved and can be turned off', { profile: { runs: 1, meta: { feats: ['big_hand'], unlockAll: false } } }, async (p) => {
      await p.tap(MENU.options);
      await p.tap(OPTIONS.game);
      await p.shot('options');
      await p.tap(OPTIONS.unlockAll);
      expect((await p.profile()).meta.unlockAll).toBe(true);
      await p.tap(OPTIONS.unlockAll);
      expect((await p.profile()).meta.unlockAll).toBe(false);
    });

    scenario('the Collection opens on every tab', {}, async (p) => {
      await p.tap(MENU.collection, 800);
      for (const [i, x] of [84, 135, 186, 237].entries()) {
        await p.tap([x, 17]);
        await p.shot(`collection_${i}`);
      }
    });

    scenario('QUIT closes the table without a browser warning', {}, async (p) => {
      await p.tap(MENU.quit, 500);
      await p.shot('closed');
    });
  });
});

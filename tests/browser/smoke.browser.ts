import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { RunState } from '../../src/types';
import { DEVICES, launch, playTest, quit, type Player, type Saves } from './player';
import { ENTER_ENDLESS, FORGE, MENU, OPTIONS, PAUSE, SHOP, STAGE, START_RUN, STASH_GOLD, TABLE, collectButton, die, face, relic } from './spots';
import * as states from './states';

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

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));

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
      expect([run.schemaVersion, run.phase]).toEqual([3, 'stage']);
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

    scenario('row 5 opens HOW TO PLAY on web without warnings; Esc and GOT IT close it', {}, async (p) => {
      await p.tap(MENU.quit, 500);
      await p.shot('how_to_play');
      await p.key('Escape', 500);
      await p.tap(MENU.quit, 500);
      // GOT IT closes the help overlay and returns to the Main Menu.
      await p.tap([214, 157], 500);
      await p.tap(MENU.options, 500);
      await p.shot('menu_after_how_to_play');
      await p.tap(OPTIONS.done, 500);
    });
  });
});

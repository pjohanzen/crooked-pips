import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { BOSS_ORDER } from '../../src/engine/catalog';
import { dailyKey, dailySetup, previousDay } from '../../src/engine/dailyRun';
import type { DailyRunState } from '../../src/types';
import { DEVICES, launch, playTest, quit, type Player, type Saves, type Spot } from './player';
import { ENTER_ENDLESS, FORGE, MENU, SHOP, STAGE, START_RUN, TABLE, face } from './spots';
import * as states from './states';
import * as v25 from './v25MenusStates';

const url = inject('gameUrl');
// Not 30 s: on a computer that builds and tests elsewhere, closing the browser alone took that long.
beforeAll(() => launch().then(() => undefined), 120_000);
afterAll(quit, 120_000);

const CARD = (i: number): Spot => [52 + i * 72, 56];
const PAGE = { prev: [10, 56], next: [310, 56] } satisfies Record<string, Spot>;
const STAKE_CURSED: Spot = [285, 108];
const SEED_FIELD: Spot = [107, 165];
const DAILY_BUTTON: Spot = [54, 89];
const PAUSE_GEAR: Spot = [310, 10];
const SAVE_QUIT: Spot = [160, 157];
const SUMMARY = { copy: [265, 133], retry: [83, 162], menu: [237, 162] } satisfies Record<string, Spot>;
const FINAL_RELIC = (i: number): Spot => [28 + i * 28, 128];
const STAGE_BOSS: Spot = [83, 110];
const SHOP_BOSS: Spot = [43, 154];

const daily = (p: Player): Promise<DailyRunState> =>
  p.page.evaluate(() => JSON.parse(localStorage.getItem('crooked-pips.profile') ?? '{}').daily);

/** Shows a tooltip: hovering with a mouse, a finger held down on touch. */
async function peek(p: Player, touch: boolean, spot: Spot, name: string): Promise<void> {
  if (!touch) {
    await p.hover(spot);
    await p.wait(350);
    await p.shot(name);
    return;
  }
  const pressing = p.tap(spot, 100, 700);
  await p.wait(500);
  await p.shot(name);
  await pressing;
}

const backToMenu = async (p: Player): Promise<void> => {
  await p.tap(PAUSE_GEAR, 250);
  await p.tap(SAVE_QUIT, 700);
};

describe.concurrent.each(DEVICES)('$name', (device) => {
  const scenario = (name: string, saves: Saves, play: (p: Player) => Promise<void>): void =>
    it(name, () => playTest(device, url, saves, play));

  describe('new run', () => {
    scenario('stepper, key and swipe turn the page, and a swipe selects nothing', { profile: v25.profileWith([], true) }, async (p) => {
      const deckAfter = async (turn: () => Promise<void>): Promise<string> => {
        await p.tap(MENU.play, 700);
        await turn();
        await p.tap(START_RUN, 700);
        const { deck } = await p.run();
        await backToMenu(p);
        return deck;
      };
      expect(await deckAfter(async () => {
        await p.tap(PAGE.next);
        await p.shot('decks_page2_open');
        await p.tap(CARD(0));
        await p.shot('deck_forger');
      })).toBe('the_forger');
      expect(await deckAfter(async () => {
        await p.key('e');
        await p.key('e');
        await p.tap(CARD(1));
        await p.shot('deck_six_shooter');
      })).toBe('six_shooter');
      expect(await deckAfter(async () => {
        await p.drag([200, 60], [120, 66]);
        await p.tap(CARD(2));
        await p.shot('deck_high_roller');
      })).toBe('high_roller');
      // Within one card, straight down, and there and back: the first deck stays selected.
      expect(await deckAfter(async () => {
        await p.drag([148, 40], [150, 85]);
        await p.drag([150, 60], [110, 60]);
        await p.drag([110, 60], [150, 60]);
      })).toBe('street_hustler');
      expect(await deckAfter(async () => {
        await p.key('e');
        await p.key('q');
        await p.key('q');
        await p.tap(CARD(1));
      })).toBe('heavy_metal');
    });

    scenario('a locked deck shows how to open it and never starts', { profile: v25.profileWith([]) }, async (p) => {
      await p.tap(MENU.play, 700);
      await p.tap(PAGE.next);
      for (const i of [0, 1, 2]) {
        await p.tap(CARD(i));
        await p.shot(`locked_${i}`);
        await p.tap(START_RUN);
        await p.key('Enter');
        await p.key(' ');
      }
      await peek(p, device.touch, START_RUN, 'locked_tip');
      for (let i = 0; i < 9; i++) {
        await p.key('Tab', 60);
        if (i === 4) await p.shot('locked_keyboard');
      }
      await p.tap(CARD(1));
      await p.key('ArrowDown', 80);
      await p.key('ArrowRight', 80);
      await p.key('Enter');
      await p.wait(500);
      expect(await p.hasRun()).toBe(false);
    });

    scenario('the keyboard reaches the second page and starts a deck from it', { profile: v25.profileWith(['four_faces']) }, async (p) => {
      await p.key('Enter', 700);
      for (let i = 0; i < 4; i++) await p.key('ArrowRight', 100);
      await p.shot('keyboard_stepper');
      await p.key('Enter', 150);
      await p.key('Enter', 150);
      await p.shot('keyboard_page2');
      // START RUN comes last, so one step back from the first card.
      await p.key('Shift+Tab', 150);
      await p.key('Enter', 900);
      expect((await p.run()).deck).toBe('the_forger');
    });
  });

  describe('daily', () => {
    const today = dailyKey(new Date());

    scenario('from the menu to the table, a bust goes on record, RETRY deals the same run', { profile: v25.profileWith([]) }, async (p) => {
      await p.shot('menu_daily_new');
      await p.tap(DAILY_BUTTON, 700);
      await p.shot('daily_selected');
      // Neither its stake nor its seed can be changed.
      await p.tap(STAKE_CURSED);
      await p.tap(SEED_FIELD);
      await p.page.keyboard.type('OTHER');
      await p.tap(START_RUN, 800);
      const run = await p.run();
      expect(run).toMatchObject({ ...dailySetup(today), daily: today, phase: 'stage' });
      expect(run.relicPool).toHaveLength(30);

      await p.tap(STAGE.play, 900);
      await p.key('r', 500);
      const table = await p.until((r) => r.rolled);
      await p.reload({ run: { ...table, handsLeft: 1, goal: 1e9 } });
      await p.tap(TABLE.keep, 4500);
      await p.shot('daily_bust');
      expect((await daily(p)).records[0]).toMatchObject({ date: today, attempts: 1, roundReached: 1, cleared: false });

      await p.tap(SUMMARY.retry, 900);
      expect(await p.run()).toEqual(run);
      await backToMenu(p);
      await p.shot('menu_daily_played');
    });

    const cleared = [v25.record(today, { cleared: true, bestScore: 999_900_000, roundReached: 26 }), v25.record(previousDay(today))];
    scenario('a cleared day and a streak show everywhere', { profile: v25.profileWith([], false, cleared, 12) }, async (p) => {
      await p.shot('menu_daily_cleared');
      await p.key('ArrowLeft');
      await p.shot('menu_daily_focus');
      await p.key('ArrowRight');
      await p.key('ArrowLeft');
      await p.key('Enter', 700);
      await p.shot('daily_cleared');
      await p.key('Escape', 700);
      await p.tap(MENU.collection, 700);
      await p.tap([237, 17]);
      await p.shot('stats');
    });

    scenario('after midnight the card and the run move to the new day together', { profile: v25.profileWith([]) }, async (p) => {
      await p.page.clock.setFixedTime(new Date(2026, 11, 31, 23, 59, 58));
      await p.tap(DAILY_BUTTON, 700);
      await p.shot('daily_dec31');
      await p.page.clock.setFixedTime(new Date(2027, 0, 1, 0, 0, 1));
      await p.wait(100);
      await p.shot('daily_jan1');
      await p.tap(START_RUN, 700);
      expect(await p.run()).toMatchObject({ ...dailySetup('2027-01-01'), daily: '2027-01-01' });
    });
  });

  describe('bosses ahead', () => {
    scenario('the stage names the next boss, also in Endless', { run: v25.stage(1) }, async (p) => {
      await p.shot('stage_r1');
      await peek(p, device.touch, STAGE_BOSS, 'stage_r1_tip');
      await p.key('ArrowUp');
      await p.wait(300);
      await p.shot('stage_r1_focus');
      await p.reload({ run: { ...v25.stage(9), won: true } });
      await p.shot('stage_r9');
    });

    scenario('all ten rules fit the stage of a boss on Cursed Stake', { run: v25.withBoss(v25.stage(4, 'cursed'), BOSS_ORDER[0]!) }, async (p) => {
      for (const [i, rule] of BOSS_ORDER.entries()) {
        if (i > 0) await p.reload({ run: v25.withBoss(v25.stage(4, 'cursed'), rule) });
        await p.shot(`stage_boss_${i}`);
      }
    });

    scenario('the shop always shows the boss to come', { run: v25.withBoss(v25.shopAfter(1), 'boss_silenced_high') }, async (p) => {
      await p.shot('shop_boss_far');
      await peek(p, device.touch, SHOP_BOSS, 'shop_boss_far_tip');
      await p.reload({ run: v25.withBoss(v25.shopAfter(2), 'boss_odd_ban') });
      await p.shot('shop_boss_far_short');
      await p.reload({ run: v25.withBoss(v25.shopAfter(3), 'boss_silenced_high') });
      await p.shot('shop_boss_next');
      await p.reload({ run: v25.shopAfter(98, 'street_hustler', { won: true }) });
      await p.shot('shop_boss_endless');
    });
  });

  describe('forge', () => {
    scenario('The Forger works once for free, then pays', { run: v25.shopAfter(1, 'the_forger') }, async (p) => {
      const { gold } = await p.run();
      await p.shot('shop_free_forge');
      await p.tap(SHOP.forge, 400);
      await p.shot('forge_free');
      await p.tap(face(0));
      await p.tap(FORGE.value6);
      await p.tap(FORGE.pay, 900);
      const first = await p.run();
      expect([first.gold, first.forge]).toEqual([gold, null]);
      await p.shot('forge_paid');
      // Still open: the next job costs its normal price.
      await p.tap(face(1));
      await p.tap(FORGE.value6);
      await p.tap(FORGE.pay, 500);
      expect((await p.run()).gold).toBe(gold - 4);
      await p.tap(FORGE.done, 1200);
      await p.shot('shop_forge_used');
    });

    scenario('a feat that opens a relic and a deck announces both', { run: v25.almostFourFaces(), profile: v25.profileWith([]) }, async (p) => {
      await p.tap(SHOP.forge, 400);
      await p.tap(face(2));
      await p.tap(FORGE.value6);
      await p.tap(FORGE.pay, 700);
      await p.shot('toast_relic');
      await p.wait(2600);
      await p.shot('toast_deck');
      expect((await p.profile()).meta.feats).toContain('four_faces');
    });
  });

  describe('summary', () => {
    scenario('no relics, and a click only skips the counting', { run: { ...states.losingTable(), goal: 999_999 } }, async (p) => {
      await p.tap(TABLE.keep, 300);
      for (let i = 0; i < 60 && (await p.hasRun()); i++) await p.wait(100);
      for (let i = 0; i < 12; i++) await p.tap(SUMMARY.retry, 150);
      // Hurrying through never restarts more than once the screen is complete.
      await p.wait(700);
      expect((await p.run()).round).toBe(1);
    });

    scenario('a bust without relics', { run: states.losingTable() }, async (p) => {
      await p.tap(TABLE.keep, 4500);
      await p.shot('bust_no_relics');
      await p.tap(SUMMARY.menu, 700);
      expect(await p.hasRun()).toBe(false);
    });

    scenario('a win with seven relics and the largest numbers', { run: v25.fullVictory('2026-12-24') }, async (p) => {
      await p.tap(TABLE.keep, 7000);
      await p.shot('victory_daily_full');
      await peek(p, device.touch, FINAL_RELIC(3), 'victory_relic_tip');
      await p.tap(ENTER_ENDLESS, 900);
      expect(await p.run()).toMatchObject({ phase: 'shop', won: true, daily: '2026-12-24' });
    });

    scenario('COPY SEED works with, without and against the clipboard', { run: states.losingTable() }, async (p) => {
      const { seed } = await p.run();
      await p.tap(TABLE.keep, 4500);
      const setup = (mode: 'works' | 'refused' | 'missing', command: boolean): Promise<void> =>
        p.page.evaluate(
          ([m, ok]) => {
            document.title = '';
            const writeText = (text: string): Promise<void> => {
              if (m === 'refused') return Promise.reject(new DOMException('No', 'NotAllowedError'));
              document.title = `api:${text}`;
              return Promise.resolve();
            };
            Object.defineProperty(navigator, 'clipboard', { value: m === 'missing' ? undefined : { writeText }, configurable: true });
            document.execCommand = () => {
              const area = document.activeElement as HTMLTextAreaElement;
              document.title = `command:${area.value.slice(area.selectionStart, area.selectionEnd)}`;
              return ok;
            };
          },
          [mode, command] as const,
        );
      await setup('works', true);
      await p.tap(SUMMARY.copy, 100);
      await p.shot('copied');
      expect(await p.page.title()).toBe(`api:${seed}`);
      await p.wait(1100);
      await p.shot('copied_after');
      await setup('refused', true);
      await p.tap(SUMMARY.copy, 100);
      expect(await p.page.title()).toBe(`command:${seed}`);
      await setup('missing', false);
      await p.tap(SUMMARY.copy, 100);
      await p.shot('copy_failed');
      expect(await p.page.title()).toBe(`command:${seed}`);
      expect(await p.page.locator('textarea').count()).toBe(0);
    });

    scenario('COPY SEED in a frame that forbids the clipboard logs nothing', { run: states.losingTable() }, async (p) => {
      // Another host than the game's, as on itch.io.
      const outer = new URL('frame.html', url.replace('localhost', '127.0.0.1')).href;
      const body = `<style>*{margin:0;border:0}</style><iframe src="${url}" style="position:fixed;width:100%;height:100%"></iframe>`;
      await p.page.route(outer, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><link rel="icon" href="data:,">${body}` }));
      await p.page.goto(outer, { waitUntil: 'networkidle' });
      await p.wait(1500);
      await p.tap([160, 108], 1200);
      await p.tap(TABLE.keep, 5000);
      const game = p.page.frames()[1]!;
      await game.evaluate(() => {
        const command = document.execCommand.bind(document);
        document.execCommand = (name) => {
          document.title = String(command(name));
          return document.title === 'true';
        };
      });
      await p.tap(SUMMARY.copy, 150);
      await p.shot('copied_in_frame');
      expect(await game.evaluate(() => document.title)).toBe('true');
    });
  });
});

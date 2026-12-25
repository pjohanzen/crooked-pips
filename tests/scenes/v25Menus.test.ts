import { describe, expect, it, vi } from 'vitest';
import { stripCodes } from '../../src/assets/bitmapFont';
import { DECKS, DECK_ORDER, HANDS, HAND_ORDER, RELIC_ORDER, STAKES, STAKE_ORDER } from '../../src/engine/catalog';
import { dailySetup } from '../../src/engine/dailyRun';
import { createRun } from '../../src/engine/runMachine';
import { formatCompact } from '../../src/render/numberFormat';
import { ToastOverlay, type ToastItem } from '../../src/render/toastOverlay';
import { defaultProfile } from '../../src/save/storage';
import { dailyStatus, longDate, shortDate } from '../../src/scenes/dailyText';
import { quickRestart, startDaily } from '../../src/scenes/flow';
import { Game } from '../../src/scenes/game';
import type { DailyRunState, FeatId, RunState } from '../../src/types';

const measure = (text: string): number => Math.max(0, stripCodes(text).length * 6 - 1);

/** The real `Game` without a screen, plus everything it would have announced. */
function headless(feats: FeatId[] = [], unlockAll = false) {
  const none = undefined as never;
  const profile = defaultProfile();
  profile.meta = { feats, unlockAll };
  const audio = { play: vi.fn() } as unknown as Game['audio'];
  const saved: RunState[] = [];
  const save = { saveRun: (run: RunState) => saved.push(run), saveProfile: vi.fn() } as unknown as Game['save'];
  const game = new Game(none, none, none, none, none, none, none, audio, save, none, profile);
  game.scenes = { go: vi.fn() } as unknown as Game['scenes'];
  const toasts: ToastItem[] = [];
  vi.spyOn(ToastOverlay.prototype, 'push').mockImplementation((toast) => void toasts.push(toast));
  return { game, saved, titles: () => toasts.map((t) => t.title) };
}

const rich = (): RunState => ({ ...createRun({ seed: 'TOASTS01', deck: 'street_hustler', stake: 'ivory' }), gold: 40 });

describe('a feat that opens a deck', () => {
  it('announces the relic and then the deck, once', () => {
    const { game, titles } = headless();
    game.commit(rich());
    expect(titles()).toEqual(['UNLOCKED: TAX HAVEN', 'NEW DECK: HIGH ROLLER']);
    game.commit(rich());
    expect(titles()).toHaveLength(2);
  });

  it('says nothing about the deck when UNLOCK ALL had opened it', () => {
    const { game, titles } = headless([], true);
    game.commit(rich());
    expect(titles()).toEqual(['UNLOCKED: TAX HAVEN']);
  });

  it('says nothing about a deck another feat had opened', () => {
    const { game, titles } = headless(['win_mint']);
    const won: RunState = { ...createRun({ seed: 'TOASTS02', deck: 'street_hustler', stake: 'gold' }), won: true };
    game.commit(won);
    expect(titles()).toEqual(['UNLOCKED: STEEL PRESS']);
  });

  it('fits the title of every deck in a toast', () => {
    for (const deck of DECK_ORDER) expect(measure(`NEW DECK: ${DECKS[deck].name}`)).toBeLessThanOrEqual(160);
  });
});

describe('starting and repeating a Daily', () => {
  it('deals the day whatever is unlocked, and restarts the very same run', () => {
    const { game, saved } = headless();
    startDaily(game, '2026-03-01');
    expect(saved[0]).toMatchObject({ ...dailySetup('2026-03-01'), daily: '2026-03-01', relicPool: [...RELIC_ORDER] });
    quickRestart(game, { ...saved[0]!, round: 6, gold: 99 });
    expect(saved[1]).toEqual(saved[0]);
  });

  it('still restarts an ordinary run with a new seed', () => {
    const { game, saved } = headless();
    const run = createRun({ seed: 'ORDINARY', deck: 'glass_cannon', stake: 'mint' });
    quickRestart(game, run);
    expect(saved[0]).toMatchObject({ deck: 'glass_cannon', stake: 'mint', daily: null, round: 1 });
    expect(saved[0]!.seed).not.toBe(run.seed);
  });
});

describe('Daily texts', () => {
  it('writes dates without a time zone moving them', () => {
    expect([shortDate('2026-12-04'), longDate('2027-01-31')]).toEqual(['Dec 4', 'Jan 31, 2027']);
  });

  it('shows the state of today, and a streak from two days on', () => {
    const today = '2026-12-24';
    const day = { date: today, bestScore: 12_430, cleared: false, roundReached: 5, attempts: 1 };
    const texts = (daily: DailyRunState): string[] => dailyStatus(daily, today).map((line) => line.text);
    expect(texts({ records: [], dailyStreak: 0, lastPlayed: null })).toEqual(['Not played yet']);
    expect(texts({ records: [day], dailyStreak: 1, lastPlayed: today })).toEqual(['Best 12.4K']);
    expect(texts({ records: [{ ...day, cleared: true }], dailyStreak: 3, lastPlayed: today })).toEqual(['Cleared', 'Streak 3']);
    expect(texts({ records: [], dailyStreak: 4, lastPlayed: '2026-12-22' })).toEqual(['Not played yet']);
  });
});

describe('text fits', () => {
  const HUGE = ['999.9M', formatCompact(999_900_000), formatCompact(9.9e62)];

  it('summary rows keep label, hand and value apart', () => {
    expect(16 + measure('Audits survived')).toBeLessThan(116 - 4);
    for (const rank of HAND_ORDER) {
      for (const value of [...HUGE, '×9,999']) {
        expect(116 + measure(HANDS[rank].name), rank).toBeLessThan(304 - measure(value) - 4);
      }
    }
  });

  it('summary head stays between the two players', () => {
    const room = 256 - 64;
    for (const deck of DECK_ORDER) {
      for (const stake of STAKE_ORDER) {
        expect(measure(`${DECKS[deck].name} · ${STAKES[stake].name.split(' ')[0]}`)).toBeLessThanOrEqual(room);
      }
    }
    expect(measure('Round 101 · 9.9E62 of 9.9E62')).toBeLessThanOrEqual(room);
    expect(measure(`DAILY · ${longDate('2026-12-24')}`)).toBeLessThanOrEqual(room);
  });

  it('summary buttons keep their margins', () => {
    for (const [label, w] of [['ENTER ENDLESS (ROUND 9)', 148], ['QUICK RESTART', 88], ['RETRY DAILY', 88], ['MAIN MENU', 62], ['COPY SEED', 78], ['COPY FAILED', 78]] as const) {
      expect(measure(label), label).toBeLessThanOrEqual(w - 8);
    }
    expect(measure('SEED WWWWWWWW')).toBeLessThanOrEqual(78);
  });

  it('New Run cards, locked panel and stage preview hold their longest lines', () => {
    for (const line of ['1 free', 'forge', '3 hands', 'Not yet', 'played', 'Round 101', ...HUGE]) expect(measure(line), line).toBeLessThanOrEqual(54);
    for (const deck of DECK_ORDER) {
      expect(41 + measure(DECKS[deck].unlock?.text ?? ''), deck).toBeLessThanOrEqual(293);
      expect(measure(DECKS[deck].text), deck).toBeLessThanOrEqual(2 * 240);
    }
    expect(155 + measure('Cursed')).toBeLessThan(195);
    expect(293 - measure('Streak 9,999')).toBeGreaterThan(213);
    expect(measure('NEXT BOSS: ROUND 101')).toBeLessThanOrEqual(136);
    expect(measure('BOSS R101')).toBeLessThanOrEqual(58);
    expect(measure('Not played yet')).toBeLessThanOrEqual(88);
  });
});

import { describe, expect, it } from 'vitest';
import { cheatBlocker } from '../../src/engine/cheats';
import {
  AUDIT_GOAL_MULT,
  BRIBE_COST,
  BRIBE_POUCH_COST,
  BRIBE_VENT,
  HEAT_AUDIT,
  HEAT_AUDIT_RESET,
  HEAT_BLAZING,
  HEAT_CHEAT_GAIN,
  HEAT_CLEAR_CAP,
  HEAT_HONEST_VENT,
  HEAT_HOT,
  HEAT_SINK_VENT,
  STASH_GOLD,
  bribe,
  bribeBlocker,
  bribeCost,
  claimStash,
  createHeat,
  endRoundHeat,
  heatFromCheat,
  heatFromHand,
  heatMult,
  heatTier,
  startRoundHeat,
} from '../../src/engine/heat';
import { Rng } from '../../src/engine/rng';
import { applyAction } from '../../src/engine/runMachine';
import type { AuditKind, GameEvent, RunAction, RunState } from '../../src/types';
import { dice, ivory, relics, rolledRun, run } from '../helpers';

describe('heat rules', () => {
  describe('tiers and multipliers', () => {
    it('matches tier and multiplier boundaries at 49/50/79/80/100', () => {
      expect(heatTier(0)).toBe('cool');
      expect(heatTier(49)).toBe('cool');
      expect(heatTier(49.9)).toBe('cool');
      expect(heatTier(HEAT_HOT)).toBe('hot');
      expect(heatTier(79)).toBe('hot');
      expect(heatTier(79.99)).toBe('hot');
      expect(heatTier(HEAT_BLAZING)).toBe('blazing');
      expect(heatTier(HEAT_AUDIT)).toBe('blazing');

      expect(heatMult(49.9)).toBe(1);
      expect(heatMult(50)).toBe(1.5);
      expect(heatMult(79.99)).toBe(1.5);
      expect(heatMult(80)).toBe(2.5);
      expect(heatMult(100)).toBe(2.5);
    });
  });

  describe('heatFromCheat and Cursed Stake scaling', () => {
    it('raises Heat by 18 on Ivory Stake and 22.5 on Cursed Stake', () => {
      const ivory = run();
      const e1 = heatFromCheat(ivory, new Rng(1));
      expect(ivory.heat.value).toBe(HEAT_CHEAT_GAIN);
      expect(ivory.heat.cheatsThisHand).toBe(1);
      expect(e1).toEqual([{ type: 'heat', from: 0, to: 18, reason: 'cheat' }]);

      const cursed = run({ stake: 'cursed' });
      const e2 = heatFromCheat(cursed, new Rng(1));
      expect(cursed.heat.value).toBe(22.5);
      expect(e2).toEqual([{ type: 'heat', from: 0, to: 22.5, reason: 'cheat' }]);
    });
  });

  describe('heatFromHand', () => {
    it('adds 6 per modified face and 10 once for triggers >= 5 or overkill', () => {
      const state = run();
      const events = heatFromHand(
        state,
        { modifiedFaces: 2, triggers: 6, overkill: true, cleared: false },
        new Rng(1),
      );
      expect(state.heat.value).toBe(22);
      expect(events).toEqual([{ type: 'heat', from: 0, to: 22, reason: 'score' }]);
    });

    it('vents 15 on an honest hand with no cheats or modified faces and resets cheatsThisHand', () => {
      const state = run({ heat: { ...createHeat(), value: 30 } });
      const events = heatFromHand(
        state,
        { modifiedFaces: 0, triggers: 2, overkill: false, cleared: false },
        new Rng(1),
      );
      expect(state.heat.value).toBe(30 - HEAT_HONEST_VENT);
      expect(events).toEqual([{ type: 'heat', from: 30, to: 15, reason: 'honest' }]);

      // At 0, venting emits no event.
      state.heat.value = 0;
      expect(
        heatFromHand(
          state,
          { modifiedFaces: 0, triggers: 1, overkill: false, cleared: false },
          new Rng(1),
        ),
      ).toEqual([]);

      // Playing a cheat blocks honest vent, then resets cheatsThisHand.
      state.heat.value = 30;
      state.heat.cheatsThisHand = 1;
      const cheatedEvents = heatFromHand(
        state,
        { modifiedFaces: 0, triggers: 1, overkill: false, cleared: false },
        new Rng(1),
      );
      expect(cheatedEvents).toEqual([]);
      expect(state.heat.value).toBe(30);
      expect(state.heat.cheatsThisHand).toBe(0);
    });

    it('nets a big honest hand into one smaller vent, so honest play never starts an audit', () => {
      const big = { modifiedFaces: 0, triggers: 7, overkill: true, cleared: false };
      const ivory = run({ heat: { ...createHeat(), value: 95 } });
      expect(heatFromHand(ivory, big, new Rng(1))).toEqual([
        { type: 'heat', from: 95, to: 90, reason: 'honest' },
      ]);
      const cursed = run({ stake: 'cursed', heat: { ...createHeat(), value: 95 } });
      heatFromHand(cursed, big, new Rng(1));
      expect(cursed.heat).toMatchObject({ value: 92.5, audit: null });
      expect(heatFromHand(run(), big, new Rng(1))).toEqual([]);
    });

    it('caps Heat at 99 on a clearing hand without starting an audit or using Heat Sink', () => {
      const state = run({
        relics: relics('heat_sink'),
        heat: { ...createHeat(), value: 92 },
      });
      const events = heatFromHand(
        state,
        { modifiedFaces: 2, triggers: 5, overkill: true, cleared: true },
        new Rng(7),
      );
      expect(state.heat.value).toBe(HEAT_CLEAR_CAP);
      expect(state.heat.audit).toBeNull();
      expect(state.heat.sinkUsed).toBe(false);
      expect(events).toEqual([{ type: 'heat', from: 92, to: 99, reason: 'score' }]);
    });

    it('leaves Heat at 100 on a clearing hand if an audit is already active', () => {
      const state = run({
        heat: { ...createHeat(), value: 100, audit: 'watched_hands' },
      });
      const events = heatFromHand(
        state,
        { modifiedFaces: 2, triggers: 5, overkill: true, cleared: true },
        new Rng(7),
      );
      expect(state.heat.value).toBe(100);
      expect(events).toEqual([]);
    });
  });

  describe('audits and Heat Sink', () => {
    it('absorbs the first audit with an active Heat Sink, then audits on the second 100', () => {
      const state = run({
        relics: relics('heat_sink'),
        heat: { ...createHeat(), value: 90 },
      });
      const absorbed = heatFromCheat(state, new Rng(12));
      expect(state.heat.sinkUsed).toBe(true);
      expect(state.heat.audit).toBeNull();
      expect(state.heat.value).toBe(HEAT_SINK_VENT);
      expect(absorbed).toEqual([
        { type: 'heat', from: 90, to: 100, reason: 'cheat' },
        { type: 'audit_absorbed' },
        { type: 'heat', from: 100, to: HEAT_SINK_VENT, reason: 'absorbed' },
      ]);

      // Reaching 100 again in the same round starts an audit.
      state.heat.value = 90;
      const audited = heatFromCheat(state, new Rng(12));
      expect(state.heat.audit).not.toBeNull();
      expect(audited.some((e) => e.type === 'audit')).toBe(true);
    });

    it('only triggers one audit per round even if Heat reaches 100 again', () => {
      const state = run({
        heat: { ...createHeat(), value: 90, audit: 'watched_hands' },
      });
      const events = heatFromCheat(state, new Rng(1));
      expect(state.heat.value).toBe(100);
      expect(events).toEqual([{ type: 'heat', from: 90, to: 100, reason: 'cheat' }]);
    });

    it('omits confiscated_relic when the player owns no relics and is deterministic per seed', () => {
      const seen = new Set<AuditKind>();
      for (let seed = 1; seed <= 40; seed++) {
        const s1 = run({ relics: [], heat: { ...createHeat(), value: 95 } });
        const s2 = run({ relics: [], heat: { ...createHeat(), value: 95 } });
        const e1 = heatFromCheat(s1, new Rng(seed));
        const e2 = heatFromCheat(s2, new Rng(seed));
        expect(e1).toEqual(e2);
        expect(s1.heat.audit).not.toBe('confiscated_relic');
        seen.add(s1.heat.audit!);
      }
      expect(seen).toEqual(new Set(['audited_goal', 'watched_hands']));
    });

    it('applies audited_goal, confiscated_relic, and watched_hands effects', () => {
      const seen = new Set<AuditKind>();
      for (let seed = 1; seed <= 60; seed++) {
        const state = run({
          goal: 1000,
          relics: relics('crown', 'scales'),
          heat: { ...createHeat(), value: 95 },
        });
        const events = heatFromCheat(state, new Rng(seed));
        const auditEvent = events.find((e) => e.type === 'audit');
        expect(auditEvent).toBeDefined();
        if (auditEvent?.type === 'audit') {
          seen.add(auditEvent.kind);
          if (auditEvent.kind === 'audited_goal') {
            expect(state.goal).toBe(Math.round(1000 * AUDIT_GOAL_MULT));
            expect(auditEvent.relicUid).toBeNull();
          } else if (auditEvent.kind === 'confiscated_relic') {
            const target = state.relics.find((r) => r.uid === auditEvent.relicUid);
            expect(target?.confiscated).toBe(true);
          } else {
            expect(auditEvent.relicUid).toBeNull();
          }
        }
      }
      expect(seen).toEqual(new Set(['audited_goal', 'confiscated_relic', 'watched_hands']));
    });
  });

  describe('bribes', () => {
    it('checks bribeCost and bribeBlocker reasons in order', () => {
      const shopState = run({ phase: 'shop', gold: 10, heat: { ...createHeat(), value: 50 } });
      expect(bribeBlocker(shopState)).toBe('Not now');

      const already = run({
        phase: 'playing',
        gold: 10,
        heat: { ...createHeat(), value: 50, bribed: true },
      });
      expect(bribeBlocker(already)).toBe('Already bribed');

      const broke = run({ phase: 'playing', gold: 2, heat: { ...createHeat(), value: 50 } });
      expect(bribeCost(broke)).toBe(BRIBE_COST);
      expect(bribeBlocker(broke)).toBe('Not enough gold');

      const withPouch = run({
        phase: 'playing',
        gold: 1,
        relics: relics('bribe_pouch'),
        heat: { ...createHeat(), value: 50 },
      });
      expect(bribeCost(withPouch)).toBe(BRIBE_POUCH_COST);
      expect(bribeBlocker(withPouch)).toBeNull();

      const cool = run({ phase: 'playing', gold: 10, heat: { ...createHeat(), value: 0 } });
      expect(bribeBlocker(cool)).toBe('No Heat to vent');
    });

    it('vents Heat by 35, spends gold, and blocks a second bribe in the same round', () => {
      const state = run({ phase: 'playing', gold: 5, heat: { ...createHeat(), value: 50 } });
      const events = bribe(state);
      expect(state.gold).toBe(2);
      expect(state.heat.bribed).toBe(true);
      expect(state.heat.value).toBe(50 - BRIBE_VENT);
      expect(events).toEqual([
        { type: 'bribed', cost: BRIBE_COST },
        { type: 'heat', from: 50, to: 15, reason: 'bribe' },
      ]);

      expect(bribe(state)).toEqual([{ type: 'denied', reason: 'Already bribed' }]);
    });
  });

  describe('round boundaries and High-Roller Stash', () => {
    it('startRoundHeat resets round flags and un-confiscates while preserving Heat value', () => {
      const owned = relics('crown');
      owned[0]!.confiscated = true;
      const state = run({
        relics: owned,
        heat: { value: 65, audit: 'confiscated_relic', bribed: true, sinkUsed: true, cheatsThisHand: 2 },
        stash: { relic: { id: 'scales', edition: 'gilded' } },
      });
      startRoundHeat(state);
      expect(state.heat).toEqual({
        value: 65,
        audit: null,
        bribed: false,
        sinkUsed: false,
        cheatsThisHand: 0,
      });
      expect(state.relics[0]!.confiscated).toBe(false);
      expect(state.stash).toBeNull();
    });

    it('endRoundHeat does nothing except un-confiscate when no audit is active', () => {
      const owned = relics('crown');
      owned[0]!.confiscated = true;
      const state = run({ relics: owned, heat: { ...createHeat(), value: 70 } });
      expect(endRoundHeat(state, ['scales'], new Rng(1))).toEqual([]);
      expect(state.relics[0]!.confiscated).toBe(false);
      expect(state.heat.value).toBe(70);
      expect(state.stash).toBeNull();
    });

    it('endRoundHeat resets Heat to 25, increments auditsSurvived, and opens stash', () => {
      const owned = relics('crown');
      owned[0]!.confiscated = true;
      const state = run({
        relics: owned,
        heat: { ...createHeat(), value: 100, audit: 'confiscated_relic' },
      });
      const events = endRoundHeat(state, ['scales', 'magnet'], new Rng(5));
      expect(state.relics[0]!.confiscated).toBe(false);
      expect(state.heat.audit).toBeNull();
      expect(state.heat.value).toBe(HEAT_AUDIT_RESET);
      expect(state.stats.auditsSurvived).toBe(1);
      expect(state.stash?.relic?.id).toMatch(/^(scales|magnet)$/);
      expect(state.stash?.relic?.edition).toMatch(/^(paradox|gilded)$/);
      expect(events).toEqual([
        { type: 'heat', from: 100, to: HEAT_AUDIT_RESET, reason: 'reset' },
        { type: 'stash_opened' },
      ]);

      // Empty pool produces a gold-only stash.
      const emptyPoolState = run({ heat: { ...createHeat(), value: 100, audit: 'watched_hands' } });
      endRoundHeat(emptyPoolState, [], new Rng(5));
      expect(emptyPoolState.stash).toEqual({ relic: null });
    });

    it('claimStash pays gold or grants the relic and enforces blockers', () => {
      const empty = run();
      expect(claimStash(empty, 'gold')).toEqual([{ type: 'denied', reason: 'No stash' }]);

      const goldRun = run({ gold: 4, stash: { relic: null } });
      expect(claimStash(goldRun, 'relic')).toEqual([{ type: 'denied', reason: 'No relic here' }]);
      expect(claimStash(goldRun, 'gold')).toEqual([{ type: 'stash_claimed', choice: 'gold' }]);
      expect(goldRun.gold).toBe(4 + STASH_GOLD);
      expect(goldRun.stats.goldEarned).toBe(STASH_GOLD);
      expect(goldRun.stash).toBeNull();

      const fullRun = run({
        relics: relics('crown', 'scales', 'magnet', 'padlock', 'clover'),
        stash: { relic: { id: 'hourglass', edition: 'paradox' } },
      });
      expect(claimStash(fullRun, 'relic')).toEqual([
        { type: 'denied', reason: 'Relic slots full' },
      ]);
      expect(fullRun.stash).not.toBeNull();

      const openRun = run({
        relics: relics('crown'),
        nextRelicUid: 2,
        stash: { relic: { id: 'hourglass', edition: 'gilded' } },
      });
      expect(claimStash(openRun, 'relic')).toEqual([{ type: 'stash_claimed', choice: 'relic' }]);
      expect(openRun.relics).toHaveLength(2);
      expect(openRun.relics[1]).toMatchObject({ uid: 2, id: 'hourglass', edition: 'gilded' });
      expect(openRun.nextRelicUid).toBe(3);
      expect(openRun.stash).toBeNull();
    });
  });
});

describe('heat through a played round', () => {
  const act = (state: RunState, action: RunAction) => applyAction(state, action);
  const heat = (value: number, patch: Partial<RunState['heat']> = {}): RunState['heat'] => ({
    ...createHeat(),
    value,
    ...patch,
  });
  const types = (events: GameEvent[]) => events.map((e) => e.type);
  /** A run about to use a Mercury Vial that takes Heat from 90 to 100. */
  const onTheEdge = (seed: number, patch: Partial<RunState> = {}): RunState => {
    const base = rolledRun(ivory(2, 2, 5), {
      goal: 1000,
      cheats: ['mercury_vial', 'mercury_vial'],
      heat: heat(90),
      ...patch,
    });
    return { ...base, rng: { ...base.rng, boss: seed } };
  };
  const cheat: RunAction = { type: 'USE_CHEAT', slot: 0, dieId: 3, delta: 1 };
  /** Keeps trying seeds until the audit picks the wanted complication. */
  const auditedWith = (kind: AuditKind, patch: Partial<RunState> = {}): RunState => {
    for (let seed = 1; seed < 200; seed++) {
      const { state } = act(onTheEdge(seed, patch), cheat);
      if (state.heat.audit === kind) return state;
    }
    throw new Error(`No seed picked ${kind}`);
  };

  it('a cheat adds 18, a scored sculpted face 6, and an honest hand takes 15 off', () => {
    let state = rolledRun(ivory(2, 2, 5), { goal: 1e9, cheats: ['mercury_vial'], heat: heat(20) });
    state = act(state, cheat).state;
    expect(state.heat.value).toBe(38);
    // The hand after a cheat is not honest, so Heat stays.
    state = act(state, { type: 'KEEP' }).state;
    expect(state.heat.value).toBe(38);
    state = act({ ...state, dice: ivory(2, 2, 5), rolled: true }, { type: 'KEEP' }).state;
    expect(state.heat.value).toBe(23);

    const carved = ivory(2, 2, 5);
    carved[0]!.faces[0] = { value: 2, weight: 1 };
    carved[0]!.slot = 0;
    const scored = act(rolledRun(carved, { goal: 1e9, heat: heat(20) }), { type: 'KEEP' }).state;
    expect(scored.heat.value).toBe(26);
  });

  it.each([
    [49, 1],
    [50, 1.5],
    [79, 1.5],
    [80, 2.5],
  ])('at %i Heat the hand scores ×%d', (value, mult) => {
    const score = (at: number) => {
      const [first] = act(rolledRun(ivory(6, 6), { goal: 1e9, heat: heat(at) }), { type: 'KEEP' }).events;
      if (first?.type !== 'scored') throw new Error('KEEP did not score');
      return first.result;
    };
    const cool = score(0);
    expect(score(value).total).toBe(Math.floor(cool.pips * cool.mult * mult));
  });

  it('pays $2 more for clearing at Blazing, and nothing more at Hot', () => {
    const clearAt = (value: number) =>
      act(rolledRun(ivory(6, 6), { goal: 10, heat: heat(value) }), { type: 'KEEP' }).state.payout;
    expect(clearAt(80)?.blazing).toBe(2);
    expect(clearAt(79)?.blazing).toBe(0);
  });

  it('the audit strikes the moment a cheat brings Heat to 100, the same way for the same seed', () => {
    const { state, events } = act(onTheEdge(5), cheat);
    expect(state.phase).toBe('playing');
    expect(state.heat.value).toBe(100);
    expect(types(events)).toContain('audit');
    expect(act(onTheEdge(5), cheat)).toEqual({ state, events });
  });

  it('Audited Goal raises the goal by a quarter', () => {
    expect(auditedWith('audited_goal').goal).toBe(1250);
  });

  it('Watched Hands stops cheats until the round is over', () => {
    const state = auditedWith('watched_hands');
    expect(state.cheats).toEqual(['mercury_vial']);
    expect(cheatBlocker(state, 'mercury_vial')).not.toBeNull();
    const again = act(state, cheat);
    expect(types(again.events)).toEqual(['denied']);
    expect(again.state).toBe(state);
  });

  it('a Confiscated Relic does nothing until the round is cleared', () => {
    const state = auditedWith('confiscated_relic', { relics: relics('crown') });
    expect(state.relics[0]!.confiscated).toBe(true);
    const kept = act({ ...state, dice: ivory(6, 6), goal: 10 }, { type: 'KEEP' });
    const [first] = kept.events;
    expect(first?.type === 'scored' && first.result.steps.some((s) => s.source.kind === 'relic')).toBe(false);
    expect(kept.state.relics[0]!.confiscated).toBe(false);
  });

  it('surviving an audit resets Heat to 25 and holds the payout until the stash is claimed', () => {
    const audited = { ...auditedWith('audited_goal'), dice: ivory(6, 6), goal: 10 };
    const cleared = act(audited, { type: 'KEEP' });
    expect(types(cleared.events)).toContain('stash_opened');
    expect(cleared.state).toMatchObject({ phase: 'round_clear', heat: { value: 25, audit: null } });
    expect(['paradox', 'gilded']).toContain(cleared.state.stash?.relic?.edition);
    expect(types(act(cleared.state, { type: 'COLLECT' }).events)).toEqual(['denied']);

    const { gold, relics: owned } = cleared.state;
    const paid = act(cleared.state, { type: 'CLAIM_STASH', choice: 'gold' }).state;
    expect(paid.gold).toBe(gold + STASH_GOLD);
    expect(act(paid, { type: 'COLLECT' }).state.phase).toBe('shop');

    const armed = act(cleared.state, { type: 'CLAIM_STASH', choice: 'relic' }).state;
    expect(armed.gold).toBe(gold);
    expect(armed.relics).toHaveLength(owned.length + 1);
    expect(armed.relics.at(-1)).toMatchObject({ id: cleared.state.stash?.relic?.id });
  });

  it('Heat Sink takes the first audit of a round', () => {
    const { state, events } = act(onTheEdge(5, { relics: relics('heat_sink') }), cheat);
    expect(types(events)).toContain('audit_absorbed');
    expect(state.heat).toMatchObject({ value: HEAT_SINK_VENT, audit: null, sinkUsed: true });
  });

  it('a bribe costs $3, or $1 with the pouch, once per round', () => {
    const state = rolledRun(ivory(2, 2), { gold: 10, heat: heat(60) });
    const bribed = act(state, { type: 'BRIBE' }).state;
    expect(bribed).toMatchObject({ gold: 7, heat: { value: 25, bribed: true } });
    expect(types(act(bribed, { type: 'BRIBE' }).events)).toEqual(['denied']);
    expect(act({ ...state, relics: relics('bribe_pouch') }, { type: 'BRIBE' }).state.gold).toBe(9);
  });

  it('Heat carries into the next round, which can be bribed again', () => {
    const cleared = act(
      rolledRun(dice('steel:6', 'steel:6'), { goal: 10, heat: heat(70, { bribed: true }) }),
      { type: 'KEEP' },
    ).state;
    let state = act(cleared, { type: 'COLLECT' }).state;
    state = act(state, { type: 'NEXT_ROUND' }).state;
    state = act(state, { type: 'PLAY_ROUND' }).state;
    expect(state.round).toBe(2);
    expect(state.heat.value).toBe(cleared.heat.value);
    expect(state.heat.value).toBeGreaterThan(0);
    expect(state.heat.bribed).toBe(false);
  });
});

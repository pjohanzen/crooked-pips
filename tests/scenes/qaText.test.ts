import { describe, expect, it } from 'vitest';
import { LINE_HEIGHT, stripCodes } from '../../src/assets/bitmapFont';
import {
  BOSSES,
  CHEATS,
  CHEAT_ORDER,
  DECKS,
  DECK_ORDER,
  EDITION_ORDER,
  HANDS,
  HAND_ORDER,
  MATERIALS,
  MATERIAL_ORDER,
  MAX_HAND_LEVEL,
  RELICS,
  RELIC_ORDER,
  STAKES,
  STAKE_ORDER,
  TAGS,
  TAG_ORDER,
  handBase,
} from '../../src/engine/catalog';
import { createDie, hexDie } from '../../src/engine/dice';
import { FORGE_COST, applyForge, faceOdds } from '../../src/engine/diceForge';
import {
  BRIBE_COST,
  BRIBE_VENT,
  HEAT_AUDIT,
  HEAT_BIG_HAND_GAIN,
  HEAT_BLAZING,
  HEAT_CHEAT_GAIN,
  HEAT_HONEST_VENT,
  HEAT_HOT,
  HEAT_MODIFIED_FACE_GAIN,
  HEAT_MULT_BLAZING,
  HEAT_MULT_HOT,
  STASH_GOLD,
} from '../../src/engine/heat';
import { FEATS, FEAT_ORDER } from '../../src/engine/metaProfile';
import { createRelic } from '../../src/engine/relics';
import { createRun } from '../../src/engine/runMachine';
import { formatMult } from '../../src/engine/scoring';
import { VIEW_H, VIEW_W } from '../../src/render/canvasHost';
import { formatCompact } from '../../src/render/numberFormat';
import { placeTooltip, type Tooltip } from '../../src/render/tooltipRenderer';
import { formatOdds, summarizeOdds } from '../../src/scenes/dieNet';
import { handNextLine } from '../../src/scenes/handLevelsModal';
import { cheatTip, dieTip, materialText, relicTip } from '../../src/scenes/pieces';
import { tagToast } from '../../src/scenes/preRoundScene';
import type { Edition, ForgeKind } from '../../src/types';

/** Exact 6x8 bitmap font metric (cellWidth = 6, glyph height = 7, LINE_HEIGHT = 9). */
const CELL_W = 6;
const GLYPH_H = 7;
const MARGIN = 5;

function measure(text: string): number {
  return Math.max(0, stripCodes(text).length * CELL_W - 1);
}

function wrap(text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    let active = '';
    for (const word of paragraph.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && measure(candidate) > maxWidth) {
        lines.push(line);
        line = active + word;
      } else {
        line = candidate;
      }
      const codes = word.match(/\^[a-z0]/g);
      if (codes) active = codes.at(-1) === '^0' ? '' : codes.at(-1)!;
    }
    lines.push(line);
  }
  return lines;
}

function tooltipBox(tip: Tooltip): { x: number; y: number; w: number; h: number; lines: string[] } {
  const MAX_TEXT_WIDTH = 138;
  const PAD = 6;
  const lines = tip.body ? wrap(tip.body, MAX_TEXT_WIDTH) : [];
  const titleWidth = measure(tip.title) + (tip.tag ? measure(tip.tag) + 8 : 0);
  const w = Math.max(titleWidth, ...lines.map(measure)) + PAD * 2 + 1;
  const h = PAD * 2 + GLYPH_H + (lines.length ? 3 + lines.length * LINE_HEIGHT - 2 : 0);
  const { x, y } = placeTooltip(tip.anchor, w, h);
  return { x, y, w, h, lines };
}

describe('QA Text Fit: Tooltips', () => {
  const anchor = { x: 148, y: 78, w: 24, h: 24 };
  const editions: readonly (Edition | null)[] = [null, ...EDITION_ORDER];

  it('every relic (30) x edition fits on screen with no clipped title or body', () => {
    const run = createRun({ seed: 'TEXTTEST', deck: 'street_hustler', stake: 'ivory' });
    run.gold = 99999;
    run.heat.value = 100;
    for (const id of RELIC_ORDER) {
      for (const edition of editions) {
        const owned = createRelic(1, id, edition);
        owned.value = 99.5;
        owned.confiscated = true;
        const ownedBox = tooltipBox(relicTip(owned, anchor, { owned, run }));
        expect(ownedBox.w, `${id}/${edition} owned width`).toBeLessThanOrEqual(VIEW_W - 4);
        expect(ownedBox.h, `${id}/${edition} owned height`).toBeLessThanOrEqual(VIEW_H - 4);
        expect(ownedBox.x).toBeGreaterThanOrEqual(2);
        expect(ownedBox.y).toBeGreaterThanOrEqual(2);

        const shopBox = tooltipBox(relicTip({ id, edition }, anchor, { tag: 'FREE' }));
        expect(shopBox.w, `${id}/${edition} shop width`).toBeLessThanOrEqual(VIEW_W - 4);
        expect(shopBox.h, `${id}/${edition} shop height`).toBeLessThanOrEqual(VIEW_H - 4);
      }
    }
  });

  it('every cheat, die material, skip tag, boss, deck, stake, and playbook tooltip fits on screen', () => {
    for (const id of CHEAT_ORDER) {
      const box = tooltipBox(cheatTip(id, anchor, '$5'));
      expect(box.w, `cheat ${id}`).toBeLessThanOrEqual(VIEW_W - 4);
      expect(box.h, `cheat ${id}`).toBeLessThanOrEqual(VIEW_H - 4);
    }

    for (const mat of MATERIAL_ORDER) {
      for (const edition of [null, 'brass', 'gilded', 'paradox'] as const) {
        const die = createDie(1, mat, edition);
        die.sealed = true;
        die.clamped = true;
        die.jammed = true;
        die.steelGrowth = 1.5;
        applyForge(die, { kind: 'weight', dieId: 1, slot: 0 });
        const box = tooltipBox(dieTip(die, [], anchor));
        expect(box.w, `die ${mat}/${edition}`).toBeLessThanOrEqual(VIEW_W - 4);
        expect(box.h, `die ${mat}/${edition}`).toBeLessThanOrEqual(VIEW_H - 4);
      }
    }

    for (const tag of TAG_ORDER) {
      const box = tooltipBox({ anchor, title: TAGS[tag].name, body: TAGS[tag].text });
      expect(box.w, `tag ${tag}`).toBeLessThanOrEqual(VIEW_W - 4);
      expect(box.h, `tag ${tag}`).toBeLessThanOrEqual(VIEW_H - 4);
    }

    for (const boss of Object.values(BOSSES)) {
      const box = tooltipBox({ anchor, title: `Boss: ${boss.name}`, body: boss.text });
      expect(box.w, `boss ${boss.name}`).toBeLessThanOrEqual(VIEW_W - 4);
      expect(box.h, `boss ${boss.name}`).toBeLessThanOrEqual(VIEW_H - 4);
    }

    for (const stake of STAKE_ORDER) {
      const box = tooltipBox({
        anchor,
        title: STAKES[stake].name,
        body: `${STAKES[stake].text}\n^dNot beaten yet.^0`,
      });
      expect(box.w, `stake ${stake}`).toBeLessThanOrEqual(VIEW_W - 4);
      expect(box.h, `stake ${stake}`).toBeLessThanOrEqual(VIEW_H - 4);
    }

    for (const rank of HAND_ORDER) {
      const cur = handBase(rank, MAX_HAND_LEVEL - 1);
      const nxt = handBase(rank, MAX_HAND_LEVEL);
      const box = tooltipBox({
        anchor,
        title: HANDS[rank].name,
        body: `LV.${MAX_HAND_LEVEL - 1} to LV.${MAX_HAND_LEVEL}\n^b${cur.pips}^0 × ^r${formatMult(cur.mult)}^0 to ^b${nxt.pips}^0 × ^r${formatMult(nxt.mult)}^0`,
        tag: '$4',
      });
      expect(box.w, `playbook ${rank}`).toBeLessThanOrEqual(VIEW_W - 4);
      expect(box.h, `playbook ${rank}`).toBeLessThanOrEqual(VIEW_H - 4);
    }
  });
});

describe('QA Text Fit: Collection Scene', () => {
  // Detail panel: x=188, y=30, w=124, h=142 (right edge 312, margin 5 -> x <= 307; text starts at 195 -> max width 112)
  const MAX_TITLE_W = 312 - MARGIN - 195;
  const WRAP_W = 110;

  it('all 6 dice materials fit in the Collection detail panel', () => {
    for (const mat of MATERIAL_ORDER) {
      const title = MATERIALS[mat].name;
      const body = materialText(mat);
      expect(measure(title), `die title ${mat}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const lines = wrap(body, WRAP_W);
      for (const line of lines) expect(measure(line), `die line ${mat}: ${line}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const bottom = 50 + (lines.length - 1) * LINE_HEIGHT + GLYPH_H;
      expect(bottom, `die body bottom ${mat}`).toBeLessThanOrEqual(155);
    }
  });

  it('all 30 relics and all 14 locked feats fit in the Collection detail panel', () => {
    for (const id of RELIC_ORDER) {
      const def = RELICS[id];
      expect(measure(def.name), `relic title ${id}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const tag = `Relic · $${def.price}`;
      expect(measure(tag), `relic tag ${id}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const lines = wrap(def.text, WRAP_W);
      for (const line of lines) expect(measure(line), `relic line ${id}: ${line}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const bottom = 59 + (lines.length - 1) * LINE_HEIGHT + GLYPH_H;
      expect(bottom, `relic body bottom ${id}`).toBeLessThanOrEqual(146);
    }

    for (const fid of FEAT_ORDER) {
      const feat = FEATS[fid];
      expect(measure(feat.name), `feat tag ${fid}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const lines = wrap(feat.text, WRAP_W);
      for (const line of lines) expect(measure(line), `feat line ${fid}: ${line}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const bottom = 59 + (lines.length - 1) * LINE_HEIGHT + GLYPH_H;
      expect(bottom, `feat body bottom ${fid}`).toBeLessThanOrEqual(146);
    }
  });

  it('all 6 cheats fit in the Collection detail panel', () => {
    for (const id of CHEAT_ORDER) {
      const def = CHEATS[id];
      expect(measure(def.name), `cheat title ${id}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const tag = `Cheat · $${def.price}`;
      expect(measure(tag), `cheat tag ${id}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const lines = wrap(def.text, WRAP_W);
      for (const line of lines) expect(measure(line), `cheat line ${id}: ${line}`).toBeLessThanOrEqual(MAX_TITLE_W);
      const bottom = 59 + (lines.length - 1) * LINE_HEIGHT + GLYPH_H;
      expect(bottom, `cheat body bottom ${id}`).toBeLessThanOrEqual(155);
    }
  });
});

describe('QA Text Fit: Stage (PreRound) Scene', () => {
  it('all 6 skip tags fit in the Skip Card without overlapping the footer', () => {
    const w = 146;
    const h = 106;
    const y = 27;
    const footerTop = y + h - 13; // 120
    for (const tag of TAG_ORDER) {
      const def = TAGS[tag];
      expect(measure(def.name), `tag title ${tag}`).toBeLessThanOrEqual(w - MARGIN * 2);
      const lines = wrap(def.text, w - 16);
      for (const line of lines) expect(measure(line), `tag line ${tag}: ${line}`).toBeLessThanOrEqual(w - MARGIN * 2);
      const bodyBottom = y + 58 + (lines.length - 1) * LINE_HEIGHT + GLYPH_H;
      expect(bodyBottom, `tag body bottom ${tag}`).toBeLessThanOrEqual(footerTop - 2);
    }
  });

  it('all 3 bosses fit in the Round Card even on Cursed Stake', () => {
    const w = 146;
    const y = 27;
    const cursorY = y + 37;
    const bandH = 52; // Cursed stake boss band height
    for (const [id, boss] of Object.entries(BOSSES)) {
      const titleW = 14 + measure(boss.name);
      expect(titleW, `boss title ${id}`).toBeLessThanOrEqual(w - MARGIN * 2);
      const lines = wrap(boss.text, w - 16);
      for (const line of lines) expect(measure(line), `boss line ${id}: ${line}`).toBeLessThanOrEqual(w - MARGIN * 2);
      const bodyBottom = cursorY + 16 + (lines.length - 1) * 10 + GLYPH_H;
      expect(bodyBottom, `boss body bottom ${id}`).toBeLessThanOrEqual(cursorY + bandH);
    }
  });

  it('bottom strip gold does not overlap HEAT for gold above 9,999', () => {
    // gold drawn at x=17, HEAT drawn at x=60
    for (const gold of [9999, 12_345, 123_456, 1_234_567]) {
      const goldText = `$${gold > 9999 ? formatCompact(gold) : gold}`;
      const rightEdge = 17 + measure(goldText);
      expect(rightEdge, `gold ${gold} -> "${goldText}"`).toBeLessThan(60);
    }
  });

  it('no unlock toast title is silently clipped by ToastOverlay maxTextW', () => {
    // MAX_WIDTH=200, PAD=6, iconW=24, ICON_GAP=4 -> textOffset=34 -> maxTextW = 200 - 34 - 6 = 160
    const maxTextW = 160;
    for (const fid of FEAT_ORDER) {
      const relic = FEATS[fid].relic;
      const title = `UNLOCKED: ${RELICS[relic].name.toUpperCase()}`;
      expect(measure(title), `unlock toast "${title}"`).toBeLessThanOrEqual(maxTextW);
    }
    for (const tag of TAG_ORDER) {
      const toast = tagToast({ type: 'tag_claimed', tag, gold: 25, cheats: ['mercury_vial', 'the_splitter'], ranks: ['three_kind', 'large_straight'] });
      expect(measure(toast.title), `tag toast title "${toast.title}"`).toBeLessThanOrEqual(maxTextW);
    }
  });
});

describe('QA Text Fit: Shop, Forge, Hand Ranks, Help, New Run, Summary', () => {
  it('Shop sidebar boss names and footer buttons fit with 5px margin', () => {
    // Sidebar boss box: x=13, w=60, wrap at 56
    for (const [id, boss] of Object.entries(BOSSES)) {
      const lines = wrap(boss.name, 56);
      for (const line of lines) expect(measure(line), `shop boss ${id}: ${line}`).toBeLessThanOrEqual(60);
      expect(lines.length, `shop boss lines ${id}`).toBeLessThanOrEqual(2);
    }
    expect(measure('REROLL $15')).toBeLessThanOrEqual(76 - MARGIN * 2);
    expect(measure('FORGE')).toBeLessThanOrEqual(60 - MARGIN * 2);
    expect(measure('NEXT ROUND')).toBeLessThanOrEqual(78 - MARGIN * 2);
  });

  it.fails('DEFECT: Shop bag panel overflows panel and screen with 6 dice', () => {
    // src/scenes/shopScene.ts:331-334: panel x=219, w=92 (right edge 311); x = 219 + 5 + i * 15; die w=24
    const sixthDieRight = 219 + 5 + 5 * 15 + 24;
    expect(sixthDieRight).toBeLessThanOrEqual(219 + 92);
  });

  it.fails('DEFECT: Forge free WEIGHT button text leaves less than 5px margin inside 74px button', () => {
    // src/scenes/forgeModal.ts:212: button w=74, label "WEIGHT FREE" (11 chars = 65px, margin = 4.5px < 5px)
    const tools: readonly ForgeKind[] = ['carve', 'clone', 'stamp', 'weight'];
    for (const kind of tools) {
      const paid = `${kind.toUpperCase()} $${FORGE_COST[kind]}`;
      const free = `${kind.toUpperCase()} FREE`;
      expect(measure(paid), paid).toBeLessThanOrEqual(74 - MARGIN * 2);
      expect(measure(free), free).toBeLessThanOrEqual(74 - MARGIN * 2);
    }
  });

  it.fails('DEFECT: Die net displayed percentages do not sum to 100%', () => {
    // src/scenes/dieNet.ts:33 & 54: independent Math.round(odd * 100) gives 6*17%=102%, 1 weight=99%, 2 weights=102%
    const plain = createDie(1, 'ivory');
    const plainSum = faceOdds(plain, []).reduce((acc, o) => acc + Number.parseInt(formatOdds(o), 10), 0);
    expect(plainSum, 'plain die net sum').toBe(100);

    const oneWeight = createDie(2, 'ivory');
    applyForge(oneWeight, { kind: 'weight', dieId: 2, slot: 5 });
    const oneSum = faceOdds(oneWeight, []).reduce((acc, o) => acc + Number.parseInt(formatOdds(o), 10), 0);
    expect(oneSum, '1-weighted die net sum').toBe(100);

    const sumSummary = summarizeOdds(plain, []).reduce((acc, r) => acc + r.pct, 0);
    expect(sumSummary, 'plain summarizeOdds sum').toBe(100);
  });

  it('Hand Ranks table columns never overlap and footer fits', () => {
    for (const rank of HAND_ORDER) {
      const def = HANDS[rank];
      const nameRight = 22 + measure(def.name);
      const lvlLeft = 148 - measure(`LV.${MAX_HAND_LEVEL}`);
      expect(nameRight, `${rank} name vs LVL`).toBeLessThan(lvlLeft - 2);

      const base = handBase(rank, MAX_HAND_LEVEL);
      const pipsText = base.pips > 99999 ? formatCompact(base.pips) : `${base.pips}`;
      const pipsLeft = 200 - measure(pipsText);
      expect(pipsLeft, `${rank} LVL vs Pips`).toBeGreaterThan(148 + 2);

      const multRight = 211 + measure(formatMult(base.mult));
      const playedLeft = 298 - measure('×999');
      expect(multRight, `${rank} Mult vs Played`).toBeLessThan(playedLeft - 2);

      const footer = handNextLine(rank, 278, measure);
      expect(measure(footer), `${rank} footer`).toBeLessThanOrEqual(278);
    }
  });

  it('How to Play all 3 pages fit inside panel above buttons', () => {
    const RULES = [
      '^gBeat the goal^0 before your hands run out. Win eight rounds.',
      'Each die has ^ysix faces^0. Sculpt them at the Forge. Right-click or hold to inspect.',
      'Score is ^bPips^0 × ^rMult^0. ^yDie^0 and ^yrelic^0 order fires left to right.',
      'Special faces count as 6s. Three make a House Break. Ivory ^yStars^0 are wild.',
      '^gSkip^0 non-boss rounds for a Tag reward instead of gold and the shop.',
    ];
    const HEAT_LINES = [
      `Raises Heat: Cheats ^r+${HEAT_CHEAT_GAIN}%^0, sculpted faces ^r+${HEAT_MODIFIED_FACE_GAIN}%^0 each, big hands ^r+${HEAT_BIG_HAND_GAIN}%^0.`,
      `Honest hands (no cheats or sculpted faces) vent ^g-${HEAT_HONEST_VENT}%^0 Heat.`,
      `^y${HEAT_HOT}% HOT^0 pays ^r×${HEAT_MULT_HOT}^0 score. ^r${HEAT_BLAZING}% BLAZING^0 pays ^r×${HEAT_MULT_BLAZING}^0 score.`,
      `At ^r${HEAT_AUDIT}%^0 the House runs an ^rAudit^0: higher goal, locked relic, or no cheats.`,
      `^yBribe^0 ($${BRIBE_COST}) vents ^g-${BRIBE_VENT}%^0 Heat. Clearing an Audit pays a ^gStash^0 ($${STASH_GOLD} or relic).`,
    ];
    for (const [name, items] of [['RULES', RULES], ['HEAT', HEAT_LINES]] as const) {
      let y = 30;
      for (const item of items) {
        const lines = wrap(item, 240);
        for (const line of lines) expect(measure(line), `${name}: ${line}`).toBeLessThanOrEqual(240);
        y += Math.max(lines.length * 9, 12) + 3;
      }
      expect(y, `${name} bottom y`).toBeLessThanOrEqual(146);
    }
  });

  it('New Run decks and stakes fit in their panels with 5px margin', () => {
    for (const deck of DECK_ORDER) {
      const def = DECKS[deck];
      expect(measure(def.short), `deck short ${deck}`).toBeLessThanOrEqual(64 - MARGIN * 2);
      expect(measure(def.name), `deck name ${deck}`).toBeLessThanOrEqual(124 - MARGIN * 2);
      const lines = wrap(def.text, 112);
      const bottom = 116 + (lines.length - 1) * LINE_HEIGHT + GLYPH_H;
      expect(bottom, `deck body ${deck}`).toBeLessThanOrEqual(97 + 56 - MARGIN);
    }
    for (const stake of STAKE_ORDER) {
      const def = STAKES[stake];
      const lines = wrap(def.text, 140);
      for (const line of lines) expect(measure(line), `stake line ${stake}: ${line}`).toBeLessThanOrEqual(152 - MARGIN * 2);
      const bottom = 118 + (lines.length - 1) * 8 + GLYPH_H;
      expect(bottom, `stake body ${stake}`).toBeLessThanOrEqual(97 + 56 - MARGIN);
    }
  });

  it('Summary scene subtitles and buttons fit inside panel', () => {
    for (const deck of DECK_ORDER) {
      for (const stake of STAKE_ORDER) {
        const sub = `${DECKS[deck].name} · ${STAKES[stake].name.split(' ')[0]}`;
        expect(measure(sub), sub).toBeLessThanOrEqual(180 - MARGIN * 2);
      }
    }
    expect(measure('ENTER ENDLESS (ROUND 9)')).toBeLessThanOrEqual(180 - MARGIN * 2);
    expect(measure('QUICK RESTART')).toBeLessThanOrEqual(88 - MARGIN * 2);
    expect(measure('MAIN MENU')).toBeLessThanOrEqual(88 - MARGIN * 2);
  });

  it.fails('DEFECT: BagOverlay silently drops odds rows when a die has an edition and multiple notes', () => {
    // src/scenes/forgeModal.ts:441-489: y starts at 54; title (+10) + paradox edition (2 lines, +20)
    // + notes "Sealed · Pressed ×1.30 · Sculpted" (2 lines, +20) + rule/ODDS (+14) = 118.
    // Row 2 (5th & 6th odds) lands at y = 118 + 2 * 10 = 138, which fails `if (ry <= 136)` and is dropped.
    const maxW = 150;
    let y = 54 + 10;
    y += wrap('^gParadox:^0 ^r×1.5 Mult^0 when it triggers.', maxW).length * LINE_HEIGHT + 2;
    y += wrap('^rSealed^0 · ^rPressed ×1.30^0 · ^ySculpted^0', maxW).length * LINE_HEIGHT + 2;
    y += 14;
    const thirdOddsRowY = y + 2 * 10;
    expect(thirdOddsRowY).toBeLessThanOrEqual(136);
  });

  it('Forge die hexed blocker and all forge hints fit inside the right column', () => {
    const die = createDie(1, 'ivory');
    hexDie(die);
    // Right column of Forge panel: x=146..301 (w=155), centered at 222
    for (const text of [
      'Pick a side',
      'Pick a number',
      'Pick the side to copy',
      'Pick target side',
      'Pick a special',
      'Ready to forge',
      'Not enough gold',
      'Two weights at most',
      'Already weighted',
      'Die is cursed',
    ]) {
      expect(measure(text), text).toBeLessThanOrEqual(155);
    }
  });
});

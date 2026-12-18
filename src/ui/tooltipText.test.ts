import {describe, expect, it} from 'vitest';
import {BUILDING_DEFS, buildingDef} from '../sim/defs/buildings';
import {UNIT_TYPE_IDS} from '../sim/defs/units';
import {UPGRADE_IDS} from '../sim/defs/upgrades';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import * as Policy from '../sim/ids/policyIdEnum.ts';
import * as Season from '../sim/ids/seasonIdEnum.ts';
import {
  buildingBrief,
  buildingTip,
  chordWords,
  DEMOLISH_WORDS,
  seasonWords,
  tabTip,
  buildingWords,
  goodsWords,
  POLICY_EFFECTS,
  unitWords,
  upgradeTip,
  upgradeWords,
} from './tooltipText';

describe('tooltip words', () => {
  it('cover every building, upgrade and kind of person', () => {
    for (const def of BUILDING_DEFS) {
      expect(buildingWords(def.id), def.key).toBeTruthy();
    }
    for (const id of UPGRADE_IDS) expect(upgradeWords(id)).toBeTruthy();
    for (const id of UNIT_TYPE_IDS) expect(unitWords(id)).toBeTruthy();
  });

  it('have a brief line for every building, short enough for the fan', () => {
    for (const def of BUILDING_DEFS) {
      const brief = buildingBrief(def.id);
      expect(brief, def.key).toBeTruthy();
      // Two lines of the head's shortest measure.
      expect(brief.length, def.key).toBeLessThanOrEqual(64);
    }
  });

  it('say on a build card what it does, what it costs and why not', () => {
    const card = buildingTip(buildingDef(B.charcoalKiln), 'Needs a fort', 'C');
    expect(card.title).toBe('Charcoal kiln');
    expect(card.text).toContain('log ×2 → charcoal ×1, ash ×1, 30 s.');
    expect(card.text).toContain('Cost: log ×2, stone ×1');
    expect(card.note).toBe('Needs a fort');
    expect(card.shortcut).toBe('C');
  });

  it('give the smithy’s matchlock its own recipe, not the tools’', () => {
    expect(buildingWords(B.smithy)).toBe(
      'Tool, spear or armour: charcoal ×1, pig iron ×1, 30 s. Matchlock (tier III): charcoal ×1, pig iron ×1, 45 s. Set how many of each to keep.',
    );
  });

  it('say the demolish refund is rounded down for each material', () => {
    expect(DEMOLISH_WORDS).toBe(
      'Tear it down. 50% of each material, rounded down, comes back. Goods in it or at its door are lost.',
    );
  });

  it('say winter slows carriers and construction, not production', () => {
    expect(seasonWords(Season.winter)).toBe(
      'Carriers and construction at 70% speed. Unreaped rice is lost.',
    );
  });

  it('put every policy’s effects into words', () => {
    for (const lines of Object.values(POLICY_EFFECTS)) {
      expect(lines.length).toBeGreaterThan(0);
    }
    expect(POLICY_EFFECTS[Policy.warriorFarmers].join(' ')).toContain(
      '6, 9 or 12 tiles',
    );
  });

  it('give an upgrade’s price', () => {
    for (const id of UPGRADE_IDS) {
      expect(upgradeTip(id, null).text).toContain('Cost: ');
    }
    expect(goodsWords({})).toBe('');
  });
});

describe('tabTip', () => {
  it('names what a mission leaves in a tab, and says why', () => {
    expect(tabTip(Tab.materials, 0)).toEqual({
      text: 'Woodcutter, Charcoal kiln, Quarry.',
      note: 'Only this mission’s buildings are listed',
    });
  });

  it('says of a tab a mission leaves nothing in that it is not there', () => {
    expect(tabTip(Tab.food, 0)).toEqual({
      text: tabTip(Tab.food).text,
      note: 'Not in this mission',
    });
  });

  it('keeps its own words where nothing is left out', () => {
    expect(tabTip(Tab.materials)).toEqual(tabTip(Tab.materials, 5));
    expect(tabTip(Tab.materials).note).toBeUndefined();
  });
});

describe('chordWords', () => {
  it('says nothing until a chord is under way', () => {
    expect(chordWords(null)).toBe('');
  });

  it('asks for a category, then for a building in the one chosen', () => {
    expect(chordWords({tab: null})).toBe(
      'Now a category’s letter. Esc cancels.',
    );
    expect(chordWords({tab: Tab.materials})).toBe(
      'Now a letter in Materials and iron. Esc goes back.',
    );
  });
});

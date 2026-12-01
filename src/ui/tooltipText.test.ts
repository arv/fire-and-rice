import {describe, expect, it} from 'vitest';
import {BUILDING_DEFS, buildingDef} from '../sim/defs/buildings';
import {UNIT_TYPE_IDS} from '../sim/defs/units';
import {UPGRADE_IDS} from '../sim/defs/upgrades';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import {
  buildingTip,
  buildingWords,
  goodsWords,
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

  it('say on a build card what it does, what it costs and why not', () => {
    const card = buildingTip(buildingDef(B.charcoalKiln), 'Needs a fort', 'C');
    expect(card.title).toBe('Charcoal kiln');
    expect(card.text).toContain('Burns 2 logs');
    expect(card.text).toContain('Cost: log ×2, stone ×1');
    expect(card.note).toBe('Needs a fort');
    expect(card.shortcut).toBe('C');
  });

  it('say that the policy a building wants cannot be chosen yet', () => {
    const card = buildingTip(
      buildingDef(B.castleTown),
      'Needs the warrior class policy',
    );
    expect(card.note).toContain('not built yet');
  });

  it('give an upgrade’s price', () => {
    for (const id of UPGRADE_IDS) {
      expect(upgradeTip(id, null).text).toContain('Cost: ');
    }
    expect(goodsWords({})).toBe('');
  });
});

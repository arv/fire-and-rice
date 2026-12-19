import {describe, expect, it} from 'vitest';
import {previewBuilding} from '../protocol/snapshot';
import {PADDY_LOADS, SEASON_TICKS} from '../sim/defs/seasons';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Crop from '../sim/ids/cropStageEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as UpgradeId from '../sim/ids/upgradeIdEnum.ts';
import {ashLine, fieldLine, spoilLine} from './fieldView';

const paddy = previewBuilding(1, BuildingTypeId.ricePaddy, 0, 0, 0);

describe('the paddy’s panel', () => {
  it('says what the field is waiting for', () => {
    expect(fieldLine(paddy, 0)).toBe('Needs its farmer before spring ends');
    expect(fieldLine({...paddy, staffed: true}, 0)).toBe(
      'To be planted this spring',
    );
    expect(fieldLine(paddy, SEASON_TICKS)).toBe('Fallow until spring');
  });

  it('counts the crop, and says when a typhoon took some', () => {
    const growing = {...paddy, crop: Crop.growing, cropLoads: PADDY_LOADS};
    expect(fieldLine(growing, SEASON_TICKS)).toMatch(/^Growing: 12 rice/);
    expect(fieldLine({...growing, cropLoads: 6}, SEASON_TICKS)).toBe(
      'Typhoon: 6 of 12 rice and straw left for autumn',
    );
    // Lean years sow 9 of 12: no typhoon took them.
    expect(fieldLine({...growing, cropLoads: 9}, SEASON_TICKS, 0.75)).toMatch(
      /^Growing: 9 rice/,
    );
    expect(fieldLine({...growing, cropLoads: 6}, SEASON_TICKS, 0.75)).toBe(
      'Typhoon: 6 of 9 rice and straw left for autumn',
    );
    expect(fieldLine({...paddy, crop: Crop.ripe, cropLoads: 3}, 0)).toBe(
      'Harvest: 3 rice and 3 straw to reap',
    );
  });

  it('says nothing of other buildings', () => {
    const kiln = previewBuilding(2, BuildingTypeId.charcoalKiln, 0, 0, 0);
    expect(fieldLine(kiln, 0)).toBeNull();
  });
});

describe('a fertilised paddy’s ash', () => {
  const field = (ash: number) => ({
    ...paddy,
    upgrades: [UpgradeId.fertilising],
    inputs: ash > 0 ? {[GoodId.ash]: ash} : {},
  });

  it('counts it, and says what it means for the harvest', () => {
    expect(ashLine(field(0), 0)).toEqual({
      have: 0,
      need: 2,
      text: 'No bonus unless 2 arrive by autumn',
      short: true,
    });
    expect(ashLine(field(2), SEASON_TICKS)?.text).toBe(
      'This autumn’s crop will be 25% bigger',
    );
    expect(ashLine(field(2), 2 * SEASON_TICKS)?.text).toBe(
      'Ready for next year’s crop',
    );
    expect(ashLine(field(1), 3 * SEASON_TICKS)?.short).toBe(false);
  });

  it('is nothing to a paddy that is not fertilised', () => {
    expect(ashLine(paddy, 0)).toBeNull();
  });
});

describe('food at the door', () => {
  it('counts down, and presses in the last minute', () => {
    expect(spoilLine(paddy, 0)).toBeNull();
    expect(spoilLine({...paddy, spoilTick: 20 * 95}, 0)).toEqual({
      text: 'Food outside spoils in 1:35',
      urgent: false,
    });
    expect(spoilLine({...paddy, spoilTick: 20 * 9}, 0)?.urgent).toBe(true);
    expect(spoilLine({...paddy, spoilTick: 5}, 40)?.text).toBe(
      'Food outside is spoiling',
    );
  });
});

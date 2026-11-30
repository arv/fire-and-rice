import {describe, expect, it} from 'vitest';
import {previewBuilding} from '../protocol/snapshot';
import {PADDY_LOADS, SEASON_TICKS} from '../sim/defs/seasons';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Crop from '../sim/ids/cropStageEnum.ts';
import {fieldLine, spoilLine} from './fieldView';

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
    expect(fieldLine({...growing, cropLoads: 6}, SEASON_TICKS)).toMatch(
      /typhoon.*6 of 12/,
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

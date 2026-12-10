import {describe, expect, it} from 'vitest';
import {previewBuilding} from '../protocol/snapshot';
import {SMITHY_DEFAULTS} from '../sim/defs/economy';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {statusLine} from './buildingView';
import {
  MOST_LACKING,
  movedUp,
  recruitLine,
  smithingTier,
  SOLDIER_TYPES,
  trainingLacks,
  troopRows,
  withKeep,
} from './peopleView';

const headquarters = previewBuilding(1, BuildingTypeId.headquarters, 0, 4, 4);

describe('the headquarters', () => {
  it('arms the three kinds of soldier', () => {
    expect(SOLDIER_TYPES).toEqual([
      UnitTypeId.ashigaru,
      UnitTypeId.musketeer,
      UnitTypeId.samurai,
    ]);
  });

  it('says why no settler is coming', () => {
    expect(recruitLine(headquarters, undefined)).toEqual({
      text: 'Waiting for rice',
      waiting: true,
    });
    const fed = {...headquarters, stock: {[GoodId.rice]: 2}};
    expect(recruitLine(fed, undefined).waiting).toBe(false);
  });

  it('names what orders lack only while none can be filled', () => {
    const ordered = {
      ...headquarters,
      training: [UnitTypeId.samurai, UnitTypeId.ashigaru],
      stock: {[GoodId.sword]: 1},
    };
    expect(trainingLacks(ordered)).toBe('Waiting for spear, armour, horse');
    expect(trainingLacks({...ordered, stock: {[GoodId.spear]: 1}})).toBeNull();
    expect(trainingLacks(headquarters)).toBeNull();
  });

  it('keeps room for the longest it can say', () => {
    const all = {...headquarters, training: [...SOLDIER_TYPES].reverse()};
    expect(trainingLacks(all)?.length).toBe(MOST_LACKING.length);
  });
});

describe('a garrison', () => {
  it('is told by type, a line for every kind, with the range of ranks', () => {
    const ashigaru = (rank: number) => ({kind: UnitTypeId.ashigaru, rank});
    const samurai = {kind: UnitTypeId.samurai, rank: 1};
    expect(troopRows([ashigaru(0), ashigaru(2), samurai, ashigaru(0)])).toEqual(
      [
        {kind: UnitTypeId.ashigaru, count: 3, ranks: 'ranks 0–2'},
        {kind: UnitTypeId.musketeer, count: 0, ranks: ''},
        {kind: UnitTypeId.samurai, count: 1, ranks: 'rank 1'},
      ],
    );
    expect(troopRows([]).map(r => r.count)).toEqual([0, 0, 0]);
  });
});

describe('the smithy list', () => {
  const list = SMITHY_DEFAULTS.slice(0, 3);

  it('moves a line up and changes a number without touching the old', () => {
    expect(movedUp(list, 2).map(t => t.good)).toEqual([
      GoodId.spear,
      GoodId.matchlock,
      GoodId.armour,
    ]);
    expect(movedUp(list, 0)).toEqual(list);
    expect(withKeep(list, 1, 4)[1]).toEqual({good: GoodId.armour, keep: 4});
    expect(list[1]!.keep).toBe(0);
  });

  it('knows that matchlocks come later', () => {
    expect(smithingTier(GoodId.matchlock)).toBe(Tier.province);
    expect(smithingTier(GoodId.spear)).toBeNull();
  });

  it('does not call a resting smithy working', () => {
    const smithy = previewBuilding(2, BuildingTypeId.smithy, 0, 4, 4);
    expect(statusLine(smithy).text).toBe('Nothing to forge');
    expect(statusLine({...smithy, progress01: 0.5}).text).toBe('Working');
  });
});

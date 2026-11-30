import {describe, expect, it} from 'vitest';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import {applyBuildings, BuildingFeed} from './buildingFeed';
import type {BuildingSnap} from './messages';
import {previewBuilding} from './snapshot';

const make = (id: number): BuildingSnap =>
  previewBuilding(id, BuildingTypeId.woodcutter, 0, id, 1);

describe('BuildingFeed', () => {
  it('sends all at first, then only what changed or went', () => {
    const feed = new BuildingFeed();
    const mirror = new Map<number, BuildingSnap>();
    const send = (list: BuildingSnap[]) => {
      const update = feed.next(list);
      if (update) applyBuildings(mirror, update);
      return update;
    };
    expect(send([make(1), make(2), make(3)])?.all).toBe(true);
    expect(send([make(1), make(2), make(3)])).toBeUndefined();
    const second = send([make(1), {...make(2), paused: true}]);
    expect(second?.changed.map(b => b.id)).toEqual([2]);
    expect(second?.removed).toEqual([3]);
    expect([...mirror.keys()]).toEqual([1, 2]);
    expect(mirror.get(2)?.paused).toBe(true);
    const third = send([make(1), {...make(2), paused: true, progress01: 0.5}]);
    expect(third).toMatchObject({changed: [], bars: [[2, 1, 0.5]]});
    expect(mirror.get(2)).toMatchObject({paused: true, progress01: 0.5});
  });

  it('says so when there is nothing at all, once', () => {
    const feed = new BuildingFeed();
    expect(feed.next([])).toEqual({
      all: true,
      changed: [],
      bars: [],
      removed: [],
    });
    expect(feed.next([])).toBeUndefined();
  });
});

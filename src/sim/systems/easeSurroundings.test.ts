import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {EASE_MOST} from '../defs/logistics.ts';
import {footprintOf} from '../footprint.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as PathLevel from '../ids/pathLevelEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import {playMin} from '../map.ts';
import {bareWorld} from '../testUtils.ts';
import {easeHeights} from './construction.ts';

describe('easing the hill round a levelled site', () => {
  function setup() {
    const world = bareWorld();
    const m = playMin(world.map);
    const at = (x: number, y: number): number =>
      tileIdx(m + x, m + y, world.map.size);
    // A one-tile site at (10, 10), on a hill that falls away to the east.
    const b = {type: BuildingTypeId.woodcutter, x: m + 10, y: m + 10} as never;
    for (let y = 5; y < 16; y++) {
      for (let x = 5; x < 16; x++) world.map.height[at(x, y)] = -(x - 10) * 1.2;
    }
    return {world, at, b};
  }

  it('ramps the two rings toward the platform, and no further', () => {
    const {world, at, b} = setup();
    easeHeights(world.map, footprintOf(b), 0);
    expect(world.map.height[at(11, 10)]).toBeCloseTo(-1.2 * 0.3, 5);
    expect(world.map.height[at(12, 10)]).toBeCloseTo(-2.4 * 0.65, 5);
    expect(world.map.height[at(13, 10)]).toBeCloseTo(-3.6, 5);
    expect(world.map.height[at(9, 10)]).toBeCloseTo(1.2 * 0.3, 5);
  });

  it('leaves gentle ground as it is', () => {
    const {world, at, b} = setup();
    world.map.height[at(11, 10)] = -0.2;
    easeHeights(world.map, footprintOf(b), 0);
    expect(world.map.height[at(11, 10)]).toBeCloseTo(-0.2, 5);
  });

  it('never moves a tile more than the most', () => {
    const {world, at, b} = setup();
    world.map.height[at(11, 10)] = -9;
    easeHeights(world.map, footprintOf(b), 0);
    expect(world.map.height[at(11, 10)]).toBeCloseTo(-9 + EASE_MOST, 5);
  });

  it('leaves water, roads and other buildings alone', () => {
    const {world, at, b} = setup();
    world.map.terrain[at(11, 10)] = Terrain.water;
    world.map.pathLevel[at(9, 10)] = PathLevel.road;
    world.map.buildingAt[at(10, 11)] = 3;
    easeHeights(world.map, footprintOf(b), 0);
    expect(world.map.height[at(11, 10)]).toBeCloseTo(-1.2, 5);
    expect(world.map.height[at(9, 10)]).toBeCloseTo(1.2, 5);
    expect(world.map.height[at(10, 11)]).toBe(-0);
  });
});

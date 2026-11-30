import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import * as PathLevel from './ids/pathLevelEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import {playMin} from './map.ts';
import {findPath} from './path.ts';
import {fieldTo, routeTo, travelCost, UNREACHABLE} from './routing.ts';
import {bareWorld} from './testUtils.ts';
import {tileChanged, type World} from './world.ts';

function setTerrain(world: World, x: number, y: number, terrain: number): void {
  const i = tileIdx(x, y, world.map.size);
  world.map.terrain[i] = terrain;
  tileChanged(world, i);
}

describe('travel-time fields', () => {
  const at = (world: World, x: number, y: number): number =>
    tileIdx(playMin(world.map) + x, playMin(world.map) + y, world.map.size);

  it('count straight and diagonal steps on open ground', () => {
    const world = bareWorld();
    const target = at(world, 10, 10);
    expect(travelCost(world, at(world, 10, 10), target)).toBe(0);
    expect(travelCost(world, at(world, 15, 10), target)).toBe(50);
    expect(travelCost(world, at(world, 13, 13), target)).toBe(42);
  });

  it('send a walker the way findPath would, around a wall', () => {
    const world = bareWorld();
    const m = playMin(world.map);
    for (let y = 2; y < 20; y++)
      setTerrain(world, m + 10, m + y, Terrain.water);
    const from = at(world, 5, 10);
    const target = at(world, 15, 10);
    const route = routeTo(world, from, target)!;
    const star = findPath(world.map, m + 5, m + 10, m + 15, m + 10)!;
    expect(route.at(-1)).toBe(target);
    expect(route.length).toBe(star.length);
    expect(route.every(i => !world.map.blocked[i])).toBe(true);
  });

  it('say when there is no way', () => {
    const world = bareWorld();
    const m = playMin(world.map);
    for (let y = 0; y < world.map.play; y++) {
      setTerrain(world, m + 10, m + y, Terrain.water);
    }
    const target = at(world, 15, 10);
    expect(travelCost(world, at(world, 5, 10), target)).toBe(UNREACHABLE);
    expect(routeTo(world, at(world, 5, 10), target)).toBeNull();
  });

  it('prefer a road, and follow the map when it changes', () => {
    const world = bareWorld();
    const m = playMin(world.map);
    const target = at(world, 30, 10);
    const bare = travelCost(world, at(world, 5, 10), target);
    for (let x = 5; x <= 30; x++) {
      const i = at(world, x, 12);
      world.map.pathLevel[i] = PathLevel.road;
      tileChanged(world, i);
    }
    const paved = travelCost(world, at(world, 5, 10), target);
    expect(paved).toBeLessThan(bare);
    const route = routeTo(world, at(world, 5, 10), target)!;
    expect(route.some(i => ((i / world.map.size) | 0) === m + 12)).toBe(true);
  });

  it('are the same kept or rebuilt', () => {
    const world = bareWorld();
    const target = at(world, 20, 20);
    fieldTo(world, target);
    setTerrain(
      world,
      playMin(world.map) + 18,
      playMin(world.map) + 20,
      Terrain.mountain,
    );
    const kept = fieldTo(world, target).slice();
    world.cache.clear();
    expect(fieldTo(world, target)).toEqual(kept);
  });
});

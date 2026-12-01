import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {blankMap, type GameMap} from '../sim/map.ts';
import {fishingSpot} from './fishingSpot.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';

const AT = 20;

/** Flat land with water on these tiles, named from the fisher's own. */
function shore(...water: readonly [number, number][]): GameMap {
  const map = blankMap(32);
  map.height.fill(0.1);
  for (const [dx, dy] of water) {
    const i = tileIdx(AT + dx, AT + dy, map.size);
    map.terrain[i] = Terrain.water;
    map.height[i] = -0.4;
  }
  return map;
}

/** A lake's straight shore, along the north side of the fisher's tile. */
const NORTH: [number, number][] = [-2, -1, 0, 1, 2].flatMap(
  (x): [number, number][] => [
    [x, -1],
    [x, -2],
  ],
);

const spotOn = (map: GameMap, look = 0) =>
  fishingSpot(map, AT + 0.5, AT + 0.5, look);

describe('where a fisher stands', () => {
  it('is nowhere without water beside it', () => {
    expect(spotOn(shore([0, -2]))).toBeNull();
  });

  it('is the edge of a straight shore, facing out, on dry ground', () => {
    const map = shore(...NORTH);
    const spot = spotOn(map)!;
    expect(spot.x).toBeCloseTo(AT + 0.5);
    expect(Math.abs(spot.y - AT)).toBeLessThan(0.1);
    expect(Math.abs(spot.heading)).toBeCloseTo(Math.PI);
    expect(heightAt(map, spot.x, spot.y)).toBeGreaterThan(WATER_SURFACE);
    expect(heightAt(map, spot.x, spot.y - 0.2)).toBeLessThanOrEqual(
      WATER_SURFACE,
    );
  });

  it('goes straight out rather than cornerwise, whichever way it looks', () => {
    const spot = spotOn(shore([1, 0], [1, -1]), Math.PI * 0.75)!;
    expect(spot.y).toBeCloseTo(AT + 0.5);
    expect(spot.heading).toBeCloseTo(Math.PI / 2);
  });

  it('picks between two shores by the way it looks', () => {
    const map = shore([1, 0], [-1, 0]);
    expect(spotOn(map, Math.PI / 2)!.x).toBeGreaterThan(AT + 0.5);
    expect(spotOn(map, -Math.PI / 2)!.x).toBeLessThan(AT + 0.5);
  });

  it('goes to the corner for water that lies only cornerwise', () => {
    const spot = spotOn(shore([1, -1]))!;
    expect(spot.x - (AT + 0.5)).toBeCloseTo(AT + 0.5 - spot.y);
    expect(spot.x).toBeGreaterThan(AT + 0.9);
    // Never far out over the water's own tile.
    expect(spot.x).toBeLessThan(AT + 1.25);
  });

  it('chooses the corner that does not brush a wall', () => {
    const map = shore([1, -1], [-1, -1]);
    map.buildingAt[tileIdx(AT + 1, AT, map.size)] = 7;
    expect(spotOn(map, Math.PI * 0.75)!.x).toBeLessThan(AT + 0.5);
  });
});

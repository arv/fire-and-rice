import {describe, expect, it} from 'vitest';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {tileIdx} from '../shared/grid.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {blankMap, type GameMap} from '../sim/map.ts';
import {FISHER_WORKS} from './art/workClipsFields.ts';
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

/** A fishing ground on a tile, named from the fisher's own. */
function fish(map: GameMap, dx: number, dy: number): void {
  map.node[tileIdx(AT + dx, AT + dy, map.size)] = Node.fish;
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

  it('wades into a straight shore until the water shows, facing out', () => {
    const map = shore(...NORTH);
    const spot = spotOn(map)!;
    expect(spot.x).toBeCloseTo(AT + 0.5);
    // Past the bank, into the water's own tile.
    expect(spot.y).toBeLessThan(AT);
    expect(Math.abs(spot.heading)).toBeCloseTo(Math.PI);
    // Over its feet, not over its head.
    expect(heightAt(map, spot.x, spot.y)).toBeLessThan(WATER_SURFACE - 0.1);
    expect(heightAt(map, spot.x, spot.y)).toBeGreaterThan(-0.7);
  });

  it('stops short of the fish, and casts at them', () => {
    const map = shore(...NORTH);
    fish(map, 0, -1);
    const spot = spotOn(map)!;
    expect(spot.x).toBeCloseTo(AT + 0.5);
    // The school keeps toward the open water of its tile, a long way out
    // from the bank, and he stops short of it, in the water.
    expect(spot.y).toBeGreaterThan(AT - 0.92);
    expect(spot.y).toBeLessThan(AT);
    expect(Math.abs(spot.heading)).toBeCloseTo(Math.PI);
  });

  it('casts as for the water it stands in, or over', () => {
    /** How high the water stands about its feet, in metres. */
    const water = (map: GameMap, at: {x: number; y: number}): number =>
      (WATER_SURFACE - heightAt(map, at.x, at.y)) * METRES_PER_TILE;
    // Out in the shallows of a lake.
    const lake = shore(...NORTH);
    const wading = spotOn(lake)!;
    expect(water(lake, wading)).toBeGreaterThan(0.3);
    expect(FISHER_WORKS[wading.work!]).toBe('castWading');
    // At a pool with its fish close in it keeps to the bank, over the water:
    // the net is thrown down on to it.
    const pool = shore([0, -1]);
    fish(pool, 0, -1);
    const dry = spotOn(pool)!;
    expect(water(pool, dry)).toBeLessThan(-0.3);
    expect(FISHER_WORKS[dry.work!]).toBe('cast');
  });

  it('casts toward fish on the diagonal, from where it stands', () => {
    const map = shore([1, -1], [2, -2], [1, -2], [2, -1]);
    fish(map, 1, -1);
    const spot = spotOn(map)!;
    expect(spot.x).toBeGreaterThan(AT + 0.5);
    expect(spot.y).toBeLessThan(AT + 0.5);
    expect(spot.heading).toBeGreaterThan(Math.PI / 2);
    expect(spot.heading).toBeLessThan(Math.PI);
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

  it('goes to the fish rather than the way it looks', () => {
    const map = shore([1, 0], [-1, 0]);
    fish(map, -1, 0);
    expect(spotOn(map, Math.PI / 2)!.x).toBeLessThan(AT + 0.5);
  });

  it('goes to the corner for water that lies only cornerwise', () => {
    const spot = spotOn(shore([1, -1]))!;
    expect(spot.x - (AT + 0.5)).toBeCloseTo(AT + 0.5 - spot.y);
    expect(spot.x).toBeGreaterThan(AT + 0.9);
  });

  it('chooses the corner that does not brush a wall', () => {
    const map = shore([1, -1], [-1, -1]);
    map.buildingAt[tileIdx(AT + 1, AT, map.size)] = 7;
    expect(spotOn(map, Math.PI * 0.75)!.x).toBeLessThan(AT + 0.5);
  });

  it('does not wade through a wall', () => {
    const map = shore(...NORTH);
    map.buildingAt[tileIdx(AT, AT - 1, map.size)] = 7;
    // The water beside the wall is the only way; straight on is blocked.
    expect(spotOn(map)!.y).toBeGreaterThanOrEqual(AT - 0.01);
  });
});

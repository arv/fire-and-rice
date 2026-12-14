import {describe, expect, it} from 'vitest';
import {MAX_MAP_SIZE, MIN_MAP_SIZE, tileIdx} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import {FORDS, MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {GameMap} from '../sim/map.ts';
import {generateMap} from '../sim/mapGen.ts';
import {findPath} from '../sim/path.ts';
import {treeGround} from '../sim/systems/nature.ts';
import {
  archAt,
  bridgeOver,
  DECK_HALF,
  floorOn,
  Fords,
  onBridge,
  type BridgeMap,
} from './bridge.ts';
import {findFords} from './fords.ts';
import {fordWater, heightAt, setFordWater, WATER_SURFACE} from './heights.ts';

const SIZE = 24;

/** A river down x = 10..12 with a causeway across it at y = 12, land at 0.1
 * and the river's bed at -0.5. */
function valley(river: readonly number[] = [10, 11, 12]): BridgeMap {
  const terrain = new Uint8Array(SIZE * SIZE).fill(Terrain.flat);
  const height = new Float32Array(SIZE * SIZE).fill(0.1);
  for (let y = 0; y < SIZE; y++) {
    for (const x of river) {
      if (y === 12) continue;
      terrain[y * SIZE + x] = Terrain.water;
      height[y * SIZE + x] = -0.5;
    }
  }
  return {
    size: SIZE,
    terrain,
    sea: new Uint8Array(SIZE * SIZE),
    height,
    node: new Uint8Array(SIZE * SIZE).fill(Node.none),
    buildingAt: new Int32Array(SIZE * SIZE).fill(-1),
  };
}

describe('bridgeOver', () => {
  it('lays a bridge from bank to bank over the ford', () => {
    const map = valley();
    const ford = findFords(map)[0]!;
    const bridge = bridgeOver(map, ford)!;
    expect(bridge).not.toBeNull();
    expect(bridge.x).toBeCloseTo(ford.x, 0);
    expect(bridge.half).toBeGreaterThan(ford.length / 2);
    // The arch is highest in the middle and down at the ends.
    expect(archAt(bridge, 0)).toBeGreaterThan(
      archAt(bridge, bridge.half * 0.9),
    );
    expect(bridge.level + archAt(bridge, bridge.half)).toBeLessThan(0.15);
  });

  it('lies along the causeway, down the middle of its tiles', () => {
    const map = valley();
    const [ford] = findFords(map);
    expect(ford!.tiles).toEqual([
      12 * SIZE + 10,
      12 * SIZE + 11,
      12 * SIZE + 12,
    ]);
    const bridge = bridgeOver(map, ford!)!;
    expect(bridge.x).toBe(11.5);
    expect(bridge.z).toBe(12.5);
    expect(bridge.along).toEqual({x: 1, y: 0});
  });

  it('goes when something stands where it lies', () => {
    const map = valley();
    const ford = findFords(map)[0]!;
    map.node[12 * SIZE + 11] = Node.tree;
    expect(bridgeOver(map, ford)).toBeNull();
  });

  it('finds no ford in a bank, nor a causeway into the water', () => {
    const map = valley();
    // Water past the causeway's end: nowhere to step off.
    map.terrain[12 * SIZE + 13] = Terrain.water;
    expect(findFords(map)).toEqual([]);
  });
});

describe('floorOn', () => {
  const map = valley();
  const bridge = bridgeOver(map, findFords(map)[0]!)!;
  const ground = 0.1;
  const at = (along: number, across: number) =>
    floorOn(
      [bridge],
      bridge.x + bridge.along.x * along - bridge.along.y * across,
      bridge.z + bridge.along.y * along + bridge.along.x * across,
      ground,
    );

  it('lifts a walker on the deck to the planks', () => {
    expect(at(0, 0)).toBeCloseTo(bridge.level + archAt(bridge, 0), 5);
    expect(at(0, 0)).toBeGreaterThan(ground + 0.1);
  });

  it('leaves a walker beside or past the bridge on the ground', () => {
    expect(at(0, DECK_HALF + 0.6)).toBe(ground);
    expect(at(bridge.half + 0.01, 0)).toBe(ground);
    expect(at(-bridge.half - 1, 0)).toBe(ground);
  });

  it('never steps: along the deck and off its side it is continuous', () => {
    let last = at(-bridge.half + 0.001, 0);
    for (let a = -bridge.half; a <= bridge.half; a += 0.02) {
      const now = at(a, 0);
      expect(Math.abs(now - last)).toBeLessThan(0.05);
      last = now;
    }
    last = at(0, 0);
    for (let c = 0; c <= DECK_HALF + 0.3; c += 0.01) {
      const now = at(0, c);
      expect(Math.abs(now - last)).toBeLessThan(0.03);
      last = now;
    }
  });
});

describe('Fords', () => {
  it('lays the river over a ford: shallow water, walkable depth', () => {
    const map = valley();
    const fords = new Fords(map);
    const [ford] = findFords(map);
    expect(fords.bridges.length).toBe(1);
    const i = Math.floor(ford!.y) * SIZE + Math.floor(ford!.x);
    expect(fordWater(map, i)).toBe(true);
    // Below the water, but not as deep as the river proper.
    expect(heightAt(map, ford!.x, ford!.y)).toBeLessThan(WATER_SURFACE);
    expect(heightAt(map, ford!.x, ford!.y)).toBeGreaterThan(-0.4);
    // The snapshot itself is as the sim has it.
    expect(map.height[i]).toBeCloseTo(0.1, 5);
    expect(map.terrain[i]).toBe(Terrain.flat);
    setFordWater(map, null);
  });

  it('gives a ford up while a building stands on it, and back after', () => {
    const map = valley();
    const fords = new Fords(map);
    const i = 12 * SIZE + 11;
    expect(fordWater(map, i)).toBe(true);
    const version = fords.version;
    map.buildingAt[12 * SIZE + 11] = 3;
    const redraw = fords.refresh([12 * SIZE + 11]);
    expect(fords.version).toBeGreaterThan(version);
    expect(fords.bridges).toEqual([]);
    expect(fordWater(map, i)).toBe(false);
    // The tiles that were river are drawn again.
    expect(redraw).toContain(i);
    map.buildingAt[12 * SIZE + 11] = -1;
    fords.refresh([12 * SIZE + 11]);
    expect(fords.bridges.length).toBe(1);
    expect(fordWater(map, i)).toBe(true);
    setFordWater(map, null);
  });

  it('draws no river where no bridge stands, so nobody walks on water', () => {
    // A causeway longer than the longest bridge reaches is no ford.
    expect(findFords(valley([6, 7, 8, 9, 10, 11, 12]))).toEqual([]);
    // A ford with a tree where its bridge would stand.
    const wooded = valley();
    wooded.node[12 * SIZE + 11] = Node.tree;
    const [ford] = findFords(wooded);
    const fords = new Fords(wooded);
    expect(fords.bridges).toHaveLength(0);
    expect(ford!.tiles.some(i => fordWater(wooded, i))).toBe(false);
  });

  it('leaves a change far from any ford alone', () => {
    const map = valley();
    const fords = new Fords(map);
    const version = fords.version;
    const tiles = [2 * SIZE + 2];
    expect(fords.refresh(tiles)).toBe(tiles);
    expect(fords.version).toBe(version);
    setFordWater(map, null);
  });
});

describe('on generated maps', () => {
  // Seed 39 lays the longest causeways: a straight river, square to none.
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 39];
  // Made when first asked for, not while the file is collected.
  let made: {seats: number; seed: string; map: GameMap}[] | undefined;
  const maps = () => (made ??= make());
  const make = () =>
    [1, 2, 3, 4].flatMap(seats =>
      [MAP_SIZE_BY_SEATS[seats]!, 112].flatMap(play =>
        SEEDS.map(seed => ({
          seats,
          seed: `${seed} at ${play}`,
          map: generateMap(new Rng(seed), play, seats).map,
        })),
      ),
    );

  it('walks whoever crosses a ford on the middle of its bridge', () => {
    for (const {seats, seed, map} of maps()) {
      const fords = new Fords(map);
      for (let i = 0; i < map.terrain.length; i++) {
        if (!fordWater(map, i) || map.blocked[i]) continue;
        const x = (i % map.size) + 0.5;
        const z = Math.floor(i / map.size) + 0.5;
        const on = fords.bridges.some(b => {
          const {along, across} = onBridge(b, x, z);
          return Math.abs(across) < 1e-6 && Math.abs(along) < b.half;
        });
        expect(on, `${seats} seats, seed ${seed}, tile ${x},${z}`).toBe(true);
      }
      setFordWater(map, null);
    }
  });

  it('lays and bridges every ford at every size of map', () => {
    for (let play = MIN_MAP_SIZE; play <= MAX_MAP_SIZE; play += 8) {
      for (const seats of [1, 2, 3, 4]) {
        // Seeds 3 and 5 once put a ford by a river's mouth, and found banks.
        for (const seed of [3, 5]) {
          const {map} = generateMap(new Rng(seed), play, seats);
          const fords = new Fords(map);
          expect(
            fords.bridges.length,
            `${seats} seats, seed ${seed} at ${play}`,
          ).toBe(Math.max(2, seats) * FORDS.length);
          setFordWater(map, null);
        }
      }
    }
  });

  it('bridges every ford of every river, and they can be walked', () => {
    for (const {seats, seed, map} of maps()) {
      const fords = new Fords(map);
      const rivers = Math.max(2, seats);
      expect(fords.bridges.length, `${seats} seats, seed ${seed}`).toBe(
        rivers * FORDS.length,
      );
      for (const b of fords.bridges) {
        const end = (side: number) => [
          Math.floor(b.x + b.along.x * side * (b.half + 1)),
          Math.floor(b.z + b.along.y * side * (b.half + 1)),
        ];
        const [sx, sy] = end(-1);
        const [tx, ty] = end(1);
        expect(findPath(map, sx!, sy!, tx!, ty!)).not.toBeNull();
        // Nobody plants a tree on the way, nor at its ends.
        for (let k = -Math.ceil(b.half) - 1; k <= Math.ceil(b.half) + 1; k++) {
          const i = tileIdx(
            Math.floor(b.x + b.along.x * k),
            Math.floor(b.z + b.along.y * k),
            map.size,
          );
          expect(treeGround(map, i)).toBe(false);
        }
      }
      setFordWater(map, null);
    }
  });
});

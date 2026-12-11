import {describe, expect, it} from 'vitest';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {
  archAt,
  bridgeOver,
  DECK_HALF,
  floorOn,
  Fords,
  type BridgeMap,
} from './bridge.ts';
import {findFords} from './fords.ts';
import {fordWater, heightAt, setFordWater, WATER_SURFACE} from './heights.ts';

const SIZE = 24;

/** A river down x = 10..12 with a ford at y = 10..14, land at 0.1 and the
 * river's bed at -0.5. */
function valley(river: readonly number[] = [10, 11, 12]): BridgeMap {
  const terrain = new Uint8Array(SIZE * SIZE).fill(Terrain.flat);
  const height = new Float32Array(SIZE * SIZE).fill(0.1);
  for (let y = 0; y < SIZE; y++) {
    for (const x of river) {
      if (y >= 10 && y < 15) continue;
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

  it('moves along the river, or goes, when something stands where it lies', () => {
    const map = valley();
    const ford = findFords(map)[0]!;
    const plain = bridgeOver(map, ford)!;
    const tree = (x: number, y: number) => {
      map.node[Math.floor(y) * SIZE + Math.floor(x)] = Node.tree;
    };
    tree(plain.x, plain.z);
    const moved = bridgeOver(map, ford);
    expect(moved).not.toBeNull();
    expect(Math.hypot(moved!.x - plain.x, moved!.z - plain.z)).toBeGreaterThan(
      0.4,
    );
    // Trees all along the ford: no bridge.
    for (let y = 9; y < 16; y++) for (let x = 8; x < 16; x++) tree(x, y);
    expect(bridgeOver(map, ford)).toBeNull();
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

  it('draws no river where no bridge fits, so nobody walks on water', () => {
    // Too short a ford for the short bridge, too long for the long one.
    const narrow = valley([10, 11]);
    const [short] = findFords(narrow);
    expect(short).toBeDefined();
    expect(bridgeOver(narrow, short!)).toBeNull();
    const fords = new Fords(narrow);
    expect(fords.bridges).toHaveLength(0);
    expect(short!.tiles.some(i => fordWater(narrow, i))).toBe(false);
    // A ford a bridge fits, with trees wherever it would stand.
    const wooded = valley();
    for (let y = 9; y < 16; y++) {
      for (let x = 8; x < 16; x++) wooded.node[y * SIZE + x] = Node.tree;
    }
    const [ford] = findFords(wooded);
    new Fords(wooded);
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

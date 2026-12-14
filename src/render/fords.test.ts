import {describe, expect, it} from 'vitest';
import {Rng} from '../shared/rng.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {generateMap} from '../sim/mapGen.ts';
import {findFords, type FordMap} from './fords.ts';

const SIZE = 24;

/** Flat land with water wherever `wet` says; `salt` marks it as sea. */
function grid(
  wet: (x: number, y: number) => boolean,
  salt = false,
  rock: (x: number, y: number) => boolean = () => false,
): FordMap {
  const terrain = new Uint8Array(SIZE * SIZE).fill(Terrain.flat);
  const sea = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (wet(x, y)) {
        terrain[y * SIZE + x] = Terrain.water;
        sea[y * SIZE + x] = salt ? 1 : 0;
      } else if (rock(x, y)) {
        terrain[y * SIZE + x] = Terrain.mountain;
      }
    }
  }
  return {size: SIZE, terrain, sea};
}

/** A river down the map two tiles wide, with a causeway across it at row
 * `at`, or none. */
const river =
  (at = 12, wide: readonly number[] = [11, 12]) =>
  (x: number, y: number) =>
    wide.includes(x) && y !== at;

describe('findFords', () => {
  it('finds the causeway across a river', () => {
    const [ford, ...rest] = findFords(grid(river()));
    expect(rest).toEqual([]);
    expect(ford!.x).toBe(12);
    expect(ford!.y).toBe(12.5);
    expect(ford!.length).toBe(2);
    // It crosses the river: across is the way from bank to bank.
    expect(ford!.across).toEqual({x: 1, y: 0});
    expect(ford!.tiles).toEqual([12 * SIZE + 11, 12 * SIZE + 12]);
  });

  it('finds a ford in a river that runs across the map the other way', () => {
    const turned = (x: number, y: number) => river()(y, x);
    const [ford, ...rest] = findFords(grid(turned));
    expect(rest).toEqual([]);
    expect(ford!.across).toEqual({x: 0, y: 1});
    expect(ford!.x).toBe(12.5);
    expect(ford!.y).toBe(12);
  });

  it('finds none in an unbroken river', () => {
    expect(findFords(grid(river(-1)))).toEqual([]);
  });

  it('finds none at a pond, a lake or a notch in a bank', () => {
    expect(
      findFords(grid((x, y) => x >= 9 && x <= 11 && y >= 9 && y <= 11)),
    ).toEqual([]);
    expect(
      findFords(grid((x, y) => x >= 4 && x <= 18 && y >= 4 && y <= 18)),
    ).toEqual([]);
    // A river with a dent in its side, which goes nowhere.
    expect(
      findFords(
        grid((x, y) => (x === 11 || x === 12) && !(x === 11 && y === 12)),
      ),
    ).toEqual([]);
  });

  it('finds none at a gap of one tile in a river', () => {
    // A river one tile wide with one tile of land across it: a neck of
    // land, not a ford.
    expect(findFords(grid(river(12, [11])))).toEqual([]);
    // Two tiles is the shortest ford.
    expect(findFords(grid(river(12, [11, 12])))).toHaveLength(1);
  });

  it('finds none where a river runs into the sea', () => {
    expect(findFords(grid(river(), true))).toEqual([]);
    expect(findFords(grid((x, y) => y < 6, true))).toEqual([]);
  });

  it('finds none where the causeway is rock or a hill, not open ground', () => {
    const rock = (x: number, y: number) => (x === 11 || x === 12) && y === 12;
    expect(findFords(grid(river(), false, rock))).toEqual([]);
  });

  it('finds none in a strip two tiles wide, nor across a lake', () => {
    expect(
      findFords(grid((x, y) => (x === 11 || x === 12) && y !== 12 && y !== 13)),
    ).toEqual([]);
    expect(findFords(grid(river(12, [5, 6, 7, 8, 9, 10, 11, 12, 13])))).toEqual(
      [],
    );
  });

  it.each([
    [1, 4],
    [2, 4],
    [3, 6],
    [4, 8],
  ])('finds a ford at every river of a %i-seat map', (seats, count) => {
    for (const seed of [1, 2, 3]) {
      const {map} = generateMap(new Rng(seed), 112, seats);
      const fords = findFords(map);
      expect(fords.length).toBe(count);
      for (const f of fords) {
        expect(f.length).toBeGreaterThanOrEqual(2);
        expect(f.length).toBeLessThanOrEqual(5);
        expect(Math.abs(f.across.x) + Math.abs(f.across.y)).toBe(1);
        for (const t of f.tiles) {
          expect([Terrain.flat, Terrain.wetFlat]).toContain(map.terrain[t]);
        }
      }
    }
  });
});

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

/** A river down the map two tiles wide, its ford a gap of `gap` tiles. */
const river =
  (gap: number, from = 10) =>
  (x: number, y: number) =>
    (x === 11 || x === 12) && (y < from || y >= from + gap);

describe('findFords', () => {
  it('finds the ford of a river with a gap in it', () => {
    const [ford, ...rest] = findFords(grid(river(5)));
    expect(rest).toEqual([]);
    expect(ford!.x).toBeCloseTo(12, 0);
    expect(ford!.y).toBeCloseTo(12.5, 0);
    expect(ford!.length).toBeGreaterThan(1.5);
    expect(ford!.length).toBeLessThan(3.5);
    expect(ford!.width).toBeGreaterThan(3.5);
    // It crosses the river: across is the way from bank to bank.
    expect(Math.abs(ford!.across.x)).toBeGreaterThan(0.9);
    expect(ford!.tiles.length).toBeGreaterThan(5);
  });

  it('finds a ford in a river that runs across the map the other way', () => {
    const turned = (x: number, y: number) => river(5)(y, x);
    const [ford, ...rest] = findFords(grid(turned));
    expect(rest).toEqual([]);
    expect(Math.abs(ford!.across.y)).toBeGreaterThan(0.9);
  });

  it('finds none in an unbroken river', () => {
    expect(findFords(grid((x, y) => (x === 11 || x === 12) && y >= 0))).toEqual(
      [],
    );
  });

  it('finds none at a pond, a lake or a notch in a bank', () => {
    expect(
      findFords(grid((x, y) => x >= 9 && x <= 11 && y >= 9 && y <= 11)),
    ).toEqual([]);
    expect(
      findFords(grid((x, y) => x >= 4 && x <= 18 && y >= 4 && y <= 18)),
    ).toEqual([]);
    // A river with a dent in its side, which is no gap.
    expect(
      findFords(grid((x, y) => (x === 11 || x === 12) && y !== 12)),
    ).toEqual([]);
  });

  it('finds none where a river runs into the sea', () => {
    expect(findFords(grid(river(5), true))).toEqual([]);
    expect(findFords(grid((x, y) => y < 6, true))).toEqual([]);
  });

  it('finds none where the gap is rock or a hill, not open ground', () => {
    const rock = (x: number, y: number) =>
      (x === 11 || x === 12) && y >= 10 && y < 15;
    expect(findFords(grid(river(5), false, rock))).toEqual([]);
  });

  it('finds none in a gap too short or too long to be a ford', () => {
    expect(findFords(grid(river(1)))).toEqual([]);
    expect(findFords(grid(river(12, 5)))).toEqual([]);
  });

  it.each([
    [2, 4],
    [3, 6],
    [4, 8],
  ])('finds a ford at every river of a %i-seat map', (seats, count) => {
    for (const seed of [1, 2, 3]) {
      const {map} = generateMap(new Rng(seed), 112, seats);
      const fords = findFords(map);
      expect(fords.length).toBe(count);
      for (const f of fords) {
        const at = (Math.floor(f.y) * map.size + Math.floor(f.x)) | 0;
        expect([Terrain.flat, Terrain.wetFlat]).toContain(map.terrain[at]);
        expect(f.length).toBeGreaterThan(1.5);
        expect(f.length).toBeLessThan(4.5);
        expect(f.width).toBeGreaterThan(3.5);
        expect(f.width).toBeLessThan(8);
        for (const t of f.tiles) {
          expect([Terrain.flat, Terrain.wetFlat]).toContain(map.terrain[t]);
        }
      }
    }
  });
});

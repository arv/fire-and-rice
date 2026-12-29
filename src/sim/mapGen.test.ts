import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import {buildingDef} from './defs/buildings.ts';
import {MAP_SIZE_BY_SEATS, SHORE_BEDS} from './defs/mapGen.ts';
import {
  LAND_HEIGHT,
  MAX_HEIGHT,
  MIN_LAND_HEIGHT,
  nodeDef,
  nodeFits,
  terrainDef,
} from './defs/terrain.ts';
import {HOME_LAYOUTS} from './defs/variety.ts';
import {doorTile, FACE_SOUTH, placementProblem} from './footprint.ts';
import * as B from './ids/buildingTypeIdEnum.ts';
import * as Node from './ids/nodeIdEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import type {BuildingTypeId} from './ids/types.ts';
import {inPlayArea, playMin, type GameMap, type StartSpot} from './map.ts';
import {generateMap, shapeHeights, startLayout} from './mapGen.ts';

const SEEDS = [1, 2, 3, 5, 8, 13, 17, 21, 34, 55, 89, 144];

function make(
  seats: number,
  seed: number,
  play = MAP_SIZE_BY_SEATS[seats]!,
  home = HOME_LAYOUTS[0]!,
) {
  return generateMap(new Rng(seed), play, seats, {home});
}

/** Whether a tile is a hillside or a mountain. */
const isHigh = (map: GameMap, i: number): boolean =>
  map.terrain[i] === Terrain.hillside || map.terrain[i] === Terrain.mountain;

const LAYOUTS = HOME_LAYOUTS.map(h => [h.key, h] as const);

/** Walking steps (four ways) from a seat's door to every tile, -1 if none. */
function walk(map: GameMap, start: StartSpot): Int32Array {
  const {size} = map;
  const door = doorTile({...start, side: 3}, FACE_SOUTH);
  const dist = new Int32Array(size * size).fill(-1);
  const queue = [tileIdx(door.x, door.y, size)];
  dist[queue[0]!] = 0;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    for (const n of [i - 1, i + 1, i - size, i + size]) {
      if (dist[n] !== -1 || map.blocked[n]) continue;
      dist[n] = dist[i]! + 1;
      queue.push(n);
    }
  }
  return dist;
}

/** Nodes of a kind a walker can stand beside within `steps` of home. */
function nodesWithin(
  map: GameMap,
  dist: Int32Array,
  node: number,
  steps: number,
): number {
  const {size} = map;
  let count = 0;
  for (let i = 0; i < map.node.length; i++) {
    if (map.node[i] !== node) continue;
    const near = [i, i - 1, i + 1, i - size, i + size].some(
      n => dist[n]! >= 0 && dist[n]! <= steps,
    );
    if (near) count++;
  }
  return count;
}

/** Fish stocks a fishery at most `steps` from home could work: within its
 * reach of walkable ground. */
function fishWithin(map: GameMap, dist: Int32Array, steps: number): number {
  const {size} = map;
  const reach = buildingDef(B.fishery).radius;
  let count = 0;
  for (let i = 0; i < map.node.length; i++) {
    if (map.node[i] !== Node.fish) continue;
    let near = false;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const d = dist[i + dy * size + dx] ?? -1;
        if (d >= 0 && d <= steps) near = true;
      }
    }
    if (near) count++;
  }
  return count;
}

/** Non-overlapping places for a building with its door a short walk away. */
function sites(
  map: GameMap,
  dist: Int32Array,
  type: BuildingTypeId,
  side: number,
  steps: number,
): number {
  const taken = new Uint8Array(map.size * map.size);
  let count = 0;
  for (let y = 0; y < map.size - side; y++) {
    for (let x = 0; x < map.size - side; x++) {
      const door = doorTile({x, y, side}, FACE_SOUTH);
      const d = dist[tileIdx(door.x, door.y, map.size)]!;
      if (d < 0 || d > steps) continue;
      if (placementProblem({map, buildings: []}, 0, type, x, y) !== null) {
        continue;
      }
      let free = true;
      for (let dy = 0; dy < side; dy++) {
        for (let dx = 0; dx < side; dx++) {
          if (taken[tileIdx(x + dx, y + dy, map.size)]) free = false;
        }
      }
      if (!free) continue;
      for (let dy = 0; dy < side; dy++) {
        for (let dx = 0; dx < side; dx++) {
          taken[tileIdx(x + dx, y + dy, map.size)] = 1;
        }
      }
      count++;
    }
  }
  return count;
}

describe('generated maps', () => {
  it('are the same for the same seed, and differ between seeds', () => {
    expect(make(2, 7).map).toEqual(make(2, 7).map);
    expect(make(2, 7).map.terrain).not.toEqual(make(2, 8).map.terrain);
  });

  it('put starts where startLayout says', () => {
    for (const seats of [1, 2, 3, 4]) {
      const play = MAP_SIZE_BY_SEATS[seats]!;
      expect(make(seats, 1).starts).toEqual(startLayout(play, seats));
    }
  });

  it.each(
    LAYOUTS.flatMap(([key, home]) =>
      [2, 4].map(seats => [key, seats, home] as const),
    ),
  )('are identical turned, in the %s, for %i seats', (_, seats, home) => {
    for (const seed of SEEDS) {
      const {map} = make(seats, seed, undefined, home);
      const {size} = map;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = tileIdx(x, y, size);
          // A half turn for two seats, a quarter turn for four.
          const j =
            seats === 2
              ? tileIdx(size - 1 - x, size - 1 - y, size)
              : tileIdx(size - 1 - y, x, size);
          for (const grid of ['terrain', 'sea', 'node', 'height'] as const) {
            if (map[grid][i] !== map[grid][j]) {
              expect.fail(`seed ${seed}: ${grid} differs at ${x},${y}`);
            }
          }
        }
      }
    }
  });

  it('give three seats the same resources', () => {
    for (const seed of SEEDS) {
      const {map} = make(3, seed);
      const total = new Map<number, number>();
      for (const n of map.node) total.set(n, (total.get(n) ?? 0) + 1);
      for (const kind of [
        Node.rock,
        Node.sulfurVent,
        Node.ironSand,
        Node.fish,
      ]) {
        expect(total.get(kind)! % 3, `seed ${seed}, node ${kind}`).toBe(0);
      }
    }
  });

  it('lay nodes only where they fit, full, and walkable nowhere off', () => {
    const {map} = make(4, 3);
    for (let i = 0; i < map.node.length; i++) {
      const node = map.node[i]!;
      if (node === Node.none) continue;
      expect(nodeFits(node, map.terrain[i]!)).toBe(true);
      expect(map.nodeAmt[i]).toBe(nodeDef(node).amount);
    }
    for (let i = 0; i < map.blocked.length; i++) {
      const inside = inPlayArea(map, i % map.size, (i / map.size) | 0);
      if (!inside || !terrainDef(map.terrain[i]!).walkable) {
        expect(map.blocked[i]).toBe(1);
      }
    }
  });

  it('put fish in open water under low banks', () => {
    let grounds = 0;
    for (const seats of [1, 2, 3, 4]) {
      for (const seed of SEEDS) {
        const {map} = make(seats, seed);
        const {size, terrain} = map;
        const wet = (i: number): boolean => terrain[i] === Terrain.water;
        const amid = (i: number): boolean =>
          wet(i - 1) && wet(i + 1) && wet(i - size) && wet(i + size);
        for (let i = 0; i < map.node.length; i++) {
          if (map.node[i] !== Node.fish) continue;
          grounds++;
          const at = `${seats} seats, seed ${seed}: ${i % size},${(i / size) | 0}`;
          // One of four water tiles in a square, one of which has water on
          // all four sides: a river two tiles wide has no such square.
          const squares = [-1, 1].flatMap(dx =>
            [-size, size].map(dy => [i, i + dx, i + dy, i + dx + dy]),
          );
          if (!squares.some(sq => sq.every(wet) && sq.some(amid))) {
            expect.fail(`${at} is hemmed in`);
          }
          // No high ground on any side, or cornerwise.
          for (const d of [
            -size - 1,
            -size,
            -size + 1,
            -1,
            1,
            size - 1,
            size,
            size + 1,
          ]) {
            const beside = terrain[i + d];
            if (beside === Terrain.hillside || beside === Terrain.mountain) {
              expect.fail(`${at} lies under a hill`);
            }
          }
        }
      }
    }
    expect(grounds).toBeGreaterThan(1000);
  });

  it('have sea around the edge and fresh water inland', () => {
    const {map} = make(2, 1);
    expect(map.terrain[0]).toBe(Terrain.water);
    expect(map.sea[0]).toBe(1);
    const fresh = map.terrain.some(
      (t, i) => t === Terrain.water && map.sea[i] === 0,
    );
    expect(fresh).toBe(true);
    expect(playMin(map)).toBeGreaterThan(0);
  });

  it('run the meadow down into the home pond, keeping dry land dry', () => {
    const {map, starts} = make(2, 1);
    const {size, terrain, height} = map;
    let bank = 0;
    for (let i = 0; i < height.length; i++) {
      if (terrain[i] !== Terrain.water) {
        expect(height[i]).toBeGreaterThanOrEqual(MIN_LAND_HEIGHT);
        continue;
      }
      const x = i % size;
      const y = Math.floor(i / size);
      const home = starts.some(s => Math.hypot(x - s.x, y - s.y) < 18);
      if (!home || map.sea[i]) continue;
      for (const n of [i - 1, i + 1, i - size, i + size]) {
        if (terrain[n] === Terrain.water) continue;
        // Shallow by the bank, and the meadow lower than level ground.
        expect(height[i]).toBeCloseTo(SHORE_BEDS[0]!);
        expect(height[n]).toBeLessThan(LAND_HEIGHT);
        bank++;
      }
    }
    expect(bank).toBeGreaterThan(20);
  });

  it('roughen the hills and mountains, and nothing else', () => {
    for (const seats of [2, 3, 4]) {
      for (const seed of SEEDS) {
        const {map} = make(seats, seed);
        const even = {...map, height: map.height.slice()};
        shapeHeights(even);
        let high = 0;
        let moved = 0;
        for (let i = 0; i < map.height.length; i++) {
          const h = map.height[i]!;
          if (!isHigh(map, i)) {
            if (h !== even.height[i])
              expect.fail(`seed ${seed}: low tile ${i}`);
            continue;
          }
          high++;
          if (Math.abs(h - even.height[i]!) > 0.02) moved++;
          // A rise stays a rise: no hollow below the meadow.
          if (h <= LAND_HEIGHT || h > MAX_HEIGHT) {
            expect.fail(`seed ${seed}: height ${h} on high tile ${i}`);
          }
        }
        expect(moved / high, `${seats} seats, seed ${seed}`).toBeGreaterThan(
          0.5,
        );
      }
    }
  });

  it('run the unevenness on across the lines between sectors', () => {
    for (const seats of [2, 3, 4]) {
      const across = {sum: 0, n: 0};
      const within = {sum: 0, n: 0};
      for (const seed of SEEDS) {
        const {map, starts} = make(seats, seed);
        const {size} = map;
        const even = {...map, height: map.height.slice()};
        shapeHeights(even);
        // What the generator multiplied a tile's rise by, where it shows.
        const factor = (i: number): number | null =>
          isHigh(map, i) &&
          map.height[i]! < MAX_HEIGHT &&
          even.height[i]! < MAX_HEIGHT
            ? (map.height[i]! - LAND_HEIGHT) / (even.height[i]! - LAND_HEIGHT)
            : null;
        const sector = (i: number): number => {
          const far = starts.map(s =>
            Math.hypot((i % size) - s.x - 1, Math.floor(i / size) - s.y - 1),
          );
          return far.indexOf(Math.min(...far));
        };
        for (let i = 0; i < size * (size - 1); i++) {
          const here = factor(i);
          if (here === null) continue;
          for (const n of [i + 1, i + size]) {
            const there = factor(n);
            if (there === null) continue;
            const to = sector(i) === sector(n) ? within : across;
            to.sum += Math.abs(here - there);
            to.n++;
          }
        }
      }
      expect(across.n).toBeGreaterThan(50);
      expect(across.sum / across.n, `${seats} seats`).toBeLessThan(
        (within.sum / within.n) * 1.5,
      );
    }
  });

  it('leave the hills fit for medium buildings', () => {
    for (const seats of [2, 3, 4]) {
      let sites = 0;
      let steep = 0;
      for (const seed of SEEDS) {
        const {map} = make(seats, seed);
        const v = {map, buildings: []};
        for (let y = 0; y < map.size; y++) {
          for (let x = 0; x < map.size; x++) {
            const problem = placementProblem(v, 0, B.teaPlantation, x, y);
            if (problem === null) sites++;
            if (problem === 'tooSteep') steep++;
          }
        }
      }
      expect(sites).toBeGreaterThan(1000);
      expect(steep / (sites + steep), `${seats} seats`).toBeLessThan(0.05);
    }
  });

  it('stand trees here and there on the meadow, clear of each home', () => {
    const {map, starts} = make(2, 1);
    let flat = 0;
    let trees = 0;
    for (let i = 0; i < map.node.length; i++) {
      const x = i % map.size;
      const y = (i / map.size) | 0;
      if (!inPlayArea(map, x, y) || map.terrain[i] !== Terrain.flat) continue;
      flat++;
      if (map.node[i] !== Node.tree) continue;
      trees++;
      for (const s of starts) {
        expect(
          Math.hypot(x + 0.5 - (s.x + 1.5), y + 0.5 - (s.y + 1.5)),
        ).toBeGreaterThan(3);
      }
    }
    expect(trees / flat).toBeGreaterThan(0.02);
    expect(trees / flat).toBeLessThan(0.12);
  });

  describe.each(
    LAYOUTS.flatMap(([key, home]) =>
      [2, 3, 4].map(seats => [key, seats, home] as const),
    ),
  )('in the %s, for %i seats', (_, seats, home) => {
    it.each(SEEDS)('seed %i gives every seat what it needs', seed => {
      const {map, starts} = make(seats, seed, undefined, home);
      const walks = starts.map(s => walk(map, s));
      starts.forEach((start, seat) => {
        const at = `seat ${seat}`;
        expect(
          placementProblem(
            {map, buildings: []},
            seat,
            B.headquarters,
            start.x,
            start.y,
          ),
          at,
        ).toBeNull();
        const dist = walks[seat]!;
        // Everyone can march on everyone.
        for (const other of starts) {
          const door = doorTile({...other, side: 3}, FACE_SOUTH);
          expect(dist[tileIdx(door.x, door.y, map.size)]).toBeGreaterThan(-1);
        }
        const near = (node: number, steps: number): number =>
          nodesWithin(map, dist, node, steps);
        expect(near(Node.tree, 28), `${at} trees`).toBeGreaterThanOrEqual(12);
        expect(near(Node.tree, 45), `${at} wood`).toBeGreaterThanOrEqual(35);
        expect(near(Node.rock, 28), `${at} rock`).toBeGreaterThanOrEqual(4);
        expect(fishWithin(map, dist, 28), `${at} fish`).toBeGreaterThanOrEqual(
          3,
        );
        expect(near(Node.ironSand, 70), `${at} iron`).toBeGreaterThanOrEqual(3);
        expect(near(Node.sulfurVent, 80), `${at} sulfur`).toBeGreaterThan(0);
        const room = (
          type: BuildingTypeId,
          side: number,
          steps: number,
        ): number => sites(map, dist, type, side, steps);
        expect(
          room(B.ricePaddy, 2, 32),
          `${at} paddies`,
        ).toBeGreaterThanOrEqual(8);
        expect(room(B.quarry, 1, 30), `${at} quarry`).toBeGreaterThan(0);
        expect(room(B.fishery, 1, 32), `${at} fishery`).toBeGreaterThan(1);
        expect(room(B.ironSandPit, 1, 70), `${at} pit`).toBeGreaterThan(2);
        expect(room(B.teaPlantation, 2, 45), `${at} tea`).toBeGreaterThan(2);
        expect(room(B.fort, 2, 20), `${at} fort`).toBeGreaterThan(4);
        expect(room(B.harbour, 3, 70), `${at} harbour`).toBeGreaterThan(0);
      });
    });
  });

  it('still make a playable map at the smallest size', () => {
    for (const seats of [1, 2, 3, 4]) {
      const {map, starts} = make(seats, 4, 64);
      const dist = walk(map, starts[0]!);
      for (const other of starts) {
        const door = doorTile({...other, side: 3}, FACE_SOUTH);
        expect(dist[tileIdx(door.x, door.y, map.size)]).toBeGreaterThan(-1);
      }
    }
  });
});

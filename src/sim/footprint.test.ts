import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import {BUILDING_DEFS, buildingDef} from './defs/buildings.ts';
import {HILL_SLOPE} from './defs/mapGen.ts';
import {
  doorTile,
  footprintDistance,
  footprintOf,
  forEachFootprintTile,
  placementProblem,
  FACE_NORTH,
  FACE_SOUTH,
} from './footprint.ts';
import * as B from './ids/buildingTypeIdEnum.ts';
import * as Size from './ids/footprintSizeEnum.ts';
import * as Node from './ids/nodeIdEnum.ts';
import * as Site from './ids/siteRuleEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import * as U from './ids/unitTypeIdEnum.ts';
import {inPlayArea, playMin, recomputeBlocked} from './map.ts';
import {generateMap} from './mapGen.ts';
import {bareWorld} from './testUtils.ts';
import {
  destroyBuilding,
  placeBuilding,
  spawnUnit,
  type World,
} from './world.ts';

const view = (world: World) => ({
  map: world.map,
  buildings: world.buildings.values(),
});

describe('footprints', () => {
  it('are squares of 1, 2 and 3 tiles', () => {
    for (const side of [Size.S, Size.M, Size.L]) {
      const tiles: string[] = [];
      forEachFootprintTile({x: 4, y: 7, side}, (x, y) =>
        tiles.push(`${x},${y}`),
      );
      expect(tiles).toHaveLength(side * side);
    }
    expect(buildingDef(B.woodcutter).size).toBe(Size.S);
    expect(buildingDef(B.ricePaddy).size).toBe(Size.M);
    expect(buildingDef(B.headquarters).size).toBe(Size.L);
  });

  it('put the door outside, on the faced side', () => {
    const f = {x: 10, y: 10, side: 3};
    expect(doorTile(f, FACE_SOUTH)).toEqual({x: 11, y: 13});
    expect(doorTile(f, FACE_NORTH)).toEqual({x: 11, y: 9});
    expect(footprintDistance(f, 11, 13)).toBe(1);
    expect(footprintDistance(f, 12, 12)).toBe(0);
  });

  it('claim their tiles, and give them back', () => {
    const world = bareWorld();
    const x = playMin(world.map) + 5;
    const walker = spawnUnit(world, U.settler, 0, x + 0.5, x + 0.5);
    const b = placeBuilding(world, B.market, 0, x, x);
    forEachFootprintTile(footprintOf(b), (tx, ty) => {
      const i = tileIdx(tx, ty, world.map.size);
      expect(world.map.buildingAt[i]).toBe(b.id);
      expect(world.map.blocked[i]).toBe(1);
    });
    // Whoever stood there is moved to the door.
    expect(
      world.map.blocked[
        tileIdx(Math.floor(walker.x), Math.floor(walker.y), world.map.size)
      ],
    ).toBe(0);
    expect(world.pendingDeltas).toHaveLength(4);
    expect(placementProblem(view(world), 0, B.woodcutter, x, x)).toBe(
      'occupied',
    );
    destroyBuilding(world, b);
    expect(placementProblem(view(world), 0, B.woodcutter, x, x)).toBeNull();
  });

  it('hold 32-bit ids', () => {
    const world = bareWorld();
    world.nextId = 100_000;
    const x = playMin(world.map) + 5;
    const b = placeBuilding(world, B.woodcutter, 0, x, x);
    expect(world.map.buildingAt[tileIdx(x, x, world.map.size)]).toBe(b.id);
    expect(b.id).toBe(100_000);
  });
});

describe('placement', () => {
  const at = (world: World): number => playMin(world.map) + 8;

  function paint(
    world: World,
    x: number,
    y: number,
    what: {terrain?: number; node?: number},
  ): void {
    const i = tileIdx(x, y, world.map.size);
    if (what.terrain !== undefined) world.map.terrain[i] = what.terrain;
    if (what.node !== undefined) world.map.node[i] = what.node;
    recomputeBlocked(world.map);
  }

  it('keeps inside the play area', () => {
    const world = bareWorld();
    expect(placementProblem(view(world), 0, B.woodcutter, 0, 0)).toBe(
      'outOfBounds',
    );
  });

  it('wants wet ground for a paddy and a hill for tea', () => {
    const world = bareWorld();
    const x = at(world);
    expect(placementProblem(view(world), 0, B.ricePaddy, x, x)).toBe(
      'needsWetFlat',
    );
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      paint(world, x + dx!, x + dy!, {terrain: Terrain.wetFlat});
    }
    expect(placementProblem(view(world), 0, B.ricePaddy, x, x)).toBeNull();
    expect(placementProblem(view(world), 0, B.teaPlantation, x, x)).toBe(
      'needsHillside',
    );
  });

  it('puts a quarry by rock, a pit on sand and a fishery by water', () => {
    const world = bareWorld();
    const x = at(world);
    const problem = (type: typeof B.quarry | typeof B.fishery) =>
      placementProblem(view(world), 0, type, x, x);
    expect(problem(B.quarry)).toBe('needsRock');
    expect(problem(B.fishery)).toBe('needsWater');
    expect(placementProblem(view(world), 0, B.ironSandPit, x, x)).toBe(
      'needsIronSand',
    );
    paint(world, x + 3, x, {node: Node.rock});
    paint(world, x - 1, x, {terrain: Terrain.water});
    expect(problem(B.quarry)).toBeNull();
    expect(problem(B.fishery)).toBeNull();
    paint(world, x, x, {node: Node.ironSand});
    expect(placementProblem(view(world), 0, B.ironSandPit, x, x)).toBeNull();
    expect(problem(B.quarry)).toBe('occupied');
  });

  it('needs flatter ground the larger the building', () => {
    const world = bareWorld();
    const x = at(world);
    world.map.height[tileIdx(x, x, world.map.size)] = 0.4;
    world.map.height[tileIdx(x + 1, x, world.map.size)] = 0;
    expect(placementProblem(view(world), 0, B.headquarters, x, x)).toBe(
      'tooSteep',
    );
    expect(placementProblem(view(world), 0, B.market, x, x)).toBeNull();
  });

  it('takes every small building on flat and on sloped land', () => {
    const world = bareWorld();
    const x = at(world);
    const small = BUILDING_DEFS.filter(d => d.size === Size.S);
    const ground = [
      'badGround',
      'onMountain',
      'inForest',
      'tooSteep',
    ] as const satisfies readonly string[];
    const askAll = (): void => {
      for (const def of small) {
        const problem = placementProblem(view(world), 0, def.id, x, x);
        // Its own siting rule may still refuse it (rock, water, sand...).
        if (def.site === Site.buildable) expect(problem, def.key).toBeNull();
        else expect(ground, def.key).not.toContain(problem);
      }
    };
    askAll();
    // A hillside rising east and south, as steep as generated ones.
    for (let y = x - 4; y <= x + 4; y++) {
      for (let tx = x - 4; tx <= x + 4; tx++) {
        const i = tileIdx(tx, y, world.map.size);
        world.map.terrain[i] = Terrain.hillside;
        world.map.height[i] = 0.1 + (tx - x + 4 + y - x + 4) * HILL_SLOPE;
      }
    }
    askAll();
    // Medium and large keep theirs: a market fits, a headquarters does not.
    expect(placementProblem(view(world), 0, B.market, x, x)).toBeNull();
    expect(placementProblem(view(world), 0, B.headquarters, x - 1, x - 1)).toBe(
      'tooSteep',
    );
  });

  it('refuses mountain and water, naming which', () => {
    const world = bareWorld();
    const x = at(world);
    paint(world, x, x, {terrain: Terrain.mountain});
    paint(world, x + 4, x, {terrain: Terrain.water});
    const problem = (tx: number) =>
      placementProblem(view(world), 0, B.woodcutter, tx, x);
    expect(problem(x)).toBe('onMountain');
    expect(problem(x + 4)).toBe('badGround');
    // But for the pit on its iron sand.
    paint(world, x, x, {node: Node.ironSand});
    expect(placementProblem(view(world), 0, B.ironSandPit, x, x)).toBeNull();
  });

  it('takes a small building between the trees of a forest', () => {
    const world = bareWorld();
    const x = at(world);
    for (let y = x - 1; y <= x + 3; y++) {
      for (let tx = x - 1; tx <= x + 3; tx++) {
        paint(world, tx, y, {terrain: Terrain.forest});
      }
    }
    for (const type of [B.woodcutter, B.forester, B.shrine]) {
      expect(placementProblem(view(world), 0, type, x, x)).toBeNull();
    }
    // Not a medium or large one.
    expect(placementProblem(view(world), 0, B.market, x, x)).toBe('inForest');
    // Nor on a tree, which the woodcutter has to fell first.
    paint(world, x, x, {node: Node.tree});
    expect(placementProblem(view(world), 0, B.woodcutter, x, x)).toBe(
      'occupied',
    );
  });

  it('builds over a sapling, and clears it', () => {
    const world = bareWorld();
    const x = at(world);
    for (let y = x; y < x + 2; y++) {
      for (let tx = x; tx < x + 2; tx++) {
        paint(world, tx, y, {node: Node.sapling});
      }
    }
    expect(placementProblem(view(world), 0, B.woodcutter, x, x)).toBeNull();
    expect(placementProblem(view(world), 0, B.market, x, x)).toBeNull();
    placeBuilding(world, B.market, 0, x, x);
    forEachFootprintTile({x, y: x, side: 2}, (tx, ty) =>
      expect(world.map.node[tileIdx(tx, ty, world.map.size)]).toBe(Node.none),
    );
  });

  it('builds over a tree out of the woods, and clears it', () => {
    const world = bareWorld();
    const x = at(world);
    paint(world, x, x, {node: Node.tree});
    paint(world, x + 1, x + 1, {node: Node.tree});
    expect(placementProblem(view(world), 0, B.market, x, x)).toBeNull();
    placeBuilding(world, B.market, 0, x, x);
    forEachFootprintTile({x, y: x, side: 2}, (tx, ty) =>
      expect(world.map.node[tileIdx(tx, ty, world.map.size)]).toBe(Node.none),
    );
    // A rock still stands in the way.
    paint(world, x + 4, x, {node: Node.rock});
    expect(placementProblem(view(world), 0, B.woodcutter, x + 4, x)).toBe(
      'occupied',
    );
  });

  it('takes a small building on any free hillside of a generated map', () => {
    for (const [seed, play, seats] of [
      [1, 80, 2],
      [42, 100, 4],
    ] as const) {
      const {map} = generateMap(new Rng(seed), play, seats);
      const v = {map, buildings: []};
      let hillside = 0;
      for (let y = 0; y < map.size; y++) {
        for (let x = 0; x < map.size; x++) {
          const i = tileIdx(x, y, map.size);
          if (!inPlayArea(map, x, y) || map.terrain[i] !== Terrain.hillside) {
            continue;
          }
          if (map.node[i] !== Node.none) continue;
          hillside++;
          // The ground never refuses it; a door into water may.
          const problem = placementProblem(v, 0, B.woodcutter, x, y);
          expect([null, 'doorBlocked'], `${seed}: ${x},${y}`).toContain(
            problem,
          );
        }
      }
      expect(hillside).toBeGreaterThan(100);
    }
  });

  it('keeps the door clear', () => {
    const world = bareWorld();
    const x = at(world);
    paint(world, x, x + 1, {terrain: Terrain.water});
    expect(placementProblem(view(world), 0, B.woodcutter, x, x)).toBe(
      'doorBlocked',
    );
  });

  it('lets every buildable def be asked about', () => {
    const world = bareWorld();
    for (const def of BUILDING_DEFS) {
      expect(() =>
        placementProblem(view(world), 0, def.id, at(world), at(world)),
      ).not.toThrow();
    }
  });
});

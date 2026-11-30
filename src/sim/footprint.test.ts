import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import {BUILDING_DEFS, buildingDef} from './defs/buildings.ts';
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
import * as Terrain from './ids/terrainIdEnum.ts';
import * as U from './ids/unitTypeIdEnum.ts';
import {playMin, recomputeBlocked} from './map.ts';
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

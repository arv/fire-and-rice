/**
 * Buildings at any angle: how an angle and its side agree, what a turned
 * building needs round it, and how the angle is ordered, kept and shown.
 */
import {describe, expect, it} from 'vitest';
import {snapBuilding} from '../protocol/snapshot.ts';
import {tileIdx} from '../shared/grid.ts';
import {sanitizeCommand} from './commands.ts';
import {unitDef} from './defs/units.ts';
import {
  angleOfFacing,
  facingOfAngle,
  nextQuarter,
  placementProblem,
  resolveAngle,
  type Facing,
} from './footprint.ts';
import {hashWorld} from './hash.ts';
import * as B from './ids/buildingTypeIdEnum.ts';
import * as K from './ids/commandKindEnum.ts';
import * as Node from './ids/nodeIdEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import type {BuildingTypeId, TerrainId} from './ids/types.ts';
import * as U from './ids/unitTypeIdEnum.ts';
import * as Upgrade from './ids/upgradeIdEnum.ts';
import {playMin} from './map.ts';
import {deserializeWorld, serializeWorld} from './save.ts';
import {canPlantTree} from './systems/nature.ts';
import {bareWorld, run} from './testUtils.ts';
import {placeBuilding, spawnUnit, tileChanged, type World} from './world.ts';

const O = playMin(bareWorld(1).map);
const AT = O + 20;

const FACES = [0, 1, 2, 3] as const;

describe('a building’s angle', () => {
  it('has the quarter turn of each side, and the side nearest it', () => {
    expect(FACES.map(angleOfFacing)).toEqual([0, 192, 128, 64]);
    for (const facing of FACES) {
      const angle = angleOfFacing(facing);
      for (const off of [-31, 0, 31]) {
        expect(facingOfAngle((angle + off + 256) % 256)).toBe(facing);
      }
    }
  });

  it('goes to the quarter ahead, clockwise', () => {
    expect([0, 192, 128, 64].map(nextQuarter)).toEqual([192, 128, 64, 0]);
    expect([1, 63, 100, 200, 255].map(nextQuarter)).toEqual([
      0, 0, 64, 192, 192,
    ]);
  });

  it('is checked against the side, and stays square where the water says', () => {
    for (const type of [B.woodcutter, B.ricePaddy, B.teaPlantation]) {
      expect(resolveAngle(type, 1)).toBe(192);
      expect(resolveAngle(type, 0, 20)).toBe(20);
      expect(resolveAngle(type, 1, 20)).toBeNull();
      expect(resolveAngle(type, 0, 256)).toBeNull();
    }
    for (const type of [B.fishery, B.harbour]) {
      expect(resolveAngle(type, 0, 20)).toBeNull();
      expect(resolveAngle(type, 3, 64)).toBe(64);
    }
  });
});

function problem(world: World, x: number, y: number, angle: number) {
  return placementProblem(
    {map: world.map, buildings: world.buildings.values()},
    0,
    B.woodcutter,
    x,
    y,
    facingOfAngle(angle),
    angle,
  );
}

describe('the room a turned building takes', () => {
  it('needs the tiles along its sides open, and not the diagonal ones', () => {
    for (const [dx, dy, refused] of [
      [1, 0, true],
      [0, 1, true],
      [1, 1, false],
      [-1, -1, false],
      [2, 0, false],
    ] as const) {
      const world = bareWorld(1);
      placeBuilding(world, B.woodcutter, 0, AT + dx, AT + dy);
      expect(problem(world, AT, AT, 20) === 'noRoomToTurn').toBe(refused);
      expect(problem(world, AT, AT, 0)).not.toBe('noRoomToTurn');
    }
    for (const node of [Node.tree, Node.sapling, Node.rock]) {
      const world = bareWorld(1);
      const i = tileIdx(AT - 1, AT, world.map.size);
      world.map.node[i] = node;
      tileChanged(world, i);
      expect(problem(world, AT, AT, 20)).toBe('noRoomToTurn');
      expect(problem(world, AT, AT, 64)).toBeNull();
    }
  });

  it('is kept from later buildings, straight or turned, and from trees', () => {
    const world = bareWorld(1);
    placeBuilding(world, B.woodcutter, 0, AT, AT, {angle: 20});
    expect(problem(world, AT + 1, AT, 0)).toBe('besideTurned');
    expect(problem(world, AT + 1, AT + 1, 0)).toBeNull();
    expect(problem(world, AT + 2, AT, 20)).toBeNull();
    expect(canPlantTree(world, tileIdx(AT + 1, AT, world.map.size))).toBe(
      false,
    );
    expect(canPlantTree(world, tileIdx(AT + 1, AT + 1, world.map.size))).toBe(
      true,
    );
  });
});

function order(
  world: World,
  angle: number | undefined,
  facing: Facing = 0,
  type: BuildingTypeId = B.woodcutter,
) {
  const cmd = {kind: K.build, building: type, x: AT, y: AT, facing};
  run(world, 1, [
    {playerId: 0, cmd: angle === undefined ? cmd : {...cmd, angle}},
  ]);
  return [...world.buildings.values()].at(-1);
}

/** A seat that is not a person builds out of sight. */
function computerWorld(): World {
  const world = bareWorld(1);
  world.players[0]!.kind = PlayerKind.ai;
  return world;
}

/** A computer seat's world whose ground round (AT, AT) is all of one kind:
 * a medium building's square and the tiles along its sides. A castle away
 * from it opens every tier. */
function groundWorld(terrain: TerrainId): World {
  const world = computerWorld();
  placeBuilding(world, B.castle, 0, AT + 8, AT + 8, {built: true});
  for (let y = AT - 1; y <= AT + 2; y++) {
    for (let x = AT - 1; x <= AT + 2; x++) {
      const i = tileIdx(x, y, world.map.size);
      world.map.terrain[i] = terrain;
      tileChanged(world, i);
    }
  }
  return world;
}

describe('a build order with an angle', () => {
  it('stands the building at it, and shows it', () => {
    const b = order(computerWorld(), 230)!;
    expect([b.facing, b.angle]).toEqual([0, 230]);
    expect(snapBuilding(b)).toMatchObject({facing: 0, angle: 230});
  });

  it('without one is the quarter turn of its side', () => {
    expect(order(computerWorld(), undefined, 3)!.angle).toBe(64);
    const cmd = sanitizeCommand({
      kind: K.build,
      building: B.woodcutter,
      x: 1,
      y: 1,
      facing: 1,
    });
    expect(cmd).not.toHaveProperty('angle');
  });

  it('is refused where the angle is not the side’s, or not allowed', () => {
    expect(order(computerWorld(), 100, 0)).toBeUndefined();
    for (const angle of [-2, 256, 1.5]) {
      expect(
        sanitizeCommand({
          kind: K.build,
          building: B.woodcutter,
          x: 1,
          y: 1,
          facing: 0,
          angle,
        }),
      ).toBeNull();
    }
  });

  it('turns a field on its own ground, as any other building', () => {
    for (const [type, ground] of [
      [B.ricePaddy, Terrain.wetFlat],
      [B.teaPlantation, Terrain.hillside],
    ] as const) {
      const world = groundWorld(ground);
      const b = order(world, 10, 0, type)!;
      expect([b.type, b.facing, b.angle]).toEqual([type, 0, 10]);
    }
  });

  it('keeps a fishery to quarters, where the same order straight builds', () => {
    const world = computerWorld();
    const i = tileIdx(AT + 1, AT + 1, world.map.size);
    world.map.terrain[i] = Terrain.water;
    tileChanged(world, i);
    expect(order(world, 10, 0, B.fishery)).toBeUndefined();
    const b = order(world, 0, 0, B.fishery)!;
    expect([b.type, b.angle]).toEqual([B.fishery, 0]);
  });

  it('is kept by an upgrade into another building', () => {
    const world = bareWorld(1);
    world.admin.instantBuild = true;
    const fort = placeBuilding(world, B.fort, 0, AT, AT, {
      built: true,
      angle: 20,
    });
    run(world, 1, [
      {
        playerId: 0,
        cmd: {kind: K.upgrade, buildingId: fort.id, upgrade: Upgrade.castle},
      },
    ]);
    expect(fort.type).toBe(B.castle);
    expect(fort.angle).toBe(20);
  });
});

describe('a turned building and the fog', () => {
  /** A person with one settler, who sees the tile (AT, AT) and the one west
   * of it, but not the one east of it. */
  function watched(): World {
    const world = bareWorld(2);
    const {sight} = unitDef(U.settler);
    spawnUnit(world, U.settler, 0, AT - sight + 0.5, AT + 0.5);
    return world;
  }

  it('is only ordered where its sides are in sight too', () => {
    expect(order(watched(), 192, 1)?.angle).toBe(192);
    expect(order(watched(), 200, 1)).toBeUndefined();
  });

  it('tells nothing of itself while unseen', () => {
    const world = watched();
    const rival = placeBuilding(world, B.woodcutter, 1, AT + 1, AT, {
      angle: 20,
    });
    const built = order(world, 192, 1)!;
    expect([built.id === rival.id, built.owner]).toEqual([false, 0]);
  });
});

describe('a save and the angle', () => {
  const world = bareWorld(1);
  placeBuilding(world, B.woodcutter, 0, AT, AT, {angle: 230});
  placeBuilding(world, B.woodcutter, 0, AT + 4, AT, {facing: 1});

  it('keeps it, and hashes it', () => {
    const loaded = deserializeWorld(serializeWorld(world));
    expect([...loaded.buildings.values()].map(b => b.angle)).toEqual([
      230, 192,
    ]);
    expect(hashWorld(loaded)).toBe(hashWorld(world));
  });

  /** The save with each building's record put through `change`. */
  function rewritten(change: (b: Record<string, unknown>) => void): string {
    const file = JSON.parse(serializeWorld(world)) as {
      world: {buildings: [number, Record<string, unknown>][]};
    };
    for (const [, b] of file.world.buildings) change(b);
    return JSON.stringify(file);
  }

  it('from before it loads at each side’s quarter turn', () => {
    const old = rewritten(b => delete b['angle']);
    expect(
      [...deserializeWorld(old).buildings.values()].map(b => b.angle),
    ).toEqual([0, 192]);
  });

  it('is refused where the two disagree', () => {
    const bad = rewritten(b => (b['angle'] = 100));
    expect(() => deserializeWorld(bad)).toThrow(/angle/);
  });
});

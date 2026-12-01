import {describe, expect, it} from 'vitest';
import {tileIdx} from '../shared/grid.ts';
import {createWorld} from './create.ts';
import {checkInvariants} from './debug/invariants.ts';
import {START_ASHIGARU, START_SETTLERS, START_STOCK} from './defs/economy.ts';
import {hashWorld} from './hash.ts';
import * as Admin from './ids/adminActionEnum.ts';
import * as BuildingState from './ids/buildingStateEnum.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as K from './ids/commandKindEnum.ts';
import * as GoodId from './ids/goodIdEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as UnitTypeId from './ids/unitTypeIdEnum.ts';
import {bareWorld, run} from './testUtils.ts';
import {tickWorld} from './tick.ts';
import {killUnit, spawnUnit, CORPSE_TICKS} from './world.ts';

describe('a new world', () => {
  it('gives every seat the hand-off opening', () => {
    const world = createWorld({
      seed: 3,
      players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
    });
    for (const player of world.players) {
      const hq = [...world.buildings.values()].find(
        b => b.owner === player.id,
      )!;
      expect(hq.type).toBe(BuildingTypeId.headquarters);
      expect(hq.state).toBe(BuildingState.built);
      expect(hq.stock).toEqual(START_STOCK);
      const own = [...world.units.values()].filter(u => u.owner === player.id);
      const of = (kind: number) => own.filter(u => u.kind === kind).length;
      expect(of(UnitTypeId.settler)).toBe(START_SETTLERS);
      expect(of(UnitTypeId.ashigaru)).toBe(START_ASHIGARU);
    }
    expect(checkInvariants(world).violations).toEqual([]);
  });

  it('is the same world for the same seed, and not for another', () => {
    const config = {players: [{kind: PlayerKind.human}]};
    const a = createWorld({seed: 11, ...config});
    const b = createWorld({seed: 11, ...config});
    const c = createWorld({seed: 12, ...config});
    run(a, 100);
    run(b, 100);
    run(c, 100);
    expect(hashWorld(a)).toBe(hashWorld(b));
    expect(hashWorld(a)).not.toBe(hashWorld(c));
  });

  it('ticks', () => {
    const world = createWorld(1);
    run(world, 500);
    expect(world.tick).toBe(500);
    expect(checkInvariants(world).violations).toEqual([]);
  });
});

describe('orders', () => {
  it('walk a unit to where it was sent', () => {
    const world = bareWorld();
    const unit = spawnUnit(world, UnitTypeId.settler, 0, 30.5, 30.5);
    run(world, 200, [
      {
        playerId: 0,
        cmd: {
          kind: K.moveUnits,
          unitIds: [unit.id],
          x: 36,
          y: 33,
          queue: false,
        },
      },
    ]);
    expect([unit.x, unit.y]).toEqual([36.5, 33.5]);
    expect(unit.path.length).toBe(unit.pathIdx);
  });

  it('spread a group over neighbouring tiles', () => {
    const world = bareWorld();
    const ids = [0, 1, 2, 3, 4].map(
      i => spawnUnit(world, UnitTypeId.settler, 0, 30.5 + i, 30.5).id,
    );
    run(world, 400, [
      {
        playerId: 0,
        cmd: {kind: K.moveUnits, unitIds: ids, x: 40, y: 40, queue: false},
      },
    ]);
    const tiles = ids.map(id => {
      const u = world.units.get(id)!;
      return tileIdx(Math.floor(u.x), Math.floor(u.y), world.map.size);
    });
    expect(new Set(tiles).size).toBe(ids.length);
  });

  it("are refused for another seat's units", () => {
    const world = bareWorld(2);
    const unit = spawnUnit(world, UnitTypeId.settler, 0, 30.5, 30.5);
    run(world, 40, [
      {
        playerId: 1,
        cmd: {
          kind: K.moveUnits,
          unitIds: [unit.id],
          x: 36,
          y: 33,
          queue: false,
        },
      },
    ]);
    expect([unit.x, unit.y]).toEqual([30.5, 30.5]);
  });

  it('build and demolish, and the record leaves at the end of the tick', () => {
    const world = bareWorld();
    // A person builds where it can see.
    spawnUnit(world, UnitTypeId.settler, 0, 40.5, 38.5);
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.build,
          building: BuildingTypeId.woodcutter,
          x: 40,
          y: 40,
          facing: 0,
        },
      },
    ]);
    const [site] = [...world.buildings.values()];
    expect(site!.state).toBe(BuildingState.site);
    expect(site!.needs).toEqual({[GoodId.log]: 2});
    tickWorld(world, [
      {playerId: 0, cmd: {kind: K.demolish, buildingId: site!.id}},
    ]);
    expect(world.buildings.size).toBe(0);
    expect(world.map.buildingAt.every(id => id === -1)).toBe(true);
    expect(checkInvariants(world).violations).toEqual([]);
  });

  it('may build over the door of what the same tick demolished', () => {
    const world = bareWorld();
    spawnUnit(world, UnitTypeId.settler, 0, 40.5, 38.5);
    const build = (y: number) =>
      ({
        playerId: 0,
        cmd: {
          kind: K.build,
          building: BuildingTypeId.woodcutter,
          x: 40,
          y,
          facing: 0,
        },
      }) as const;
    tickWorld(world, [build(40)]);
    const [first] = [...world.buildings.values()];
    tickWorld(world, [build(41)]);
    expect(world.buildings.size).toBe(1);
    tickWorld(world, [
      {playerId: 0, cmd: {kind: K.demolish, buildingId: first!.id}},
      build(41),
    ]);
    expect([...world.buildings.values()].map(b => b.y)).toEqual([41]);
  });

  it('honour admin only where the world allows it', () => {
    const grant = {
      kind: K.admin,
      action: Admin.spawnUnit,
      arg: UnitTypeId.packHorse,
      count: 3,
      x: 40,
      y: 40,
    } as const;
    const open = bareWorld();
    run(open, 1, [{playerId: 0, cmd: grant}]);
    expect(open.units.size).toBe(3);
    const shut = bareWorld();
    shut.admin.enabled = false;
    run(shut, 1, [{playerId: 0, cmd: grant}]);
    expect(shut.units.size).toBe(0);
  });
});

describe('the dead', () => {
  it('lie a while and are then removed', () => {
    const world = bareWorld();
    const unit = spawnUnit(world, UnitTypeId.settler, 0, 30.5, 30.5);
    killUnit(world, unit);
    run(world, CORPSE_TICKS);
    expect(world.units.has(unit.id)).toBe(true);
    run(world, 2);
    expect(world.units.has(unit.id)).toBe(false);
  });
});

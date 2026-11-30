/** Soldiers take up room. */
import {describe, expect, it} from 'vitest';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {UnitTypeId as Kind} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Unit, type World} from '../world.ts';
import {MOUNTED_SEPARATION, SEPARATION} from './separation.ts';

const {ashigaru, musketeer, samurai, settler} = UnitTypeId;
const O = playMin(blankMap(64));

function man(
  world: World,
  x: number,
  y: number,
  kind: Kind = ashigaru,
  owner = 0,
): Unit {
  return spawnUnit(world, kind, owner, O + x + 0.5, O + y + 0.5);
}

function closest(units: Unit[]): number {
  let best = Infinity;
  for (const a of units) {
    for (const b of units) {
      if (a !== b) best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y));
    }
  }
  return best;
}

describe('room', () => {
  it('parts soldiers standing on one spot, and leaves civilians', () => {
    const world = bareWorld();
    const soldiers = [man(world, 10, 10), man(world, 10, 10)];
    const walkers = [man(world, 20, 10, settler), man(world, 20, 10, settler)];
    run(world, 40);
    expect(closest(soldiers)).toBeGreaterThanOrEqual(SEPARATION - 0.01);
    expect(closest(walkers)).toBe(0);
  });

  it('fans a squad out along the wall it attacks', () => {
    const world = bareWorld(2);
    const hq = placeBuilding(
      world,
      BuildingTypeId.headquarters,
      1,
      O + 20,
      O + 10,
      {built: true},
    );
    // Near enough to see it, which naming it takes.
    const squad = [0, 1, 2, 3, 4, 5].map(i => man(world, 14, 9 + i));
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.attackTarget,
          unitIds: squad.map(u => u.id),
          targetId: hq.id,
        },
      },
    ]);
    run(world, 20 * 20);
    expect(closest(squad)).toBeGreaterThan(SEPARATION * 0.7);
    expect(hq.hp).toBeLessThan(hq.maxHp);
  });

  it('stands a crowd of attackers side by side, not on top of each other', () => {
    const world = bareWorld(2);
    const fort = placeBuilding(world, BuildingTypeId.fort, 1, O + 24, O + 20, {
      built: true,
    });
    fort.hp = fort.maxHp = 1e9;
    // Far more than fit along its walls.
    const crowd = Array.from({length: 30}, (_, i) =>
      man(world, 17 + (i % 4), 17 + ((i / 4) | 0)),
    );
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.attackTarget,
          unitIds: crowd.map(u => u.id),
          targetId: fort.id,
        },
      },
    ]);
    // Jostling into place takes a while; then nobody shares a spot.
    run(world, 20 * 25);
    for (let t = 0; t < 20 * 5; t++) {
      tickWorld(world, []);
      expect(closest(crowd)).toBeGreaterThan(SEPARATION * 0.75);
    }
  });

  it('gives two riders on the same side room for their horses', () => {
    const world = bareWorld(2);
    const fort = placeBuilding(world, BuildingTypeId.fort, 1, O + 24, O + 20, {
      built: true,
    });
    fort.hp = fort.maxHp = 1e9;
    const riders = Array.from({length: 12}, (_, i) =>
      man(world, 17 + (i % 4), 18 + ((i / 4) | 0), samurai),
    );
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.attackTarget,
          unitIds: riders.map(u => u.id),
          targetId: fort.id,
        },
      },
    ]);
    run(world, 20 * 25);
    expect(closest(riders)).toBeGreaterThan(MOUNTED_SEPARATION - 0.05);
  });

  it('never holds a slow squad short of the way through rough ground', () => {
    const world = bareWorld();
    // Forest from here on: walked slowly.
    for (let y = 0; y < 20; y++) {
      for (let x = 14; x < 30; x++) {
        world.map.terrain[(O + y) * world.map.size + O + x] = Terrain.forest;
      }
    }
    // Packed together, and held to the musketeers' pace.
    const squad = Array.from({length: 12}, (_, i) =>
      man(world, 13, 10, i < 6 ? ashigaru : musketeer),
    );
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.moveUnits,
          unitIds: squad.map(u => u.id),
          x: O + 24,
          y: O + 10,
          queue: false,
        },
      },
    ]);
    run(world, 20 * 30);
    for (const u of squad) expect(u.x).toBeGreaterThan(O + 20);
  });

  it('does not let a walker through an enemy’s standing line', () => {
    const world = bareWorld(2);
    // A rank across a gap in a wall: tiles above and below are blocked.
    const {size, blocked} = world.map;
    for (let x = 18; x <= 22; x++) {
      blocked[(O + 9) * size + O + x] = 1;
      blocked[(O + 12) * size + O + x] = 1;
    }
    const line = [
      man(world, 20, 10, samurai, 1),
      man(world, 20, 11, samurai, 1),
    ];
    tickWorld(world, [
      {
        playerId: 1,
        cmd: {kind: K.holdPosition, unitIds: line.map(u => u.id)},
      },
    ]);
    const runner = man(world, 19, 10, samurai);
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.attackMove,
          unitIds: [runner.id],
          x: O + 22,
          y: O + 10,
          queue: false,
          half: false,
        },
      },
    ]);
    // It turns on the one in its way rather than pushing past.
    run(world, 20);
    expect(line.map(u => u.id)).toContain(runner.targetId);
    expect(runner.x).toBeLessThan(O + 20.5);
  });
});

/** Tiers and upgrades, ordered as a player would and carried out by the
 * village's own people. */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {buildCommand, village, type Village} from '../debug/scenario.ts';
import {buildingDef} from '../defs/buildings.ts';
import {goodCount} from '../defs/goods.ts';
import {doorTile, footprintOf, growthProblem} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  UpgradeId as Upgrade,
} from '../ids/types.ts';
import * as UpgradeId from '../ids/upgradeIdEnum.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  placeBuilding,
  tileChanged,
  type Building,
  type World,
} from '../world.ts';
import {crewSlice} from './constructionCrew.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {populationCapOf} from './population.ts';
import {takeUpPost} from './staffing.ts';
import {getSlice} from './system.ts';

const MINUTE = 20 * 60;

function order(world: World, ...cmds: SimCommand[]): void {
  tickWorld(
    world,
    cmds.map(cmd => ({playerId: 0, cmd})),
  );
}

function built(
  v: Village,
  type: BuildingType,
  dx: number,
  dy: number,
): Building {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built: true,
  });
}

function upgrade(world: World, b: Building, kind: Upgrade): void {
  order(world, {kind: K.upgrade, buildingId: b.id, upgrade: kind});
}

/** Tick until `done`, or fail after `limit` ticks. */
function until(world: World, limit: number, done: () => boolean): number {
  for (let t = 0; t < limit; t++) {
    if (done()) return t;
    tickWorld(world, []);
  }
  expect(done()).toBe(true);
  return limit;
}

function of(world: World, type: BuildingType): Building[] {
  return [...world.buildings.values()].filter(b => b.type === type);
}

describe('tiers', () => {
  it('refuses a tier II building until the seat holds a fort', () => {
    const v = village();
    const smithy = buildCommand(BuildingTypeId.smithy, v.at.x + 8, v.at.y);
    order(v.world, smithy);
    expect(of(v.world, BuildingTypeId.smithy)).toHaveLength(0);
    built(v, BuildingTypeId.fort, 8, -8);
    order(v.world, smithy);
    expect(of(v.world, BuildingTypeId.smithy)).toHaveLength(1);
  });

  it('opens tier II when the fort a player ordered is finished', () => {
    const v = village();
    order(v.world, buildCommand(BuildingTypeId.fort, v.at.x + 8, v.at.y));
    expect(v.world.players[0]!.tier).toBe(Tier.village);
    let news = 0;
    for (let t = 0; t < 4 * MINUTE; t++) {
      tickWorld(v.world, []);
      for (const e of v.world.pendingEvents.splice(0)) {
        if (e.kind === Event.tierUnlocked) news++;
      }
    }
    expect(of(v.world, BuildingTypeId.fort)[0]!.state).toBe(State.built);
    expect(v.world.players[0]!.tier).toBe(Tier.domain);
    expect(news).toBe(1);
  });

  it('keeps the tier but not the right to build once the fort is lost', () => {
    const v = village();
    const fort = built(v, BuildingTypeId.fort, 8, -8);
    run(v.world, 1);
    destroyBuilding(v.world, fort);
    run(v.world, 1);
    expect(v.world.players[0]!.tier).toBe(Tier.domain);
    order(v.world, buildCommand(BuildingTypeId.smithy, v.at.x + 8, v.at.y));
    expect(of(v.world, BuildingTypeId.smithy)).toHaveLength(0);
  });

  it('opens tier III with a castle, which opens tier II too', () => {
    const v = village();
    built(v, BuildingTypeId.castle, 8, -8);
    order(
      v.world,
      buildCommand(BuildingTypeId.smithy, v.at.x + 8, v.at.y + 1),
      buildCommand(BuildingTypeId.powderMill, v.at.x + 8, v.at.y + 5),
    );
    expect(v.world.players[0]!.tier).toBe(Tier.province);
    expect(of(v.world, BuildingTypeId.smithy)).toHaveLength(1);
    expect(of(v.world, BuildingTypeId.powderMill)).toHaveLength(1);
  });
});

describe('upgrading into a bigger building', () => {
  it('turns a watchtower into a fort that grows behind its door', () => {
    const v = village();
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    const door = doorTile(footprintOf(tower), tower.facing);
    const mark = markLedger(v.world);
    const cap = populationCapOf(v.world, 0);
    upgrade(v.world, tower, UpgradeId.fort);
    expect(tower.needs).toEqual({[GoodId.log]: 2, [GoodId.stone]: 3});
    until(v.world, 4 * MINUTE, () => tower.type === BuildingTypeId.fort);

    expect(footprintOf(tower)).toEqual({
      x: v.at.x + 7,
      y: v.at.y - 1,
      side: 2,
    });
    expect(doorTile(footprintOf(tower), tower.facing)).toEqual(door);
    expect(tower.upgrade).toBe(0);
    expect(tower.upgrades).toEqual([]);
    expect(tower.maxHp).toBe(buildingDef(BuildingTypeId.fort).hp);
    expect(tower.hp).toBe(tower.maxHp);
    expect(getSlice(v.world, crewSlice).size).toBe(0);
    expect(populationCapOf(v.world, 0)).toBe(cap + 10);
    run(v.world, 2);
    expect(v.world.players[0]!.tier).toBe(Tier.domain);
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('is refused where something stands on the ground it needs', () => {
    const v = village();
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    const idx = tileIdx(tower.x - 1, tower.y, v.world.map.size);
    v.world.map.node[idx] = Node.tree;
    v.world.map.nodeAmt[idx] = 1;
    tileChanged(v.world, idx);
    expect(
      growthProblem(
        {map: v.world.map, buildings: v.world.buildings.values()},
        tower,
        BuildingTypeId.fort,
      ),
    ).toBe('occupied');
    upgrade(v.world, tower, UpgradeId.fort);
    expect(tower.upgrade).toBe(0);
  });

  it('reserves that ground while the upgrade goes in', () => {
    const v = village();
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    upgrade(v.world, tower, UpgradeId.fort);
    order(
      v.world,
      buildCommand(BuildingTypeId.woodcutter, tower.x - 1, tower.y - 1),
    );
    expect(of(v.world, BuildingTypeId.woodcutter)).toHaveLength(0);
  });

  it('needs a fort held before a fort may become a castle', () => {
    const v = village();
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    upgrade(v.world, tower, UpgradeId.castle);
    expect(tower.upgrade).toBe(0);
    const fort = built(v, BuildingTypeId.fort, 8, -8);
    upgrade(v.world, fort, UpgradeId.castle);
    expect(fort.upgrade).toBe(UpgradeId.castle);
  });

  it('carries pig iron to a fort until it is a castle', () => {
    const v = village();
    v.hq.stock[GoodId.pigIron] = 2;
    const fort = built(v, BuildingTypeId.fort, 8, 0);
    upgrade(v.world, fort, UpgradeId.castle);
    until(v.world, 6 * MINUTE, () => fort.type === BuildingTypeId.castle);
    expect(goodCount(v.hq.stock, GoodId.pigIron)).toBe(0);
    expect(footprintOf(fort).side).toBe(3);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });
});

describe('upgrading in place', () => {
  it('installs a weir while the farmer keeps the post', () => {
    const v = village();
    built(v, BuildingTypeId.fort, 8, -8);
    const paddy = built(v, BuildingTypeId.ricePaddy, 8, 0);
    const mark = markLedger(v.world);
    run(v.world, MINUTE);
    const farmer = paddy.workerId;
    expect(farmer).toBeGreaterThan(0);
    upgrade(v.world, paddy, UpgradeId.irrigationWeir);
    until(v.world, 4 * MINUTE, () => paddy.upgrades.length > 0);
    expect(paddy.upgrades).toEqual([UpgradeId.irrigationWeir]);
    expect(paddy.workerId).toBe(farmer);
    // Not twice.
    upgrade(v.world, paddy, UpgradeId.irrigationWeir);
    expect(paddy.upgrade).toBe(0);
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('works at half speed while the builder installs it', () => {
    const v = village();
    const kiln = built(v, BuildingTypeId.charcoalKiln, 8, 0);
    const burner = [...v.world.units.values()][0]!;
    const door = doorTile(footprintOf(kiln), kiln.facing);
    burner.x = door.x + 0.5;
    burner.y = door.y + 0.5;
    takeUpPost(v.world, burner, kiln);
    kiln.inputs = {[GoodId.log]: 4};
    run(v.world, 10);
    const before = kiln.progress;
    run(v.world, 100);
    expect(kiln.progress - before).toBe(100);
    // An upgrade part way installed (no kiln has one: the pace is the same
    // for any).
    kiln.upgrade = UpgradeId.stoneWalls;
    kiln.buildTicks = 1;
    kiln.buildTotal = 10 * MINUTE;
    const from = kiln.progress;
    run(v.world, 100);
    expect(kiln.progress - from).toBe(50);
  });

  it('frees the ground and the builder when the building is demolished', () => {
    const v = village();
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    upgrade(v.world, tower, UpgradeId.fort);
    run(v.world, MINUTE / 2);
    order(v.world, {kind: K.demolish, buildingId: tower.id});
    run(v.world, MINUTE);
    expect(getSlice(v.world, crewSlice).size).toBe(0);
    order(
      v.world,
      buildCommand(BuildingTypeId.woodcutter, v.at.x + 7, v.at.y - 1),
    );
    expect(of(v.world, BuildingTypeId.woodcutter)).toHaveLength(1);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });
});

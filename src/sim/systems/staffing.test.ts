import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {village, type Village} from '../debug/scenario.ts';
import {goodCount} from '../defs/goods.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  killUnit,
  placeBuilding,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {HAUL, TO_DEST, trainOf, type Job} from './logisticsJobs.ts';
import {checkLedger, countGoods, markLedger} from './logisticsLedger.ts';

const MINUTE = 60 * TICKS_PER_SECOND;

/** A building already standing, near the headquarters. */
function built(v: Village, type: BuildingType, dy = 0): Building {
  return placeBuilding(v.world, type, 0, v.at.x - 8, v.at.y + dy, {
    built: true,
  });
}

/** Whoever has this good in their hands. */
function holderOf(world: World, good: number): Unit | undefined {
  return [...world.units.values()].find(u => u.carryGood === good);
}

/** A village with one axe, and a woodcutter's hut that wants it. */
function oneAxe() {
  const v = village();
  v.hq.stock[GoodId.axe] = 1;
  const hut = built(v, BuildingTypeId.woodcutter);
  return {...v, hut, mark: markLedger(v.world)};
}

/** One tick on: the axe is back on the shelf, once, and nowhere else. */
function expectAxeShelved(
  {world, hq, mark}: ReturnType<typeof oneAxe>,
  dead: Unit,
): void {
  run(world, 1);
  expect(hq.stock[GoodId.axe]).toBe(1);
  expect(goodCount(countGoods(world), GoodId.axe)).toBe(1);
  expect(dead.profession).toBe(Profession.none);
  expect(dead.carryGood).not.toBe(GoodId.axe);
  expect(checkLedger(world, mark)).toEqual([]);
  expect(checkInvariants(world).violations).toEqual([]);
}

function runUntil(world: World, ticks: number, done: () => boolean): void {
  for (let t = 0; t < ticks && !done(); t++) run(world, 1);
  expect(done()).toBe(true);
}

describe('the tool of somebody who dies', () => {
  it('goes back to store, so the last shovel can be used again', () => {
    const v = village();
    const {world, hq} = v;
    hq.stock[GoodId.shovel] = 1;
    const pit = built(v, BuildingTypeId.ironSandPit);
    runUntil(world, MINUTE, () => pit.workerId >= 0);
    expect(hq.stock[GoodId.shovel]).toBeUndefined();
    const mark = markLedger(world);
    const first = pit.workerId;

    killUnit(world, world.units.get(first)!);
    runUntil(world, MINUTE, () => pit.workerId >= 0 && pit.workerId !== first);

    expect(goodCount(countGoods(world), GoodId.shovel)).toBe(1);
    expect(checkLedger(world, mark)).toEqual([]);
    expect(checkInvariants(world).violations).toEqual([]);
  });

  it('does not set a smithy to forging another', () => {
    const v = village();
    const {world, hq} = v;
    // Placed first, so it picks its work before the pit says what it lacks.
    const smithy = built(v, BuildingTypeId.smithy, -6);
    world.players[0]!.smithy = [];
    smithy.inputs = {[GoodId.pigIron]: 2, [GoodId.charcoal]: 2};
    hq.stock[GoodId.shovel] = 1;
    const pit = built(v, BuildingTypeId.ironSandPit);
    runUntil(world, MINUTE, () => pit.workerId >= 0 && smithy.workerId >= 0);
    run(world, 40);
    expect(smithy.progress).toBe(0);

    killUnit(world, world.units.get(pit.workerId)!);
    for (let t = 0; t < 40; t++) {
      run(world, 1);
      expect(smithy.progress).toBe(0);
    }
    expect(smithy.inputs[GoodId.pigIron]).toBe(2);
  });

  it('goes back when they die on the way to the post', () => {
    const v = oneAxe();
    const {world, hq, hut} = v;
    runUntil(world, MINUTE, () => !!holderOf(world, GoodId.axe));
    expect(hut.workerId).toBe(-1);
    expect(hq.stock[GoodId.axe]).toBeUndefined();
    const walker = holderOf(world, GoodId.axe)!;
    killUnit(world, walker);
    expectAxeShelved(v, walker);
  });

  it('goes back when they die carrying it home', () => {
    const v = oneAxe();
    const {world, hut} = v;
    runUntil(world, MINUTE, () => hut.workerId >= 0);
    const worker = world.units.get(hut.workerId)!;
    tickWorld(world, [
      {playerId: 0, cmd: {kind: K.demolish, buildingId: hut.id}},
    ]);
    // Demolishing pays materials back, so the ledger starts over here.
    v.mark = markLedger(world);
    expect(worker.carryGood).toBe(GoodId.axe);
    killUnit(world, worker);
    expectAxeShelved(v, worker);
  });

  it('goes back when their workplace burns the same tick', () => {
    const v = oneAxe();
    const {world, hut} = v;
    runUntil(world, MINUTE, () => hut.workerId >= 0);
    const worker = world.units.get(hut.workerId)!;
    killUnit(world, worker);
    destroyBuilding(world, hut);
    run(world, 1);
    v.mark = markLedger(world);
    expect(worker.kind).toBe(UnitTypeId.worker);
    expectAxeShelved(v, worker);
  });

  it("is a builder's hammer too", () => {
    const v = village();
    const {world, hq} = v;
    hq.stock[GoodId.hammer] = 1;
    const site = placeBuilding(
      world,
      BuildingTypeId.woodcutter,
      0,
      v.at.x - 8,
      v.at.y,
    );
    runUntil(world, MINUTE, () => site.workerId >= 0);
    const mark = markLedger(world);
    const first = site.workerId;
    killUnit(world, world.units.get(first)!);
    runUntil(
      world,
      MINUTE,
      () => site.workerId >= 0 && site.workerId !== first,
    );
    expect(goodCount(countGoods(world), GoodId.hammer)).toBe(1);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('is saved from a load, while the rest of the load is lost', () => {
    const {world, hq, at} = village(0);
    const horse = (good: number): Unit => {
      const u = spawnUnit(world, UnitTypeId.packHorse, 0, at.x - 3, at.y + 6);
      // On its back, bound for the headquarters.
      trainOf(world, u).legs.push({
        kind: HAUL,
        good: good as Job['good'],
        count: 3,
        from: -1,
        to: hq.id,
        phase: TO_DEST,
        until: 0,
        shipTo: -1,
        dest: -1,
      });
      return u;
    };
    const tools = horse(GoodId.pick);
    const logs = horse(GoodId.log);
    const picks = goodCount(hq.stock, GoodId.pick);
    const logsInStore = goodCount(hq.stock, GoodId.log);
    const mark = markLedger(world);
    killUnit(world, tools);
    killUnit(world, logs);
    run(world, 1);
    expect(hq.stock[GoodId.pick]).toBe(picks + 3);
    expect(goodCount(hq.stock, GoodId.log)).toBe(logsInStore);
    expect(goodCount(countGoods(world), GoodId.log)).toBe(logsInStore);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('is lost only when no store of theirs takes it', () => {
    const v = oneAxe();
    const {world, hq, hut} = v;
    runUntil(world, MINUTE, () => hut.workerId >= 0);
    // A granary takes food only.
    const granary = built(v, BuildingTypeId.granary, 8);
    destroyBuilding(world, hq);
    run(world, 1);
    const mark = markLedger(world);
    killUnit(world, world.units.get(hut.workerId)!);
    run(world, 1);
    expect(granary.stock[GoodId.axe]).toBeUndefined();
    expect(goodCount(countGoods(world), GoodId.axe)).toBe(0);
    expect(checkLedger(world, mark)).toEqual([]);
  });
});

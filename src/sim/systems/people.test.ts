import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {spawnSettlers, village, type Village} from '../debug/scenario.ts';
import {
  BASE_POPULATION_CAP,
  HEAVY_CYCLES_PER_FOOD,
  RECRUIT_RICE_ON_HAND,
  RECRUIT_TICKS,
} from '../defs/economy.ts';
import {goodCount} from '../defs/goods.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  killUnit,
  placeBuilding,
  spawnUnit,
  tileChanged,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {HAUL, jobsSlice, type Job} from './logisticsJobs.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {populationCapOf, populationOf} from './population.ts';
import {takeUpPost} from './staffing.ts';
import {getSlice} from './system.ts';

const MINUTE = 20 * 60;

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

/** A settler already working at a building. */
function man(world: World, b: Building): Unit {
  const door = doorTile(footprintOf(b), b.facing);
  const unit = spawnUnit(
    world,
    UnitTypeId.settler,
    b.owner,
    door.x + 0.5,
    door.y + 0.5,
  );
  takeUpPost(world, unit, b);
  return unit;
}

function runUntil(world: World, limit: number, done: () => boolean): number {
  for (let t = 0; t < limit; t++) {
    if (done()) return t;
    tickWorld(world, []);
  }
  throw new Error(`not done after ${limit} ticks`);
}

function clean(world: World): void {
  expect(checkInvariants(world).violations).toEqual([]);
}

describe('recruiting', () => {
  it('brings a settler every half minute for a rice each', () => {
    const v = village(5);
    const {world, hq} = v;
    const mark = markLedger(world);
    run(world, RECRUIT_TICKS - 1);
    expect(populationOf(world, 0)).toBe(5);
    expect(goodCount(hq.stock, GoodId.rice)).toBe(25);
    run(world, 1);
    expect(populationOf(world, 0)).toBe(6);
    expect(goodCount(hq.stock, GoodId.rice)).toBe(24);
    run(world, 3 * RECRUIT_TICKS);
    expect(populationOf(world, 0)).toBe(9);
    expect(goodCount(hq.stock, GoodId.rice)).toBe(21);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('stops at the population cap, and starts again after a death', () => {
    const v = village(BASE_POPULATION_CAP - 1);
    const {world, hq} = v;
    run(world, 4 * RECRUIT_TICKS);
    expect(populationOf(world, 0)).toBe(BASE_POPULATION_CAP);
    expect(goodCount(hq.stock, GoodId.rice)).toBe(24);
    killUnit(world, [...world.units.values()][0]!);
    run(world, RECRUIT_TICKS + 1);
    expect(populationOf(world, 0)).toBe(BASE_POPULATION_CAP);
    expect(goodCount(hq.stock, GoodId.rice)).toBe(23);
  });

  it('waits for rice, keeping the time already waited', () => {
    const v = village(2);
    const {world, hq} = v;
    run(world, RECRUIT_TICKS - 10);
    delete hq.stock[GoodId.rice];
    run(world, 5 * RECRUIT_TICKS);
    expect(populationOf(world, 0)).toBe(2);
    hq.stock[GoodId.rice] = 1;
    run(world, 10);
    expect(populationOf(world, 0)).toBe(3);
    expect(hq.stock[GoodId.rice]).toBeUndefined();
  });

  it('happens at a castle too, with rice that carriers bring it', () => {
    const v = village(6);
    const {world} = v;
    const castle = built(v, BuildingTypeId.castle, -8, 8);
    const cap = populationCapOf(world, 0);
    expect(cap).toBe(BASE_POPULATION_CAP + 20);
    const mark = markLedger(world);
    runUntil(
      world,
      3 * MINUTE,
      () => goodCount(castle.inputs, GoodId.rice) > 0,
    );
    run(world, 3 * RECRUIT_TICKS);
    // Three from each of the two.
    expect(populationOf(world, 0)).toBeGreaterThanOrEqual(11);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });
});

/** The rice hauls booked now. */
function riceHauls(world: World): Job[] {
  return [...getSlice(world, jobsSlice).values()].filter(
    j => j.kind === HAUL && j.good === GoodId.rice,
  );
}

/** A village whose rice is all in a granary beside the headquarters. */
function granaryRice(settlers: number, rice: number) {
  const v = village(settlers);
  delete v.hq.stock[GoodId.rice];
  const granary = built(v, BuildingTypeId.granary, 5, 0);
  granary.stock = {[GoodId.rice]: rice};
  return {...v, granary};
}

describe('rice for the headquarters', () => {
  it('is brought from a granary, and recruited with', () => {
    const {world, granary} = granaryRice(6, 24);
    const mark = markLedger(world);
    run(world, 4 * RECRUIT_TICKS);
    expect(populationOf(world, 0)).toBeGreaterThanOrEqual(9);
    expect(goodCount(granary.stock, GoodId.rice)).toBeLessThanOrEqual(21);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('goes one way, and no more than it keeps on hand', () => {
    const {world, hq, granary} = granaryRice(BASE_POPULATION_CAP, 24);
    for (let t = 0; t < 3 * MINUTE; t++) {
      tickWorld(world, []);
      const hauls = riceHauls(world);
      expect(hauls.filter(j => j.to !== hq.id)).toEqual([]);
      expect(hauls.filter(j => j.from !== granary.id)).toEqual([]);
      const coming = hauls.reduce((n, j) => n + j.count, 0);
      const onShelf = goodCount(hq.stock, GoodId.rice);
      expect(onShelf + coming).toBeLessThanOrEqual(RECRUIT_RICE_ON_HAND);
    }
    // Nobody to recruit, so it fills its keep once and then rests.
    expect(hq.stock[GoodId.rice]).toBe(RECRUIT_RICE_ON_HAND);
    expect(granary.stock[GoodId.rice]).toBe(24 - RECRUIT_RICE_ON_HAND);
    expect(riceHauls(world)).toEqual([]);
  });

  it('is not asked for while its own shelves hold enough', () => {
    const v = village(6);
    const granary = built(v, BuildingTypeId.granary, 5, 0);
    granary.stock = {[GoodId.rice]: 24};
    for (let t = 0; t < MINUTE; t++) {
      tickWorld(v.world, []);
      expect(riceHauls(v.world)).toEqual([]);
    }
    expect(granary.stock[GoodId.rice]).toBe(24);
  });

  it('is not asked for while it is paused', () => {
    const {world, hq, granary} = granaryRice(6, 24);
    hq.paused = true;
    run(world, MINUTE);
    expect(hq.stock[GoodId.rice]).toBeUndefined();
    expect(granary.stock[GoodId.rice]).toBe(24);
  });

  it('is replaced while a carrier is on the way to take it', () => {
    const {world, hq} = granaryRice(BASE_POPULATION_CAP, 24);
    // A quarry a long walk off takes food from the shelves it is nearer.
    hq.stock[GoodId.rice] = RECRUIT_RICE_ON_HAND;
    delete hq.stock[GoodId.fish];
    const v = {world, hq, at: {x: hq.x, y: hq.y}};
    rockBeside(v, -9, 0);
    man(world, built(v, BuildingTypeId.quarry, -7, 0));
    const mark = markLedger(world);
    let sawBoth = false;
    for (let t = 0; t < MINUTE; t++) {
      tickWorld(world, []);
      const hauls = riceHauls(world);
      sawBoth ||=
        hauls.some(j => j.from === hq.id) && hauls.some(j => j.to === hq.id);
    }
    expect(sawBoth).toBe(true);
    // The quarry worker has eaten one in the minute, and a carrier is
    // bringing it back.
    expect(hq.stock[GoodId.rice]).toBeGreaterThanOrEqual(
      RECRUIT_RICE_ON_HAND - 1,
    );
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('comes on a pack horse no more than it keeps on hand', () => {
    const {world, hq, granary, at} = granaryRice(0, 24);
    const horse = spawnUnit(
      world,
      UnitTypeId.packHorse,
      0,
      at.x + 1.5,
      at.y + 5.5,
    );
    // Nobody to recruit with, so what arrives stays to be counted.
    spawnSettlers(world, 0, at.x + 1, at.y + 6, BASE_POPULATION_CAP);
    let load = 0;
    for (let t = 0; t < MINUTE; t++) {
      tickWorld(world, []);
      if (horse.carryGood === GoodId.rice) {
        load = Math.max(load, horse.carryCount);
      }
      expect(goodCount(hq.stock, GoodId.rice)).toBeLessThanOrEqual(
        RECRUIT_RICE_ON_HAND,
      );
    }
    expect(load).toBeGreaterThan(1);
    expect(hq.stock[GoodId.rice]).toBe(RECRUIT_RICE_ON_HAND);
    expect(granary.stock[GoodId.rice]).toBe(24 - RECRUIT_RICE_ON_HAND);
  });

  it('is shared with a castle, which keeps what it is brought', () => {
    const v = granaryRice(BASE_POPULATION_CAP + 20, 24);
    const {world, hq, granary} = v;
    const castle = built(v, BuildingTypeId.castle, -8, 8);
    for (let t = 0; t < 3 * MINUTE; t++) {
      tickWorld(world, []);
      expect(riceHauls(world).filter(j => j.from === castle.id)).toEqual([]);
    }
    expect(hq.stock[GoodId.rice]).toBe(RECRUIT_RICE_ON_HAND);
    expect(castle.inputs[GoodId.rice]).toBe(RECRUIT_RICE_ON_HAND);
    expect(granary.stock[GoodId.rice]).toBe(24 - 2 * RECRUIT_RICE_ON_HAND);
    clean(world);
  });
});

/** Rock beside a quarry's spot, enough to last. */
function rockBeside(v: Village, dx: number, dy: number): void {
  const {world, at} = v;
  for (let y = 0; y < 2; y++) {
    const i = tileIdx(at.x + dx, at.y + dy + y, world.map.size);
    world.map.node[i] = Node.rock;
    world.map.nodeAmt[i] = 50;
    tileChanged(world, i);
  }
}

/** A smithy with a smith and the makings of many cycles, and nobody to
 * bring it anything. */
function forge(v: Village): Building {
  delete v.hq.stock[GoodId.rice];
  // No spears in store, so there is something to forge.
  delete v.hq.stock[GoodId.spear];
  const smithy = built(v, BuildingTypeId.smithy, -6, 0);
  smithy.inputs = {[GoodId.pigIron]: 4, [GoodId.charcoal]: 4};
  man(v.world, smithy);
  return smithy;
}

describe('food for heavy work', () => {
  it('stops a smith who has nothing to eat', () => {
    const v = village(0);
    const smithy = forge(v);
    run(v.world, MINUTE);
    expect(smithy.status).toBe(Status.noFood);
    expect(smithy.inputs[GoodId.pigIron]).toBe(4);
    expect(smithy.outputs).toEqual({});
  });

  it('feeds two cycles with one fish', () => {
    const v = village(0);
    const smithy = forge(v);
    const mark = markLedger(v.world);
    smithy.inputs[GoodId.fish] = 1;
    // The fish is already on its shelf, so it goes into the mark again.
    mark.goods[GoodId.fish] = (mark.goods[GoodId.fish] ?? 0) + 1;
    run(v.world, 5 * MINUTE);
    expect(smithy.status).toBe(Status.noFood);
    expect(smithy.inputs[GoodId.pigIron]).toBe(4 - HEAVY_CYCLES_PER_FOOD);
    expect(smithy.inputs[GoodId.fish]).toBeUndefined();
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('is fetched by carriers, rice or fish', () => {
    for (const food of [GoodId.rice, GoodId.fish]) {
      const v = village(6);
      const {world, hq} = v;
      delete hq.stock[GoodId.rice];
      delete hq.stock[GoodId.fish];
      hq.stock[food] = 5;
      rockBeside(v, -9, 0);
      const quarry = built(v, BuildingTypeId.quarry, -7, 0);
      man(world, quarry);
      const mark = markLedger(world);
      // Recruiting would take rice too; it is not what is tried here.
      hq.paused = true;
      run(world, 4 * MINUTE);
      expect(goodCount(hq.stock, GoodId.stone)).toBeGreaterThan(20);
      expect(goodCount(hq.stock, food)).toBeLessThan(5);
      expect(checkLedger(world, mark)).toEqual([]);
      clean(world);
    }
  });

  it('is not asked for by a woodcutter', () => {
    const v = village(6);
    const hut = built(v, BuildingTypeId.woodcutter, -10, 0);
    man(v.world, hut);
    run(v.world, MINUTE);
    expect(hut.inputs).toEqual({});
  });
});

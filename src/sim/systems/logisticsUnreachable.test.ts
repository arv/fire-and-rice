import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {village, type Village} from '../debug/scenario.ts';
import {goodCount} from '../defs/goods.ts';
import {MIN_CARRIERS} from '../defs/logistics.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {fieldCounts} from '../routing.ts';
import {tickWorld} from '../tick.ts';
import {
  placeBuilding,
  spawnUnit,
  tileChanged,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {HAUL, jobsSlice, TO_DEST, bookings} from './logisticsJobs.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {tileOf} from './movement.ts';
import {takeUpPost} from './staffing.ts';
import {getSlice} from './system.ts';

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

function water(world: World, x: number, y: number): void {
  const i = tileIdx(x, y, world.map.size);
  world.map.terrain[i] = Terrain.water;
  tileChanged(world, i);
}

/** A ring of water of this Chebyshev radius around a tile. */
function moat(world: World, cx: number, cy: number, r: number): void {
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      if (Math.max(Math.abs(x), Math.abs(y)) === r)
        water(world, cx + x, cy + y);
    }
  }
}

/** A free settler standing on a tile of its own, sealed in by a moat. */
function sealed(world: World, x: number, y: number): Unit {
  const unit = spawnUnit(world, UnitTypeId.settler, 0, x + 0.5, y + 0.5);
  moat(world, x, y, 2);
  return unit;
}

function run(world: World, ticks: number): void {
  for (let t = 0; t < ticks; t++) tickWorld(world, []);
}

function runUntil(world: World, limit: number, done: () => boolean): void {
  for (let t = 0; t < limit; t++) {
    if (done()) return;
    tickWorld(world, []);
  }
  throw new Error(`not done after ${limit} ticks`);
}

/** A headquarters that gives one log and recruits nobody, and an empty kiln
 * far from it. */
function oneLog(): {v: Village; kiln: Building} {
  const v = village(0);
  delete v.hq.stock[GoodId.rice];
  v.hq.stock = {[GoodId.log]: 1};
  const kiln = built(v, BuildingTypeId.charcoalKiln, -12, 12);
  // Staffed, so the log is the only thing wanted.
  const cook = spawnUnit(
    v.world,
    UnitTypeId.settler,
    0,
    v.at.x - 11.5,
    v.at.y + 14.5,
  );
  takeUpPost(v.world, cook, kiln);
  return {v, kiln};
}

describe('a carrier who cannot reach the job', () => {
  it('is passed over: the next one gets the haul', () => {
    const {v, kiln} = oneLog();
    const {world} = v;
    // The nearest to the headquarters is sealed in; a farther one is free.
    const trapped = sealed(world, v.at.x + 6, v.at.y + 3);
    const free = spawnUnit(
      world,
      UnitTypeId.settler,
      0,
      v.at.x + 1.5,
      v.at.y + 14.5,
    );
    run(world, 5);
    const jobs = getSlice(world, jobsSlice);
    expect(jobs.has(trapped.id)).toBe(false);
    const job = jobs.get(free.id);
    expect(job?.kind).toBe(HAUL);
    expect(job?.to).toBe(kiln.id);
    // And it does not wait: the log arrives.
    runUntil(world, 60 * 60, () => goodCount(kiln.inputs, GoodId.log) === 1);
    expect(checkInvariants(world).violations).toEqual([]);
  });

  it('never holds back a job it cannot do, however many are sealed in', () => {
    const {v, kiln} = oneLog();
    const {world} = v;
    for (let i = 0; i < 3; i++) sealed(world, v.at.x + 6 + i * 6, v.at.y + 3);
    run(world, 40);
    expect(getSlice(world, jobsSlice).size).toBe(0);
    // Somebody who can walk arrives later and is sent at once.
    spawnUnit(world, UnitTypeId.settler, 0, v.at.x + 1.5, v.at.y + 14.5);
    runUntil(world, 60 * 60, () => goodCount(kiln.inputs, GoodId.log) === 1);
  });

  it('is not a search of the whole map every tick when sealed in', () => {
    const {v} = oneLog();
    const {world} = v;
    sealed(world, v.at.x + 6, v.at.y + 3);
    run(world, 40);
    const before = fieldCounts(world).built;
    run(world, 200);
    expect(fieldCounts(world).built - before).toBe(0);
  });
});

describe('a haul that cannot be finished', () => {
  it('is put down when the destination is cut off on the way', () => {
    const {v, kiln} = oneLog();
    const {world, hq} = v;
    const mark = markLedger(world);
    const unit = spawnUnit(
      world,
      UnitTypeId.settler,
      0,
      v.at.x + 1.5,
      v.at.y + 5.5,
    );
    const jobs = getSlice(world, jobsSlice);
    runUntil(world, 60 * 60, () => jobs.get(unit.id)?.phase === TO_DEST);
    // A building goes up across the only way: seal the kiln in.
    moat(world, kiln.x, kiln.y, 4);
    runUntil(world, 60 * 60, () => !jobs.has(unit.id) && unit.carryGood === 0);
    expect(unit.carryCount).toBe(0);
    expect(goodCount(kiln.inputs, GoodId.log)).toBe(0);
    expect(goodCount(hq.stock, GoodId.log)).toBe(1);
    expect(bookings(world).crewing.size).toBe(0);
    // Free, and sent to the next thing that can be done.
    expect(checkLedger(world, mark)).toEqual([]);
    expect(checkInvariants(world).violations).toEqual([]);
  });
});

describe('a person moved onto a door when a footprint is placed', () => {
  it('keeps the job and plans the walk again', () => {
    const {v, kiln} = oneLog();
    const {world} = v;
    const unit = spawnUnit(
      world,
      UnitTypeId.settler,
      0,
      v.at.x + 1.5,
      v.at.y + 5.5,
    );
    const jobs = getSlice(world, jobsSlice);
    runUntil(world, 60 * 60, () => jobs.get(unit.id)?.phase === TO_DEST);
    run(world, 10);
    const at = tileOf(world, unit);
    const size = world.map.size;
    const x = at % size;
    const y = (at / size) | 0;
    // A footprint placed right on the walker.
    const site = placeBuilding(world, BuildingTypeId.woodcutter, 0, x, y);
    expect(world.map.buildingAt[at]).toBe(site.id);
    runUntil(world, 60 * 60, () => goodCount(kiln.inputs, GoodId.log) === 1);
    expect(checkInvariants(world).violations).toEqual([]);
  });
});

describe('a post and a trade', () => {
  it('is filled by someone who can walk there, not held for one sealed in', () => {
    const v = village(0);
    const {world} = v;
    delete v.hq.stock[GoodId.rice];
    v.hq.stock = {[GoodId.axe]: 1};
    const hut = built(v, BuildingTypeId.woodcutter, -8, 6);
    const trapped = sealed(world, v.at.x + 4, v.at.y + 3);
    const free = spawnUnit(
      world,
      UnitTypeId.settler,
      0,
      v.at.x + 1.5,
      v.at.y + 14.5,
    );
    // Enough others that the trade does not leave nobody to haul.
    for (let i = 0; i < MIN_CARRIERS + 1; i++) {
      spawnUnit(world, UnitTypeId.settler, 0, v.at.x + 1.5 + i, v.at.y + 15.5);
    }
    runUntil(world, 90 * 60, () => hut.workerId >= 0);
    expect(hut.workerId).not.toBe(trapped.id);
    expect(world.units.get(hut.workerId)).toBeDefined();
    void free;
    expect(trapped.profession).toBe(Profession.none);
    expect(checkInvariants(world).violations).toEqual([]);
  });
});

describe('a building site', () => {
  it('gets a builder who can walk there, not one sealed in beside it', () => {
    const v = village(0);
    const {world} = v;
    delete v.hq.stock[GoodId.rice];
    v.hq.stock = {[GoodId.hammer]: 2, [GoodId.log]: 4};
    const site = placeBuilding(
      world,
      BuildingTypeId.woodcutter,
      0,
      v.at.x - 8,
      v.at.y + 6,
    );
    const trapped = sealed(world, v.at.x - 6, v.at.y + 4);
    for (let i = 0; i < MIN_CARRIERS + 2; i++) {
      spawnUnit(world, UnitTypeId.settler, 0, v.at.x + 1.5 + i, v.at.y + 15.5);
    }
    runUntil(world, 90 * 60, () => site.state === BuildingState.built);
    expect(trapped.profession).toBe(Profession.none);
    expect(checkInvariants(world).violations).toEqual([]);
  });
});

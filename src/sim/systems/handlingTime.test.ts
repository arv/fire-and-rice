/**
 * A load takes a moment to change hands (defs/handling.ts): the carrier
 * stands at the pile, the good is the pile's until it has hold of it and the
 * carrier's until it lies on the other pile, and whatever happens meanwhile
 * nothing is lost unrecorded or counted twice.
 */
import {describe, expect, it} from 'vitest';
import {pileOf} from '../../protocol/sabLayout.ts';
import {unitRow} from '../../protocol/snapshot.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {village, type Village} from '../debug/scenario.ts';
import {goodCount, NO_GOOD} from '../defs/goods.ts';
import {
  handlingOf,
  HOME_CARRY_TICKS,
  setDownTick,
  STEP_TO_PILE,
} from '../defs/handling.ts';
import {MATCH_INTERVAL} from '../defs/logistics.ts';
import {hashWorld} from '../hash.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as Pile from '../ids/pileIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  killUnit,
  placeBuilding,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {eliminate} from './conquest.ts';
import {handled} from './handling.ts';
import {
  jobsSlice,
  LOADING,
  TO_DEST,
  TO_SOURCE,
  UNLOADING,
  type Job,
} from './logisticsJobs.ts';
import {
  checkLedger,
  countGoods,
  ledgerSlice,
  markLedger,
  type LedgerMark,
} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking} from './movement.ts';
import {tripsSlice} from './productionGather.ts';
import {takeUpPost} from './staffing.ts';
import {getSlice} from './system.ts';

const LOG = handlingOf(GoodId.log);
/** Enough at a door to be cleared to a store at once, load after load. */
const LOGS = 8;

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

/** A village with one carrier, and logs at the door of a hut nobody works:
 * enough of them that they are fetched to the headquarters at once. */
function logsAtADoor(carriers = 1): Village & {hut: Building} {
  const v = village(carriers);
  v.hq.stock = {};
  const hut = built(v, BuildingTypeId.woodcutter, -6, 1);
  hut.paused = true;
  hut.outputs = {[GoodId.log]: LOGS};
  return {...v, hut};
}

function runUntil(world: World, limit: number, done: () => boolean): number {
  for (let t = 0; t < limit; t++) {
    if (done()) return t;
    tickWorld(world, []);
  }
  throw new Error(`not done after ${limit} ticks`);
}

function theJob(world: World): {unit: Unit; job: Job} {
  const [[id, job]] = [...getSlice(world, jobsSlice)] as [[number, Job]];
  return {unit: world.units.get(id)!, job};
}

/** Run until the only carrier's job is in `phase`. */
function until(world: World, phase: number): {unit: Unit; job: Job} {
  const jobs = getSlice(world, jobsSlice);
  runUntil(world, 2000, () => [...jobs.values()][0]?.phase === phase);
  return theJob(world);
}

function sound(world: World, mark: LedgerMark): void {
  expect(checkInvariants(world).violations).toEqual([]);
  expect(checkLedger(world, mark)).toEqual([]);
}

describe('taking a load up', () => {
  it('stands at the pile, has the good when it has hold of it, and lifts it', () => {
    const {world, hut} = logsAtADoor();
    const {unit, job} = until(world, LOADING);
    expect(isWalking(unit)).toBe(false);
    // The tick it stopped is the first of them.
    expect(job.until - world.tick).toBe(LOG.reach - 1);
    // Bending to it: the log is still the pile's.
    while (world.tick < job.until) {
      expect(goodCount(hut.outputs, GoodId.log)).toBe(LOGS);
      expect(unit.carryGood).toBe(NO_GOOD);
      const row = unitRow(unit, handled(world, unit));
      expect(row.action).toBe(Action.pickUp);
      expect([row.carryGood, row.carryCount]).toEqual([GoodId.log, 0]);
      expect(pileOf(row.flags)).toBe(Pile.outputs);
      tickWorld(world, []);
    }
    tickWorld(world, []);
    // In hand, and one fewer on the pile, on the same tick.
    expect(goodCount(hut.outputs, GoodId.log)).toBe(LOGS - 1);
    expect([unit.carryGood, unit.carryCount]).toEqual([GoodId.log, 1]);
    expect(job.phase).toBe(TO_DEST);
    // Lifting it on: it has not moved off yet.
    const lifted = job.until;
    expect(lifted - world.tick).toBe(LOG.lift - 1);
    while (world.tick < lifted) {
      expect(isWalking(unit)).toBe(false);
      expect(unitRow(unit, handled(world, unit)).action).toBe(Action.pickUp);
      tickWorld(world, []);
    }
    tickWorld(world, []);
    // A hand is still free and another log lies there: it bends to that
    // one too, on its own, the first on its other side.
    const other = getSlice(world, jobsSlice).get(unit.id)!;
    expect(other).not.toBe(job);
    expect(other.phase).toBe(LOADING);
    expect(isWalking(unit)).toBe(false);
    expect([unit.secondGood, unit.secondCount]).toEqual([GoodId.log, 1]);
    expect(unitRow(unit, handled(world, unit)).action).toBe(Action.pickUp);
    runUntil(world, 20, () => other.phase === TO_DEST);
    expect(goodCount(hut.outputs, GoodId.log)).toBe(LOGS - 2);
    expect([unit.carryGood, unit.carryCount]).toEqual([GoodId.log, 1]);
    runUntil(world, 20, () => isWalking(unit));
    expect(world.tick - 1).toBe(other.until);
    expect(unitRow(unit, handled(world, unit)).action).toBe(Action.walk);
  });

  it('handed a load at the very door it stands at, steps round to the pile first', () => {
    const {world, hut} = logsAtADoor();
    const [unit] = [...world.units.values()] as [Unit];
    const {size} = world.map;
    const door = doorIdx(world, hut);
    unit.x = (door % size) + 0.5;
    unit.y = ((door / size) | 0) + 0.5;
    const jobs = getSlice(world, jobsSlice);
    runUntil(world, 100, () => jobs.size > 0);
    const {job} = theJob(world);
    // Not bending yet: the row says which pile it is for, and no more.
    expect(job.until - world.tick).toBe(STEP_TO_PILE - 1);
    while (world.tick < job.until) {
      expect(job.phase).toBe(TO_SOURCE);
      expect(isWalking(unit)).toBe(false);
      const row = unitRow(unit, handled(world, unit));
      expect(row.action).toBe(Action.idle);
      expect([row.carryGood, row.carryCount]).toEqual([GoodId.log, 0]);
      expect(pileOf(row.flags)).toBe(Pile.outputs);
      expect(goodCount(hut.outputs, GoodId.log)).toBe(LOGS);
      tickWorld(world, []);
    }
    tickWorld(world, []);
    expect(job.phase).toBe(LOADING);
    expect(unitRow(unit, handled(world, unit)).action).toBe(Action.pickUp);
  });

  it('says which pile a walker is coming to over its last steps', () => {
    const {world} = logsAtADoor();
    const jobs = getSlice(world, jobsSlice);
    runUntil(world, 2000, () => jobs.size > 0);
    const {unit} = theJob(world);
    // Far off, only what it was sent for.
    let row = unitRow(unit, handled(world, unit));
    expect([row.carryGood, row.carryCount]).toEqual([GoodId.log, 0]);
    expect(pileOf(row.flags)).toBe(Pile.none);
    expect(row.targetDist).toBe(0);
    // Near, the pile and the door it is at.
    const near = handled(world, unit)!;
    runUntil(
      world,
      2000,
      () => isWalking(unit) && Math.hypot(near.x - unit.x, near.y - unit.y) < 1,
    );
    row = unitRow(unit, handled(world, unit));
    expect(pileOf(row.flags)).toBe(Pile.outputs);
    const yaw = (row.facing / 256) * Math.PI * 2;
    const dist = row.targetDist / 8;
    expect(unit.x + Math.sin(yaw) * dist).toBeCloseTo(near.x, 0);
    expect(unit.y + Math.cos(yaw) * dist).toBeCloseTo(near.y, 0);
  });
});

describe('setting a load down', () => {
  it('keeps it until its hands leave it, when its seat is next given work', () => {
    const {world, hq} = logsAtADoor();
    const mark = markLedger(world);
    const {unit, job} = until(world, UNLOADING);
    // Lowered from the tick it stopped, done on a tick its seat is matched.
    expect(job.until).toBe(setDownTick(unit.owner, world.tick - 1, GoodId.log));
    expect(job.until % MATCH_INTERVAL).toBe(unit.owner % MATCH_INTERVAL);
    while (world.tick < job.until) {
      expect(goodCount(hq.stock, GoodId.log)).toBe(0);
      expect(unit.carryCount).toBe(1);
      const row = unitRow(unit, handled(world, unit));
      expect(row.action).toBe(Action.putDown);
      expect(pileOf(row.flags)).toBe(Pile.stock);
      tickWorld(world, []);
    }
    tickWorld(world, []);
    expect(goodCount(hq.stock, GoodId.log)).toBe(1);
    // The other log, set down on its own next.
    expect([unit.carryGood, unit.carryCount]).toEqual([GoodId.log, 1]);
    expect(unit.secondGood).toBe(NO_GOOD);
    const next = getSlice(world, jobsSlice).get(unit.id)!;
    runUntil(world, 20, () => next.phase === UNLOADING);
    runUntil(world, 20, () => unit.carryCount === 0);
    expect(goodCount(hq.stock, GoodId.log)).toBe(2);
    // And it has its next job already: no tick stood idle.
    expect(getSlice(world, jobsSlice).has(unit.id)).toBe(true);
    sound(world, mark);
  });
});

describe('while a load changes hands', () => {
  it('a pile whose building falls keeps its log from the carrier', () => {
    const {world, hut} = logsAtADoor();
    const mark = markLedger(world);
    const {unit} = until(world, LOADING);
    destroyBuilding(world, hut);
    for (let t = 0; t < 40; t++) tickWorld(world, []);
    expect(unit.carryGood).toBe(NO_GOOD);
    expect(getSlice(world, jobsSlice).has(unit.id)).toBe(false);
    // The logs went with the hut, and are written off.
    expect(goodCount(countGoods(world), GoodId.log)).toBe(0);
    sound(world, mark);
  });

  it('a carrier keeps its load when the building it lowers it at falls', () => {
    const v = logsAtADoor();
    const {world, hq} = v;
    const mark = markLedger(world);
    // A second store, to take it to instead.
    const other = built(v, BuildingTypeId.granary, 8, 8);
    other.stock = {};
    const {unit} = until(world, UNLOADING);
    destroyBuilding(world, hq);
    tickWorld(world, []);
    expect([unit.carryGood, unit.carryCount]).toEqual([GoodId.log, 1]);
    sound(world, mark);
    for (let t = 0; t < 400; t++) tickWorld(world, []);
    sound(world, mark);
  });

  it('a site that is finished meanwhile is not given the load', () => {
    const v = village(1);
    const {world, hq} = v;
    hq.stock = {[GoodId.log]: 6};
    const mark = markLedger(world);
    const site = placeBuilding(
      world,
      BuildingTypeId.woodcutter,
      0,
      v.at.x - 6,
      v.at.y + 1,
    );
    const {unit} = until(world, UNLOADING);
    // Its needs are met behind the carrier's back.
    const needed = goodCount(site.needs, GoodId.log);
    site.needs = {};
    for (let t = 0; t < 12; t++) tickWorld(world, []);
    // Not built in: still in hand, or since taken back to the store.
    expect(goodCount(site.spent, GoodId.log)).toBe(0);
    expect(needed).toBeGreaterThan(0);
    expect(goodCount(countGoods(world), GoodId.log)).toBe(6);
    expect(
      unit.carryCount + unit.secondCount + goodCount(hq.stock, GoodId.log),
    ).toBe(6);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('an upgrade begun meanwhile takes the load as its material', () => {
    const v = village(1);
    const {world, hq} = v;
    hq.stock = {[GoodId.steel]: 1};
    const smith = built(v, BuildingTypeId.swordsmith, -7, 1);
    const mark = markLedger(world);
    const {unit} = until(world, UNLOADING);
    expect(pileOf(unitRow(unit, handled(world, unit)).flags)).toBe(Pile.inputs);
    // The owner orders folded steel as the bar is on its way down.
    smith.upgrade = Upgrade.foldedSteel;
    smith.needs = {[GoodId.steel]: 2};
    expect(pileOf(unitRow(unit, handled(world, unit)).flags)).toBe(
      Pile.materials,
    );
    runUntil(world, 20, () => unit.carryCount === 0);
    expect(goodCount(smith.needs, GoodId.steel)).toBe(1);
    expect(goodCount(smith.spent, GoodId.steel)).toBe(1);
    expect(goodCount(smith.inputs, GoodId.steel)).toBe(0);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('a carrier killed bending to a load leaves it on the pile', () => {
    const {world, hut} = logsAtADoor();
    const mark = markLedger(world);
    const {unit} = until(world, LOADING);
    killUnit(world, unit);
    for (let t = 0; t < 40; t++) tickWorld(world, []);
    expect(goodCount(hut.outputs, GoodId.log)).toBe(LOGS);
    sound(world, mark);
  });

  it('a carrier killed lifting or lowering a load loses what it has', () => {
    // Lifting the first log, it has that one; lowering, it has both.
    for (const [phase, had] of [
      [TO_DEST, 1],
      [UNLOADING, 2],
    ] as const) {
      const {world, hut, hq} = logsAtADoor();
      const mark = markLedger(world);
      const {unit} = until(world, phase);
      expect(unit.carryCount + unit.secondCount).toBe(had);
      killUnit(world, unit);
      for (let t = 0; t < 40; t++) tickWorld(world, []);
      expect(
        goodCount(hut.outputs, GoodId.log) + goodCount(hq.stock, GoodId.log),
      ).toBe(LOGS - had);
      expect(goodCount(countGoods(world), GoodId.log)).toBe(LOGS - had);
      sound(world, mark);
    }
  });

  it('a carrier ordered away drops the job, not the good', () => {
    for (const phase of [LOADING, TO_DEST, UNLOADING]) {
      const {world} = logsAtADoor();
      const mark = markLedger(world);
      const {unit} = until(world, phase);
      unit.order = Order.hold;
      tickWorld(world, []);
      expect(getSlice(world, jobsSlice).has(unit.id)).toBe(false);
      expect(goodCount(countGoods(world), GoodId.log)).toBe(LOGS);
      expect(checkLedger(world, mark)).toEqual([]);
      // Released, it finds the load a home.
      unit.order = Order.none;
      for (let t = 0; t < 600; t++) tickWorld(world, []);
      expect(goodCount(countGoods(world), GoodId.log)).toBe(LOGS);
      sound(world, mark);
    }
  });

  it('a seat put out of the match takes its loads with it, written off', () => {
    for (const phase of [LOADING, TO_DEST, UNLOADING]) {
      const {world} = logsAtADoor(3);
      const mark = markLedger(world);
      const jobs = getSlice(world, jobsSlice);
      runUntil(world, 2000, () =>
        [...jobs.values()].some(j => j.phase === phase),
      );
      eliminate(world, 0, false);
      for (let t = 0; t < 40; t++) tickWorld(world, []);
      expect(goodCount(countGoods(world), GoodId.log)).toBe(0);
      expect(jobs.size).toBe(0);
      expect(checkLedger(world, mark)).toEqual([]);
    }
  });

  it('a game saved and loaded goes on exactly as one that was not', () => {
    for (const phase of [LOADING, TO_DEST, UNLOADING]) {
      const {world} = logsAtADoor(3);
      until(world, phase);
      // Part of the way through.
      tickWorld(world, []);
      const loaded = deserializeWorld(serializeWorld(world));
      expect(hashWorld(loaded)).toBe(hashWorld(world));
      for (let t = 0; t < 300; t++) {
        tickWorld(world, []);
        tickWorld(loaded, []);
      }
      expect(hashWorld(loaded)).toBe(hashWorld(world));
      expect(goodCount(countGoods(loaded), GoodId.log)).toBe(LOGS);
    }
  });
});

describe('a gatherer', () => {
  /** A woodcutter at work beside a grove. */
  function woodcutter(): Village & {hut: Building; worker: Unit} {
    const v = village(1);
    const hut = built(v, BuildingTypeId.woodcutter, -8, -4);
    const worker = [...v.world.units.values()][0]!;
    takeUpPost(v.world, worker, hut);
    v.hq.stock = {};
    return {...v, hut, worker};
  }

  it('takes up what it won where it won it, and sets it down at its door', () => {
    const {world, hut, worker} = woodcutter();
    const mark = markLedger(world);
    const own = handlingOf(GoodId.log, true);
    const hands = (): ReturnType<typeof unitRow> =>
      unitRow(worker, handled(world, worker));
    runUntil(world, 3000, () => hands().action === Action.pickUp);
    // Bending to the log where the tree stood. It is the worker's own from
    // the moment the tree gave it up; its row has it in hand when it is.
    const start = world.tick;
    expect(goodCount(countGoods(world), GoodId.log)).toBe(1);
    let row = hands();
    expect([row.carryGood, row.carryCount]).toEqual([GoodId.log, 0]);
    expect(pileOf(row.flags)).toBe(Pile.ground);
    expect(row.targetDist).toBeGreaterThan(0);
    runUntil(world, 100, () => hands().carryCount === 1);
    expect(world.tick - start).toBe(own.reach);
    expect(goodCount(countGoods(world), GoodId.log)).toBe(1);
    // Lifting, then home, then down on the stack.
    runUntil(world, 100, () => isWalking(worker));
    expect(world.tick - start).toBe(own.reach + own.lift);
    runUntil(world, 3000, () => hands().action === Action.putDown);
    row = hands();
    expect(pileOf(row.flags)).toBe(Pile.outputs);
    expect(goodCount(hut.outputs, GoodId.log)).toBe(0);
    const down = world.tick;
    runUntil(world, 100, () => worker.carryCount === 0);
    expect(world.tick - down).toBe(own.lower);
    expect(goodCount(hut.outputs, GoodId.log)).toBe(1);
    sound(world, mark);
  });

  it('brings a load home in the time its recipe says, as before', () => {
    const {world, hut} = woodcutter();
    const trips = getSlice(world, tripsSlice);
    runUntil(world, 3000, () => trips.has(hut.id));
    const start = world.tick;
    const cycle = hut.cycleTicks;
    runUntil(world, 3000, () => !trips.has(hut.id));
    // Within a second of it: the walk home is an estimate.
    expect(Math.abs(world.tick - start - cycle)).toBeLessThan(20);
  });

  /** A woodcutter bending to the log of the tree it has just felled. */
  function bending(): ReturnType<typeof woodcutter> {
    const w = woodcutter();
    const {world, worker} = w;
    runUntil(
      world,
      3000,
      () => unitRow(worker, handled(world, worker)).action === Action.pickUp,
    );
    return w;
  }

  it('killed bending to its load loses that one load, written off', () => {
    const {world, hut, worker} = bending();
    const mark = markLedger(world);
    const lost = (): number =>
      goodCount(getSlice(world, ledgerSlice).consumed, GoodId.log);
    const before = lost();
    killUnit(world, worker);
    for (let t = 0; t < 60; t++) tickWorld(world, []);
    expect(goodCount(countGoods(world), GoodId.log)).toBe(0);
    expect(lost()).toBe(before + 1);
    expect(getSlice(world, tripsSlice).has(hut.id)).toBe(false);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('whose post is closed as it bends to its load brings it home first', () => {
    const {world, hut, worker} = bending();
    const mark = markLedger(world);
    tickWorld(world, [
      {playerId: 0, cmd: {kind: K.setPaused, buildingId: hut.id, paused: true}},
    ]);
    runUntil(world, 3000, () => hut.workerId !== worker.id);
    // The felled tree's log lies at the door, and nothing was written off.
    expect(goodCount(hut.outputs, GoodId.log)).toBe(1);
    expect(goodCount(countGoods(world), GoodId.log)).toBe(1);
    sound(world, mark);
  });

  it('that works where it lives carries what it won to its stack', () => {
    // An iron-sand pit digs under its own roof: there is no way home to walk.
    const v = village(1);
    const {world} = v;
    const pit = built(v, BuildingTypeId.ironSandPit, -8, 1);
    const {size} = world.map;
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      const i = (pit.y + dy) * size + pit.x + dx;
      world.map.node[i] = Node.ironSand;
      world.map.nodeAmt[i] = 6;
    }
    const worker = [...world.units.values()][0]!;
    takeUpPost(world, worker, pit);
    const mark = markLedger(world);
    const own = handlingOf(GoodId.ironSand, true);
    const hands = (): ReturnType<typeof unitRow> =>
      unitRow(worker, handled(world, worker));
    runUntil(world, 3000, () => hands().action === Action.pickUp);
    const start = world.tick;
    runUntil(world, 100, () => hands().carryCount === 1);
    expect(world.tick - start).toBe(own.reach);
    // Up, and then to the stack with it: no hands on a pile meanwhile, but
    // the stack is where it is bound.
    runUntil(world, 100, () => hands().action !== Action.pickUp);
    expect(world.tick - start).toBe(own.reach + own.lift);
    const carrying = world.tick;
    let row = hands();
    expect(row.action).not.toBe(Action.putDown);
    expect([row.carryGood, row.carryCount]).toEqual([GoodId.ironSand, 1]);
    expect(pileOf(row.flags)).toBe(Pile.outputs);
    runUntil(world, 100, () => hands().action === Action.putDown);
    expect(world.tick - carrying).toBe(HOME_CARRY_TICKS);
    row = hands();
    expect(pileOf(row.flags)).toBe(Pile.outputs);
    expect(goodCount(pit.outputs, GoodId.ironSand)).toBe(0);
    const down = world.tick;
    runUntil(world, 100, () => worker.carryCount === 0);
    expect(world.tick - down).toBe(own.lower);
    expect(goodCount(pit.outputs, GoodId.ironSand)).toBe(1);
    sound(world, mark);
  });

  it('saved and loaded with a load half up goes on the same', () => {
    const {world, worker} = woodcutter();
    runUntil(
      world,
      3000,
      () => unitRow(worker, handled(world, worker)).action === Action.pickUp,
    );
    tickWorld(world, []);
    const loaded = deserializeWorld(serializeWorld(world));
    for (let t = 0; t < 600; t++) {
      tickWorld(world, []);
      tickWorld(loaded, []);
    }
    expect(hashWorld(loaded)).toBe(hashWorld(world));
  });
});

describe('a built building', () => {
  it('is no site: a load for it is an input', () => {
    const v = village(1);
    v.hq.stock = {[GoodId.log]: 2};
    const kiln = built(v, BuildingTypeId.charcoalKiln, -6, 1);
    expect(kiln.state).toBe(BuildingState.built);
    const {unit} = until(v.world, UNLOADING);
    expect(pileOf(unitRow(unit, handled(v.world, unit)).flags)).toBe(
      Pile.inputs,
    );
  });
});

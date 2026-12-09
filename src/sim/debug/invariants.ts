/**
 * Consistency checks run in dev builds every second and by the smoke test.
 * A violation is a sim bug. They include the hauling ones (jobs, bookings,
 * posts), where a silent leak deadlocks an economy. The goods ledger needs
 * a starting mark, so tests check it (systems/logisticsLedger.ts).
 */
import {tileCount, tileIdx} from '../../shared/grid.ts';
import {buildingDef} from '../defs/buildings.ts';
import {
  GOOD_IDS,
  goodCount,
  goodEntries,
  NO_GOOD,
  totalGoods,
} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import {footprintOf, forEachFootprintTile} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {isCoast, recomputeTileBlocked} from '../map.ts';
import {placeOf} from '../systems/logisticsHeaps.ts';
import {
  bookingKey,
  bookings,
  HAUL,
  isCarrier,
  LEAD,
  jobsSlice,
  secondsSlice,
  stillToLoad,
  supplyPile,
  TO_DEST,
  trainsSlice,
} from '../systems/logisticsJobs.ts';
import {quaySlice} from '../systems/shippingState.ts';
import {postOf} from '../systems/staffing.ts';
import {getSlice} from '../systems/system.ts';
import {findBuilding, isDead, type World} from '../world.ts';

export interface InvariantReport {
  tick: number;
  violations: string[];
}

export function checkInvariants(world: World): InvariantReport {
  const violations: string[] = [];
  const {map} = world;
  const claimed = new Map<number, number>();

  for (const [key, b] of world.buildings) {
    const name = `building ${b.id} ${buildingDef(b.type).key}`;
    if (key !== b.id) violations.push(`${name}: filed under ${key}`);
    if (b.id >= world.nextId) violations.push(`${name}: id not yet issued`);
    if (b.dead) continue;
    forEachFootprintTile(footprintOf(b), (x, y) => {
      const idx = tileIdx(x, y, map.size);
      claimed.set(idx, b.id);
      if (map.buildingAt[idx] !== b.id) {
        violations.push(`${name}: tile ${x},${y} not claimed`);
      }
    });
    for (const pile of [b.needs, b.inputs, b.outputs, b.stock, b.quay]) {
      for (const [good, n] of goodEntries(pile)) {
        if (!(n > 0)) violations.push(`${name}: ${n} of good ${good}`);
      }
    }
  }

  const blocked = map.blocked.slice();
  for (let i = 0; i < tileCount(map.size); i++) {
    if (map.buildingAt[i] !== -1 && claimed.get(i) !== map.buildingAt[i]) {
      violations.push(`tile ${i}: claimed by nobody's ${map.buildingAt[i]}`);
    }
    recomputeTileBlocked(map, i);
    if (map.blocked[i] !== blocked[i]) {
      violations.push(`tile ${i}: blocked was stale`);
      map.blocked[i] = blocked[i]!;
    }
  }

  for (const [key, u] of world.units) {
    const name = `unit ${u.id}`;
    if (key !== u.id) violations.push(`${name}: filed under ${key}`);
    if (u.id >= world.nextId) violations.push(`${name}: id not yet issued`);
    if (world.buildings.has(u.id)) {
      violations.push(`${name}: shares its id with a building`);
    }
    if (isDead(u) || u.inside) continue;
    const x = Math.floor(u.x);
    const y = Math.floor(u.y);
    if (!(x >= 0 && y >= 0 && x < map.size && y < map.size)) {
      violations.push(`${name}: off the map at ${u.x},${u.y}`);
    } else if (u.kind === UnitTypeId.boat) {
      if (!isCoast(map, tileIdx(x, y, map.size))) {
        violations.push(`${name}: a boat off the sea at ${x},${y}`);
      }
    } else if (map.blocked[tileIdx(x, y, map.size)]) {
      violations.push(`${name}: standing in a blocked tile ${x},${y}`);
    }
    if ((u.carryGood === 0) !== (u.carryCount === 0)) {
      violations.push(`${name}: carries ${u.carryCount} of ${u.carryGood}`);
    }
    if ((u.secondGood === 0) !== (u.secondCount === 0)) {
      violations.push(`${name}: has ${u.secondCount} of ${u.secondGood} too`);
    }
    if (
      u.kind === UnitTypeId.settler &&
      u.carryCount + u.secondCount > unitDef(u.kind).carry
    ) {
      violations.push(`${name}: carries more than it can`);
    }
  }
  checkHauling(world, violations);
  return {tick: world.tick, violations};
}

/**
 * Every job has a living carrier whose hands agree with it, nothing is
 * booked that is not there or not wanted, and posts and their holders name
 * each other.
 */
function checkHauling(world: World, violations: string[]): void {
  const booked = bookings(world);
  for (const [horseId, train] of getSlice(world, trainsSlice)) {
    const name = `train of horse ${horseId}`;
    const horse = world.units.get(horseId);
    if (horse?.kind !== UnitTypeId.packHorse) {
      violations.push(`${name}: no such pack horse`);
      continue;
    }
    let aboard = 0;
    for (const leg of train.legs) {
      if (leg.count <= 0) violations.push(`${name}: an empty leg`);
      if (leg.phase === TO_DEST) aboard += leg.count;
    }
    if (aboard > unitDef(horse.kind).carry) {
      violations.push(`${name}: ${aboard} goods on its back`);
    }
    if (train.leader === NO_ID || isDead(horse)) continue;
    const leader = world.units.get(train.leader);
    // Let go of at the next tick, like any job of the dead or the ordered.
    if (!leader || isDead(leader) || leader.order !== Order.none) continue;
    const job = getSlice(world, jobsSlice).get(leader.id);
    if (job?.kind !== LEAD || job.to !== horseId) {
      violations.push(`${name}: led by unit ${leader.id}, who has not the job`);
    }
  }
  for (const [unitId, job] of getSlice(world, jobsSlice)) {
    const name = `job of unit ${unitId}`;
    const unit = world.units.get(unitId);
    if (!unit) {
      violations.push(`${name}: no such unit`);
      continue;
    }
    // Dropped at the next tick, with its carrier's goods.
    if (isDead(unit) || unit.order !== Order.none) continue;
    if (!isCarrier(unit)) violations.push(`${name}: not a carrier`);
    // A leader's job names a horse, and his hands are empty.
    if (job.kind === LEAD) continue;
    if (!findBuilding(world, job.to)) {
      violations.push(`${name}: to a building that is gone`);
    }
    const loaded = !stillToLoad(job);
    const expected = loaded ? job.good : NO_GOOD;
    if (unit.carryGood !== expected) {
      violations.push(`${name}: carries ${unit.carryGood}, not ${expected}`);
    }
    if (stillToLoad(job)) {
      const from = placeOf(world, job.from);
      if (!from) violations.push(`${name}: from a place that is gone`);
    }
  }
  // A carrier's second errand is a haul, for the second good once fetched,
  // and only beside a job of its own.
  const jobs = getSlice(world, jobsSlice);
  for (const [unitId, leg] of getSlice(world, secondsSlice)) {
    const name = `second leg of unit ${unitId}`;
    const unit = world.units.get(unitId);
    if (!unit) {
      violations.push(`${name}: no such unit`);
      continue;
    }
    if (isDead(unit) || unit.order !== Order.none) continue;
    if (leg.kind !== HAUL) violations.push(`${name}: not a haul`);
    if (jobs.get(unitId)?.kind !== HAUL) {
      violations.push(`${name}: beside no haul`);
    }
    const expected = stillToLoad(leg) ? NO_GOOD : leg.good;
    if (unit.secondGood !== expected) {
      violations.push(`${name}: has ${unit.secondGood}, not ${expected}`);
    }
  }

  // A quay holds what its lines say is waiting there, and no more.
  const quays = getSlice(world, quaySlice);
  for (const b of world.buildings.values()) {
    if (b.dead) continue;
    const name = `building ${b.id} ${buildingDef(b.type).key}`;
    for (const good of GOOD_IDS) {
      const lined = (quays.get(b.id) ?? []).reduce(
        (n, line) => (line.good === good ? n + line.count : n),
        0,
      );
      if (lined !== goodCount(b.quay, good)) {
        violations.push(`${name}: quay of good ${good} out of step`);
      }
      const out = booked.out.get(bookingKey(b.id, good)) ?? 0;
      if (out > goodCount(supplyPile(b), good)) {
        violations.push(`${name}: ${out} of good ${good} booked, not there`);
      }
      const into = booked.into.get(bookingKey(b.id, good)) ?? 0;
      if (b.state === State.site && into > goodCount(b.needs, good)) {
        violations.push(`${name}: ${into} of good ${good} coming, not needed`);
      }
    }
    // What reaches a site is part of it (cost less needs), not a pile.
    if (b.state === State.site && totalGoods(b.inputs) > 0) {
      violations.push(`${name}: a site with goods lying in it`);
    }
    const def = buildingDef(b.type);
    if (def.recipes.length > 0 && totalGoods(b.outputs) > def.outputCap) {
      violations.push(`${name}: ${totalGoods(b.outputs)} waiting at the door`);
    }
    if (b.workerId === NO_ID) continue;
    const worker = world.units.get(b.workerId);
    if (!worker || isDead(worker)) continue; // noticed next tick
    if (worker.homeId !== b.id || worker.profession !== postOf(b)) {
      violations.push(`${name}: its worker ${worker.id} is not its own`);
    }
  }

  for (const u of world.units.values()) {
    if (isDead(u) || u.profession === Profession.none) continue;
    if (u.kind !== UnitTypeId.worker) {
      violations.push(`unit ${u.id}: has a trade and is not a worker`);
    }
  }
}

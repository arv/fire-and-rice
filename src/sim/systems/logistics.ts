/**
 * Demand, reservations, stores, priorities and hauling (task 1B). Larger
 * parts are in files named logistics*.ts beside this one: jobs (what is
 * booked), match (who is sent where), ledger (nothing
 * appears or vanishes unrecorded).
 *
 * A good is physical all the way: on a shelf or in a stack, then in a
 * carrier's hands, then among its destination's inputs. It changes hands
 * only at a door.
 */
import {addGoods, goodCount, NO_GOOD} from '../defs/goods.ts';
import {
  GATHER_RADIUS,
  IDLE_GATHER_TICKS,
  MATCH_INTERVAL,
} from '../defs/logistics.ts';
import {professionDef} from '../defs/professions.ts';
import {STEP_COST_ORTHOGONAL} from '../defs/roads.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import type {GoodId} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {findPath} from '../path.ts';
import {routeTo, travelCost} from '../routing.ts';
import {dict, int} from '../schema.ts';
import {
  findBuilding,
  isDead,
  walkableTilesNear,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {joinCrew, wantsCrew} from './constructionCrew.ts';
import {
  CREW,
  ENLIST,
  HAUL,
  isFreeHauler,
  isStore,
  jobsSlice,
  stillToLoad,
  supplyPile,
  TO_DEST,
  TO_SOURCE,
  type Job,
} from './logisticsJobs.ts';
import {
  consume,
  ledgerSlice,
  loseBuildingGoods,
  loseUnitGoods,
} from './logisticsLedger.ts';
import {matchSeat, stackSinceSlice} from './logisticsMatch.ts';
import {doorIdx, nearestStore, storesOf} from './logisticsPlaces.ts';
import {applySetDistribution, prioritiesSlice} from './logisticsPriorities.ts';
import {isWalking, tileOf, walkRoute} from './movement.ts';
import {postOf, takeUpPost} from './staffing.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** By free carrier: the tick it last had anything to do. */
export const idleSinceSlice = defineSlice(
  'logistics.idleSince',
  dict(int(0)),
  () => new Map<number, number>(),
);

/** What the dead had with them is lost. */
function writeOffTheDead(world: World): void {
  for (const u of world.units.values()) {
    if (!isDead(u)) continue;
    if (u.carryGood === NO_GOOD && u.profession === Profession.none) continue;
    loseUnitGoods(world, u);
    u.profession = Profession.none;
  }
}

/**
 * Whether a job still makes sense. One that does not is dropped; whatever
 * its carrier holds stays in its hands, and the matcher finds it a home.
 */
function stillGood(world: World, unit: Unit | undefined, job: Job): boolean {
  if (!unit || isDead(unit) || unit.order !== Order.none) return false;
  const to = findBuilding(world, job.to);
  if (!to) return false;
  // A post filled, or a site that became a building, under somebody on the
  // way to it.
  if (job.kind === ENLIST) {
    if (to.workerId >= 0 || to.paused) return false;
    if (professionDef(postOf(to)).tool !== job.good) return false;
  }
  if (job.kind === CREW && !wantsCrew(world, to)) return false;
  if (stillToLoad(job)) {
    const from = findBuilding(world, job.from);
    if (!from || goodCount(supplyPile(from), job.good as never) < job.count) {
      return false;
    }
  }
  return true;
}

function dropBadJobs(world: World): void {
  const jobs = getSlice(world, jobsSlice);
  for (const [unitId, job] of jobs) {
    const unit = world.units.get(unitId);
    if (!stillGood(world, unit, job)) jobs.delete(unitId);
  }
}

/** Walkers who have arrived hand over at once, or take up their post; those
 * whose way was cut find another or give up. */
function arrive(world: World): void {
  const jobs = getSlice(world, jobsSlice);
  for (const [unitId, job] of jobs) {
    if (job.phase !== TO_SOURCE && job.phase !== TO_DEST) continue;
    const unit = world.units.get(unitId)!;
    if (isWalking(unit)) continue;
    const loading = job.phase === TO_SOURCE;
    const b = findBuilding(world, loading ? job.from : job.to)!;
    const door = doorIdx(world, b);
    if (tileOf(world, unit) !== door) {
      if (!walkRoute(world, unit, door)) jobs.delete(unitId);
      continue;
    }
    if (!loading && job.kind !== HAUL) {
      if (job.kind === ENLIST) takeUpPost(world, unit, b);
      else joinCrew(world, unit, b);
      jobs.delete(unitId);
      continue;
    }
    handOver(world, unit, job, b);
  }
}

/** A load of material becomes part of a site or an upgrade. */
function buildIn(world: World, b: Building, good: GoodId, n: number): void {
  addGoods(b.needs, good, -n);
  addGoods(b.spent, good, n);
  consume(world, good, n);
}

/**
 * Hand a load over to a building. False if it no longer wants it, and the
 * carrier keeps it. What reaches a site is part of the site from then on:
 * it shows as the site's cost less what it still needs, and the ledger
 * counts it as used.
 */
function deliver(world: World, unit: Unit, b: Building): boolean {
  const good = unit.carryGood;
  if (good === NO_GOOD) return false;
  const n = unit.carryCount;
  if (b.state === State.site) {
    if (goodCount(b.needs, good) < n) return false;
    buildIn(world, b, good, n);
  } else if (b.upgrade !== 0 && goodCount(b.needs, good) >= n) {
    // For the upgrade going in, before the building's own use.
    buildIn(world, b, good, n);
  } else if (isStore(b)) {
    addGoods(b.stock, good, n);
  } else {
    addGoods(b.inputs, good, n);
  }
  unit.carryGood = NO_GOOD;
  unit.carryCount = 0;
  return true;
}

/** A carrier is at a door: the good changes hands. */
function handOver(world: World, unit: Unit, job: Job, b: Building): void {
  const jobs = getSlice(world, jobsSlice);
  if (job.phase === TO_DEST) {
    deliver(world, unit, b);
    jobs.delete(unit.id);
    return;
  }
  const good = job.good as Exclude<Job['good'], typeof NO_GOOD>;
  const pile = supplyPile(b);
  if (goodCount(pile, good) < job.count) {
    jobs.delete(unit.id);
    return;
  }
  addGoods(pile, good, -job.count);
  unit.carryGood = good;
  unit.carryCount = job.count;
  job.phase = TO_DEST;
  const to = findBuilding(world, job.to)!;
  if (!walkRoute(world, unit, doorIdx(world, to))) jobs.delete(unit.id);
}

/** The longest walk from a gathering spot to its store's door. */
const GATHER_WALK = GATHER_RADIUS * 2 * STEP_COST_ORTHOGONAL;

/**
 * Where idle carriers may stand by a store: tiles near its door, off the
 * doorstep and the queue's first places, and only those a short walk away.
 * (A tile across water is near and cannot be walked to, and a search for it
 * would cover the map to find that out, again every second.)
 */
function gatherSpots(world: World, store: Building): number[] {
  const door = doorIdx(world, store);
  const {size} = world.map;
  return walkableTilesNear(
    world.map,
    door % size,
    (door / size) | 0,
    (2 * GATHER_RADIUS + 1) ** 2,
    GATHER_RADIUS,
  )
    .slice(10)
    .filter(spot => travelCost(world, spot, door) <= GATHER_WALK);
}

/** Walk along the way to a store's door until near it, then to a spot. */
function walkToGather(
  world: World,
  unit: Unit,
  door: number,
  spot: number,
): void {
  const here = tileOf(world, unit);
  const route = routeTo(world, here, door);
  if (route === null) return;
  const near = (i: number): boolean =>
    travelCost(world, i, door) <= GATHER_WALK;
  const cut = near(here) ? -1 : route.findIndex(near);
  const way = route.slice(0, cut + 1);
  const from = way.at(-1) ?? here;
  const {size} = world.map;
  const last = findPath(
    world.map,
    from % size,
    (from / size) | 0,
    spot % size,
    (spot / size) | 0,
  );
  if (last === null) return;
  unit.path = [...way, ...last];
  unit.pathIdx = 0;
}

/** Send those who have stood idle a while to gather by a store, where the
 * spare hands can be seen. Each has a spot of its own there, which does not
 * change as others come and go. */
function gatherIdle(world: World): void {
  if (world.tick % TICKS_PER_SECOND !== 0) return;
  const since = getSlice(world, idleSinceSlice);
  const seen = new Set<number>();
  const stores = world.players.map(p => storesOf(world, p.id));
  const spotsOf = new Map<number, number[]>();
  for (const unit of world.units.values()) {
    if (!isFreeHauler(world, unit) || unit.carryGood !== NO_GOOD) continue;
    seen.add(unit.id);
    const idle = since.get(unit.id);
    if (idle === undefined) {
      since.set(unit.id, world.tick);
      continue;
    }
    if (world.tick - idle < IDLE_GATHER_TICKS || isWalking(unit)) continue;
    const here = tileOf(world, unit);
    const store = nearestStore(world, stores[unit.owner] ?? [], here, 0);
    if (!store) continue;
    let spots = spotsOf.get(store.id);
    if (!spots) spotsOf.set(store.id, (spots = gatherSpots(world, store)));
    if (spots.length === 0) continue;
    const hashed = Math.imul(unit.id, 0x9e3779b1) >>> 0;
    const spot = spots[hashed % spots.length]!;
    if (here !== spot) walkToGather(world, unit, doorIdx(world, store), spot);
  }
  for (const id of since.keys()) if (!seen.has(id)) since.delete(id);
}

function tickLogistics(world: World): void {
  writeOffTheDead(world);
  dropBadJobs(world);
  arrive(world);
  // Seats take turns, so their matching does not all land on one tick.
  for (const player of world.players) {
    if (
      player.alive &&
      world.tick % MATCH_INTERVAL === player.id % MATCH_INTERVAL
    ) {
      matchSeat(world, player.id);
    }
  }
  gatherIdle(world);
}

export function logisticsSystem(): System {
  return {
    name: 'logistics',
    slices: [
      jobsSlice,
      ledgerSlice,
      prioritiesSlice,
      stackSinceSlice,
      idleSinceSlice,
    ],
    commands: {[K.setDistribution]: applySetDistribution},
    tick: tickLogistics,
    unitRemoved(world, unit) {
      loseUnitGoods(world, unit);
      getSlice(world, jobsSlice).delete(unit.id);
      getSlice(world, idleSinceSlice).delete(unit.id);
    },
    buildingRemoved(world, building) {
      const jobs = getSlice(world, jobsSlice);
      for (const [unitId, job] of jobs) {
        if (
          job.to === building.id ||
          (stillToLoad(job) && job.from === building.id)
        ) {
          jobs.delete(unitId);
        }
      }
      loseBuildingGoods(world, building);
      getSlice(world, stackSinceSlice).delete(building.id);
    },
  };
}

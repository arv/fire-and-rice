/**
 * Demand, reservations, stores, priorities and hauling (task 1B). Larger
 * parts are in files named logistics*.ts beside this one: jobs (what is
 * booked), match (who is sent where), ledger (nothing
 * appears or vanishes unrecorded).
 *
 * A good is physical all the way: on a shelf or in a stack, then in a
 * carrier's hands, then among its destination's inputs. It changes hands
 * only at a door, and that takes the carrier a moment of standing there
 * (defs/handling.ts): the good is the pile's until the carrier has hold of
 * it, and the carrier's until it lies on the pile.
 */
import {addGoods, goodCount, NO_GOOD} from '../defs/goods.ts';
import {handlingOf, setDownTick} from '../defs/handling.ts';
import {
  GATHER_RADIUS,
  IDLE_GATHER_TICKS,
  MATCH_INTERVAL,
} from '../defs/logistics.ts';
import {professionDef} from '../defs/professions.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {STEP_COST_ORTHOGONAL} from '../defs/trails.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Pile from '../ids/pileIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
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
import {placeOf, tickHeaps, heapsSlice, type Place} from './logisticsHeaps.ts';
import {
  CREW,
  deliveryPile,
  ENLIST,
  HAUL,
  isFree,
  LEAD,
  jobsSlice,
  LOADING,
  secondsSlice,
  stillToLoad,
  supplyPile,
  TO_DEST,
  TO_SOURCE,
  trainsSlice,
  UNLOADING,
  type Job,
} from './logisticsJobs.ts';
import {
  deliver,
  ledgerSlice,
  loseBuildingGoods,
  loseUnitGoods,
} from './logisticsLedger.ts';
import {matchSeat, stackSinceSlice} from './logisticsMatch.ts';
import {doorIdx, nearestStore, storesOf} from './logisticsPlaces.ts';
import {applySetDistribution, prioritiesSlice} from './logisticsPriorities.ts';
import {stillLeads, tickTrains} from './logisticsTrains.ts';
import {isWalking, tileOf, walkRoute} from './movement.ts';
import {openHarbours} from './shipping.ts';
import {postOf, takeUpPost} from './staffing.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** By free carrier: the tick it last had anything to do. */
export const idleSinceSlice = defineSlice(
  'logistics.idleSince',
  dict(int(0)),
  () => new Map<number, number>(),
);

/**
 * Whether a job still makes sense. One that does not is dropped; whatever
 * its carrier holds stays in its hands, and the matcher finds it a home.
 */
function stillGood(world: World, unit: Unit | undefined, job: Job): boolean {
  if (!unit || isDead(unit) || unit.order !== Order.none) return false;
  if (job.kind === LEAD) return stillLeads(world, unit, job);
  const to = findBuilding(world, job.to);
  if (!to) return false;
  // Shipped goods need both the harbour across and whoever wants them.
  if (
    job.shipTo !== NO_ID &&
    (!findBuilding(world, job.shipTo) || !findBuilding(world, job.dest))
  ) {
    return false;
  }
  // A post filled, or a site that became a building, under somebody on the
  // way to it.
  if (job.kind === ENLIST) {
    if (to.workerId >= 0 || to.paused) return false;
    if (professionDef(postOf(to)).tool !== job.good) return false;
  }
  if (job.kind === CREW && !wantsCrew(world, to)) return false;
  if (stillToLoad(job)) {
    const from = placeOf(world, job.from);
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
  // A second leg the same. What was fetched for it stays in hand.
  const seconds = getSlice(world, secondsSlice);
  for (const [unitId, job] of seconds) {
    const unit = world.units.get(unitId);
    if (!stillGood(world, unit, job)) seconds.delete(unitId);
  }
}

/** The two errands of a walk change places, and their goods with them: a
 * carrier's job is always for what is in its hands. */
function swapLegs(world: World, unit: Unit, job: Job): void {
  const seconds = getSlice(world, secondsSlice);
  const other = seconds.get(unit.id)!;
  getSlice(world, jobsSlice).set(unit.id, other);
  seconds.set(unit.id, job);
  [unit.carryGood, unit.secondGood] = [unit.secondGood, unit.carryGood];
  [unit.carryCount, unit.secondCount] = [unit.secondCount, unit.carryCount];
}

/** A second leg whose first is done, or was dropped, becomes the job. What
 * the first leaves in hand, if it could not be set down, is the second good
 * then, with nowhere to go: the matcher finds it a home when the carrier is
 * free. */
function carryOn(world: World): void {
  const jobs = getSlice(world, jobsSlice);
  const seconds = getSlice(world, secondsSlice);
  for (const [unitId, job] of seconds) {
    if (jobs.has(unitId)) continue;
    const unit = world.units.get(unitId)!;
    jobs.set(unitId, job);
    seconds.delete(unitId);
    [unit.carryGood, unit.secondGood] = [unit.secondGood, unit.carryGood];
    [unit.carryCount, unit.secondCount] = [unit.secondCount, unit.carryCount];
  }
}

/** Which errand of a walk to see to next, as the carrier stands between
 * doors: fetching before bringing, and of two to bring, the nearer. */
function nextLeg(world: World, unit: Unit, job: Job): Job {
  const other = getSlice(world, secondsSlice).get(unit.id);
  if (!other || job.phase !== TO_DEST) return job;
  if (other.phase === TO_SOURCE) {
    swapLegs(world, unit, job);
    return other;
  }
  const here = tileOf(world, unit);
  const cost = (leg: Job): number =>
    travelCost(world, here, doorIdx(world, findBuilding(world, leg.to)!));
  if (cost(other) < cost(job)) {
    swapLegs(world, unit, job);
    return other;
  }
  return job;
}

/** Carriers at a pile take up or set down their load, each step when its
 * hands are done with the one before; those who have walked to a door stop
 * at its pile, or take up their post; those whose way was cut find another
 * or give up. */
function arrive(world: World): void {
  const jobs = getSlice(world, jobsSlice);
  for (const [unitId, first] of jobs) {
    let job = first;
    // Whoever leads a horse goes where its legs say (logisticsTrains.ts).
    if (job.kind === LEAD) continue;
    // Its hands are busy: bending to the load, lifting it, lowering it.
    if (world.tick < job.until) continue;
    const unit = world.units.get(unitId)!;
    if (job.phase === LOADING) {
      takeUp(world, unit, job, placeOf(world, job.from)!);
      continue;
    }
    if (job.phase === UNLOADING) {
      // Its hands leave the load. If it is no longer wanted the carrier
      // keeps it, and the matcher finds it a home.
      if (
        unit.carryGood !== NO_GOOD &&
        deliver(
          world,
          findBuilding(world, job.to)!,
          job,
          unit.carryGood,
          unit.carryCount,
        )
      ) {
        unit.carryGood = NO_GOOD;
        unit.carryCount = 0;
      }
      jobs.delete(unitId);
      continue;
    }
    if (isWalking(unit)) continue;
    job = nextLeg(world, unit, job);
    const loading = job.phase === TO_SOURCE;
    const at = loading
      ? placeOf(world, job.from)!
      : findBuilding(world, job.to)!;
    const door = doorIdx(world, at);
    if (tileOf(world, unit) !== door) {
      if (!walkRoute(world, unit, door)) jobs.delete(unitId);
      continue;
    }
    if (loading) {
      job.phase = LOADING;
      job.until = world.tick + handlingOf(job.good as GoodId).reach;
      continue;
    }
    // Only buildings are brought to.
    const b = at as Building;
    if (job.kind !== HAUL) {
      if (job.kind === ENLIST) takeUpPost(world, unit, b);
      else joinCrew(world, unit, b);
      jobs.delete(unitId);
      continue;
    }
    const good = unit.carryGood;
    // Nothing to set down, or nobody to take it: the carrier keeps it.
    if (
      good === NO_GOOD ||
      deliveryPile(b, job, good, unit.carryCount) === Pile.none
    ) {
      jobs.delete(unitId);
      continue;
    }
    job.phase = UNLOADING;
    job.until = setDownTick(unit.owner, world.tick, good);
  }
}

/** A carrier has hold of its load: the good leaves the pile for its hands,
 * and it lifts it on before it walks. */
function takeUp(world: World, unit: Unit, job: Job, b: Place): void {
  const good = job.good as GoodId;
  const pile = supplyPile(b);
  if (goodCount(pile, good) < job.count) {
    getSlice(world, jobsSlice).delete(unit.id);
    return;
  }
  addGoods(pile, good, -job.count);
  unit.carryGood = good;
  unit.carryCount = job.count;
  job.phase = TO_DEST;
  job.until = world.tick + handlingOf(good).lift;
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

/** Where a few share one tile, in the order they came: the middle, then
 * round it. Nine to a tile, a body-width apart, before anyone must stack. */
const SHARE_OFFSET = [
  [0, 0],
  [-0.3, -0.3],
  [0.3, 0.3],
  [0.3, -0.3],
  [-0.3, 0.3],
  [0, -0.3],
  [0, 0.3],
  [-0.3, 0],
  [0.3, 0],
] as const;

function claim(taken: Map<number, number>, tile: number): number {
  const rank = taken.get(tile) ?? 0;
  taken.set(tile, rank + 1);
  return rank;
}

/** Put a settled unit at its place on a tile: the middle, or off to one
 * side when it shares the tile because there is nowhere else. */
function standAt(world: World, unit: Unit, tile: number, rank: number): void {
  const {size} = world.map;
  const [dx, dy] = SHARE_OFFSET[rank % SHARE_OFFSET.length]!;
  const x = (tile % size) + 0.5 + dx;
  const y = ((tile / size) | 0) + 0.5 + dy;
  if (unit.x !== x || unit.y !== y) {
    unit.x = x;
    unit.y = y;
  }
}

/** Send those who have stood idle a while to gather by a store or a
 * harbour, where the spare hands can be seen, and where there are some to
 * take on what a boat lands. Each has a spot of its own there that nobody
 * else stands on or walks to, across stores too. It does not change as
 * others come and go: one already settled keeps its tile, and a newcomer
 * probes on from its hashed spot to the next free one. Only when every spot
 * is taken do some share a tile, at distinct places on it. */
function gatherIdle(world: World): void {
  if (world.tick % TICKS_PER_SECOND !== 0) return;
  const since = getSlice(world, idleSinceSlice);
  const seen = new Set<number>();
  const places = world.players.map(p => [
    ...storesOf(world, p.id),
    ...openHarbours(world, p.id),
  ]);
  const spotsOf = new Map<number, number[]>();
  const spotSets = new Map<number, Set<number>>();
  const spotsFor = (store: Building): number[] => {
    let spots = spotsOf.get(store.id);
    if (!spots) {
      spotsOf.set(store.id, (spots = gatherSpots(world, store)));
      spotSets.set(store.id, new Set(spots));
    }
    return spots;
  };
  // The tiles stood on or walked to; who must be moved is worked out from
  // them, and nobody is moved to one that is claimed.
  const taken = new Map<number, number>();
  const ready: {unit: Unit; here: number; store: Building}[] = [];
  const busy: number[] = [];
  for (const unit of world.units.values()) {
    if (!isFree(world, unit) || unit.carryGood !== NO_GOOD) continue;
    seen.add(unit.id);
    const idle = since.get(unit.id);
    if (idle === undefined) {
      since.set(unit.id, world.tick);
    }
    const here = tileOf(world, unit);
    if (
      idle !== undefined &&
      world.tick - idle >= IDLE_GATHER_TICKS &&
      !isWalking(unit)
    ) {
      const store = nearestStore(world, places[unit.owner] ?? [], here, 0);
      if (store) {
        ready.push({unit, here, store});
        continue;
      }
    }
    // Still on its way, or not yet idle long: its tile is its claim, once
    // those settled have theirs.
    busy.push(isWalking(unit) ? (unit.path.at(-1) ?? here) : here);
  }
  // Those already settled on a spot of their store keep it, first come
  // first kept, even over someone only passing or just arrived.
  const movers: typeof ready = [];
  for (const r of ready) {
    spotsFor(r.store);
    if (spotSets.get(r.store.id)!.has(r.here) && !taken.has(r.here)) {
      claim(taken, r.here);
      standAt(world, r.unit, r.here, 0);
    } else {
      movers.push(r);
    }
  }
  for (const tile of busy) claim(taken, tile);
  for (const {unit, here, store} of movers) {
    const spots = spotsFor(store);
    if (spots.length === 0) {
      claim(taken, here);
      continue;
    }
    const first = (Math.imul(unit.id, 0x9e3779b1) >>> 0) % spots.length;
    let best = -1;
    let least = Infinity;
    for (let k = 0; k < spots.length; k++) {
      const spot = spots[(first + k) % spots.length]!;
      const n = taken.get(spot) ?? 0;
      if (n < least) {
        least = n;
        best = spot;
        if (n === 0) break;
      }
    }
    if (spotSets.get(store.id)!.has(here) && (taken.get(here) ?? 0) <= least) {
      // Nowhere freer to go: stay put, off to one side.
      standAt(world, unit, here, claim(taken, here));
      continue;
    }
    claim(taken, best);
    if (here === best) standAt(world, unit, best, least);
    else walkToGather(world, unit, doorIdx(world, store), best);
  }
  for (const id of since.keys()) if (!seen.has(id)) since.delete(id);
}

function tickLogistics(world: World): void {
  dropBadJobs(world);
  carryOn(world);
  arrive(world);
  carryOn(world);
  tickHeaps(world);
  tickTrains(world);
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
      secondsSlice,
      ledgerSlice,
      prioritiesSlice,
      stackSinceSlice,
      heapsSlice,
      idleSinceSlice,
      trainsSlice,
    ],
    commands: {[K.setDistribution]: applySetDistribution},
    tick: tickLogistics,
    unitRemoved(world, unit) {
      loseUnitGoods(world, unit);
      getSlice(world, jobsSlice).delete(unit.id);
      getSlice(world, secondsSlice).delete(unit.id);
      getSlice(world, idleSinceSlice).delete(unit.id);
    },
    buildingRemoved(world, building) {
      for (const jobs of [
        getSlice(world, jobsSlice),
        getSlice(world, secondsSlice),
      ]) {
        for (const [unitId, job] of jobs) {
          if (
            job.to === building.id ||
            (stillToLoad(job) && job.from === building.id)
          ) {
            jobs.delete(unitId);
          }
        }
      }
      loseBuildingGoods(world, building);
      getSlice(world, stackSinceSlice).delete(building.id);
    },
  };
}

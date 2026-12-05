/**
 * Pack horses at work. A horse goes nowhere alone: a carrier walks to it,
 * takes the rope and leads it, on foot, and the horse follows at the rope's
 * length (movement.ts). What the two do is the horse's legs
 * (logisticsJobs.ts), given out by the matcher: goods of any kinds together,
 * fetched at one door or several and brought to one or several.
 *
 * At a door the goods are lashed on or taken off one at a time, and each
 * takes a moment. They call at every door they fetch from, the nearest
 * first, and then at those they bring to. With nothing to fetch for a while
 * the leader takes the horse home to its stable, leaves it there and is a
 * carrier again. A horse whose leader is called away or killed stands where
 * it is, load and all, until another comes.
 */
import {addGoods, goodCount} from '../defs/goods.ts';
import {PACK_HANDLING_TICKS, PACK_IDLE_TICKS} from '../defs/logistics.ts';
import {NO_ID} from '../ids/types.ts';
import type {GoodId} from '../ids/types.ts';
import {routeTo, travelCost, UNREACHABLE} from '../routing.ts';
import {
  findBuilding,
  isDead,
  walkableTilesNear,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {isHeap, placeOf, type Place} from './logisticsHeaps.ts';
import {
  jobsSlice,
  LEAD,
  supplyPile,
  TO_DEST,
  TO_SOURCE,
  trainsSlice,
  type Job,
  type Train,
} from './logisticsJobs.ts';
import {deliver} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, stopWalking, tileOf, walkRoute} from './movement.ts';
import {stableOf} from './productionStable.ts';
import {getSlice} from './system.ts';

/** What is aboard has nowhere to go: the matcher finds it a home. */
function strand(leg: Job): void {
  leg.to = NO_ID;
  leg.shipTo = NO_ID;
  leg.dest = NO_ID;
}

/** Give a horse a leader, who is to walk to it. False if he cannot. */
export function harness(world: World, horse: Unit, leader: Unit): boolean {
  if (!walkRoute(world, leader, tileOf(world, horse))) return false;
  const train = getSlice(world, trainsSlice).get(horse.id)!;
  train.leader = leader.id;
  train.joined = false;
  getSlice(world, jobsSlice).set(leader.id, {
    kind: LEAD,
    good: 0,
    count: 0,
    from: NO_ID,
    to: horse.id,
    phase: TO_DEST,
    until: 0,
    shipTo: NO_ID,
    dest: NO_ID,
  });
  return true;
}

/** The leader lets go of the rope. What was still to be fetched is left to
 * others; what is aboard stays aboard. */
function unharness(world: World, horseId: number, train: Train): void {
  const jobs = getSlice(world, jobsSlice);
  const job = jobs.get(train.leader);
  if (job?.kind === LEAD && job.to === horseId) jobs.delete(train.leader);
  train.leader = NO_ID;
  train.joined = false;
  train.handling = 0;
  train.legs = train.legs.filter(leg => leg.phase === TO_DEST);
}

/** Whether a leader's job still holds (logistics.ts asks for every job). */
export function stillLeads(world: World, unit: Unit, job: Job): boolean {
  const horse = world.units.get(job.to);
  return (
    horse !== undefined &&
    !isDead(horse) &&
    getSlice(world, trainsSlice).get(job.to)?.leader === unit.id
  );
}

/** Drop the legs that no longer make sense; what is already aboard for a
 * place that is gone is stranded. */
function checkLegs(world: World, train: Train): void {
  let dropped = false;
  for (const leg of train.legs) {
    const shipped =
      leg.shipTo === NO_ID ||
      (findBuilding(world, leg.shipTo) && findBuilding(world, leg.dest));
    const wanted = findBuilding(world, leg.to) && shipped;
    if (leg.phase === TO_DEST) {
      if (leg.to !== NO_ID && !wanted) strand(leg);
      continue;
    }
    const from = placeOf(world, leg.from);
    if (
      !wanted ||
      !from ||
      goodCount(supplyPile(from), leg.good as GoodId) < leg.count
    ) {
      leg.count = 0;
      dropped = true;
    }
  }
  if (dropped) train.legs = train.legs.filter(leg => leg.count > 0);
}

/** The door to make for: the nearest still to fetch from, and after those
 * the nearest to bring to. Legs whose door cannot be walked to are given up. */
function nextStop(world: World, here: number, train: Train): Place | null {
  for (const phase of [TO_SOURCE, TO_DEST] as const) {
    let best: Place | null = null;
    let bestCost = UNREACHABLE;
    for (const leg of train.legs) {
      if (leg.phase !== phase || leg.count === 0) continue;
      const id = phase === TO_SOURCE ? leg.from : leg.to;
      if (id === NO_ID) continue;
      const b = placeOf(world, id)!;
      const cost = travelCost(world, here, doorIdx(world, b));
      if (cost === UNREACHABLE) {
        if (phase === TO_SOURCE) leg.count = 0;
        else strand(leg);
      } else if (cost < bestCost || (cost === bestCost && b.id < best!.id)) {
        best = b;
        bestCost = cost;
      }
    }
    train.legs = train.legs.filter(leg => leg.count > 0);
    if (best) return best;
  }
  return null;
}

/** At a door: one good off, or else one on. */
function handle(world: World, train: Train, stop: Place): void {
  const {legs} = train;
  const off = legs.find(l => l.phase === TO_DEST && l.to === stop.id);
  // Only buildings are brought to; a heap is only fetched from.
  if (off && !isHeap(stop)) {
    if (deliver(world, stop, off, off.good as GoodId, 1)) {
      off.count--;
      train.handling = PACK_HANDLING_TICKS;
    } else {
      strand(off);
    }
  } else {
    const on = legs.find(l => l.phase === TO_SOURCE && l.from === stop.id)!;
    const good = on.good as GoodId;
    const pile = supplyPile(stop);
    if (goodCount(pile, good) < 1) {
      on.count = 0;
    } else {
      addGoods(pile, good, -1);
      on.count--;
      const aboard = legs.find(
        l =>
          l.phase === TO_DEST &&
          l.good === good &&
          l.to === on.to &&
          l.shipTo === on.shipTo &&
          l.dest === on.dest,
      );
      if (aboard) aboard.count++;
      else legs.push({...on, count: 1, phase: TO_DEST});
      train.handling = PACK_HANDLING_TICKS;
    }
  }
  train.legs = legs.filter(leg => leg.count > 0);
}

/** The way home: to the stable's door and on to a tile beside it, the
 * horse's own for good while the ground there stays as it is. Empty if
 * there is none. */
function wayHome(
  world: World,
  horse: Unit,
  from: number,
  stable: Building,
): number[] {
  const {map} = world;
  const door = doorIdx(world, stable);
  const way = routeTo(world, from, door);
  if (way === null) return [];
  const beside = walkableTilesNear(
    map,
    door % map.size,
    (door / map.size) | 0,
    9,
    1,
  ).filter(tile => tile !== door);
  const spot = beside[horse.id % Math.max(1, beside.length)] ?? door;
  // From the door itself there is no way left but the step aside.
  return from === spot ? [] : way.at(-1) === spot ? way : [...way, spot];
}

/** Nothing to fetch: after a while, home to the stable, where the leader
 * lets go. */
function rest(world: World, horse: Unit, leader: Unit, train: Train): void {
  if (world.tick - train.idleSince < PACK_IDLE_TICKS) return;
  const stable = stableOf(world, horse.id);
  const way = stable
    ? wayHome(world, horse, tileOf(world, leader), stable)
    : [];
  if (way.length === 0) {
    unharness(world, horse.id, train);
    return;
  }
  leader.path = way;
  leader.pathIdx = 0;
}

/** A trip has been given to a horse on its way home: turn round. */
export function setOut(world: World, train: Train): void {
  const leader = world.units.get(train.leader);
  if (leader && train.joined) stopWalking(leader);
}

export function tickTrains(world: World): void {
  const jobs = getSlice(world, jobsSlice);
  for (const [horseId, train] of getSlice(world, trainsSlice)) {
    const horse = world.units.get(horseId);
    if (!horse) continue;
    if (isDead(horse)) {
      // What it bore lies with it until it is cleared away.
      unharness(world, horseId, train);
      train.legs.forEach(strand);
      continue;
    }
    checkLegs(world, train);
    if (train.leader === NO_ID) continue;
    const leader = world.units.get(train.leader);
    const job = jobs.get(train.leader);
    if (!leader || job?.kind !== LEAD || job.to !== horseId) {
      unharness(world, horseId, train);
      continue;
    }
    if (isWalking(leader)) {
      // On the way home, or to a door: something to fetch counts as work.
      if (train.legs.length > 0) train.idleSince = world.tick;
      continue;
    }
    const here = tileOf(world, leader);
    if (!train.joined) {
      const at = tileOf(world, horse);
      if (here === at) train.joined = true;
      else if (!walkRoute(world, leader, at)) unharness(world, horseId, train);
      continue;
    }
    if (train.handling > 0 && --train.handling > 0) continue;
    const stop = nextStop(world, here, train);
    // Nothing to do, or only what nobody wants aboard, which the matcher
    // will find a home.
    if (!stop) {
      rest(world, horse, leader, train);
      continue;
    }
    train.idleSince = world.tick;
    const door = doorIdx(world, stop);
    if (here === door) handle(world, train, stop);
    else if (!walkRoute(world, leader, door)) {
      for (const leg of train.legs) {
        if (leg.phase === TO_SOURCE && leg.from === stop.id) leg.count = 0;
        else if (leg.phase === TO_DEST && leg.to === stop.id) strand(leg);
      }
      train.legs = train.legs.filter(leg => leg.count > 0);
    }
  }
}

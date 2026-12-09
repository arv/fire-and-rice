/**
 * Jobs: what each carrier has been sent to do. A job is keyed by its
 * carrier, so it exists only while somebody is doing it, and the live jobs
 * are the only reservations there are. What is spoken for at a source, or on
 * its way to a building, is counted off them (bookings below), so there is
 * no second set of counters to fall out of step.
 *
 * A carrier may have two errands on one walk, of up to two goods together:
 * its job is the one it is about now, and the other waits as its second leg
 * (seconds below), whose good, once fetched, is its `secondGood`. It calls
 * at the doors it fetches from first, then at those it brings to, the
 * nearest first.
 *
 * A pack horse's trip is a list of hauls, its legs (trains below): those
 * still to fetch are booked like a carrier's, and those aboard are the
 * horse's load. Whoever leads it has the job of leading and nothing in his
 * hands.
 */
import {buildingDef} from '../defs/buildings.ts';
import {
  addGoods,
  GOOD_IDS,
  NO_GOOD,
  goodCount,
  type GoodAmounts,
} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Pile from '../ids/pileIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {EntityId, GoodId, Owner, PileId} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {
  added,
  bool,
  dict,
  int,
  list,
  oneOf,
  record,
  type Infer,
} from '../schema.ts';
import {
  isDead,
  isLaden,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {isHeap, type Place} from './logisticsHeaps.ts';
import {consignments} from './shippingState.ts';
import {defineSlice, getSlice} from './system.ts';
import {gearOf, isTrainee, traineesSlice} from './trainees.ts';

/** Carry a good from one place to another. */
export const HAUL = 0;
/** Take up a post: fetch the tool if the trade needs one, walk to the
 * building, and become its worker or builder. */
export const ENLIST = 1;
/** The same for the builder who installs an upgrade, whose place is apart
 * from the building's post (constructionCrew.ts). */
export const CREW = 2;
/** Lead a pack horse: `to` is the horse. Its hauls are the horse's legs. */
export const LEAD = 3;

/** Walking to where the good is. */
export const TO_SOURCE = 0;
/** At its pile, bending to take hold of it: the good is still the pile's. */
export const LOADING = 1;
/** The good in hand: lifting it on (until `until`), then walking to the
 * destination. */
export const TO_DEST = 2;
/** At the destination's pile, lowering the load: still the carrier's. */
export const UNLOADING = 3;

const JOB = record({
  kind: oneOf([HAUL, ENLIST, CREW, LEAD]),
  /** What it fetches; NO_GOOD for an enlistment into a trade without a
   * tool. */
  good: oneOf<GoodId | typeof NO_GOOD>([NO_GOOD, ...GOOD_IDS]),
  count: int(0),
  /** Where it picks up, or -1 when it started with the good in hand (or
   * needs none). */
  from: int(),
  /** Where it is going. On a horse's leg, -1 while what is aboard has no
   * home (whoever wanted it is gone) and waits for the matcher. */
  to: int(),
  phase: oneOf([TO_SOURCE, LOADING, TO_DEST, UNLOADING]),
  /** The tick its hands are busy until (defs/handling.ts): it stands where it
   * is, and the phase moves on then. 0 when it never stood. */
  until: added(int(0), 0),
  /** For a haul to a quay (`to` is that harbour): the harbour a boat is to
   * take the goods to, and the building wanting them. -1 otherwise. */
  shipTo: int(),
  dest: int(),
});
export type Job = Infer<typeof JOB>;

export const jobsSlice = defineSlice(
  'logistics.jobs',
  dict(JOB),
  () => new Map<EntityId, Job>(),
);

/** By carrier: the other errand of its walk, if it has one. Always a haul,
 * and only while it has a job. */
export const secondsSlice = defineSlice(
  'logistics.seconds',
  dict(JOB),
  () => new Map<EntityId, Job>(),
);

export function jobOf(world: World, unitId: EntityId): Job | undefined {
  return getSlice(world, jobsSlice).get(unitId);
}

const TRAIN = record({
  /** The carrier at its head, or -1: it stands until someone comes. */
  leader: int(),
  /** The leader has reached it and has the rope. */
  joined: bool(),
  /** Hauls: TO_SOURCE is still to fetch, TO_DEST is on its back. */
  legs: list(JOB),
  /** Ticks until the next good can be lashed on or taken off. */
  handling: int(0),
  /** The tick it last had a leg. */
  idleSince: int(0),
});
export type Train = Infer<typeof TRAIN>;

/** By pack horse. */
export const trainsSlice = defineSlice(
  'logistics.trains',
  dict(TRAIN),
  () => new Map<EntityId, Train>(),
);

/** A pack horse's train, made when first asked for. */
export function trainOf(world: World, horse: Unit): Train {
  const trains = getSlice(world, trainsSlice);
  let train = trains.get(horse.id);
  if (!train) {
    train = {
      leader: NO_ID,
      joined: false,
      legs: [],
      handling: 0,
      idleSince: world.tick,
    };
    trains.set(horse.id, train);
  }
  return train;
}

/** What a pack horse has on its back. */
export function packLoad(world: World, horseId: EntityId): GoodAmounts {
  const load: GoodAmounts = {};
  for (const leg of getSlice(world, trainsSlice).get(horseId)?.legs ?? []) {
    if (leg.phase === TO_DEST && leg.count > 0) {
      addGoods(load, leg.good as GoodId, leg.count);
    }
  }
  return load;
}

/** Whether a haul under way, a carrier's job or a pack horse's leg, is
 * taking goods to `quay` for the harbour `bound`. */
export function quayBound(
  world: World,
  quay: EntityId,
  bound: EntityId,
): boolean {
  const is = (job: Job): boolean => job.to === quay && job.shipTo === bound;
  for (const job of getSlice(world, jobsSlice).values()) {
    if (is(job)) return true;
  }
  for (const train of getSlice(world, trainsSlice).values()) {
    if (train.legs.some(is)) return true;
  }
  return false;
}

/** What is spoken for. `out` is at the source, `into` the destination. */
export interface Bookings {
  /** Booked to be picked up, by source building and good. */
  out: Map<number, number>;
  /** On the way, by destination building and good. */
  into: Map<number, number>;
  /** Buildings somebody is on the way to take up a post at. */
  enlisting: Set<EntityId>;
  /** Buildings a builder is on the way to upgrade. */
  crewing: Set<EntityId>;
}

export function bookingKey(building: EntityId, good: number): number {
  return building * 64 + good;
}

function bump(map: Map<number, number>, key: number, n: number): void {
  map.set(key, (map.get(key) ?? 0) + n);
}

/** Whether a job still has its good to pick up at `from`. */
export function stillToLoad(job: Job): boolean {
  return job.from >= 0 && (job.phase === TO_SOURCE || job.phase === LOADING);
}

export function addBooking(bookings: Bookings, job: Job): void {
  if (job.kind === ENLIST) bookings.enlisting.add(job.to);
  if (job.kind === CREW) bookings.crewing.add(job.to);
  if (job.good === NO_GOOD || job.to === NO_ID) return;
  if (stillToLoad(job)) {
    bump(bookings.out, bookingKey(job.from, job.good), job.count);
  }
  if (job.kind === HAUL) {
    // Goods going by sea are coming to whoever wants them, not to the quay.
    const to = job.shipTo === NO_ID ? job.to : job.dest;
    bump(bookings.into, bookingKey(to, job.good), job.count);
  }
}

export function bookings(world: World): Bookings {
  const out: Bookings = {
    out: new Map(),
    into: new Map(),
    enlisting: new Set(),
    crewing: new Set(),
  };
  for (const job of getSlice(world, jobsSlice).values()) addBooking(out, job);
  for (const job of getSlice(world, secondsSlice).values()) {
    addBooking(out, job);
  }
  for (const train of getSlice(world, trainsSlice).values()) {
    for (const leg of train.legs) addBooking(out, leg);
  }
  // What waits for a boat or is aboard one is still coming.
  for (const {good, count, dest} of consignments(world)) {
    if (dest !== NO_ID) bump(out.into, bookingKey(dest, good), count);
  }
  // Equipment promised to settlers on their way to be armed (soldiers.ts)
  // is spoken for on a store's shelves.
  for (const t of getSlice(world, traineesSlice).values()) {
    const at = world.buildings.get(t.to);
    if (!at || !isStore(at)) continue;
    for (const [good, n] of gearOf(t.unit)) {
      bump(out.out, bookingKey(t.to, good), n);
    }
  }
  return out;
}

export function inbound(b: Bookings, building: EntityId, good: number): number {
  return b.into.get(bookingKey(building, good)) ?? 0;
}

export function reserved(
  b: Bookings,
  building: EntityId,
  good: number,
): number {
  return b.out.get(bookingKey(building, good)) ?? 0;
}

export function isStore(b: Place): boolean {
  return !isHeap(b) && buildingDef(b.type).store !== 'none';
}

/** The pile a building gives goods out of: its shelves if it is a store,
 * else the stack at its door; a heap's is all it has. */
export function supplyPile(b: Place): Building['stock'] {
  if (isHeap(b)) return b.goods;
  return isStore(b) ? b.stock : b.outputs;
}

/** Which of a building's piles a load brought on a job joins, or none if the
 * building no longer wants it. */
export function deliveryPile(
  b: Building,
  job: Job,
  good: GoodId,
  n: number,
): PileId {
  // To a harbour's quay, for a boat.
  if (job.shipTo !== NO_ID) return Pile.quay;
  if (b.state === State.site) {
    return goodCount(b.needs, good) >= n ? Pile.materials : Pile.none;
  }
  if (b.upgrade !== 0 && goodCount(b.needs, good) >= n) return Pile.materials;
  return isStore(b) ? Pile.stock : Pile.inputs;
}

/** What a building has to give that nobody has booked. Anything else that
 * spends from a store (recruiting, soldiers) must ask this, or a carrier
 * arrives to an empty shelf. */
export function unreserved(b: Bookings, building: Place, good: GoodId): number {
  return goodCount(supplyPile(building), good) - reserved(b, building.id, good);
}

/** A settler with no trade: one of the pool that hauls. */
export function isCarrier(u: Unit): boolean {
  return (
    u.kind === UnitTypeId.settler &&
    u.profession === Profession.none &&
    !isDead(u)
  );
}

/** A carrier with nothing to do and under nobody's orders: a person, who
 * can be made something else of. */
export function isFree(world: World, u: Unit): boolean {
  return (
    isCarrier(u) &&
    !u.inside &&
    u.order === Order.none &&
    !getSlice(world, jobsSlice).has(u.id) &&
    !getSlice(world, secondsSlice).has(u.id) &&
    !isTrainee(world, u.id)
  );
}

/** A carrier free and with nothing in hand: one that waits for work, not
 * one that is still to find a home for what it has. */
export function isIdle(world: World, u: Unit): boolean {
  return isFree(world, u) && !isLaden(u);
}

/** A pack horse that can work. */
export function isPackHorse(u: Unit): boolean {
  return u.kind === UnitTypeId.packHorse && !isDead(u);
}

export function carriersOf(world: World, owner: Owner): number {
  let n = 0;
  for (const u of world.units.values()) {
    if (u.owner === owner && isCarrier(u)) n++;
  }
  return n;
}

/** Goods one trip carries. */
export function carryOf(u: Unit): number {
  return unitDef(u.kind).carry;
}

/**
 * Soldiers are assembled from goods (hand-off section 4): a free carrier
 * walks to the headquarters or a castle, takes up the equipment there and
 * is a soldier. The player orders them one at a time, or turns on "keep
 * garrisons full" at a building, which arms them while any garrison has
 * room. Task 2B.
 *
 * An order stays in `building.training` until somebody has been armed for
 * it. Who is on the way is in trainees.ts.
 */
import type {CommandOf} from '../commands.ts';
import {FOLDED_STEEL_START_RANK} from '../defs/combat.ts';
import {
  AUTO_ARM_SPARE_CARRIERS,
  AUTO_ARM_UNITS,
  MAX_TRAINING_QUEUE,
} from '../defs/economy.ts';
import {addGoods, goodCount, NO_GOOD} from '../defs/goods.ts';
import {MIN_CARRIERS} from '../defs/logistics.ts';
import {FARMER_SAMURAI_CAP} from '../defs/policies.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {unitDef} from '../defs/units.ts';
import type * as K from '../ids/commandKindEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {GoodId, Owner, UnitTypeId} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitType from '../ids/unitTypeIdEnum.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import {travelCost, UNREACHABLE} from '../routing.ts';
import {
  findBuilding,
  isDead,
  ownBuilding,
  walkableTilesNear,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {dropOrders, recruitsSettlers, unmanned} from './garrisons.ts';
import {
  bookingKey,
  bookings,
  carriersOf,
  ENLIST,
  isCarrier,
  isFree,
  isStore,
  jobsSlice,
  unreserved,
  type Bookings,
} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, tileOf, walkRoute, walkTo} from './movement.ts';
import {promote} from './ranks.ts';
import {getSlice} from './system.ts';
import {gearOf, gearPromised, traineesSlice} from './trainees.ts';

/** How often settlers are sent to be armed. */
const ARM_INTERVAL = TICKS_PER_SECOND / 2;

/** How many tiles by the door a new soldier may step out to. */
const MUSTER_TILES = 24;

/** Where a recruiting building's equipment lies: the headquarters' shelves,
 * or what carriers have brought to a castle. */
function armoury(b: Building): Building['stock'] {
  return isStore(b) ? b.stock : b.inputs;
}

/** What is there of a good that nobody has been promised. */
function spare(
  world: World,
  booked: Bookings,
  b: Building,
  good: GoodId,
): number {
  return isStore(b)
    ? unreserved(booked, b, good)
    : goodCount(b.inputs, good) - gearPromised(world, b.id, good);
}

/** A building's orders that nobody is on the way to fill, in order. */
export function unfilledOrders(world: World, b: Building): UnitTypeId[] {
  const filling = new Map<UnitTypeId, number>();
  for (const t of getSlice(world, traineesSlice).values()) {
    if (t.to !== b.id || !t.ordered) continue;
    filling.set(t.unit, (filling.get(t.unit) ?? 0) + 1);
  }
  return b.training.filter(unit => {
    const n = filling.get(unit) ?? 0;
    if (n === 0) return true;
    filling.set(unit, n - 1);
    return false;
  });
}

/** Garrison places "keep garrisons full" still has to arm somebody for:
 * those that nobody free or on the way to be armed will take. An order that
 * waits for its equipment takes none: it may wait for ever. */
export function unarmedPlaces(world: World, owner: Owner): number {
  let n = unmanned(world, owner);
  for (const unitId of getSlice(world, traineesSlice).keys()) {
    if (world.units.get(unitId)?.owner === owner) n--;
  }
  return Math.max(0, n);
}

/** Carriers who are not on their way to be something else. */
function carriersToStay(world: World, owner: Owner): number {
  let n = carriersOf(world, owner);
  for (const [unitId, job] of getSlice(world, jobsSlice)) {
    if (job.kind === ENLIST && world.units.get(unitId)?.owner === owner) n--;
  }
  for (const unitId of getSlice(world, traineesSlice).keys()) {
    if (world.units.get(unitId)?.owner === owner) n--;
  }
  return n;
}

function nearestFree(
  world: World,
  owner: Owner,
  target: number,
): Unit | undefined {
  let best: Unit | undefined;
  let bestCost = UNREACHABLE;
  for (const u of world.units.values()) {
    if (u.owner !== owner || u.carryGood !== NO_GOOD || !isFree(world, u)) {
      continue;
    }
    const cost = travelCost(world, tileOf(world, u), target);
    if (cost < bestCost) {
      best = u;
      bestCost = cost;
    }
  }
  return best;
}

/** Send a free carrier to a building to be armed, if the equipment is
 * there for him. */
function send(
  world: World,
  booked: Bookings,
  b: Building,
  unit: UnitTypeId,
  ordered: boolean,
  keep: number,
): boolean {
  const gear = gearOf(unit);
  if (!gear.every(([good, n]) => spare(world, booked, b, good) >= n)) {
    return false;
  }
  if (carriersToStay(world, b.owner) <= keep) return false;
  const door = doorIdx(world, b);
  const settler = nearestFree(world, b.owner, door);
  if (!settler || !walkRoute(world, settler, door)) return false;
  getSlice(world, traineesSlice).set(settler.id, {to: b.id, unit, ordered});
  if (isStore(b)) {
    for (const [good, n] of gear) {
      const key = bookingKey(b.id, good);
      booked.out.set(key, (booked.out.get(key) ?? 0) + n);
    }
  }
  return true;
}

/** One new soldier at most from each building at a time: its oldest order
 * that can be filled, else one for the garrisons if it keeps them full. */
function dispatch(world: World): void {
  let booked: Bookings | undefined;
  for (const b of world.buildings.values()) {
    if (!recruitsSettlers(b) || b.paused) continue;
    if (b.training.length === 0 && !b.keepGarrisons) continue;
    if (!world.players[b.owner]?.alive) continue;
    booked ??= bookings(world);
    const waiting = unfilledOrders(world, b);
    if (
      waiting.some(unit => send(world, booked!, b, unit, true, MIN_CARRIERS))
    ) {
      continue;
    }
    if (!b.keepGarrisons || unarmedPlaces(world, b.owner) === 0) continue;
    AUTO_ARM_UNITS.some(unit =>
      send(world, booked!, b, unit, false, AUTO_ARM_SPARE_CARRIERS),
    );
  }
}

/** The rank a new soldier starts at. Folded steel serves the whole seat:
 * while one of its swordsmiths has it, every new samurai starts higher,
 * whenever the sword was forged. */
function startRank(world: World, owner: Owner, kind: UnitTypeId): number {
  if (kind !== UnitType.samurai) return 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    if (b.upgrades.some(u => u === Upgrade.foldedSteel)) {
      return FOLDED_STEEL_START_RANK;
    }
  }
  return 0;
}

/** The equipment changes hands and the settler is a soldier. */
function arm(world: World, unit: Unit, b: Building, kind: UnitTypeId): void {
  for (const [good, n] of gearOf(kind)) {
    addGoods(armoury(b), good, -n);
    // Part of the soldier from here on, and no longer a good.
    consume(world, b.owner, good, n);
  }
  dropOrders(world, unit);
  const def = unitDef(kind);
  unit.kind = kind;
  unit.maxHp = def.hp;
  unit.hp = def.hp;
  unit.rank = 0;
  const rank = startRank(world, b.owner, kind);
  while (unit.rank < rank) promote(unit);
  unit.ammo = 0;
  // Off the doorstep, each to a place of his own.
  const door = doorIdx(world, b);
  const {size} = world.map;
  const places = walkableTilesNear(
    world.map,
    door % size,
    (door / size) | 0,
    MUSTER_TILES,
  );
  const hashed = Math.imul(unit.id, 0x9e3779b1) >>> 0;
  const place = places[hashed % Math.max(1, places.length)] ?? door;
  walkTo(world, unit, place % size, (place / size) | 0);
}

/** Trainees arrive and are armed; those who cannot be, go back to work. */
function arrive(world: World): void {
  const trainees = getSlice(world, traineesSlice);
  for (const [unitId, t] of trainees) {
    const unit = world.units.get(unitId);
    const b = findBuilding(world, t.to);
    if (
      !unit ||
      isDead(unit) ||
      !isCarrier(unit) ||
      unit.order !== Order.none ||
      !b ||
      !recruitsSettlers(b) ||
      b.paused
    ) {
      trainees.delete(unitId);
      continue;
    }
    if (isWalking(unit)) continue;
    const door = doorIdx(world, b);
    if (tileOf(world, unit) !== door) {
      if (!walkRoute(world, unit, door)) trainees.delete(unitId);
      continue;
    }
    trainees.delete(unitId);
    if (!gearOf(t.unit).every(([g, n]) => goodCount(armoury(b), g) >= n)) {
      continue;
    }
    if (t.ordered) {
      const at = b.training.indexOf(t.unit);
      if (at < 0) continue;
      b.training.splice(at, 1);
    }
    arm(world, unit, b, t.unit);
  }
}

export function tickSoldiers(world: World): void {
  arrive(world);
  if (world.tick % ARM_INTERVAL === 0) dispatch(world);
}

/** The seat's own headquarters or castle, if the order names one. */
function ownArmoury(
  world: World,
  owner: Owner,
  id: number,
): Building | undefined {
  const b = ownBuilding(world, owner, id);
  return b && recruitsSettlers(b) ? b : undefined;
}

/** A seat's samurai, living and ordered. */
export function samuraiOf(world: World, owner: Owner): number {
  let n = 0;
  for (const u of world.units.values()) {
    if (u.owner === owner && u.kind === UnitType.samurai && !isDead(u)) n++;
  }
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    for (const unit of b.training) if (unit === UnitType.samurai) n++;
  }
  return n;
}

/** Whether the warrior-farmers' cap stands in the way of one more. */
function samuraiCapReached(world: World, owner: Owner): boolean {
  return (
    world.players[owner]?.warriorPolicy === PolicyId.warriorFarmers &&
    samuraiOf(world, owner) >= FARMER_SAMURAI_CAP
  );
}

/** A seat has just become warrior-farmers: orders past the cap are dropped,
 * the last ordered first. Samurai already armed stay. */
export function trimSamuraiOrders(world: World, owner: Owner): void {
  const halls = [...world.buildings.values()]
    .filter(b => b.owner === owner && !b.dead)
    .reverse();
  for (const b of halls) {
    while (
      samuraiOf(world, owner) > FARMER_SAMURAI_CAP &&
      b.training.includes(UnitType.samurai)
    ) {
      dropOrder(world, b, UnitType.samurai);
    }
  }
}

export function applyAssembleSoldier(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.assembleSoldier>,
): void {
  const b = ownArmoury(world, playerId, cmd.buildingId);
  if (!b || b.training.length >= MAX_TRAINING_QUEUE) return;
  const def = unitDef(cmd.unit);
  if (!def?.soldier || gearOf(cmd.unit).length === 0) return;
  if (cmd.unit === UnitType.samurai && samuraiCapReached(world, playerId)) {
    return;
  }
  b.training.push(cmd.unit);
}

export function applyCancelSoldier(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.cancelSoldier>,
): void {
  const b = ownArmoury(world, playerId, cmd.buildingId);
  if (b) dropOrder(world, b, cmd.unit);
}

/** Take back a building's last order for a kind of soldier. */
function dropOrder(world: World, b: Building, kind: UnitTypeId): void {
  const at = b.training.lastIndexOf(kind);
  if (at < 0) return;
  b.training.splice(at, 1);
  // Somebody may now be walking over for an order that is gone.
  const left = b.training.filter(unit => unit === kind).length;
  const trainees = getSlice(world, traineesSlice);
  let coming = 0;
  for (const [unitId, t] of trainees) {
    if (t.to !== b.id || !t.ordered || t.unit !== kind) continue;
    if (++coming > left) trainees.delete(unitId);
  }
}

export function applySetKeepGarrisons(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setKeepGarrisons>,
): void {
  const b = ownArmoury(world, playerId, cmd.buildingId);
  if (!b) return;
  b.keepGarrisons = cmd.on;
  if (cmd.on) return;
  const trainees = getSlice(world, traineesSlice);
  for (const [unitId, t] of trainees) {
    if (t.to === b.id && !t.ordered) trainees.delete(unitId);
  }
}

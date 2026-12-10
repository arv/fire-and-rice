/**
 * Soldiers inside military buildings (task 2B). A soldier the player has
 * never given an order walks into a watchtower, fort or castle that has
 * room. Once ordered he is the player's, and goes only where he is told.
 * A building that is destroyed or demolished turns its garrison out. Workers
 * at a watchtower's bows fill its places too (watchtower.ts).
 *
 * The player's own garrison and ungarrison orders are task 2D's; they move
 * soldiers with enterGarrison() and leaveGarrison().
 */
import {buildingDef} from '../defs/buildings.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {unitDef} from '../defs/units.ts';
import * as State from '../ids/buildingStateEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {EntityId, Owner} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {travelCost, UNREACHABLE} from '../routing.ts';
import {dict, int} from '../schema.ts';
import {
  findBuilding,
  isDead,
  walkableTilesNear,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {bowmenSlice} from './bowmen.ts';
import {awayInAutumnSlice} from './harvestLeave.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, stopWalking, tileOf, walkRoute} from './movement.ts';
import {peekOrders} from './ordersState.ts';
import {defineSlice, getSlice} from './system.ts';

/** By soldier: the building he is walking to garrison. */
export const postingsSlice = defineSlice(
  'people.postings',
  dict(int(0)),
  () => new Map<EntityId, EntityId>(),
);

/** Soldiers the player has taken in hand: they are left where they are. */
export const inHandSlice = defineSlice(
  'people.inHand',
  dict(int(0)),
  () => new Map<EntityId, number>(),
);

export function isSoldier(u: Unit): boolean {
  return unitDef(u.kind).soldier;
}

/** Whether settlers appear here, and are armed here: the headquarters or a
 * finished castle. */
export function recruitsSettlers(b: Building): boolean {
  return !b.dead && b.state === State.built && buildingDef(b.type).recruits;
}

/** A finished building that holds soldiers. */
export function isMilitary(b: Building): boolean {
  return !b.dead && b.state === State.built && buildingDef(b.type).garrison > 0;
}

/** The living soldiers inside a building. */
export function garrisonOf(world: World, b: Building): Unit[] {
  const out: Unit[] = [];
  for (const u of world.units.values()) {
    if (u.inside && u.homeId === b.id && !isDead(u) && isSoldier(u)) {
      out.push(u);
    }
  }
  return out;
}

/** Take a unit out of whatever it was ordered to do: it is somebody's to
 * place now (arming and garrisons). */
export function dropOrders(world: World, unit: Unit): void {
  stopWalking(unit);
  unit.order = Order.none;
  unit.targetId = NO_ID;
  const state = peekOrders(world, unit);
  if (!state) return;
  state.queue.length = 0;
  state.engageIdx = 0;
  state.pace = 0;
  state.assaultId = NO_ID;
}

/** A soldier told to stop, or put somewhere by the player, stays there. */
export function takeInHand(world: World, unit: Unit): void {
  if (!isSoldier(unit)) return;
  getSlice(world, postingsSlice).delete(unit.id);
  getSlice(world, inHandSlice).set(unit.id, 1);
}

/** Whether a building has a place for one more soldier: those inside, and
 * workers at or on the way to a watchtower's bows, fill them. */
export function hasRoom(world: World, b: Building): boolean {
  let n = garrisonOf(world, b).length;
  for (const tower of getSlice(world, bowmenSlice).values()) {
    if (tower === b.id) n++;
  }
  return n < buildingDef(b.type).garrison;
}

/** Take a soldier in off the map. The caller has found there is room. */
export function enterGarrison(world: World, unit: Unit, b: Building): void {
  dropOrders(world, unit);
  unit.inside = true;
  unit.homeId = b.id;
  getSlice(world, postingsSlice).delete(unit.id);
  getSlice(world, inHandSlice).delete(unit.id);
}

/** Put soldiers back on the map, each by the door of the building it was
 * in, in the player's hands. Those of one building stand on free tiles
 * round its door, not all on one. */
export function leaveGarrison(world: World, units: readonly Unit[]): void {
  const byBuilding = new Map<EntityId, Unit[]>();
  for (const unit of units) {
    const group = byBuilding.get(unit.homeId);
    if (group) group.push(unit);
    else byBuilding.set(unit.homeId, [unit]);
  }
  for (const [id, group] of byBuilding) {
    const b = world.buildings.get(id);
    for (const unit of group) {
      dropOrders(world, unit);
      unit.inside = false;
      unit.homeId = NO_ID;
    }
    if (b) turnOut(world, group, b);
    for (const unit of group) takeInHand(world, unit);
  }
}

/** Stand units on free ground by a building's door. */
function turnOut(world: World, units: readonly Unit[], b: Building): void {
  const door = doorIdx(world, b);
  const {size} = world.map;
  const spots = walkableTilesNear(
    world.map,
    door % size,
    (door / size) | 0,
    units.length,
  );
  units.forEach((u, i) => {
    const spot = spots[i % Math.max(1, spots.length)] ?? door;
    u.inside = false;
    u.homeId = NO_ID;
    u.x = (spot % size) + 0.5;
    u.y = ((spot / size) | 0) + 0.5;
  });
}

/** A building is going: its garrison comes out, to look for another. */
export function ejectGarrison(world: World, b: Building): void {
  turnOut(world, garrisonOf(world, b), b);
  const postings = getSlice(world, postingsSlice);
  for (const [unitId, to] of postings) {
    if (to === b.id) postings.delete(unitId);
  }
}

/** By building of a seat's that takes soldiers in: the places that are
 * neither filled nor being walked to. */
function openPlaces(world: World, owner: Owner): Map<EntityId, number> {
  const out = new Map<EntityId, number>();
  for (const b of world.buildings.values()) {
    if (b.owner === owner && isMilitary(b) && !b.paused) {
      out.set(b.id, buildingDef(b.type).garrison);
    }
  }
  const take = (id: EntityId): void => {
    const n = out.get(id);
    if (n !== undefined) out.set(id, n - 1);
  };
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u) || !isSoldier(u)) continue;
    if (u.inside) take(u.homeId);
    // And those walking in on the player's order (orders.ts).
    else take(peekOrders(world, u)?.enterId ?? NO_ID);
  }
  for (const [unitId, to] of getSlice(world, postingsSlice)) {
    if (world.units.get(unitId)?.owner === owner) take(to);
  }
  // Warrior-farmers away at the harvest keep their places.
  for (const [unitId, from] of getSlice(world, awayInAutumnSlice)) {
    if (world.units.get(unitId)?.owner === owner) take(from);
  }
  // So do workers at a watchtower's bows.
  for (const tower of getSlice(world, bowmenSlice).values()) take(tower);
  return out;
}

/** A soldier waiting for somewhere to go. */
function isUnposted(world: World, u: Unit): boolean {
  return (
    !u.inside &&
    !isDead(u) &&
    isSoldier(u) &&
    u.order === Order.none &&
    u.targetId === NO_ID &&
    !getSlice(world, inHandSlice).has(u.id) &&
    !getSlice(world, postingsSlice).has(u.id)
  );
}

/** How many more soldiers a seat's garrisons have room for, beyond those
 * who are outside and free to go. */
export function unmanned(world: World, owner: Owner): number {
  let n = 0;
  for (const places of openPlaces(world, owner).values()) {
    n += Math.max(0, places);
  }
  for (const u of world.units.values()) {
    if (u.owner === owner && isUnposted(world, u)) n--;
  }
  return Math.max(0, n);
}

/** Those on their way arrive, or give up. */
function walkIn(world: World): void {
  const postings = getSlice(world, postingsSlice);
  const inHand = getSlice(world, inHandSlice);
  for (const unit of world.units.values()) {
    if (unit.inside || isDead(unit) || !isSoldier(unit)) continue;
    if (unit.order !== Order.none) {
      inHand.set(unit.id, 1);
      postings.delete(unit.id);
      continue;
    }
    const to = postings.get(unit.id);
    if (to === undefined) continue;
    // A fight on the way is finished first (combat.ts).
    if (unit.targetId !== NO_ID) continue;
    const b = findBuilding(world, to);
    if (!b || !isMilitary(b) || b.paused) {
      postings.delete(unit.id);
      continue;
    }
    if (isWalking(unit)) continue;
    const door = doorIdx(world, b);
    if (tileOf(world, unit) !== door) {
      if (!walkRoute(world, unit, door)) postings.delete(unit.id);
    } else if (hasRoom(world, b)) {
      enterGarrison(world, unit, b);
    } else {
      postings.delete(unit.id);
    }
  }
}

/** Send those who are free to the nearest building with room. */
function post(world: World, owner: Owner): void {
  const waiting: Unit[] = [];
  for (const u of world.units.values()) {
    if (u.owner === owner && isUnposted(world, u)) waiting.push(u);
  }
  if (waiting.length === 0) return;
  const places = openPlaces(world, owner);
  for (const unit of waiting) {
    let best: Building | undefined;
    let bestCost = UNREACHABLE;
    for (const [id, n] of places) {
      if (n <= 0) continue;
      const b = world.buildings.get(id)!;
      const cost = travelCost(world, tileOf(world, unit), doorIdx(world, b));
      if (cost < bestCost) {
        best = b;
        bestCost = cost;
      }
    }
    if (!best || !walkRoute(world, unit, doorIdx(world, best))) continue;
    getSlice(world, postingsSlice).set(unit.id, best.id);
    places.set(best.id, places.get(best.id)! - 1);
  }
}

export function tickGarrisons(world: World): void {
  walkIn(world);
  if (world.tick % TICKS_PER_SECOND !== 0) return;
  for (const player of world.players) {
    if (player.alive) post(world, player.id);
  }
}

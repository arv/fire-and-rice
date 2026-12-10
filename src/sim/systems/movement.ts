/**
 * Walking. Carriers are its main user; the orders that set a unit walking
 * are in orders.ts.
 */
import {tileIdx} from '../../shared/grid.ts';
import {CHARGE_SPEED} from '../defs/combat.ts';
import {LEAD_ROPE, LED_SPEED} from '../defs/logistics.ts';
import {isWinter, WINTER_WORK_SPEED} from '../defs/seasons.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {LOADED_SPEED, unitDef, WALK_SPEED} from '../defs/units.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {findPath, nearestWalkable, tileSpeed} from '../path.ts';
import {routeTo} from '../routing.ts';
import {isDead, isLaden, type Unit, type World} from '../world.ts';
import {isCharging} from './combatRules.ts';
import {isCarrier, trainsSlice} from './logisticsJobs.ts';
import {tickTrails, wearTile} from './movementTrails.ts';
import {peekOrders} from './ordersState.ts';
import {getSlice, type System} from './system.ts';

/** Send a unit to a tile. False if it cannot get there. */
export function walkTo(
  world: World,
  unit: Unit,
  tx: number,
  ty: number,
): boolean {
  const path = findPath(
    world.map,
    Math.floor(unit.x),
    Math.floor(unit.y),
    tx,
    ty,
  );
  if (path === null) return false;
  unit.path = path;
  unit.pathIdx = 0;
  return true;
}

/** The tile a unit stands on. */
export function tileOf(world: World, unit: Unit): number {
  return tileIdx(Math.floor(unit.x), Math.floor(unit.y), world.map.size);
}

/**
 * Send a unit to a tile along that tile's travel-time field: the way to a
 * door, which many are walking. False if it cannot get there.
 */
export function walkRoute(world: World, unit: Unit, target: number): boolean {
  const path = routeTo(world, tileOf(world, unit), target);
  if (path === null) return false;
  // From the middle of its own tile there is nothing left to walk.
  if (path.length === 0) path.push(target);
  unit.path = path;
  unit.pathIdx = 0;
  return true;
}

export function isWalking(unit: Unit): boolean {
  return unit.pathIdx < unit.path.length;
}

export function stopWalking(unit: Unit): void {
  unit.path = [];
  unit.pathIdx = 0;
  if (!isDead(unit)) unit.action = Action.idle;
}

/** How far off a built-over goal a walk may aim again and still be going to
 * the same place. */
const GOAL_SLIP = 3;

/** Something was built across the way of a unit under orders: plan another
 * way to the same spot, or to the ground beside it. False if there is none. */
function routeAround(world: World, unit: Unit): boolean {
  const {size} = world.map;
  const goal = unit.path[unit.path.length - 1]!;
  if (walkTo(world, unit, goal % size, (goal / size) | 0)) return true;
  const beside = nearestWalkable(
    world.map,
    goal % size,
    (goal / size) | 0,
    GOAL_SLIP,
  );
  return beside >= 0 && walkTo(world, unit, beside % size, (beside / size) | 0);
}

/** How far a unit walks in one tick from where it stands, in tiles. */
export function strideOf(world: World, unit: Unit, leading = false): number {
  const {map} = world;
  const def = unitDef(unit.kind);
  const here = tileIdx(Math.floor(unit.x), Math.floor(unit.y), map.size);
  // A squad on the march keeps its slowest member's pace. The ground counts
  // after that, so that a trail speeds the whole column.
  const pace = peekOrders(world, unit)?.pace ?? 0;
  let speed = pace > 0 ? Math.min(pace, def.speed) : def.speed;
  if (isCharging(unit)) speed = def.speed * CHARGE_SPEED;
  const snow = isWinter(world.tick) && isCarrier(unit) ? WINTER_WORK_SPEED : 1;
  const load = isLoaded(unit) ? LOADED_SPEED : leading ? LED_SPEED : 1;
  return (
    (WALK_SPEED * speed * snow * load * tileSpeed(map, here)) / TICKS_PER_SECOND
  );
}

/** A led horse comes along at the rope's length behind its leader, straight
 * towards him, as a horse on a rope does: it rounds his corners. */
function follow(world: World, horse: Unit, leader: Unit): void {
  const dx = leader.x - horse.x;
  const dy = leader.y - horse.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const slack = dist - LEAD_ROPE;
  if (slack <= 1e-6) {
    if (horse.action === Action.walk) horse.action = Action.idle;
    return;
  }
  const from = tileOf(world, horse);
  horse.x += (dx / dist) * slack;
  horse.y += (dy / dist) * slack;
  horse.action = Action.walk;
  let to = tileOf(world, horse);
  if (world.map.blocked[to]) {
    // Its leader was moved (out of a building going up, say) and the
    // straight way after him is shut: it stands beside him.
    horse.x = leader.x;
    horse.y = leader.y;
    to = tileOf(world, horse);
  }
  if (to !== from) wearTile(world, to);
}

/** A person with something in their arms: a carrier with a good, a
 * gatherer bringing it home, a new worker with a tool, a soldier with the
 * rice it took in a raid (plunder.ts). */
function isLoaded(unit: Unit): boolean {
  return (
    isLaden(unit) &&
    (unit.kind === UnitTypeId.settler ||
      unit.kind === UnitTypeId.worker ||
      unitDef(unit.kind).soldier)
  );
}

/** Advance one unit along its path by one tick's walk. `leading`: with a
 * pack horse on the rope. */
function step(world: World, unit: Unit, leading: boolean): void {
  const {map} = world;
  let left = strideOf(world, unit, leading);
  while (left > 0 && unit.pathIdx < unit.path.length) {
    const next = unit.path[unit.pathIdx]!;
    // The ground changed under the plan. A unit under orders finds its own
    // way on; anyone else stops, for whoever sent it to plan again.
    if (map.blocked[next]) {
      if (unit.order !== Order.none && routeAround(world, unit)) return;
      stopWalking(unit);
      // An attack-move is planned again from where it is headed.
      if (unit.order === Order.move) unit.order = Order.none;
      return;
    }
    const gx = (next % map.size) + 0.5;
    const gy = ((next / map.size) | 0) + 0.5;
    const dx = gx - unit.x;
    const dy = gy - unit.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= left) {
      unit.x = gx;
      unit.y = gy;
      unit.pathIdx++;
      left -= dist;
      wearTile(world, next);
    } else {
      unit.x += (dx / dist) * left;
      unit.y += (dy / dist) * left;
      left = 0;
    }
  }
  if (unit.pathIdx >= unit.path.length) stopWalking(unit);
}

function tickMovement(world: World): void {
  const trains = getSlice(world, trainsSlice);
  const leaders = new Set<number>();
  for (const train of trains.values()) {
    if (train.joined) leaders.add(train.leader);
  }
  for (const unit of world.units.values()) {
    // Boats sail (shipping.ts); the ground's rules are not theirs.
    if (isDead(unit) || unit.kind === UnitTypeId.boat) continue;
    if (isWalking(unit)) {
      unit.action = Action.walk;
      step(world, unit, leaders.size > 0 && leaders.has(unit.id));
      // The march a squad's pace was set for ends with the walk. Left on, it
      // would hold back whatever walk comes next.
      if (!isWalking(unit)) {
        const state = peekOrders(world, unit);
        if (state) state.pace = 0;
      }
    }
    // A plain move ends on arrival, also one that began on its own spot.
    if (unit.order === Order.move && !isWalking(unit)) unit.order = Order.none;
  }
  for (const [horseId, train] of trains) {
    if (!train.joined) continue;
    const horse = world.units.get(horseId);
    const leader = world.units.get(train.leader);
    if (horse && leader && !isDead(horse)) follow(world, horse, leader);
  }
  tickTrails(world);
}

export function movementSystem(): System {
  return {name: 'movement', tick: tickMovement};
}

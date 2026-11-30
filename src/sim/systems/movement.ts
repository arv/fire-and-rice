/**
 * Walking. Task 1B owns it (carriers are its main user); task 2D adds the
 * soldiers' orders on top.
 */
import {tileIdx} from '../../shared/grid.ts';
import type {CommandOf} from '../commands.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {unitDef, WALK_SPEED} from '../defs/units.ts';
import * as K from '../ids/commandKindEnum.ts';
import type {Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {findPath, nearestWalkable, tileSpeed} from '../path.ts';
import {routeTo} from '../routing.ts';
import {
  isDead,
  ownUnit,
  walkableTilesNear,
  type Unit,
  type World,
} from '../world.ts';
import {tickTrails, wearTile} from './movementTrails.ts';
import type {System} from './system.ts';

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

/**
 * One tick's shuffle straight toward a point a step or two off, for what a
 * path of tile centres cannot say: a place in a queue. Does nothing into a
 * blocked tile.
 */
export function shuffleToward(
  world: World,
  unit: Unit,
  x: number,
  y: number,
): void {
  const dx = x - unit.x;
  const dy = y - unit.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 0.01) {
    unit.action = Action.idle;
    return;
  }
  const reach = Math.min(
    dist,
    (WALK_SPEED * unitDef(unit.kind).speed) / TICKS_PER_SECOND,
  );
  const nx = unit.x + (dx / dist) * reach;
  const ny = unit.y + (dy / dist) * reach;
  const to = tileIdx(Math.floor(nx), Math.floor(ny), world.map.size);
  if (world.map.blocked[to]) return;
  unit.x = nx;
  unit.y = ny;
  unit.action = Action.walk;
}

export function stopWalking(unit: Unit): void {
  unit.path = [];
  unit.pathIdx = 0;
  if (!isDead(unit)) unit.action = Action.idle;
}

function applyMove(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.moveUnits>,
): void {
  const units = cmd.unitIds
    .map(id => ownUnit(world, playerId, id))
    .filter(u => u !== undefined && !u.inside) as Unit[];
  if (units.length === 0) return;
  const target = nearestWalkable(world.map, cmd.x, cmd.y);
  if (target < 0) return;
  const size = world.map.size;
  // A tile each, so a group arrives spread out rather than stacked.
  const spots = walkableTilesNear(
    world.map,
    target % size,
    (target / size) | 0,
    units.length,
  );
  units.forEach((unit, i) => {
    const spot = spots[i] ?? target;
    if (walkTo(world, unit, spot % size, (spot / size) | 0)) {
      unit.order = Order.move;
    }
  });
}

function applyStop(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.stopUnits>,
): void {
  for (const id of cmd.unitIds) {
    const unit = ownUnit(world, playerId, id);
    if (!unit) continue;
    unit.order = Order.none;
    stopWalking(unit);
  }
}

/** Advance one unit along its path by one tick's walk. */
function step(world: World, unit: Unit): void {
  const {map} = world;
  const def = unitDef(unit.kind);
  const here = tileIdx(Math.floor(unit.x), Math.floor(unit.y), map.size);
  let left =
    (WALK_SPEED * def.speed * tileSpeed(map, here, def.ignoresSlope)) /
    TICKS_PER_SECOND;
  while (left > 0 && unit.pathIdx < unit.path.length) {
    const next = unit.path[unit.pathIdx]!;
    // The ground changed under the plan: stop, and let whoever sent the
    // unit plan again.
    if (map.blocked[next]) {
      stopWalking(unit);
      unit.order = Order.none;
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
  if (unit.pathIdx >= unit.path.length) {
    stopWalking(unit);
    if (unit.order === Order.move) unit.order = Order.none;
  }
}

function tickMovement(world: World): void {
  for (const unit of world.units.values()) {
    if (isDead(unit) || unit.pathIdx >= unit.path.length) continue;
    unit.action = Action.walk;
    step(world, unit);
  }
  tickTrails(world);
}

export function movementSystem(): System {
  return {
    name: 'movement',
    commands: {[K.moveUnits]: applyMove, [K.stopUnits]: applyStop},
    tick: tickMovement,
  };
}

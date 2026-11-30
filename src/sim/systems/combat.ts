/**
 * Fighting. Each soldier on the map keeps one target at a time: it takes one
 * for itself according to the order it is under (orders.ts), goes to it and
 * strikes it.
 *
 * - Under no order: whatever comes near, which it chases.
 * - Attack-move or patrol: the same, and then on toward where it was headed.
 * - Plain move: nothing, until it arrives. So does the first half of a half
 *   attack-move, which is how a squad gets clear of a fight.
 * - Attack on a building: anybody near first, then the building until it
 *   falls.
 * - Hold: only what is within reach, and it never takes a step.
 */
import {
  ALERT_GAP_TICKS,
  CHASE_LEASH,
  MELEE_REACH,
  MUSKET_VS_BUILDING,
  RANK_BONUS,
  REPATH_BACKOFF_TICKS,
  SPEAR_VS_MOUNTED,
  WALL_REACH,
} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf, type Footprint} from '../footprint.ts';
import * as Event from '../ids/eventKindEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {findPathToAdjacent} from '../path.ts';
import {dict, int} from '../schema.ts';
import {
  destroyBuilding,
  emit,
  findBuilding,
  isDead,
  killUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {isAttackable} from './combatRules.ts';
import {isWalking, stopWalking, walkTo} from './movement.ts';
import {orderState, type OrderState} from './ordersState.ts';
import {separate} from './separation.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** A chase keeps its path while the target is this near its end. */
const CHASE_SLACK = 1.6;

/** When each seat was last told it was under attack. */
const alertsSlice = defineSlice(
  'combatAlerts',
  dict(int()),
  () => new Map<Owner, number>(),
);

/** Buckets of the units on the map, so that looking for somebody near does
 * not read everybody. The cell covers the longest acquire radius, so the
 * cells around a unit hold every candidate. Built each tick. */
const CELL = 8;

interface UnitGrid {
  side: number;
  cells: Unit[][];
}

function unitGrid(world: World, units: readonly Unit[]): UnitGrid {
  const side = Math.ceil(world.map.size / CELL);
  const cells: Unit[][] = Array.from({length: side * side}, () => []);
  for (const u of units) {
    cells[Math.floor(u.y / CELL) * side + Math.floor(u.x / CELL)]?.push(u);
  }
  return {side, cells};
}

function distance(a: {x: number; y: number}, x: number, y: number): number {
  const dx = a.x - x;
  const dy = a.y - y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** How far a point is from the nearest wall; 0 inside. */
function wallDistance(at: {x: number; y: number}, f: Footprint): number {
  const x = Math.max(f.x, Math.min(at.x, f.x + f.side));
  const y = Math.max(f.y, Math.min(at.y, f.y + f.side));
  return distance(at, x, y);
}

/** What a unit's blow is multiplied by against another. */
function counter(attacker: Unit, defender: Unit): number {
  return attacker.kind === UnitTypeId.ashigaru && unitDef(defender.kind).mounted
    ? SPEAR_VS_MOUNTED
    : 1;
}

function strength(unit: Unit): number {
  return unitDef(unit.kind).damage * (1 + RANK_BONUS * unit.rank);
}

/** The nearest enemy within `radius`, counting those it counters as
 * nearer. Ties go to the lower id. */
function acquireUnit(
  grid: UnitGrid,
  unit: Unit,
  radius: number,
): Unit | undefined {
  const cx = Math.floor(unit.x / CELL);
  const cy = Math.floor(unit.y / CELL);
  let best: Unit | undefined;
  let bestScore = Infinity;
  for (let gy = Math.max(0, cy - 1); gy <= cy + 1; gy++) {
    if (gy >= grid.side) break;
    for (let gx = Math.max(0, cx - 1); gx <= cx + 1; gx++) {
      if (gx >= grid.side) break;
      for (const other of grid.cells[gy * grid.side + gx]!) {
        if (other.owner === unit.owner || isDead(other)) continue;
        const dist = distance(unit, other.x, other.y);
        if (dist > radius) continue;
        // Anybody who cannot fight back is easy prey.
        const prey = unitDef(other.kind).soldier ? counter(unit, other) : 1.2;
        const score = dist / prey;
        if (score < bestScore || (score === bestScore && other.id < best!.id)) {
          best = other;
          bestScore = score;
        }
      }
    }
  }
  return best;
}

/** The nearest enemy building within `radius` of its walls. */
function acquireBuilding(
  walls: readonly Building[],
  unit: Unit,
  radius: number,
): Building | undefined {
  let best: Building | undefined;
  let bestDist = Infinity;
  for (const b of walls) {
    if (b.dead || b.owner === unit.owner) continue;
    const dist = wallDistance(unit, footprintOf(b));
    if (dist <= radius && dist < bestDist) {
      best = b;
      bestDist = dist;
    }
  }
  return best;
}

function dropTarget(unit: Unit): void {
  unit.targetId = NO_ID;
  if (unit.action === Action.fight) unit.action = Action.idle;
}

/** Walking away: a plain move, or the quiet half of a half attack-move.
 * Whoever is walking away answers no blow. */
function isDisengaging(world: World, unit: Unit): boolean {
  if (unit.order === Order.move) return true;
  const {engageIdx} = orderState(world, unit);
  return engageIdx > 0 && isWalking(unit) && unit.pathIdx < engageIdx;
}

function alert(world: World, owner: Owner, x: number, y: number): void {
  const told = getSlice(world, alertsSlice);
  const last = told.get(owner);
  if (last !== undefined && world.tick - last < ALERT_GAP_TICKS) return;
  told.set(owner, world.tick);
  emit(world, {kind: Event.underAttack, playerId: owner, x, y});
}

function strikeUnit(world: World, attacker: Unit, defender: Unit): void {
  defender.hp -= strength(attacker) * counter(attacker, defender);
  alert(world, defender.owner, defender.x, defender.y);
  // A soldier hit with no fight of its own, or busy with a wall, turns on
  // whoever hit it.
  const victim = unitDef(defender.kind).soldier && !isDead(defender);
  if (
    victim &&
    (defender.targetId === NO_ID || findBuilding(world, defender.targetId)) &&
    !isDisengaging(world, defender)
  ) {
    defender.targetId = attacker.id;
    stopWalking(defender);
  }
  if (defender.hp <= 0) {
    killUnit(world, defender);
    dropTarget(attacker);
  }
}

function strikeBuilding(
  world: World,
  attacker: Unit,
  building: Building,
): void {
  const siege = attacker.kind === UnitTypeId.musketeer ? MUSKET_VS_BUILDING : 1;
  building.hp -= strength(attacker) * siege;
  const centre = footprintCentre(footprintOf(building));
  alert(world, building.owner, centre.x, centre.y);
  if (building.hp <= 0) {
    building.hp = 0;
    destroyBuilding(world, building);
    dropTarget(attacker);
  }
}

/** Stand, face the target and strike it when the arm has recovered. */
function engage(
  world: World,
  unit: Unit,
  state: OrderState,
  at: {x: number; y: number},
  strike: () => void,
): void {
  unit.action = Action.fight;
  unit.lookX = at.x;
  unit.lookY = at.y;
  if (state.cooldown > 0) return;
  state.cooldown = unitDef(unit.kind).attackTicks;
  strike();
}

/** The enemy unit that is this soldier's target, if it is still there. */
function targetUnit(world: World, unit: Unit): Unit | undefined {
  const target = world.units.get(unit.targetId);
  return target && !isDead(target) && !target.inside ? target : undefined;
}

/** Stand and fight only what reaches. A target that steps out of reach is
 * let go, so the next one to close is met fresh. */
function hold(
  world: World,
  grid: UnitGrid,
  walls: readonly Building[],
  unit: Unit,
  state: OrderState,
): void {
  let foe: Unit | undefined;
  let wall: Building | undefined;
  if (unit.targetId !== NO_ID) {
    const t = targetUnit(world, unit);
    if (t && distance(unit, t.x, t.y) <= MELEE_REACH) foe = t;
    const b = findBuilding(world, unit.targetId);
    if (b && wallDistance(unit, footprintOf(b)) <= WALL_REACH) wall = b;
    if (!foe && !wall) dropTarget(unit);
  }
  if (!foe && !wall) {
    foe = acquireUnit(grid, unit, MELEE_REACH);
    wall = foe ? undefined : acquireBuilding(walls, unit, WALL_REACH);
    unit.targetId = foe?.id ?? wall?.id ?? NO_ID;
  }
  if (foe) {
    engage(world, unit, state, foe, () => strikeUnit(world, unit, foe));
  } else if (wall) {
    engage(world, unit, state, footprintCentre(footprintOf(wall)), () =>
      strikeBuilding(world, unit, wall),
    );
  }
}

function chase(
  world: World,
  unit: Unit,
  state: OrderState,
  target: Unit,
): void {
  const end = unit.path.at(-1);
  if (end !== undefined && isWalking(unit)) {
    const {size} = world.map;
    const ex = (end % size) + 0.5;
    const ey = ((end / size) | 0) + 0.5;
    if (distance(target, ex, ey) < CHASE_SLACK) return;
  }
  if (world.tick < state.repathAt) return;
  if (!walkTo(world, unit, Math.floor(target.x), Math.floor(target.y))) {
    state.repathAt = world.tick + REPATH_BACKOFF_TICKS;
    dropTarget(unit);
  }
}

/** Walk up to a building's walls. */
function approach(
  world: World,
  unit: Unit,
  state: OrderState,
  wall: Building,
): void {
  if (isWalking(unit)) return;
  const f = footprintOf(wall);
  const path = findPathToAdjacent(
    world.map,
    Math.floor(unit.x),
    Math.floor(unit.y),
    f.x,
    f.y,
    f.side,
    f.side,
  );
  if (path === null || path.length === 0) {
    // Walled off, or the next tile is as near as it gets. Searching every
    // tick would cost the whole sim.
    state.repathAt = world.tick + REPATH_BACKOFF_TICKS;
    dropTarget(unit);
    return;
  }
  unit.path = path;
  unit.pathIdx = 0;
}

/** With nobody to fight, an attack-move walks on. It ends on its spot, or
 * where there is no way there. */
function resume(world: World, unit: Unit, state: OrderState): void {
  if (unit.order !== Order.attackMove && unit.order !== Order.patrol) return;
  if (isWalking(unit)) return;
  const there =
    Math.floor(unit.x) === state.destX && Math.floor(unit.y) === state.destY;
  if (
    there ||
    !walkTo(world, unit, state.destX, state.destY) ||
    !isWalking(unit)
  ) {
    unit.order = Order.none;
    state.pace = 0;
  }
}

/**
 * A soldier held off by a standing enemy line turns on the one holding it
 * off, instead of pressing at a wall it will not get through while being
 * struck by it. True if it was held and took that one on.
 */
function fightTheLine(
  world: World,
  held: ReadonlyMap<number, number>,
  unit: Unit,
): boolean {
  const holder = world.units.get(held.get(unit.id) ?? NO_ID);
  if (!holder || isDead(holder)) return false;
  unit.targetId = holder.id;
  stopWalking(unit);
  return true;
}

function fight(
  world: World,
  grid: UnitGrid,
  walls: readonly Building[],
  held: ReadonlyMap<number, number>,
  unit: Unit,
): void {
  const state = orderState(world, unit);
  if (state.cooldown > 0) state.cooldown--;
  // A plain move takes no targets. Letting go matters: a target left on it
  // would stay for good.
  if (unit.order === Order.move) {
    dropTarget(unit);
    return;
  }
  if (unit.order === Order.hold) {
    hold(world, grid, walls, unit, state);
    return;
  }
  const marching =
    unit.order === Order.attackMove || unit.order === Order.patrol;
  if (marching && state.engageIdx > 0) {
    if (isDisengaging(world, unit)) {
      dropTarget(unit);
      return;
    }
    // Past the half way (or the path is gone): fight from here, choosing
    // afresh.
    state.engageIdx = 0;
    dropTarget(unit);
  }
  const radius = unitDef(unit.kind).acquireRadius;

  if (unit.targetId !== NO_ID) {
    if (!targetUnit(world, unit) && !findBuilding(world, unit.targetId)) {
      dropTarget(unit);
      stopWalking(unit);
    }
  }
  if (unit.order === Order.attack && !findBuilding(world, state.assaultId)) {
    // The building it was sent at is gone.
    unit.order = Order.none;
    state.assaultId = NO_ID;
    stopWalking(unit);
  }
  if (unit.targetId === NO_ID) {
    const near = acquireUnit(grid, unit, radius);
    if (near) {
      unit.targetId = near.id;
    } else if (world.tick >= state.repathAt) {
      const wall =
        unit.order === Order.attack
          ? findBuilding(world, state.assaultId)
          : acquireBuilding(walls, unit, radius);
      if (wall) {
        unit.targetId = wall.id;
        stopWalking(unit);
      }
    }
  }
  if (unit.targetId === NO_ID) {
    if (unit.action === Action.fight) unit.action = Action.idle;
    resume(world, unit, state);
    return;
  }

  // A fight breaks formation: it chases at its own speed.
  state.pace = 0;
  const foe = targetUnit(world, unit);
  if (foe) {
    const dist = distance(unit, foe.x, foe.y);
    if (dist <= MELEE_REACH) {
      stopWalking(unit);
      engage(world, unit, state, foe, () => strikeUnit(world, unit, foe));
    } else if (dist > radius * CHASE_LEASH) {
      dropTarget(unit);
      stopWalking(unit);
    } else if (!fightTheLine(world, held, unit)) {
      chase(world, unit, state, foe);
    }
    return;
  }
  const wall = findBuilding(world, unit.targetId)!;
  if (wallDistance(unit, footprintOf(wall)) <= WALL_REACH) {
    stopWalking(unit);
    engage(world, unit, state, footprintCentre(footprintOf(wall)), () =>
      strikeBuilding(world, unit, wall),
    );
  } else if (!fightTheLine(world, held, unit)) {
    approach(world, unit, state, wall);
  }
}

function tickCombat(world: World): void {
  const onMap: Unit[] = [];
  const soldiers: Unit[] = [];
  for (const u of world.units.values()) {
    if (isDead(u) || u.inside) continue;
    onMap.push(u);
    if (unitDef(u.kind).soldier) soldiers.push(u);
  }
  if (soldiers.length === 0) return;
  // Room first: everything after reads where everybody now stands.
  const held = separate(world);
  const grid = unitGrid(world, onMap);
  const walls = [...world.buildings.values()].filter(
    b => !b.dead && isAttackable(b),
  );
  for (const soldier of soldiers) {
    if (!isDead(soldier)) fight(world, grid, walls, held, soldier);
  }
}

export function combatSystem(): System {
  return {name: 'combat', slices: [alertsSlice], tick: tickCombat};
}

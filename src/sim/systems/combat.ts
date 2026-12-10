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
 *
 * Two abilities need no order. A loaded musketeer fires at an enemy soldier
 * in range under any of these but a move, and stands a moment to the shot. A
 * samurai that goes after an enemy soldier charges, unless an enemy spear
 * wall stands near. Holding, it does not.
 *
 * Nobody takes, keeps or strikes a target its seat may not harm: peace.ts
 * says what a vassal may.
 */
import type {Rng} from '../../shared/rng.ts';
import {
  CHASE_LEASH,
  MELEE_REACH,
  REACH_SLACK,
  REPATH_BACKOFF_TICKS,
  RIDERS_REACH,
  SPEAR_VS_MOUNTED,
  VOLLEY_RANGE,
  WALL_REACH,
} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import {NO_ID} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {findPathToAdjacent} from '../path.ts';
import {
  findBuilding,
  isDead,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {
  abilityBonus,
  awaitsCharge,
  fireAtWill,
  isFiring,
  loaded,
  pursueVolley,
  startCharge,
  tickAbility,
} from './abilities.ts';
import {bowmenSlice, fleeingSlice} from './bowmen.ts';
import {distance, isAttackable, isBraced, wallDistance} from './combatRules.ts';
import {alertsSlice, hurtBuilding, hurtUnit, attackFactor} from './damage.ts';
import {
  forgetRations,
  rationsSlice,
  tickFortifications,
} from './fortifications.ts';
import {isWalking, stopWalking, walkTo} from './movement.ts';
import {orderState, type OrderState} from './ordersState.ts';
import {mayAssault, mayStrike} from './peace.ts';
import {separate} from './separation.ts';
import type {System} from './system.ts';
import {forgetBowman} from './watchtower.ts';

/** A chase keeps its path while the target is this near its end. */
const CHASE_SLACK = 1.6;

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

/** What a unit's blow is multiplied by against another. */
function counter(attacker: Unit, defender: Unit): number {
  return attacker.kind === UnitTypeId.ashigaru && unitDef(defender.kind).mounted
    ? SPEAR_VS_MOUNTED
    : 1;
}

/** The nearest enemy within `radius`, counting those it counters as
 * nearer. Ties go to the lower id. */
function acquireUnit(
  world: World,
  grid: UnitGrid,
  unit: Unit,
  radius: number,
  wanted?: (other: Unit) => boolean,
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
        if (wanted && !wanted(other)) continue;
        const dist = distance(unit, other.x, other.y);
        if (dist > radius || !mayStrike(world, unit.owner, other)) continue;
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
  world: World,
  walls: readonly Building[],
  unit: Unit,
  radius: number,
): Building | undefined {
  let best: Building | undefined;
  let bestDist = Infinity;
  for (const b of walls) {
    if (b.dead || !mayAssault(world, unit.owner, b.owner)) continue;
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

function strikeUnit(
  world: World,
  attacker: Unit,
  state: OrderState,
  defender: Unit,
): void {
  const damage =
    unitDef(attacker.kind).damage *
    attackFactor(world, attacker) *
    counter(attacker, defender) *
    abilityBonus(attacker, state, defender);
  // A soldier hit with no fight of its own, or busy with a wall, turns on
  // whoever hit it.
  if (
    unitDef(defender.kind).soldier &&
    mayStrike(world, defender.owner, attacker) &&
    (defender.targetId === NO_ID || findBuilding(world, defender.targetId)) &&
    !isDisengaging(world, defender)
  ) {
    defender.targetId = attacker.id;
    stopWalking(defender);
  }
  if (hurtUnit(world, defender, damage, attacker.owner)) dropTarget(attacker);
}

function strikeBuilding(
  world: World,
  attacker: Unit,
  state: OrderState,
  building: Building,
): void {
  const damage =
    unitDef(attacker.kind).damage *
    attackFactor(world, attacker) *
    abilityBonus(attacker, state, undefined);
  if (hurtBuilding(world, attacker, building, damage)) dropTarget(attacker);
}

/** How near `unit` must be to strike `foe`. */
function reachTo(unit: Unit, foe: Unit): number {
  const def = unitDef(unit.kind);
  const reach =
    def.mounted && unitDef(foe.kind).mounted ? RIDERS_REACH : def.reach;
  return unit.action === Action.fight
    ? Math.min(MELEE_REACH, reach + REACH_SLACK)
    : reach;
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

/** The enemy unit that is this soldier's target, if it is still there and
 * still fair game: a pledge of submission ends a fight under way, and a
 * vassal lets go of whoever leaves its town. */
function targetUnit(world: World, unit: Unit): Unit | undefined {
  const target = world.units.get(unit.targetId);
  return target &&
    !isDead(target) &&
    !target.inside &&
    mayStrike(world, unit.owner, target)
    ? target
    : undefined;
}

/** The building with this id, if this soldier may harm it. */
function foeBuilding(
  world: World,
  unit: Unit,
  id: number,
): Building | undefined {
  const b = findBuilding(world, id);
  return b && mayAssault(world, unit.owner, b.owner) ? b : undefined;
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
  meetCharge(world, grid, unit, state);
  if (unit.targetId !== NO_ID) {
    const t = targetUnit(world, unit);
    if (t && distance(unit, t.x, t.y) <= MELEE_REACH) foe = t;
    const b = foeBuilding(world, unit, unit.targetId);
    if (b && wallDistance(unit, footprintOf(b)) <= WALL_REACH) wall = b;
    if (!foe && !wall) dropTarget(unit);
  }
  if (!foe && !wall) {
    foe = acquireUnit(world, grid, unit, MELEE_REACH);
    wall = foe ? undefined : acquireBuilding(world, walls, unit, WALL_REACH);
    unit.targetId = foe?.id ?? wall?.id ?? NO_ID;
  }
  if (foe) {
    engage(world, unit, state, foe, () => strikeUnit(world, unit, state, foe));
  } else if (wall) {
    engage(world, unit, state, footprintCentre(footprintOf(wall)), () =>
      strikeBuilding(world, unit, state, wall),
    );
  }
}

/** A spear wall turns on a charger that comes into its reach, with a blow
 * ready for it. */
function meetCharge(
  world: World,
  grid: UnitGrid,
  unit: Unit,
  state: OrderState,
): void {
  if (!isBraced(unit)) return;
  const near = acquireUnit(world, grid, unit, MELEE_REACH, other =>
    awaitsCharge(state, unit, other),
  );
  if (!near) return;
  unit.targetId = near.id;
  state.cooldown = 0;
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

/** A loaded musketeer takes its shot at the nearest enemy soldier in range,
 * and stands to it. True while that is what it is busy with. */
function volleyAtWill(
  world: World,
  grid: UnitGrid,
  rng: Rng,
  unit: Unit,
  state: OrderState,
): boolean {
  if (isFiring(world, unit)) return true;
  if (unit.kind !== UnitTypeId.musketeer || !loaded(unit)) return false;
  const near = acquireUnit(
    world,
    grid,
    unit,
    VOLLEY_RANGE,
    other => unitDef(other.kind).soldier,
  );
  if (!near) return false;
  stopWalking(unit);
  // The march it broke off is walked at its own pace.
  state.pace = 0;
  fireAtWill(world, rng, unit, near);
  return true;
}

/** A samurai going after a soldier charges him, but not with an enemy spear
 * wall anywhere near: that is what a spear wall waits for. */
function chargeAtWill(
  world: World,
  grid: UnitGrid,
  unit: Unit,
  foe: Unit,
): void {
  if (unit.kind !== UnitTypeId.samurai || unit.abilityCooldown > 0) return;
  if (!unitDef(foe.kind).soldier) return;
  const radius = unitDef(unit.kind).acquireRadius;
  if (acquireUnit(world, grid, unit, radius, isBraced)) return;
  startCharge(world, unit);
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
  if (!holder || isDead(holder) || !mayStrike(world, unit.owner, holder)) {
    return false;
  }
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
  rng: Rng,
): void {
  const state = orderState(world, unit);
  if (state.cooldown > 0) state.cooldown--;
  // A volley under way is all it does.
  if (pursueVolley(world, rng, unit, state)) return;
  // A plain move takes no targets. Letting go matters: a target left on it
  // would stay for good.
  if (unit.order === Order.move) {
    dropTarget(unit);
    return;
  }
  if (
    !isDisengaging(world, unit) &&
    volleyAtWill(world, grid, rng, unit, state)
  ) {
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
    if (!targetUnit(world, unit) && !foeBuilding(world, unit, unit.targetId)) {
      dropTarget(unit);
      stopWalking(unit);
    }
  }
  if (
    unit.order === Order.attack &&
    !foeBuilding(world, unit, state.assaultId)
  ) {
    // The building it was sent at is gone, or has stopped being an enemy's.
    unit.order = Order.none;
    state.assaultId = NO_ID;
    stopWalking(unit);
  }
  if (unit.targetId === NO_ID) {
    const near = acquireUnit(world, grid, unit, radius);
    if (near) {
      unit.targetId = near.id;
    } else if (world.tick >= state.repathAt) {
      const wall =
        unit.order === Order.attack
          ? findBuilding(world, state.assaultId)
          : acquireBuilding(world, walls, unit, radius);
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
    if (dist <= reachTo(unit, foe)) {
      stopWalking(unit);
      engage(world, unit, state, foe, () =>
        strikeUnit(world, unit, state, foe),
      );
    } else if (dist > radius * CHASE_LEASH) {
      dropTarget(unit);
      stopWalking(unit);
    } else if (!fightTheLine(world, held, unit)) {
      chargeAtWill(world, grid, unit, foe);
      chase(world, unit, state, foe);
    }
    return;
  }
  const wall = foeBuilding(world, unit, unit.targetId)!;
  if (wallDistance(unit, footprintOf(wall)) <= WALL_REACH) {
    stopWalking(unit);
    engage(world, unit, state, footprintCentre(footprintOf(wall)), () =>
      strikeBuilding(world, unit, state, wall),
    );
  } else if (!fightTheLine(world, held, unit)) {
    approach(world, unit, state, wall);
  }
}

function tickCombat(world: World, rng: Rng): void {
  for (const u of world.units.values()) {
    if (!isDead(u) && unitDef(u.kind).soldier) {
      tickAbility(world, u, orderState(world, u));
    }
  }
  tickFortifications(world, rng);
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
    if (!isDead(soldier) && !soldier.inside) {
      fight(world, grid, walls, held, soldier, rng);
    }
  }
}

export function combatSystem(): System {
  return {
    name: 'combat',
    slices: [alertsSlice, rationsSlice, bowmenSlice, fleeingSlice],
    tick: tickCombat,
    unitRemoved: forgetBowman,
    buildingRemoved: forgetRations,
  };
}

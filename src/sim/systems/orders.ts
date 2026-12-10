/**
 * The player's orders to people: move, attack-move, patrol, attack, hold and
 * stop, and the route Shift queues behind them. The behaviour is the one the
 * old game settled on.
 *
 * - A fresh order replaces what a unit is doing and drops its route.
 * - A queued one waits behind the order being walked. A unit under no order
 *   takes it at once.
 * - A squad is spread over the tiles around the spot, spears in front and
 *   guns behind, and marches at its slowest member's pace until a fight
 *   starts. A queued leg's spread and pace are dealt when it is queued,
 *   because the squad's members come to it one at a time.
 * - A patrol is a route whose legs go to the back again once taken.
 *
 * Only soldiers fight. A civilian given an attack-move or a patrol walks it.
 * Soldiers are also sent into military buildings (garrison.ts) and told to
 * use their ability (abilities.ts). Any order to move ends a spear wall.
 */
import {tileX, tileY} from '../../shared/grid.ts';
import type {CommandOf} from '../commands.ts';
import {HALF_ENGAGE_FRACTION} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import {doorTile, footprintCentre, footprintOf} from '../footprint.ts';
import * as K from '../ids/commandKindEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {nearestWalkable} from '../path.ts';
import {
  findBuilding,
  isDead,
  ownBuilding,
  ownUnit,
  walkableTilesNear,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {applyAbility, leaveWall} from './abilities.ts';
import {isAttackable, isRaidable} from './combatRules.ts';
import {applyUngarrison, applyUngarrisonAll} from './fortifications.ts';
import {isMilitary, takeInHand} from './garrisons.ts';
import {stopWalking, walkTo} from './movement.ts';
import {
  forgetIntent,
  LEG_ATTACK,
  LEG_HALF,
  LEG_MOVE,
  orderState,
  ordersSlice,
  peekOrders,
  WAYPOINT_QUEUE_CAP,
  type LegMode,
  type Waypoint,
} from './ordersState.ts';
import {mayAssault, mayStrike} from './peace.ts';
import {sendToPlunder} from './plunder.ts';
import {seesBuilding, seesTile} from './sight.ts';
import {getSlice, type System} from './system.ts';

/** Is the unit walking an order that a queued leg can wait behind? */
export function underOrders(unit: Unit): boolean {
  return (
    unit.order === Order.move ||
    unit.order === Order.attackMove ||
    unit.order === Order.patrol ||
    unit.order === Order.attack
  );
}

export function isSoldier(unit: Unit): boolean {
  return unitDef(unit.kind).soldier;
}

/** The living units named that are this seat's and on the map. */
function named(
  world: World,
  playerId: Owner,
  unitIds: readonly number[],
): Unit[] {
  const out: Unit[] = [];
  for (const id of new Set(unitIds)) {
    const unit = ownUnit(world, playerId, id);
    // A boat goes where its loads take it (shipping.ts), and a pack horse
    // where it is led (logisticsTrains.ts).
    if (!unit || unit.inside) continue;
    if (unit.kind === UnitTypeId.boat || unit.kind === UnitTypeId.packHorse) {
      continue;
    }
    // Once ordered, a soldier is the player's: it walks into no building
    // unasked (garrisons.ts).
    takeInHand(world, unit);
    out.push(unit);
  }
  return out;
}

/** Drop the fight in hand: the target and the building it was sent at. */
function disengage(world: World, unit: Unit): void {
  unit.targetId = NO_ID;
  const state = peekOrders(world, unit);
  if (state) state.assaultId = NO_ID;
  if (unit.action === Action.fight) unit.action = Action.idle;
}

/** Drop what was to come: the route, and anything meant for arrival. */
function clearQueue(world: World, unit: Unit): void {
  const state = peekOrders(world, unit);
  if (!state) return;
  state.queue.length = 0;
  forgetIntent(state);
}

/** The enemy building on this tile that can be attacked, if the seat sees
 * it: a click there means an assault on it. One the fog hides is only a spot
 * to walk to, and an attack-move takes it on once it is near. */
function hostileBuildingAt(
  world: World,
  playerId: Owner,
  x: number,
  y: number,
): Building | undefined {
  const {map} = world;
  if (x < 0 || y < 0 || x >= map.size || y >= map.size) return undefined;
  const b = findBuilding(world, map.buildingAt[y * map.size + x]!);
  if (!b || !mayAssault(world, playerId, b.owner) || !isAttackable(b)) {
    return undefined;
  }
  return seesBuilding(world, playerId, b) ? b : undefined;
}

/** Send a soldier at a building. */
function assault(world: World, unit: Unit, target: Building): void {
  const state = orderState(world, unit);
  stopWalking(unit);
  leaveWall(unit);
  unit.order = Order.attack;
  unit.targetId = target.id;
  state.assaultId = target.id;
  state.engageIdx = 0;
  // An assault runs at true speeds.
  state.pace = 0;
  state.repathAt = 0;
}

/** A tile each around the spot, nearest first. */
function spreadTiles(
  world: World,
  x: number,
  y: number,
  count: number,
): number[] {
  const first = nearestWalkable(world.map, x, y);
  if (first < 0) return [];
  const {size} = world.map;
  return walkableTilesNear(
    world.map,
    tileX(first, size),
    tileY(first, size),
    count,
  );
}

/**
 * Pair a mixed squad with its tiles in battle order, so that it arrives with
 * its spears between the enemy and its guns. "Front" is the way from where
 * the squad will set out to the spot. An order into the squad's own midst
 * has no front, so the heavies take the rim and the rest tuck inside. A
 * squad of one rank keeps the order it came in.
 */
function formUp(
  movers: Unit[],
  targets: number[],
  size: number,
  at: (u: Unit) => {x: number; y: number},
): void {
  const rank = (u: Unit): number => unitDef(u.kind).formationRank;
  if (movers.length < 2 || movers.every(u => rank(u) === rank(movers[0]!))) {
    return;
  }
  let cx = 0;
  let cy = 0;
  for (const u of movers) {
    const p = at(u);
    cx += p.x;
    cy += p.y;
  }
  cx /= movers.length;
  cy /= movers.length;
  const fx = tileX(targets[0]!, size) + 0.5;
  const fy = tileY(targets[0]!, size) + 0.5;
  const dx = fx - cx;
  const dy = fy - cy;
  const marching = dx * dx + dy * dy >= 1;
  // Higher is nearer the front. Left unnormalised: only the order counts.
  const score = (idx: number): number => {
    const tx = tileX(idx, size) + 0.5 - fx;
    const ty = tileY(idx, size) + 0.5 - fy;
    return marching ? tx * dx + ty * dy : tx * tx + ty * ty;
  };
  targets.sort((a, b) => score(b) - score(a) || a - b);
  movers.sort((a, b) => rank(a) - rank(b));
}

/** The slowest member's speed, or 0 for one alone: nobody to wait for. */
function squadPace(movers: readonly Unit[]): number {
  if (movers.length < 2) return 0;
  return Math.min(...movers.map(u => unitDef(u.kind).speed));
}

/** A pace is kept only where it holds somebody back. */
function heldTo(unit: Unit, pace: number): number {
  return pace > 0 && pace < unitDef(unit.kind).speed ? pace : 0;
}

/**
 * Give an order to a ground spot, now. The route is left alone: the callers
 * decide what happens to it. `pace` is set for a queued leg, which each unit
 * comes to alone. Returns how many took it.
 */
function orderTo(
  world: World,
  playerId: Owner,
  units: Unit[],
  x: number,
  y: number,
  mode: LegMode,
  pace?: number,
  patrol = false,
): number {
  let taken = 0;
  // A spot on an enemy's walls is an assault, however it was ordered. A
  // civilian takes no part in one.
  const target = hostileBuildingAt(world, playerId, x, y);
  if (target) {
    for (const unit of units) {
      if (!isSoldier(unit)) continue;
      assault(world, unit, target);
      taken++;
    }
    return taken;
  }
  const targets = spreadTiles(world, x, y, units.length);
  if (targets.length === 0) return 0;
  const {size} = world.map;
  const movers = [...units];
  formUp(movers, targets, size, u => u);
  const together = pace ?? squadPace(movers);
  movers.forEach((unit, i) => {
    const goal = targets[Math.min(i, targets.length - 1)]!;
    const gx = tileX(goal, size);
    const gy = tileY(goal, size);
    // An order that cannot be walked changes nothing.
    if (!walkTo(world, unit, gx, gy)) return;
    leaveWall(unit);
    const state = orderState(world, unit);
    const fights = mode !== LEG_MOVE && isSoldier(unit);
    if (!fights) unit.order = Order.move;
    else unit.order = patrol ? Order.patrol : Order.attackMove;
    state.destX = gx;
    state.destY = gy;
    state.engageIdx =
      fights && mode === LEG_HALF
        ? Math.ceil(unit.path.length * HALF_ENGAGE_FRACTION)
        : 0;
    state.pace = heldTo(unit, together);
    state.repathAt = 0;
    disengage(world, unit);
    taken++;
  });
  return taken;
}

/** Where a unit will be standing when its route gains its next leg. */
function expectedAt(world: World, unit: Unit): {x: number; y: number} {
  const state = peekOrders(world, unit);
  const last = state?.queue.at(-1);
  if (last) return {x: last.x + 0.5, y: last.y + 0.5};
  if (
    state &&
    (unit.order === Order.attackMove || unit.order === Order.patrol)
  ) {
    return {x: state.destX + 0.5, y: state.destY + 0.5};
  }
  if (state && unit.order === Order.attack) {
    const b = findBuilding(world, state.assaultId);
    if (b) return footprintCentre(footprintOf(b));
  }
  const end = unit.path.at(-1);
  if (end !== undefined && unit.pathIdx < unit.path.length) {
    const {size} = world.map;
    return {x: tileX(end, size) + 0.5, y: tileY(end, size) + 0.5};
  }
  return {x: unit.x, y: unit.y};
}

/**
 * Line one leg up behind whatever these units are walking, dealing the
 * spread, battle order and pace now. A leg onto an enemy building is left as
 * the click: it means an assault if the building still stands when the leg
 * comes due. A leg with nowhere to walk, or one too many, is dropped.
 */
function queueLeg(
  world: World,
  playerId: Owner,
  squad: readonly Unit[],
  x: number,
  y: number,
  mode: LegMode,
  patrol = false,
): void {
  const units = squad.filter(
    u => (peekOrders(world, u)?.queue.length ?? 0) < WAYPOINT_QUEUE_CAP,
  );
  if (units.length === 0) return;
  const {size} = world.map;
  let goals: number[] | null = null;
  let pace = 0;
  if (!hostileBuildingAt(world, playerId, x, y)) {
    goals = spreadTiles(world, x, y, units.length);
    if (goals.length === 0) return;
    formUp(units, goals, size, u => expectedAt(world, u));
    pace = squadPace(units);
  }
  units.forEach((unit, i) => {
    const goal = goals?.[Math.min(i, goals.length - 1)];
    orderState(world, unit).queue.push({
      x: goal === undefined ? x : tileX(goal, size),
      y: goal === undefined ? y : tileY(goal, size),
      mode,
      pace: heldTo(unit, pace),
      patrol,
      home: false,
    });
  });
}

/**
 * Hand a unit the first leg of its route. A patrol's leg goes to the back so
 * that it comes round again. One that cannot be walked takes the rest of the
 * patrol with it, since a patrol with one end is none; other legs queued
 * behind it stay.
 */
function takeLeg(world: World, unit: Unit): void {
  const {queue} = orderState(world, unit);
  const leg = queue.shift()!;
  const taken =
    orderTo(
      world,
      unit.owner,
      [unit],
      leg.x,
      leg.y,
      leg.mode,
      leg.pace,
      leg.patrol,
    ) > 0;
  if (!leg.patrol) return;
  if (taken) queue.push(leg);
  else {
    const rest = queue.filter(other => !other.patrol);
    queue.length = 0;
    queue.push(...rest);
  }
}

function homeLeg(at: {x: number; y: number}): Waypoint {
  return {
    x: Math.floor(at.x),
    y: Math.floor(at.y),
    mode: LEG_ATTACK,
    pace: 0,
    patrol: true,
    home: true,
  };
}

/**
 * Start a patrol, or with `queue` add a spot to one. A new patrol is two
 * legs, the spot and where each unit stands, and sets out at once. A spot
 * added to a patrol goes in before the way home, so the spots are walked in
 * the order they were given. Queued behind a plain route, a patrol runs
 * between the route's end and the spot.
 */
function orderPatrol(
  world: World,
  playerId: Owner,
  units: readonly Unit[],
  x: number,
  y: number,
  queue: boolean,
): void {
  const fresh: Unit[] = [];
  const dealt: Unit[] = [];
  const homes = new Map<Unit, Waypoint>();
  const grown = new Map<Unit, number>();
  for (const unit of units) {
    const state = orderState(world, unit);
    if (queue && underOrders(unit)) {
      if (state.queue.some(leg => leg.patrol)) {
        grown.set(unit, state.queue.length);
        dealt.push(unit);
        continue;
      }
      // Both legs must fit, or the unit takes neither.
      if (state.queue.length + 2 > WAYPOINT_QUEUE_CAP) continue;
      const home = homeLeg(expectedAt(world, unit));
      state.queue.push(home);
      homes.set(unit, home);
      dealt.push(unit);
      continue;
    }
    const home = homeLeg(unit);
    state.queue.length = 0;
    state.queue.push(home);
    homes.set(unit, home);
    fresh.push(unit);
    dealt.push(unit);
  }
  queueLeg(world, playerId, dealt, x, y, LEG_ATTACK, true);
  for (const [unit, before] of grown) {
    const legs = orderState(world, unit).queue;
    if (legs.length === before) continue;
    const spot = legs.pop()!;
    const home = legs.findIndex(leg => leg.home);
    legs.splice(home < 0 ? legs.length : home, 0, spot);
  }
  for (const [unit, home] of homes) {
    const legs = orderState(world, unit).queue;
    const i = legs.indexOf(home);
    const far = legs[i + 1];
    if (far === undefined) {
      // The far end was dropped: no patrol.
      legs.splice(i, 1);
      continue;
    }
    home.pace = far.pace;
    // The far end leads: out first, home after.
    legs[i] = far;
    legs[i + 1] = home;
  }
  for (const unit of fresh) {
    if (orderState(world, unit).queue.length > 0) takeLeg(world, unit);
  }
}

/** A move or an attack-move, fresh or queued. */
function march(
  world: World,
  playerId: Owner,
  cmd: {unitIds: readonly number[]; x: number; y: number; queue: boolean},
  mode: LegMode,
): void {
  const now: Unit[] = [];
  const later: Unit[] = [];
  for (const unit of named(world, playerId, cmd.unitIds)) {
    if (cmd.queue && underOrders(unit)) {
      later.push(unit);
      continue;
    }
    clearQueue(world, unit);
    now.push(unit);
  }
  if (later.length > 0) {
    queueLeg(world, playerId, later, cmd.x, cmd.y, mode);
  }
  if (now.length > 0) orderTo(world, playerId, now, cmd.x, cmd.y, mode);
}

function applyMove(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.moveUnits>,
): void {
  march(world, playerId, cmd, LEG_MOVE);
}

function applyAttackMove(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.attackMove>,
): void {
  march(world, playerId, cmd, cmd.half ? LEG_HALF : LEG_ATTACK);
}

function applyPatrol(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.patrol>,
): void {
  const soldiers: Unit[] = [];
  const others: Unit[] = [];
  for (const unit of named(world, playerId, cmd.unitIds)) {
    (isSoldier(unit) ? soldiers : others).push(unit);
  }
  if (others.length > 0) {
    march(world, playerId, {...cmd, unitIds: others.map(u => u.id)}, LEG_MOVE);
  }
  if (soldiers.length > 0) {
    orderPatrol(world, playerId, soldiers, cmd.x, cmd.y, cmd.queue);
  }
}

/**
 * Attack that one. A unit is attack-moved on and pinned as the target; when
 * it is dead or gets away, the attack-move carries on to where it stood. A
 * building is assaulted until it falls. What the seat cannot see cannot be
 * named.
 */
function applyAttackTarget(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.attackTarget>,
): void {
  const unit = world.units.get(cmd.targetId);
  const building = findBuilding(world, cmd.targetId);
  const foe =
    unit &&
    !isDead(unit) &&
    !unit.inside &&
    mayStrike(world, playerId, unit) &&
    seesTile(world, playerId, unit.x, unit.y)
      ? unit
      : undefined;
  const wall =
    building &&
    mayAssault(world, playerId, building.owner) &&
    isAttackable(building) &&
    seesBuilding(world, playerId, building)
      ? building
      : undefined;
  if (!foe && !wall) return;
  const fighters = named(world, playerId, cmd.unitIds).filter(isSoldier);
  if (fighters.length === 0) return;
  for (const fighter of fighters) clearQueue(world, fighter);
  if (wall) {
    for (const fighter of fighters) assault(world, fighter, wall);
    return;
  }
  orderTo(
    world,
    playerId,
    fighters,
    Math.floor(foe!.x),
    Math.floor(foe!.y),
    LEG_ATTACK,
  );
  for (const fighter of fighters) {
    if (fighter.order === Order.attackMove) fighter.targetId = foe!.id;
  }
}

/** Soldiers stop where they stand and strike only what comes into reach.
 * The route behind goes: "stop here" is not "stop, then carry on". */
function applyHold(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.holdPosition>,
): void {
  for (const unit of named(world, playerId, cmd.unitIds)) {
    if (!isSoldier(unit)) continue;
    stopWalking(unit);
    clearQueue(world, unit);
    disengage(world, unit);
    const state = orderState(world, unit);
    state.pace = 0;
    state.engageIdx = 0;
    unit.order = Order.hold;
  }
}

/** Soldiers walk to a military building of theirs and go inside while there
 * is room. */
function applyGarrison(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.garrison>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || !isMilitary(b)) return;
  const door = doorTile(footprintOf(b), b.facing);
  for (const unit of named(world, playerId, cmd.unitIds)) {
    if (!isSoldier(unit) || !walkTo(world, unit, door.x, door.y)) continue;
    clearQueue(world, unit);
    leaveWall(unit);
    disengage(world, unit);
    const state = orderState(world, unit);
    state.engageIdx = 0;
    state.pace = 0;
    state.enterId = b.id;
    unit.order = Order.move;
  }
}

/** Soldiers go to a rival's building they can see and take its rice home
 * (plunder.ts). */
function applyPlunder(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.plunder>,
): void {
  const b = findBuilding(world, cmd.buildingId);
  if (
    !b ||
    !isRaidable(b) ||
    !mayAssault(world, playerId, b.owner) ||
    !seesBuilding(world, playerId, b)
  ) {
    return;
  }
  for (const unit of named(world, playerId, cmd.unitIds)) {
    if (isSoldier(unit) && sendToPlunder(world, unit, b)) leaveWall(unit);
  }
}

/**
 * End the march, the assault and the chase, and drop the route. A hold
 * stays: Stop must not quietly undo it. A carrier on an errand of its own
 * is left to it.
 */
function applyStop(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.stopUnits>,
): void {
  for (const unit of named(world, playerId, cmd.unitIds)) {
    const marching = underOrders(unit);
    // A soldier under no order may still be chasing somebody.
    if (!marching && !(unit.order === Order.none && isSoldier(unit))) {
      // A hold stays, but a volley waiting to be fired does not.
      const state = peekOrders(world, unit);
      if (state) forgetIntent(state);
      continue;
    }
    stopWalking(unit);
    clearQueue(world, unit);
    disengage(world, unit);
    const state = peekOrders(world, unit);
    if (state) {
      state.pace = 0;
      state.engageIdx = 0;
    }
    unit.order = Order.none;
  }
}

/**
 * Hand each unit whose order has just ended the next leg of its route. It
 * runs after fighting and walking, the two that end orders, so that no unit
 * stands idle across a tick where a job could claim it.
 */
function takeDueLegs(world: World): void {
  const slice = getSlice(world, ordersSlice);
  for (const [id, state] of slice) {
    const unit = world.units.get(id);
    if (!unit || isDead(unit) || unit.inside) continue;
    // Every pass either sets the unit walking or shortens its route.
    while (state.queue.length > 0 && unit.order === Order.none) {
      takeLeg(world, unit);
    }
  }
}

export function ordersSystem(): System {
  return {
    name: 'orders',
    slices: [ordersSlice],
    commands: {
      [K.moveUnits]: applyMove,
      [K.attackMove]: applyAttackMove,
      [K.attackTarget]: applyAttackTarget,
      [K.patrol]: applyPatrol,
      [K.holdPosition]: applyHold,
      [K.stopUnits]: applyStop,
      [K.useAbility]: applyAbility,
      [K.garrison]: applyGarrison,
      [K.plunder]: applyPlunder,
      [K.ungarrison]: applyUngarrison,
      [K.ungarrisonAll]: applyUngarrisonAll,
    },
    tick: takeDueLegs,
    unitRemoved: (world, unit) => {
      getSlice(world, ordersSlice).delete(unit.id);
    },
  };
}

/**
 * Each soldier's one ability (hand-off section 10).
 *
 * - Spear wall: an ashigaru braces where it stands. It does not move, takes
 *   less damage, and its first blow on a charging enemy is trebled. Using it
 *   again, or an order to move, ends it.
 * - Charge: a samurai goes at double speed for a few seconds and its first
 *   blow in that time is doubled. Then it needs a while before the next. It
 *   also charges by itself as it goes for an enemy soldier (combat.ts).
 * - Volley: musketeers fire by themselves at enemy soldiers in range
 *   (combat.ts), or at once at a spot they are given. Each shot spends one
 *   of the gunpowder the musketeer carries, and may miss. One sent to a spot
 *   out of range walks up and fires.
 */
import type {Rng} from '../../shared/rng.ts';
import type {CommandOf} from '../commands.ts';
import {
  CHARGE_COOLDOWN_TICKS,
  CHARGE_DAMAGE_BONUS,
  CHARGE_TICKS,
  SPEAR_WALL_COUNTER,
  VOLLEY_DAMAGE,
  VOLLEY_HIT_CHANCE,
  VOLLEY_HIT_CHANCE_RAIN,
  VOLLEY_RANGE,
  VOLLEY_RELOAD_DRILLED_TICKS,
  VOLLEY_RELOAD_TICKS,
  VOLLEY_SCATTER,
  VOLLEY_STAND_TICKS,
} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as Ability from '../ids/abilityIdEnum.ts';
import type * as K from '../ids/commandKindEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import {
  findBuilding,
  isDead,
  ownUnit,
  type Unit,
  type World,
} from '../world.ts';
import {distance, isAttackable, isBraced, isCharging} from './combatRules.ts';
import {hurtBuilding, hurtUnit, attackFactor} from './damage.ts';
import {takeInHand} from './garrisons.ts';
import {isWalking, stopWalking, walkTo} from './movement.ts';
import {forgetIntent, orderState, type OrderState} from './ordersState.ts';
import {mayAssault, mayStrike} from './peace.ts';
import {weatherOf} from './weather.ts';

/** Take down a spear wall: its unit has been told to move. */
export function leaveWall(unit: Unit): void {
  if (!isBraced(unit)) return;
  unit.abilityOn = false;
  if (unit.order === Order.hold) unit.order = Order.none;
}

/** Stop what a unit is doing and forget what it was going to. */
function halt(world: World, unit: Unit): OrderState {
  const state = orderState(world, unit);
  stopWalking(unit);
  forgetIntent(state);
  state.queue.length = 0;
  state.assaultId = NO_ID;
  state.engageIdx = 0;
  state.pace = 0;
  unit.targetId = NO_ID;
  return state;
}

function toggleWall(world: World, units: readonly Unit[]): void {
  // A mixed hand braces whoever is not yet braced; only a squad all braced
  // stands down.
  const release = units.every(isBraced);
  for (const unit of units) {
    if (release) {
      leaveWall(unit);
    } else if (!isBraced(unit)) {
      halt(world, unit).counteredId = NO_ID;
      unit.order = Order.hold;
      unit.abilityOn = true;
    }
  }
}

/** Set a samurai charging, if it has recovered from the last time. */
export function startCharge(world: World, unit: Unit): void {
  if (unit.abilityCooldown > 0) return;
  const state = orderState(world, unit);
  state.chargeLeft = CHARGE_TICKS;
  state.chargeSpent = false;
  // A charge breaks formation.
  state.pace = 0;
  unit.abilityOn = true;
  unit.abilityCooldown = CHARGE_COOLDOWN_TICKS;
}

/** Whether a musketeer could fire if it were in range. */
export function loaded(unit: Unit): boolean {
  return unit.ammo > 0 && unit.abilityCooldown === 0;
}

function orderVolley(
  world: World,
  units: readonly Unit[],
  x: number,
  y: number,
): void {
  const spot = {x: x + 0.5, y: y + 0.5};
  for (const unit of units) {
    if (!loaded(unit)) continue;
    // One that holds takes no step to get into range.
    const inRange = distance(unit, spot.x, spot.y) <= VOLLEY_RANGE;
    if (unit.order === Order.hold && !inRange) continue;
    const holding = unit.order === Order.hold;
    const state = halt(world, unit);
    if (!holding) unit.order = Order.none;
    state.volleyX = x;
    state.volleyY = y;
  }
}

export function applyAbility(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.useAbility>,
): void {
  const units: Unit[] = [];
  for (const id of new Set(cmd.unitIds)) {
    const unit = ownUnit(world, playerId, id);
    if (unit && !unit.inside && unitDef(unit.kind).ability === cmd.ability) {
      takeInHand(world, unit);
      units.push(unit);
    }
  }
  if (units.length === 0) return;
  if (cmd.ability === Ability.spearWall) toggleWall(world, units);
  else if (cmd.ability === Ability.charge) {
    for (const unit of units) startCharge(world, unit);
  } else orderVolley(world, units, cmd.x, cmd.y);
}

/** One tick of a unit's ability clocks. */
export function tickAbility(world: World, unit: Unit, state: OrderState): void {
  if (unit.abilityCooldown > 0) unit.abilityCooldown--;
  if (isCharging(unit) && --state.chargeLeft <= 0) {
    state.chargeLeft = 0;
    unit.abilityOn = false;
  }
  if (state.counteredId !== NO_ID) {
    const met = world.units.get(state.counteredId);
    // The next charge is met afresh.
    if (!met || !isCharging(met)) state.counteredId = NO_ID;
  }
}

/** Whether a braced spear has yet to strike this charger. */
export function awaitsCharge(
  state: OrderState,
  unit: Unit,
  enemy: Unit,
): boolean {
  return isBraced(unit) && isCharging(enemy) && state.counteredId !== enemy.id;
}

/** What this blow is multiplied by for the abilities in play, spending
 * those that count only once. `enemy` is undefined for a wall. */
export function abilityBonus(
  unit: Unit,
  state: OrderState,
  enemy: Unit | undefined,
): number {
  let bonus = 1;
  if (isCharging(unit) && !state.chargeSpent) {
    state.chargeSpent = true;
    bonus *= 1 + CHARGE_DAMAGE_BONUS;
  }
  if (enemy && awaitsCharge(state, unit, enemy)) {
    state.counteredId = enemy.id;
    bonus *= SPEAR_WALL_COUNTER;
  }
  return bonus;
}

/** The chance a musketeer's shot hits: lower on rain days. */
export function volleyHitChance(world: World): number {
  return weatherOf(world).rain ? VOLLEY_HIT_CHANCE_RAIN : VOLLEY_HIT_CHANCE;
}

/** Whether a seat has a castle with the volley drill installed. A seat may
 * have only one, and it trains all its musketeers. */
function drilled(world: World, owner: Owner): boolean {
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    if (b.upgrades.some(u => u === Upgrade.volleyDrill)) return true;
  }
  return false;
}

/** Ticks between a seat's volleys. */
export function volleyReload(world: World, owner: Owner): number {
  return drilled(world, owner)
    ? VOLLEY_RELOAD_DRILLED_TICKS
    : VOLLEY_RELOAD_TICKS;
}

/** Fire one shot, spending its powder and starting the reload. */
export function fireShot(
  world: World,
  rng: Rng,
  unit: Unit,
  at: {x: number; y: number},
): boolean {
  unit.ammo--;
  unit.abilityCooldown = volleyReload(world, unit.owner);
  unit.action = Action.fight;
  unit.lookX = at.x;
  unit.lookY = at.y;
  return rng.next() < volleyHitChance(world);
}

/** Enemies of this unit's seat near a spot. */
function enemiesNear(
  world: World,
  owner: Owner,
  x: number,
  y: number,
  radius: number,
): Unit[] {
  const out: Unit[] = [];
  for (const u of world.units.values()) {
    if (isDead(u) || u.inside || distance(u, x, y) > radius) continue;
    if (mayStrike(world, owner, u)) out.push(u);
  }
  return out;
}

/** Fire at one of these, picked at random so that muskets side by side do
 * not all spend their shot on the same man. */
function shootAmong(
  world: World,
  rng: Rng,
  unit: Unit,
  targets: readonly Unit[],
): void {
  const target = targets[rng.int(targets.length)]!;
  if (fireShot(world, rng, unit, target)) {
    const damage = VOLLEY_DAMAGE * attackFactor(world, unit);
    hurtUnit(world, target, damage, unit.owner);
  }
}

/** A shot nobody ordered, at the soldiers around an enemy soldier in range.
 * Never at civilians or walls: that is powder the player may be saving. */
export function fireAtWill(
  world: World,
  rng: Rng,
  unit: Unit,
  enemy: Unit,
): void {
  const near = enemiesNear(world, unit.owner, enemy.x, enemy.y, VOLLEY_SCATTER);
  shootAmong(
    world,
    rng,
    unit,
    near.filter(u => unitDef(u.kind).soldier),
  );
}

/** Whether a musketeer fired a moment ago and is still standing to it. */
export function isFiring(world: World, unit: Unit): boolean {
  return (
    unit.kind === UnitTypeId.musketeer &&
    unit.abilityCooldown > 0 &&
    unit.abilityCooldown > volleyReload(world, unit.owner) - VOLLEY_STAND_TICKS
  );
}

/**
 * Carry out a unit's pending volley: walk into range, then fire at one of
 * the enemies at the spot, or at the military building there. True while the
 * volley is what the unit is busy with. A spot with nothing in it keeps the
 * powder.
 */
export function pursueVolley(
  world: World,
  rng: Rng,
  unit: Unit,
  state: OrderState,
): boolean {
  if (state.volleyX === NO_ID) return false;
  const x = state.volleyX + 0.5;
  const y = state.volleyY + 0.5;
  if (distance(unit, x, y) > VOLLEY_RANGE) {
    if (
      unit.order === Order.hold ||
      (!isWalking(unit) && !walkTo(world, unit, state.volleyX, state.volleyY))
    ) {
      forgetIntent(state);
      return false;
    }
    return true;
  }
  forgetIntent(state);
  stopWalking(unit);
  if (!loaded(unit)) return false;
  const targets = enemiesNear(world, unit.owner, x, y, VOLLEY_SCATTER);
  if (targets.length > 0) {
    shootAmong(world, rng, unit, targets);
    return true;
  }
  const {map} = world;
  const aimed = Math.floor(y) * map.size + Math.floor(x);
  const wall = findBuilding(world, map.buildingAt[aimed]!);
  if (wall && mayAssault(world, unit.owner, wall.owner) && isAttackable(wall)) {
    if (fireShot(world, rng, unit, footprintCentre(footprintOf(wall)))) {
      hurtBuilding(
        world,
        unit,
        wall,
        VOLLEY_DAMAGE * attackFactor(world, unit),
      );
    }
    return true;
  }
  return false;
}

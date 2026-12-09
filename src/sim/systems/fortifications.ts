/**
 * What military buildings do in a fight, and the player's orders in and out
 * of them. Who is inside, and how they get in and out, is garrisons.ts.
 *
 * A soldier sent in walks to the walls and goes inside while there is room.
 * Inside it cannot be struck, and it heals. A musketeer inside fires on
 * enemies from further off than in the open. Sending out may empty it.
 *
 * A castle heals and repairs only while it has rice. Besieged without, it
 * wears down: that is the way to take one without storming it.
 */
import type {Rng} from '../../shared/rng.ts';
import type {CommandOf} from '../commands.ts';
import {buildingDef} from '../defs/buildings.ts';
import {
  AMMO_REFILL_REACH,
  CASTLE_RICE_TICKS,
  GARRISON_HEAL_PER_SECOND,
  GARRISON_MUSKET_RANGE_BONUS,
  GARRISON_POWDER_STOCK,
  MUSKET_AMMO,
  SIEGE_RADIUS,
  SIEGE_REPAIR_PER_SECOND,
  SIEGE_WEAR_PER_SECOND,
  VOLLEY_DAMAGE,
  VOLLEY_RANGE,
  WALL_REACH,
} from '../defs/combat.ts';
import {addGoods, goodCount} from '../defs/goods.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {unitDef} from '../defs/units.ts';
import {doorTile, footprintCentre, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import type * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {EntityId, GoodId, Owner} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {dict, int} from '../schema.ts';
import {
  destroyBuilding,
  findBuilding,
  isDead,
  ownBuilding,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {fireShot} from './abilities.ts';
import {distance, isAttackable, wallDistance} from './combatRules.ts';
import {hurtUnit, attackFactor} from './damage.ts';
import {
  enterGarrison,
  garrisonOf,
  isMilitary,
  isSoldier,
  leaveGarrison,
} from './garrisons.ts';
import {consume} from './logisticsLedger.ts';
import {isWalking, stopWalking, walkTo} from './movement.ts';
import {peekOrders} from './ordersState.ts';
import {mayAssault, mayStrike} from './peace.ts';
import {isUnpaid} from './stipendArrears.ts';
import {defineSlice, getSlice} from './system.ts';

/** Ticks each castle's last rice still feeds it. */
export const rationsSlice = defineSlice(
  'castleRations',
  dict(int()),
  () => new Map<EntityId, number>(),
);

/**
 * The powder a military building asks carriers to keep it supplied with, as
 * goods and how many to hold. Logistics asks this beside a recipe's inputs.
 * A castle's rice is already asked for (peopleNeeds.ts).
 */
export function militarySupplies(b: Building): [GoodId, number][] {
  return isMilitary(b) ? [[Good.gunpowder, GARRISON_POWDER_STOCK]] : [];
}

/** Everyone inside each building, in id order. */
function insiders(world: World): Map<EntityId, Unit[]> {
  const out = new Map<EntityId, Unit[]>();
  for (const u of world.units.values()) {
    if (!u.inside || isDead(u) || !unitDef(u.kind).soldier) continue;
    const list = out.get(u.homeId);
    if (list) list.push(u);
    else out.set(u.homeId, [u]);
  }
  return out;
}

/** Those the player sent in go in on reaching the walls. */
function arriveInside(world: World): void {
  for (const unit of world.units.values()) {
    const state = peekOrders(world, unit);
    if (!state || state.enterId === NO_ID || isDead(unit) || unit.inside) {
      continue;
    }
    const b = findBuilding(world, state.enterId);
    const giveUp = (): void => {
      state.enterId = NO_ID;
      stopWalking(unit);
      if (unit.order === Order.move) unit.order = Order.none;
    };
    if (!b || b.owner !== unit.owner || !isMilitary(b)) {
      giveUp();
    } else if (wallDistance(unit, footprintOf(b)) <= WALL_REACH) {
      if (garrisonOf(world, b).length >= buildingDef(b.type).garrison) {
        giveUp();
        continue;
      }
      state.enterId = NO_ID;
      unit.abilityOn = false;
      enterGarrison(world, unit, b);
    } else if (!isWalking(unit)) {
      const door = doorTile(footprintOf(b), b.facing);
      if (!walkTo(world, unit, door.x, door.y) || !isWalking(unit)) giveUp();
      else unit.order = Order.move;
    }
  }
}

/** Order soldiers out, the healthiest first. */
export function applyUngarrison(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.ungarrison>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b) return;
  const held = garrisonOf(world, b);
  const out = [...held]
    .sort((a, z) => z.hp / z.maxHp - a.hp / a.maxHp || a.id - z.id)
    .slice(0, cmd.count);
  for (const unit of out) leaveGarrison(world, unit);
}

/** Order every soldier out of every building of the seat's, as
 * applyUngarrison would one building at a time. */
export function applyUngarrisonAll(world: World, playerId: Owner): void {
  for (const unit of world.units.values()) {
    if (
      unit.inside &&
      isSoldier(unit) &&
      !isDead(unit) &&
      ownBuilding(world, playerId, unit.homeId)
    ) {
      leaveGarrison(world, unit);
    }
  }
}

/** A building is gone, and with it what its rice still fed. */
export function forgetRations(world: World, building: Building): void {
  getSlice(world, rationsSlice).delete(building.id);
}

/** The building a musketeer can fill up from: its own, if it is inside. */
function powderFor(
  world: World,
  unit: Unit,
  stores: readonly Building[],
): Building | undefined {
  return stores.find(b => {
    if (b.owner !== unit.owner) return false;
    if (unit.inside) return b.id === unit.homeId;
    return wallDistance(unit, footprintOf(b)) <= AMMO_REFILL_REACH;
  });
}

function refillAmmo(world: World): void {
  const holds = (b: Building): boolean =>
    goodCount(b.inputs, Good.gunpowder) + goodCount(b.stock, Good.gunpowder) >
    0;
  let stores: Building[] | undefined;
  for (const unit of world.units.values()) {
    if (unit.kind !== UnitTypeId.musketeer || isDead(unit)) continue;
    if (unit.ammo >= MUSKET_AMMO) continue;
    stores ??= [...world.buildings.values()].filter(
      b => !b.dead && b.state === State.built && isAttackable(b) && holds(b),
    );
    while (unit.ammo < MUSKET_AMMO) {
      const b = powderFor(world, unit, stores.filter(holds));
      if (!b) break;
      const pile = goodCount(b.inputs, Good.gunpowder) > 0 ? b.inputs : b.stock;
      addGoods(pile, Good.gunpowder, -1);
      // Loaded, it is no longer a good that can be carried anywhere.
      consume(world, unit.owner, Good.gunpowder, 1);
      unit.ammo++;
    }
  }
}

/** Musketeers inside fire on whoever comes within their longer range. */
function fireFromWalls(world: World, rng: Rng): void {
  for (const unit of world.units.values()) {
    if (!unit.inside || unit.kind !== UnitTypeId.musketeer) continue;
    if (isDead(unit) || unit.ammo <= 0 || unit.abilityCooldown > 0) continue;
    const b = findBuilding(world, unit.homeId);
    if (!b) continue;
    const walls = footprintOf(b);
    let nearest: Unit | undefined;
    let best = VOLLEY_RANGE + GARRISON_MUSKET_RANGE_BONUS;
    for (const enemy of world.units.values()) {
      if (enemy.owner === unit.owner || isDead(enemy) || enemy.inside) {
        continue;
      }
      if (!unitDef(enemy.kind).soldier) continue;
      const dist = wallDistance(enemy, walls);
      if (dist <= best && mayStrike(world, unit.owner, enemy)) {
        nearest = enemy;
        best = dist;
      }
    }
    if (!nearest) continue;
    if (fireShot(world, rng, unit, nearest)) {
      const damage = VOLLEY_DAMAGE * attackFactor(world, unit);
      hurtUnit(world, nearest, damage, unit.owner);
    }
  }
}

function heal(unit: Unit): void {
  unit.hp = Math.min(unit.maxHp, unit.hp + GARRISON_HEAL_PER_SECOND);
}

function besieged(world: World, castle: Building): boolean {
  const walls = footprintOf(castle);
  const centre = footprintCentre(walls);
  for (const u of world.units.values()) {
    if (!mayAssault(world, u.owner, castle.owner)) continue;
    if (isDead(u) || u.inside) continue;
    if (!unitDef(u.kind).soldier) continue;
    if (distance(u, centre.x, centre.y) > SIEGE_RADIUS + walls.side) continue;
    if (wallDistance(u, walls) <= SIEGE_RADIUS) return true;
  }
  return false;
}

/** One second of a castle: eat if there is a use for it, then mend if fed
 * or wear if besieged. */
function tickCastle(world: World, castle: Building, held: Unit[]): void {
  const rations = getSlice(world, rationsSlice);
  let fed = rations.get(castle.id) ?? 0;
  fed = Math.max(0, fed - TICKS_PER_SECOND);
  const pressed = besieged(world, castle);
  // An unpaid garrison does not heal, so it is no reason to eat.
  const mends = !isUnpaid(world, castle.owner);
  const wanting =
    pressed ||
    castle.hp < castle.maxHp ||
    (mends && held.some(u => u.hp < u.maxHp));
  if (fed === 0 && wanting) {
    const pile =
      goodCount(castle.inputs, Good.rice) > 0 ? castle.inputs : castle.stock;
    if (goodCount(pile, Good.rice) > 0) {
      addGoods(pile, Good.rice, -1);
      consume(world, castle.owner, Good.rice, 1);
      fed = CASTLE_RICE_TICKS;
    }
  }
  if (fed > 0) rations.set(castle.id, fed);
  else rations.delete(castle.id);
  if (fed > 0) {
    castle.hp = Math.min(castle.maxHp, castle.hp + SIEGE_REPAIR_PER_SECOND);
    if (mends) held.forEach(heal);
  } else if (pressed) {
    castle.hp = Math.max(0, castle.hp - SIEGE_WEAR_PER_SECOND);
    if (castle.hp === 0) destroyBuilding(world, castle);
  }
}

/** Once a second: powder, healing and sieges. */
function tickSecond(world: World): void {
  refillAmmo(world);
  const inside = insiders(world);
  for (const b of world.buildings.values()) {
    if (b.dead || b.state !== State.built) continue;
    const held = inside.get(b.id) ?? [];
    if (b.type === BuildingTypeId.castle) tickCastle(world, b, held);
    else if (!isUnpaid(world, b.owner)) held.forEach(heal);
  }
}

export function tickFortifications(world: World, rng: Rng): void {
  arriveInside(world);
  fireFromWalls(world, rng);
  if (world.tick % TICKS_PER_SECOND === 0) tickSecond(world);
}

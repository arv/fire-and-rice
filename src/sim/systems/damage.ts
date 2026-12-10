/** Damage, however it is dealt: blows, volleys and fire from the walls. */
import {tileIdx} from '../../shared/grid.ts';
import {
  ALERT_GAP_TICKS,
  MUSKET_VS_BUILDING,
  SPEAR_WALL_ARMOUR,
} from '../defs/combat.ts';
import {addGoods, NO_GOOD, type GoodAmounts} from '../defs/goods.ts';
import {UNPAID_DAMAGE_PENALTY} from '../defs/policies.ts';
import {unitDef} from '../defs/units.ts';
import {STONE_WALLS_HP} from '../defs/upgrades.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as Event from '../ids/eventKindEnum.ts';
import type {Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {dict, int} from '../schema.ts';
import {
  destroyBuilding,
  emit,
  isDead,
  isLaden,
  killUnit,
  loadOf,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {behindStoneWalls, isBraced} from './combatRules.ts';
import {noteFallen} from './history.ts';
import {leaveGoods} from './logisticsHeaps.ts';
import {atRank} from './ranks.ts';
import {isUnpaid} from './stipendArrears.ts';
import {defineSlice, getSlice} from './system.ts';

/** When each seat was last told it was under attack. */
export const alertsSlice = defineSlice(
  'combatAlerts',
  dict(int()),
  () => new Map<Owner, number>(),
);

/** Tell a seat it is under attack there, unless it was told a moment
 * ago. */
export function alert(world: World, owner: Owner, x: number, y: number): void {
  const told = getSlice(world, alertsSlice);
  const last = told.get(owner);
  if (last !== undefined && world.tick - last < ALERT_GAP_TICKS) return;
  told.set(owner, world.tick);
  emit(world, {kind: Event.underAttack, playerId: owner, x, y});
}

/** What a unit's attack is multiplied by: up for its rank, down while its
 * seat's stipends are owed. */
export function attackFactor(world: World, unit: Unit): number {
  const pay = isUnpaid(world, unit.owner) ? 1 - UNPAID_DAMAGE_PENALTY : 1;
  return atRank(1, unit.rank) * pay;
}

/**
 * Hurt a unit, for seat `by`. True if that killed it. A spear wall takes less, and so do
 * a castle's defenders behind stone walls: their hit points go that much
 * further. Their own figures stay as they are, so there is nothing to give
 * back when they leave.
 */
export function hurtUnit(
  world: World,
  unit: Unit,
  damage: number,
  by: Owner,
): boolean {
  let taken = isBraced(unit) ? damage / (1 + SPEAR_WALL_ARMOUR) : damage;
  if (behindStoneWalls(world, unit)) taken /= STONE_WALLS_HP;
  unit.hp -= taken;
  alert(world, unit.owner, unit.x, unit.y);
  if (unit.hp > 0) return false;
  if (!isDead(unit)) {
    noteFallen(world, unit, by);
    dropLoad(world, unit, by);
  }
  killUnit(world, unit);
  return true;
}

/** What a soldier carries falls where it falls, and is the goods of the seat
 * that brought it down: its carriers come for them as for any heap. (A
 * soldier carries only what it took in a raid, plunder.ts.) */
function dropLoad(world: World, unit: Unit, by: Owner): void {
  if (!unitDef(unit.kind).soldier || !isLaden(unit)) return;
  const goods: GoodAmounts = {};
  for (const [good, n] of loadOf(unit)) addGoods(goods, good, n);
  unit.carryGood = NO_GOOD;
  unit.carryCount = 0;
  unit.secondGood = NO_GOOD;
  unit.secondCount = 0;
  const {size} = world.map;
  leaveGoods(
    world,
    by,
    tileIdx(Math.floor(unit.x), Math.floor(unit.y), size),
    goods,
  );
}

/** Hurt a building with a unit's attack. True if that brought it down: it
 * is destroyed, never taken. Muskets do half. */
export function hurtBuilding(
  world: World,
  attacker: Unit,
  building: Building,
  damage: number,
): boolean {
  const musket = unitDef(attacker.kind).id === UnitTypeId.musketeer;
  building.hp -= damage * (musket ? MUSKET_VS_BUILDING : 1);
  const centre = footprintCentre(footprintOf(building));
  alert(world, building.owner, centre.x, centre.y);
  if (building.hp > 0) return false;
  building.hp = 0;
  destroyBuilding(world, building);
  return true;
}

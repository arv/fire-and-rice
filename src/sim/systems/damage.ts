/** Damage, however it is dealt: blows, volleys and fire from the walls. */
import {
  ALERT_GAP_TICKS,
  MUSKET_VS_BUILDING,
  SPEAR_WALL_ARMOUR,
} from '../defs/combat.ts';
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
  killUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {behindStoneWalls, isBraced} from './combatRules.ts';
import {noteFallen} from './history.ts';
import {atRank} from './ranks.ts';
import {isUnpaid} from './stipendArrears.ts';
import {defineSlice, getSlice} from './system.ts';

/** When each seat was last told it was under attack. */
export const alertsSlice = defineSlice(
  'combatAlerts',
  dict(int()),
  () => new Map<Owner, number>(),
);

function alert(world: World, owner: Owner, x: number, y: number): void {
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
  if (!isDead(unit)) noteFallen(world, unit, by);
  killUnit(world, unit);
  return true;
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

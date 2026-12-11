/**
 * Who may harm whom. Boats are out of it.
 *
 * A lord and its vassal are at peace, and so are two vassals of one lord,
 * and two seats a mission opens in a truce (defs/missions.ts): neither does
 * the other any harm. Every other two seats are foes, with one
 * limit on a vassal. It has stopped fighting, but may defend itself (Erik,
 * 2026-12-01): it strikes a foe's soldiers within VASSAL_DEFENCE_RADIUS of
 * its finished buildings, and no foe's civilians or buildings. So it cannot
 * go on the attack. A foe may harm a vassal anywhere, as it may anybody.
 *
 * Every way of doing harm asks here: choosing a target and striking it, a
 * volley, fire from the walls, a siege and an order that names an enemy.
 * That holds a vassal to its word whatever its seat is told to do.
 */
import {missionDef} from '../defs/missions.ts';
import {VASSAL_DEFENCE_RADIUS} from '../defs/prestige.ts';
import {unitDef} from '../defs/units.ts';
import {footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import type {Unit, World} from '../world.ts';
import {wallDistance} from './combatRules.ts';

function lordOf(world: World, owner: Owner): Owner {
  return world.players[owner]?.lord ?? NO_ID;
}

/** Two seats of which neither may harm the other, one seat with itself
 * included: their soldiers make way for each other. */
export function atPeace(world: World, a: Owner, b: Owner): boolean {
  if (a === b) return true;
  // A mission may open with seats that have sworn each other peace.
  for (const [p, q] of missionDef(world.missionId)?.truces ?? []) {
    if ((p === a && q === b) || (p === b && q === a)) return true;
  }
  const overA = lordOf(world, a);
  const overB = lordOf(world, b);
  return overA === b || overB === a || (overA !== NO_ID && overA === overB);
}

/** Whether the point is near enough to the seat's buildings to defend. */
function atHome(
  world: World,
  owner: Owner,
  at: {x: number; y: number},
): boolean {
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead || b.state !== State.built) continue;
    if (wallDistance(at, footprintOf(b)) <= VASSAL_DEFENCE_RADIUS) return true;
  }
  return false;
}

/** Whether this seat may harm this unit, where it now stands. For a vassal
 * the answer goes through its buildings, so ask the cheaper things first. */
export function mayStrike(
  world: World,
  attacker: Owner,
  target: Unit,
): boolean {
  // Boats keep out of fights: nobody may harm one (guess).
  if (target.kind === UnitTypeId.boat) return false;
  if (atPeace(world, attacker, target.owner)) return false;
  // A raid is for rice: where a mission says so (defs/missions.ts,
  // `sparesCivilians`), nobody is struck who cannot fight.
  if (
    !unitDef(target.kind).soldier &&
    missionDef(world.missionId)?.sparesCivilians
  ) {
    return false;
  }
  if (lordOf(world, attacker) === NO_ID) return true;
  return unitDef(target.kind).soldier && atHome(world, attacker, target);
}

/** Whether this seat may harm that one's buildings. A vassal harms none. */
export function mayAssault(
  world: World,
  attacker: Owner,
  owner: Owner,
): boolean {
  return lordOf(world, attacker) === NO_ID && !atPeace(world, attacker, owner);
}

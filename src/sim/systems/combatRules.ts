/** The rules of combat that orders and fighting both ask. */
import {buildingDef} from '../defs/buildings.ts';
import {SIEGE_RADIUS} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import type {Footprint} from '../footprint.ts';
import {footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import type {
  BuildingState,
  BuildingTypeId as BuildingType,
} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import type {Unit, World} from '../world.ts';

/** Only military buildings and the HQ have a place in a fight. */
export function isAttackable(b: {type: BuildingType}): boolean {
  return (
    b.type === BuildingTypeId.headquarters || buildingDef(b.type).garrison > 0
  );
}

/** What a raid for rice may be sent at: a built paddy, for what is stacked
 * at its door, or a built store, for what it holds (plunder.ts). */
export function isRaidable(b: {
  type: BuildingType;
  state: BuildingState;
}): boolean {
  return (
    b.state === State.built &&
    (b.type === BuildingTypeId.ricePaddy ||
      buildingDef(b.type).store !== 'none')
  );
}

export function isCharging(u: Unit): boolean {
  return u.kind === UnitTypeId.samurai && u.abilityOn;
}

/** Braced in a spear wall. */
export function isBraced(u: Unit): boolean {
  return u.kind === UnitTypeId.ashigaru && u.abilityOn;
}

export function distance(
  a: {x: number; y: number},
  x: number,
  y: number,
): number {
  const dx = a.x - x;
  const dy = a.y - y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** How far a point is from the nearest wall; 0 inside. */
export function wallDistance(at: {x: number; y: number}, f: Footprint): number {
  const x = Math.max(f.x, Math.min(at.x, f.x + f.side));
  const y = Math.max(f.y, Math.min(at.y, f.y + f.side));
  return distance(at, x, y);
}

/**
 * Whether a soldier is defending a castle of his seat's that has stone
 * walls: close enough to its walls to be fighting a siege of it. It goes by
 * where he stands, so whoever comes to its defence has it, its garrison
 * coming out included, and loses it on leaving or when the castle falls.
 * (A soldier inside cannot be struck at all.)
 */
export function behindStoneWalls(world: World, u: Unit): boolean {
  if (!unitDef(u.kind).soldier) return false;
  for (const b of world.buildings.values()) {
    if (b.owner !== u.owner || b.dead || b.state !== State.built) continue;
    if (!b.upgrades.some(id => id === Upgrade.stoneWalls)) continue;
    if (wallDistance(u, footprintOf(b)) <= SIEGE_RADIUS) return true;
  }
  return false;
}

import {buildingDef} from '../defs/buildings.ts';
/**
 * Whether a seat sees something right now: the question every order that
 * names an enemy must ask, or a changed client could name what the fog hides
 * and be led to it. The rule is SeatVision's (visibility.ts), asked of one
 * tile instead of the whole map.
 */
import {unitDef} from '../defs/units.ts';
import {
  isTurned,
  forEachSideTile,
  angleOfFacing,
  doorTile,
  type Facing,
  footprintCentre,
  footprintOf,
  forEachFootprintTile,
} from '../footprint.ts';
import type {BuildingTypeId, Owner} from '../ids/types.ts';
import {buildingSight} from '../visibility.ts';
import {isDead, type World} from '../world.ts';

/** Whether the tile holding (x, y) is in one of the seat's sights. */
export function seesTile(
  world: World,
  owner: Owner,
  x: number,
  y: number,
): boolean {
  const cx = Math.floor(x) + 0.5;
  const cy = Math.floor(y) + 0.5;
  const within = (fx: number, fy: number, radius: number): boolean => {
    const dx = cx - fx;
    const dy = cy - fy;
    return dx * dx + dy * dy <= radius * radius;
  };
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u)) continue;
    if (within(u.x, u.y, unitDef(u.kind).sight)) return true;
  }
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    const centre = footprintCentre(footprintOf(b));
    if (within(centre.x, centre.y, buildingSight(b.type))) return true;
  }
  return false;
}

/** Whether any of a building's tiles is in sight. */
export function seesBuilding(
  world: World,
  owner: Owner,
  b: {type: BuildingTypeId; x: number; y: number},
): boolean {
  let seen = false;
  forEachFootprintTile(footprintOf(b), (x, y) => {
    seen ||= seesTile(world, owner, x, y);
  });
  return seen;
}

/**
 * Whether the seat sees every tile a new building would stand on, and the
 * tile of its door. Whether a site is allowed reads the ground as it is now
 * (what stands there, what was felled, what was levelled), so an order to
 * build out of sight would be answered with that: refused over a rival's
 * hidden building, accepted over nothing. Siting is therefore only for
 * ground the seat is looking at.
 */
export function seesSite(
  world: World,
  owner: Owner,
  type: BuildingTypeId,
  x: number,
  y: number,
  facing: Facing,
  angle: number = angleOfFacing(facing),
): boolean {
  const f = {x, y, side: buildingDef(type).size};
  let seen = true;
  const look = (tx: number, ty: number): void => {
    seen &&= seesTile(world, owner, tx, ty);
  };
  forEachFootprintTile(f, look);
  // A turned one asks what stands along its sides too.
  if (isTurned(angle)) forEachSideTile(f, look);
  const door = doorTile(f, facing);
  return seen && seesTile(world, owner, door.x, door.y);
}

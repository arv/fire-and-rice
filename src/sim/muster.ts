/** Standing people on the map: a seat's opening (create.ts) and whoever a
 * mission's script brings (systems/scenario.ts). */
import {MUSKET_AMMO} from './defs/combat.ts';
import type {Band} from './defs/missions.ts';
import type {UnitTypeId as UnitType} from './ids/types.ts';
import * as UnitTypeId from './ids/unitTypeIdEnum.ts';
import {spawnUnit, walkableTilesNear, type Unit, type World} from './world.ts';

/** Stand `count` units on free tiles near (x, y). */
export function muster(
  world: World,
  kind: UnitType,
  owner: number,
  x: number,
  y: number,
  count: number,
): Unit[] {
  const {size} = world.map;
  // Skip tiles somebody already stands on, so the opening reads as a crowd.
  const taken = new Set<number>();
  for (const u of world.units.values()) {
    if (!u.inside) taken.add(Math.floor(u.y) * size + Math.floor(u.x));
  }
  const free = walkableTilesNear(world.map, x, y, count + taken.size).filter(
    idx => !taken.has(idx),
  );
  return free.slice(0, count).map(idx => {
    const unit = spawnUnit(
      world,
      kind,
      owner,
      (idx % size) + 0.5,
      ((idx / size) | 0) + 0.5,
    );
    // Nobody is by to fill a pouch for a musketeer who comes ready armed.
    if (kind === UnitTypeId.musketeer) unit.ammo = MUSKET_AMMO;
    return unit;
  });
}

/** A band's kinds, the fighters in their battle order. */
const BAND_KINDS = [
  ['ashigaru', UnitTypeId.ashigaru],
  ['musketeers', UnitTypeId.musketeer],
  ['samurai', UnitTypeId.samurai],
  ['settlers', UnitTypeId.settler],
] as const;

/** Stand a band about (x, y): what a mission opens with, and whoever its
 * script brings (systems/scenario.ts). */
export function musterBand(
  world: World,
  band: Band,
  owner: number,
  x: number,
  y: number,
): Unit[] {
  return BAND_KINDS.flatMap(([key, kind]) =>
    muster(world, kind, owner, x, y, band[key] ?? 0),
  );
}

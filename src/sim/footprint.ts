/**
 * The grid and footprint contract: buildings cover a square of S (1), M (2)
 * or L (3) tiles, named by its top-left tile. Sim and UI both ask here
 * whether a building may stand somewhere, so the ghost and the command
 * agree by construction.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import {buildingDef} from './defs/buildings.ts';
import {MAX_SPREAD, ROCK_REACH, terrainDef} from './defs/terrain.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as Node from './ids/nodeIdEnum.ts';
import * as SiteRule from './ids/siteRuleEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType, Owner} from './ids/types.ts';
import {inPlayArea, isCoast, type MapView} from './map.ts';
import {forEachReachTile} from './workArea.ts';

export interface Tile {
  x: number;
  y: number;
}

/** A square of tiles: top-left corner and side. */
export interface Footprint {
  x: number;
  y: number;
  side: number;
}

export function footprintOf(b: {
  type: BuildingType;
  x: number;
  y: number;
}): Footprint {
  return {x: b.x, y: b.y, side: buildingDef(b.type).size};
}

export function forEachFootprintTile(
  f: Footprint,
  visit: (x: number, y: number) => void,
): void {
  for (let y = f.y; y < f.y + f.side; y++) {
    for (let x = f.x; x < f.x + f.side; x++) visit(x, y);
  }
}

export function footprintContains(f: Footprint, x: number, y: number): boolean {
  return x >= f.x && y >= f.y && x < f.x + f.side && y < f.y + f.side;
}

export function footprintCentre(f: Footprint): {x: number; y: number} {
  return {x: f.x + f.side / 2, y: f.y + f.side / 2};
}

/** Chebyshev distance in tiles from a tile to the footprint; 0 inside it, 1
 * in the ring around it. */
export function footprintDistance(f: Footprint, x: number, y: number): number {
  const dx = Math.max(f.x - x, 0, x - (f.x + f.side - 1));
  const dy = Math.max(f.y - y, 0, y - (f.y + f.side - 1));
  return Math.max(dx, dy);
}

/** Which side a building's door is on. */
export type Facing = 0 | 1 | 2 | 3;
export const FACE_SOUTH = 0;
export const FACE_WEST = 1;
export const FACE_NORTH = 2;
export const FACE_EAST = 3;

/**
 * The tile outside the door, where carriers arrive and waiting goods stack.
 * It is not part of the footprint, and placement keeps it free of other
 * buildings and walkable.
 */
export function doorTile(f: Footprint, facing: Facing): Tile {
  const mid = Math.floor(f.side / 2);
  switch (facing) {
    case FACE_SOUTH:
      return {x: f.x + mid, y: f.y + f.side};
    case FACE_WEST:
      return {x: f.x - 1, y: f.y + mid};
    case FACE_NORTH:
      return {x: f.x + mid, y: f.y - 1};
    case FACE_EAST:
      return {x: f.x + f.side, y: f.y + mid};
  }
}

export type PlacementProblem =
  | 'outOfBounds'
  | 'occupied'
  | 'badGround'
  | 'tooSteep'
  | 'doorBlocked'
  | 'coversDoor'
  | 'needsWetFlat'
  | 'needsHillside'
  | 'needsWater'
  | 'needsCoast'
  | 'needsRock'
  | 'needsIronSand'
  | 'needsCastle';

/** What a placement check may read: the world, or the client's mirror. */
export interface PlacementView {
  map: MapView;
  buildings: Iterable<{
    type: BuildingType;
    owner: Owner;
    x: number;
    y: number;
    facing: Facing;
  }>;
}

function anyAround(
  map: MapView,
  f: Footprint,
  reach: number,
  matches: (idx: number) => boolean,
): boolean {
  for (let y = f.y - reach; y < f.y + f.side + reach; y++) {
    for (let x = f.x - reach; x < f.x + f.side + reach; x++) {
      if (inBounds(x, y, map.size) && matches(tileIdx(x, y, map.size))) {
        return true;
      }
    }
  }
  return false;
}

/** The same within the work area round a one-tile footprint. */
function anyInArea(
  map: MapView,
  f: Footprint,
  radius: number,
  matches: (idx: number) => boolean,
): boolean {
  let found = false;
  forEachReachTile(map.size, f, radius, (_x, _y, i) => (found ||= matches(i)));
  return found;
}

/**
 * Why `type` cannot be built with its top-left tile at (x, y), or null if it
 * can. Ground and siting rules only: what a seat's tier allows is tiers.ts.
 */
export function placementProblem(
  view: PlacementView,
  owner: Owner,
  type: BuildingType,
  x: number,
  y: number,
  facing: Facing = FACE_SOUTH,
): PlacementProblem | null {
  const {map} = view;
  const def = buildingDef(type);
  const f = {x, y, side: def.size};
  let low = Infinity;
  let high = -Infinity;
  let problem: PlacementProblem | null = null;
  forEachFootprintTile(f, (tx, ty) => {
    if (problem !== null) return;
    if (!inPlayArea(map, tx, ty)) {
      problem = 'outOfBounds';
      return;
    }
    const i = tileIdx(tx, ty, map.size);
    const terrain = map.terrain[i]!;
    const node = map.node[i]!;
    low = Math.min(low, map.height[i]!);
    high = Math.max(high, map.height[i]!);
    // Iron sand also lies on some mountains, and its pit goes where it is.
    const onSand = def.site === SiteRule.onIronSand && node === Node.ironSand;
    if (map.buildingAt[i] !== -1) problem = 'occupied';
    else if (!terrainDef(terrain).buildable && !onSand) problem = 'badGround';
    // A node under the walls would be buried; the pit stands on its sand.
    else if (node !== Node.none && !onSand) {
      problem = 'occupied';
    } else if (def.site === SiteRule.wetFlat && terrain !== Terrain.wetFlat) {
      problem = 'needsWetFlat';
    } else if (def.site === SiteRule.hillside && terrain !== Terrain.hillside) {
      problem = 'needsHillside';
    } else if (def.site === SiteRule.onIronSand && !onSand) {
      problem = 'needsIronSand';
    }
  });
  if (problem !== null) return problem;
  if (high - low > MAX_SPREAD[def.size]!) return 'tooSteep';
  // Nobody's door may be walled in.
  const buildings = [...view.buildings];
  for (const b of buildings) {
    const other = doorTile(footprintOf(b), b.facing);
    if (footprintContains(f, other.x, other.y)) return 'coversDoor';
  }

  const door = doorTile(f, facing);
  if (!inPlayArea(map, door.x, door.y)) return 'doorBlocked';
  if (map.blocked[tileIdx(door.x, door.y, map.size)]) return 'doorBlocked';

  const water = (i: number): boolean => map.terrain[i] === Terrain.water;
  if (def.site === SiteRule.byWater && !anyAround(map, f, 1, water)) {
    return 'needsWater';
  }
  if (
    def.site === SiteRule.coast &&
    !anyAround(map, f, 1, i => isCoast(map, i))
  ) {
    return 'needsCoast';
  }
  if (def.site === SiteRule.onRock) {
    const stone = (i: number): boolean =>
      map.node[i] === Node.rock || map.node[i] === Node.sulfurVent;
    // In the area the quarry works (workArea.ts).
    if (!anyInArea(map, f, ROCK_REACH, stone)) return 'needsRock';
  }
  if (def.site === SiteRule.besideCastle) {
    let beside = false;
    for (const b of buildings) {
      if (b.owner !== owner || b.type !== BuildingTypeId.castle) continue;
      const c = footprintOf(b);
      // Touching: the two squares are no more than one tile apart.
      const gapX = Math.max(c.x - (x + f.side), x - (c.x + c.side));
      const gapY = Math.max(c.y - (y + f.side), y - (c.y + c.side));
      if (Math.max(gapX, gapY) <= 1) beside = true;
    }
    if (!beside) return 'needsCastle';
  }
  return null;
}

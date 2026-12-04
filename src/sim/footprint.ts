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
import * as Size from './ids/footprintSizeEnum.ts';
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
 * A building's angle: a whole number of steps, ANGLE_STEPS to a full turn,
 * measured as a unit's facing in the snapshot is: 0 looks south, 64 east, 128
 * north and 192 west. The grid knows only the side nearest it, which is the
 * building's `facing`: the footprint stays square to the grid and the door's
 * tile on one side. Everything that turns the one into the other, or checks
 * them against each other, is here.
 */
export const ANGLE_STEPS = 256;
export const QUARTER_STEPS = ANGLE_STEPS / 4;

/** The quarter turn that is exactly this side. */
export function angleOfFacing(facing: Facing): number {
  return (ANGLE_STEPS - facing * QUARTER_STEPS) % ANGLE_STEPS;
}

/** The side nearest an angle. */
export function facingOfAngle(angle: number): Facing {
  const quarter = Math.floor((angle + QUARTER_STEPS / 2) / QUARTER_STEPS) % 4;
  return ((4 - quarter) % 4) as Facing;
}

/** The next quarter turn clockwise, as seen from above: from south to west,
 * and from between two quarters to the one ahead. */
export function nextQuarter(angle: number): number {
  const ahead = Math.ceil(angle / QUARTER_STEPS) - 1;
  return (ahead * QUARTER_STEPS + ANGLE_STEPS) % ANGLE_STEPS;
}

/** Whether a building stands off the grid's quarters. */
export function isTurned(angle: number): boolean {
  return angle % QUARTER_STEPS !== 0;
}

/** The ground decides which way these lie: fields are cut into it square to
 * the grid, and a fishery's jetty and a harbour's pier go to the water. */
const SQUARE_TO_THE_GRID: ReadonlySet<BuildingType> = new Set<BuildingType>([
  BuildingTypeId.ricePaddy,
  BuildingTypeId.teaPlantation,
  BuildingTypeId.fishery,
  BuildingTypeId.harbour,
]);

/** Whether a building of this type may stand at any angle. */
export function turnsFreely(type: BuildingType): boolean {
  return !SQUARE_TO_THE_GRID.has(type);
}

/**
 * The angle a building of this type has with this facing, where -1 asks for
 * the facing's own quarter turn (an order or a save without an angle). Null if
 * the two disagree, or the type stands only square to the grid.
 */
export function resolveAngle(
  type: BuildingType,
  facing: Facing,
  angle = -1,
): number | null {
  if (angle === -1) return angleOfFacing(facing);
  if (angle < 0 || angle >= ANGLE_STEPS) return null;
  if (facingOfAngle(angle) !== facing) return null;
  return isTurned(angle) && !turnsFreely(type) ? null : angle;
}

/** The tiles along a footprint's four sides, without the four diagonally off
 * its corners. A square turned about its middle reaches into these and no
 * further: never into the diagonal ones. */
export function forEachSideTile(
  f: Footprint,
  visit: (x: number, y: number) => void,
): void {
  for (let i = 0; i < f.side; i++) {
    visit(f.x + i, f.y - 1);
    visit(f.x + i, f.y + f.side);
    visit(f.x - 1, f.y + i);
    visit(f.x + f.side, f.y + i);
  }
}

/** The tiles outside a building that nothing may lie or grow on: its door's,
 * and those along the sides of a turned one. */
export function forEachKeptTile(
  b: {type: BuildingType; x: number; y: number; facing: Facing; angle: number},
  visit: (x: number, y: number) => void,
): void {
  const f = footprintOf(b);
  const door = doorTile(f, b.facing);
  visit(door.x, door.y);
  if (isTurned(b.angle)) forEachSideTile(f, visit);
}

/** Whether two footprints share a stretch of edge. */
function sideBySide(a: Footprint, b: Footprint): boolean {
  const gapX = Math.max(b.x - (a.x + a.side), a.x - (b.x + b.side));
  const gapY = Math.max(b.y - (a.y + a.side), a.y - (b.y + b.side));
  return (gapX === 0 && gapY < 0) || (gapY === 0 && gapX < 0);
}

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
  | 'onMountain'
  | 'inForest'
  | 'tooSteep'
  | 'doorBlocked'
  | 'coversDoor'
  | 'needsWetFlat'
  | 'needsHillside'
  | 'needsWater'
  | 'needsCoast'
  | 'needsRock'
  | 'needsIronSand'
  | 'needsCastle'
  | 'noRoomToTurn'
  | 'besideTurned';

/** What a placement check may read: the world, or the client's mirror. */
export interface PlacementView {
  map: MapView;
  buildings: Iterable<{
    type: BuildingType;
    owner: Owner;
    x: number;
    y: number;
    facing: Facing;
    angle: number;
  }>;
  /** Which buildings the one placing knows of, so that a refusal tells it
   * nothing it cannot see; all, where left out. */
  knows?: (b: {
    type: BuildingType;
    owner: Owner;
    x: number;
    y: number;
  }) => boolean;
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
 * Whether a building of this side may stand on this ground, siting rules and
 * what lies on it aside. Flat land and hillside take any building the slope
 * allows (MAX_SPREAD); open forest ground, between the trees, takes a small
 * one too. Mountain and water take none (but for a pit on its iron sand).
 */
export function groundTakes(side: number, terrain: number): boolean {
  return (
    terrainDef(terrain).buildable ||
    (terrain === Terrain.forest && side === Size.S)
  );
}

/** Whether what lies on a tile gives way to a building, which clears it
 * (world.ts placeBuilding): nothing, a sapling too young to fell, or a tree
 * standing out of the woods. A tree on forest ground stays: woods are cleared
 * by felling. */
export function givesWayToBuilding(node: number, terrain: number): boolean {
  return (
    node === Node.none ||
    node === Node.sapling ||
    (node === Node.tree && terrain !== Terrain.forest)
  );
}

/** Why ground that refuses a building does: a mountain is too steep, forest
 * takes only small ones, the rest is water. */
function groundProblem(terrain: number): PlacementProblem {
  if (terrain === Terrain.mountain) return 'onMountain';
  if (terrain === Terrain.forest) return 'inForest';
  return 'badGround';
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
  angle: number = angleOfFacing(facing),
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
    else if (!groundTakes(def.size, terrain) && !onSand) {
      problem = groundProblem(terrain);
    }
    // A node under the walls would be buried; the pit stands on its sand.
    else if (!givesWayToBuilding(node, terrain) && !onSand) {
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

  // A turned building's corners reach into the tiles along its sides, so
  // nothing may stand in them: no wall, tree or rock. People walk their
  // middles, clear of the corners.
  if (isTurned(angle)) {
    let room = true;
    forEachSideTile(f, (tx, ty) => {
      if (!inPlayArea(map, tx, ty)) {
        room = false;
        return;
      }
      const i = tileIdx(tx, ty, map.size);
      // Iron sand lies flat.
      const node = map.node[i]!;
      room &&=
        !map.blocked[i] && (node === Node.none || node === Node.ironSand);
    });
    if (!room) return 'noRoomToTurn';
  }
  for (const b of buildings) {
    if (!isTurned(b.angle) || view.knows?.(b) === false) continue;
    if (sideBySide(f, footprintOf(b))) return 'besideTurned';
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

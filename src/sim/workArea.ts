/**
 * The work areas the owner can move (woodcutter, quarry, forester, fishery),
 * as in The Settlers. An area is the circle of tiles within the building's
 * radius of its centre: the building itself, or a tile up to WORK_AREA_REACH
 * from it. The sim works by this and the panel's preview reports it. These
 * buildings take one tile.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import {
  buildingDef,
  FOREST_LANE_EVERY,
  WORK_AREA_REACH,
} from './defs/buildings.ts';
import {TICKS_PER_SECOND} from './defs/time.ts';
import {LOADED_SPEED, WALK_SPEED} from './defs/units.ts';
import type {Tile} from './footprint.ts';
import type {BuildingTypeId} from './ids/types.ts';
import {inPlayArea, playMax, playMin, type MapView} from './map.ts';

/** What of a building says where it works. */
export interface WorkPlace {
  x: number;
  y: number;
  workX: number;
  workY: number;
}

/** The tile an area is centred on: the building's, unless it has been moved. */
export function workCentre(b: WorkPlace): Tile {
  return b.workX < 0 ? {x: b.x, y: b.y} : {x: b.workX, y: b.workY};
}

/**
 * The largest dx² + dy² a tile may lie from the middle tile of a work area of
 * `radius`. The circle holds as many tiles as the square of that radius did:
 * 169 for 6 and 81 for 4.
 */
function areaLimit(radius: number): number {
  const side = 2 * radius + 1;
  return Math.floor((side * side * 5) / 16);
}

/** Whether the tile (dx, dy) from a work area's middle tile is in it. */
export function inArea(dx: number, dy: number, radius: number): boolean {
  return dx * dx + dy * dy <= areaLimit(radius);
}

/** How far from the centre of its middle tile an area of `radius` reaches:
 * the ring drawn round it. */
export function areaSpan(radius: number): number {
  return Math.sqrt(areaLimit(radius) + 0.5);
}

/** Whether (dx, dy) from a building is near enough to centre its area on. */
function nearEnough(dx: number, dy: number): boolean {
  return dx * dx + dy * dy <= WORK_AREA_REACH * (WORK_AREA_REACH + 1);
}

export type WorkAreaProblem = 'outOfBounds' | 'tooFar';

/** Why a building's area cannot be centred on (x, y), or null if it can.
 * Nothing about the ground itself: that would tell what the fog hides. */
export function workAreaProblem(
  map: Pick<MapView, 'size' | 'play'>,
  b: {x: number; y: number},
  x: number,
  y: number,
): WorkAreaProblem | null {
  if (!inPlayArea(map, x, y)) return 'outOfBounds';
  return nearEnough(x - b.x, y - b.y) ? null : 'tooFar';
}

/** The tile nearest toward (x, y) that the area may be centred on. */
export function clampWorkCentre(
  map: Pick<MapView, 'size' | 'play'>,
  b: {x: number; y: number},
  x: number,
  y: number,
): Tile {
  const onMap = (v: number): number =>
    Math.max(playMin(map), Math.min(Math.floor(v), playMax(map) - 1));
  const dx = onMap(x) - b.x;
  const dy = onMap(y) - b.y;
  if (nearEnough(dx, dy)) return {x: b.x + dx, y: b.y + dy};
  // Back along the line from the building; truncating only draws it in.
  const share = Math.sqrt(
    (WORK_AREA_REACH * (WORK_AREA_REACH + 1)) / (dx * dx + dy * dy),
  );
  return {x: b.x + Math.trunc(dx * share), y: b.y + Math.trunc(dy * share)};
}

/**
 * What a trip to (x, y) adds to a cycle, in ticks. A cycle covers the walk
 * for anything within the building's own reach, which is all the default area
 * holds; what a moved area takes the worker beyond that is walked there and
 * back on top, measured in a straight line.
 */
export function walkExtraTicks(
  b: {type: BuildingTypeId; x: number; y: number},
  x: number,
  y: number,
): number {
  const dx = x - b.x;
  const dy = y - b.y;
  const beyond =
    Math.sqrt(dx * dx + dy * dy) - areaSpan(buildingDef(b.type).radius);
  if (beyond <= 0) return 0;
  // Out empty, back loaded.
  return Math.round(
    (beyond * (1 + 1 / LOADED_SPEED) * TICKS_PER_SECOND) / WALK_SPEED,
  );
}

/** Whether a planted tree here would crowd nobody: off the lanes that keep
 * a wood passable, and clear of every wall. */
export function roomForTree(
  map: Pick<MapView, 'size' | 'buildingAt'>,
  idx: number,
): boolean {
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  if (x % FOREST_LANE_EVERY === 0 || y % FOREST_LANE_EVERY === 0) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!inBounds(x + dx, y + dy, map.size)) continue;
      if (map.buildingAt[tileIdx(x + dx, y + dy, map.size)] !== -1) {
        return false;
      }
    }
  }
  return true;
}

/** Every tile in the area of `radius` round a tile, row by row. */
export function forEachReachTile(
  size: number,
  centre: Tile,
  radius: number,
  visit: (x: number, y: number, idx: number) => void,
): void {
  const far = Math.floor(areaSpan(radius));
  for (let y = centre.y - far; y <= centre.y + far; y++) {
    for (let x = centre.x - far; x <= centre.x + far; x++) {
      if (!inBounds(x, y, size)) continue;
      if (!inArea(x - centre.x, y - centre.y, radius)) continue;
      visit(x, y, tileIdx(x, y, size));
    }
  }
}

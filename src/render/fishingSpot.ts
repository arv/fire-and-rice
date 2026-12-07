import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
/**
 * Where a fisher is drawn while it fishes. The sim stands it in the middle of
 * a tile beside the fish, half a tile or more from the water: two metres at
 * true scale. The view wades it out into the shallows toward the fish, and
 * back again. The sim never hears of it.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {schoolAt} from './art/landscapePlan.ts';
import {CAST_OUT, castFor} from './art/workClipsFields.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';

/** How far under the surface the bed is where it stops, at the deepest: the
 * water shows solid there, over the thighs. (Ground corners are means, so a
 * bank's first water tile shelves from nothing at its edge to its full depth
 * at the far side.) */
const WADE = 0.17;
/** How near the school it walks: the net is cast the rest of the way, and
 * falls over the fish. */
const CAST = CAST_OUT / METRES_PER_TILE;
/** The furthest from the middle of its own tile, in tiles. */
const MOST_FAR = 1.6;
const STEP = 0.01;

export interface FishingSpot {
  x: number;
  y: number;
  /** Toward the fish, as the view turns people: 0 is south. */
  heading: number;
  /** Which of its trade's motions is made there, if not the first: a
   * fisher's cast for the water it stands in, or over. */
  work?: number;
}

type ShoreMap = Pick<
  MapView,
  'size' | 'height' | 'terrain' | 'buildingAt' | 'node'
>;

/**
 * Where a unit at (x, y) wades to: out from the middle of its tile toward the
 * fish beside it, else toward the nearest water, to where the water shows
 * over its thighs, or short of that with the fish in reach of its net: on
 * the bank itself, when they are close in. `look` is the way it faces, which
 * settles a choice between two shores. Null with no water by it.
 */
export function fishingSpot(
  map: ShoreMap,
  x: number,
  y: number,
  look: number,
): FishingSpot | null {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  const at = (dx: number, dy: number): number | null =>
    inBounds(tx + dx, ty + dy, map.size)
      ? tileIdx(tx + dx, ty + dy, map.size)
      : null;
  const wet = (dx: number, dy: number): boolean => {
    const i = at(dx, dy);
    return i !== null && map.terrain[i] === Terrain.water;
  };
  const walled = (dx: number, dy: number): boolean => {
    const i = at(dx, dy);
    return i !== null && map.buildingAt[i] !== -1;
  };
  let best: {dx: number; dy: number; score: number; fish: boolean} | null =
    null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx === 0 && dy === 0) || !wet(dx, dy)) continue;
      const long = Math.hypot(dx, dy);
      // How nearly it is the way the fisher looks, -1..1.
      let score = (Math.sin(look) * dx + Math.cos(look) * dy) / long;
      const fish = map.node[at(dx, dy)!] === Node.fish;
      if (fish) score += 20;
      if (dx === 0 || dy === 0) score += 10;
      // The way to this corner brushes a wall.
      else if (walled(dx, 0) || walled(0, dy)) score -= 10;
      if (!best || score > best.score) best = {dx, dy, score, fish};
    }
  }
  if (!best) return null;
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  // The school's own spot on its tile, else the tile's middle.
  let goalX = cx + best.dx;
  let goalY = cy + best.dy;
  if (best.fish) {
    const school = schoolAt(map, tileIdx(tx + best.dx, ty + best.dy, map.size));
    goalX = school.x;
    goalY = school.z;
  }
  const long = Math.hypot(goalX - cx, goalY - cy);
  const ux = (goalX - cx) / long;
  const uy = (goalY - cy) / long;
  // Out until the water is deep enough, or the net would reach the fish.
  const most = best.fish
    ? Math.min(MOST_FAR, Math.max(0, long - CAST))
    : MOST_FAR;
  let far = 0;
  for (let t = 0; t <= most; t += STEP) {
    const px = cx + ux * t;
    const py = cy + uy * t;
    // Not through a wall.
    const wall = at(Math.floor(px) - tx, Math.floor(py) - ty);
    if (wall !== null && map.buildingAt[wall] !== -1) break;
    far = t;
    if (heightAt(map, px, py) <= WATER_SURFACE - WADE) break;
  }
  const sx = cx + ux * far;
  const sy = cy + uy * far;
  // At the fish when there are some, else straight out over the water.
  const heading = best.fish
    ? Math.atan2(goalX - sx, goalY - sy)
    : Math.atan2(ux, uy);
  const water = (WATER_SURFACE - heightAt(map, sx, sy)) * METRES_PER_TILE;
  return {x: sx, y: sy, heading, work: castFor(water)};
}

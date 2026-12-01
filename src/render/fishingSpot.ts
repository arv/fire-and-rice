/**
 * Where a fisher is drawn while it fishes. The sim stands it in the middle of
 * a tile beside the fish, half a tile or more from the water: two metres at
 * true scale. The view walks it on to where the drawn ground goes under, and
 * back again. The sim never hears of it.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';

/** Feet this far short of the water, in tiles. */
const DRY = 0.04;
/** The furthest past the edge of its own tile, where a shore shelves gently
 * and the water starts well out on the water's tile. */
const MOST_PAST_EDGE = 0.3;
const STEP = 0.01;

export interface FishingSpot {
  x: number;
  y: number;
  /** Out over the water, as the view turns people: 0 is south. */
  heading: number;
}

type ShoreMap = Pick<MapView, 'size' | 'height' | 'terrain' | 'buildingAt'>;

/**
 * The water's edge nearest a unit at (x, y): straight out from the middle of
 * its tile to a water tile beside it, else cornerwise. `look` is the way it
 * faces, which settles a choice between two shores. Null with no water by it.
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
  let best: {dx: number; dy: number; score: number} | null = null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx === 0 && dy === 0) || !wet(dx, dy)) continue;
      const long = Math.hypot(dx, dy);
      // How nearly it is the way the fisher looks, -1..1.
      let score = (Math.sin(look) * dx + Math.cos(look) * dy) / long;
      if (dx === 0 || dy === 0) score += 10;
      // The way to this corner brushes a wall.
      else if (walled(dx, 0) || walled(0, dy)) score -= 10;
      if (!best || score > best.score) best = {dx, dy, score};
    }
  }
  if (!best) return null;
  const long = Math.hypot(best.dx, best.dy);
  const ux = best.dx / long;
  const uy = best.dy / long;
  const cx = tx + 0.5;
  const cy = ty + 0.5;
  // From the middle of the tile to its edge, or to its corner.
  const edge = 0.5 * long;
  let shore = edge;
  for (let t = 0; t <= edge + MOST_PAST_EDGE; t += STEP) {
    if (heightAt(map, cx + ux * t, cy + uy * t) <= WATER_SURFACE) {
      shore = t;
      break;
    }
    shore = t;
  }
  const far = Math.max(0, shore - DRY);
  return {
    x: cx + ux * far,
    y: cy + uy * far,
    heading: Math.atan2(ux, uy),
  };
}

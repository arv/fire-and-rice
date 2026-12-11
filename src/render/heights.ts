/**
 * The shape of the ground as drawn. The sim gives one height a tile; the mesh
 * has one at each tile corner, the mean of the tiles around it, and two
 * triangles a tile. Everything that stands on the ground, and picking, asks
 * here, so that they agree with what is on screen.
 */
import {WATER_LEVEL, type MapView} from '../sim/map.ts';

/** The height the sheet of water is drawn at. */
export const WATER_SURFACE = WATER_LEVEL * 0.55;

export type HeightMap = Pick<MapView, 'size' | 'height'>;

/**
 * Where a ford is drawn as the river running on over it (fords.ts): the
 * sim's ground there is flat land. The view lays the river's bed in, a
 * shallow one a person wades. By map, as a mask over its tiles: a map has
 * none until the view is told.
 */
const FORD_WATER = new WeakMap<HeightMap, Uint8Array>();

/** The bed of a ford as it is walked on, and as the water's colour reads
 * it (art/water.ts), which is deeper: a ford drawn as shallow as it is
 * waded would show no water at all. */
export const FORD_BED = WATER_SURFACE - 0.09;
export const FORD_SEEN = WATER_SURFACE - 0.19;

/** Draw the tiles of the mask as water over a shallow bed; null for none. */
export function setFordWater(map: HeightMap, mask: Uint8Array | null): void {
  if (mask) FORD_WATER.set(map, mask);
  else FORD_WATER.delete(map);
}

/** Whether a tile is drawn as the river over a ford. */
export function fordWater(map: HeightMap, idx: number): boolean {
  return FORD_WATER.get(map)?.[idx] === 1;
}

/** The height a tile is drawn at. */
export function tileHeight(map: HeightMap, idx: number): number {
  return fordWater(map, idx) ? FORD_BED : map.height[idx]!;
}

/** The height of the corner at (x, y), which up to four tiles share. With
 * `ford`, a ford's bed is the one the water's colour reads. */
export function cornerHeight(
  map: HeightMap,
  x: number,
  y: number,
  ford = FORD_BED,
): number {
  const {size, height} = map;
  const mask = FORD_WATER.get(map);
  let sum = 0;
  let n = 0;
  for (let ty = y - 1; ty <= y; ty++) {
    for (let tx = x - 1; tx <= x; tx++) {
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
      const i = ty * size + tx;
      sum += mask?.[i] === 1 ? ford : height[i]!;
      n++;
    }
  }
  return n === 0 ? 0 : sum / n;
}

/** The drawn height under a point, in tiles. Off the grid it is clamped. */
export function heightAt(map: HeightMap, x: number, y: number): number {
  const max = map.size - 1e-4;
  const cx = x < 0 ? 0 : x > max ? max : x;
  const cy = y < 0 ? 0 : y > max ? max : y;
  const tx = Math.floor(cx);
  const ty = Math.floor(cy);
  const fx = cx - tx;
  const fy = cy - ty;
  const h10 = cornerHeight(map, tx + 1, ty);
  const h01 = cornerHeight(map, tx, ty + 1);
  // The tile is split along the diagonal from (1, 0) to (0, 1).
  if (fx + fy <= 1) {
    const h00 = cornerHeight(map, tx, ty);
    return h00 + (h10 - h00) * fx + (h01 - h00) * fy;
  }
  const h11 = cornerHeight(map, tx + 1, ty + 1);
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fy);
}

/** The highest and lowest the ground is drawn anywhere. */
export function heightRange(map: HeightMap): {low: number; high: number} {
  let low = 0;
  let high = 0;
  for (const h of map.height) {
    if (h < low) low = h;
    if (h > high) high = h;
  }
  return {low, high};
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Where a ray first meets the ground, in map coordinates (`y` is the map's
 * y, three's z). Marches down through the ground's height range, then
 * halves the step that went under. Null if it never does, or only off the
 * grid.
 */
export function rayGround(
  map: HeightMap,
  origin: Vec3,
  dir: Vec3,
  range: {low: number; high: number},
): {x: number; y: number} | null {
  if (dir.y >= -1e-6) return null;
  const from = Math.max(0, (range.high + 0.1 - origin.y) / dir.y);
  const to = (range.low - 0.1 - origin.y) / dir.y;
  const above = (t: number): number =>
    origin.y +
    dir.y * t -
    heightAt(map, origin.x + dir.x * t, origin.z + dir.z * t);
  const step = 0.2 / Math.hypot(dir.x, dir.y, dir.z);
  let a = from;
  for (let b = from + step; ; b += step) {
    const end = Math.min(b, to);
    if (above(end) <= 0) {
      let lo = a;
      let hi = end;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (above(mid) <= 0) hi = mid;
        else lo = mid;
      }
      const x = origin.x + dir.x * hi;
      const y = origin.z + dir.z * hi;
      return x >= 0 && y >= 0 && x < map.size && y < map.size ? {x, y} : null;
    }
    if (end >= to) return null;
    a = end;
  }
}

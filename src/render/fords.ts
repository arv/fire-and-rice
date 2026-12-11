/**
 * Where the rivers are forded. The sim has no fords: the map generator lays
 * flat land across a river there (sim/mapGen.ts), so that the river is cut
 * in two by a strip of dry grass. The view finds those strips from the map
 * alone and draws the river unbroken over them, with a bridge across
 * (bridge.ts). The sim hears none of it.
 *
 * A ford is open land that lies across a river: looking along the river's
 * line from a tile of it, there is fresh water a few tiles on at either end,
 * and none beside it. Lengths are in tiles.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';

/** What the search reads of the map. */
export type FordMap = Pick<MapView, 'size' | 'terrain' | 'sea'>;

export interface Vec {
  x: number;
  y: number;
}

export interface Ford {
  /** The middle of the ford, on the river's line. */
  x: number;
  y: number;
  /** Which way is across the river, a unit vector: the way a bridge runs. */
  across: Vec;
  /** Which way the river runs, square to `across`. */
  along: Vec;
  /** How far it is across the river, bank to bank: the length of a bridge's
   * span. */
  length: number;
  /** How far the strip runs along the river: the room for walkers beside a
   * bridge. */
  width: number;
  /** The tiles the river would run over, in map order. */
  tiles: readonly number[];
}

/** The directions tried, in all of a half turn. A ray runs both ways. */
const DIRECTIONS = 24;
/** The steps a ray is marched in, and how far it goes each way. */
const STEP = 0.25;
const REACH = 4;
/** How long a strip of land between the water at its two ends may be, and
 * how short: a single tile between two pools is no ford. */
const LONGEST = 7;
const SHORTEST = 2.5;
/** How far on the water goes, in line, beyond where it is first met. */
const RUNS_ON = 2;
/** How far beyond the ford's ends the river is measured, and how wide a band
 * of it is taken. */
const BEYOND = 3;
const BAND = 2.6;

const AXES: readonly Vec[] = Array.from({length: DIRECTIONS}, (_, k) => ({
  x: Math.cos((k / DIRECTIONS) * Math.PI),
  y: Math.sin((k / DIRECTIONS) * Math.PI),
}));

/** Ground a river can be crossed on: not a hill, a wood or a mountain, where
 * a river runs out of the massif. */
function open(terrain: number): boolean {
  return terrain === Terrain.flat || terrain === Terrain.wetFlat;
}

/** Fresh water: a river or a pond, not the sea. */
function fresh(map: FordMap, x: number, y: number): boolean {
  if (!inBounds(x, y, map.size)) return false;
  const i = tileIdx(x, y, map.size);
  return map.terrain[i] === Terrain.water && map.sea[i] === 0;
}

/**
 * How far from the point (px, py) the first water is along `way`, each
 * way, over open land: the distance back and the distance on, or null where
 * either runs out of the map, onto other ground or into the sea, or reaches
 * no river in time.
 */
function gapFrom(
  map: FordMap,
  px: number,
  py: number,
  way: Vec,
): [number, number] | null {
  const out: [number, number] = [0, 0];
  for (const [side, sign] of [-1, 1].entries()) {
    let found = 0;
    for (let t = STEP; t <= REACH; t += STEP) {
      const x = Math.floor(px + way.x * sign * t);
      const y = Math.floor(py + way.y * sign * t);
      if (!inBounds(x, y, map.size)) return null;
      const i = tileIdx(x, y, map.size);
      if (map.terrain[i] !== Terrain.water) {
        if (!open(map.terrain[i]!)) return null;
        continue;
      }
      if (map.sea[i] === 1) return null;
      // The river runs on, in line.
      let on = 0;
      for (let more = RUNS_ON / 4; more <= RUNS_ON; more += RUNS_ON / 4) {
        const ax = Math.floor(px + way.x * sign * (t + more));
        const ay = Math.floor(py + way.y * sign * (t + more));
        if (fresh(map, ax, ay)) on++;
      }
      if (on < 3) return null;
      found = t;
      break;
    }
    if (found === 0) return null;
    out[side] = found;
  }
  return out;
}

/** The fords of a map, in map order of their first tile. */
export function findFords(map: FordMap): Ford[] {
  const {size} = map;
  // The tiles of strips of land lying across water, and how well each
  // direction crosses them.
  const strip = new Uint8Array(size * size);
  const votes = new Map<number, Float64Array>();
  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      const i = tileIdx(tx, ty, size);
      if (!open(map.terrain[i]!)) continue;
      for (let k = 0; k < DIRECTIONS; k++) {
        const way = gapFrom(map, tx + 0.5, ty + 0.5, AXES[k]!);
        if (!way) continue;
        const gap = way[0] + way[1];
        if (gap < SHORTEST || gap > LONGEST) continue;
        let v = votes.get(i);
        if (!v) votes.set(i, (v = new Float64Array(DIRECTIONS)));
        // The shorter the gap, the better the line.
        v[k] = 1 / gap;
        strip[i] = 1;
      }
    }
  }

  const fords: Ford[] = [];
  const seen = new Uint8Array(size * size);
  for (let first = 0; first < strip.length; first++) {
    if (!strip[first] || seen[first]) continue;
    const cluster: number[] = [];
    const stack = [first];
    seen[first] = 1;
    while (stack.length > 0) {
      const i = stack.pop()!;
      cluster.push(i);
      const x = i % size;
      const y = (i / size) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!inBounds(x + dx, y + dy, size)) continue;
          const n = tileIdx(x + dx, y + dy, size);
          if (!strip[n] || seen[n]) continue;
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    const ford = shapeOf(map, cluster, votes);
    if (ford) fords.push(ford);
  }
  return fords;
}

/** One cluster of strip tiles as a ford, or null if it is no river's. */
function shapeOf(
  map: FordMap,
  cluster: readonly number[],
  votes: ReadonlyMap<number, Float64Array>,
): Ford | null {
  const {size} = map;
  const total = new Float64Array(DIRECTIONS);
  let mx = 0;
  let my = 0;
  for (const i of cluster) {
    const v = votes.get(i)!;
    for (let k = 0; k < DIRECTIONS; k++) total[k]! += v[k]!;
    mx += (i % size) + 0.5;
    my += ((i / size) | 0) + 0.5;
  }
  mx /= cluster.length;
  my /= cluster.length;
  let best = 0;
  for (let k = 1; k < DIRECTIONS; k++) if (total[k]! > total[best]!) best = k;
  const rough = AXES[best]!;

  // The river's line: through the middles of the water beyond its two ends.
  const ends: Vec[] = [];
  for (const sign of [-1, 1]) {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let y = Math.floor(my - 12); y <= Math.ceil(my + 12); y++) {
      for (let x = Math.floor(mx - 12); x <= Math.ceil(mx + 12); x++) {
        if (!fresh(map, x, y)) continue;
        const dx = x + 0.5 - mx;
        const dy = y + 0.5 - my;
        const at = (dx * rough.x + dy * rough.y) * sign;
        const off = Math.abs(dx * rough.y - dy * rough.x);
        if (at < 1 || at > LONGEST / 2 + BEYOND || off > BAND) continue;
        sx += x + 0.5;
        sy += y + 0.5;
        n++;
      }
    }
    if (n === 0) return null;
    ends.push({x: sx / n, y: sy / n});
  }
  const [a, b] = ends as [Vec, Vec];
  const run = Math.hypot(b.x - a.x, b.y - a.y);
  if (run < 1e-6) return null;
  const along = {x: (b.x - a.x) / run, y: (b.y - a.y) / run};
  // Square to the line, and turned to face down the map, so that the same
  // ford always has the same side.
  let across = {x: -along.y, y: along.x};
  if (across.y < 0 || (across.y === 0 && across.x < 0)) {
    across = {x: -across.x, y: -across.y};
  }

  // The middle of the strip, on the line between the two ends of the river.
  const lean = (mx - a.x) * along.x + (my - a.y) * along.y;
  let x = a.x + along.x * lean;
  let y = a.y + along.y * lean;
  const gap = gapFrom(map, x, y, along);
  if (!gap) return null;
  const width = gap[0] + gap[1];
  if (width < SHORTEST || width > LONGEST) return null;
  x += along.x * ((gap[1] - gap[0]) / 2);
  y += along.y * ((gap[1] - gap[0]) / 2);

  // A ford takes the river's whole width. Where water runs on beside the
  // land, to either side, it is a notch in a bank where the river wanders.
  // The river's width is what is measured of it beyond the ends.
  let water = 0;
  for (let ty = Math.floor(y - 12); ty <= Math.ceil(y + 12); ty++) {
    for (let tx = Math.floor(x - 12); tx <= Math.ceil(x + 12); tx++) {
      if (!fresh(map, tx, ty)) continue;
      const dx = tx + 0.5 - x;
      const dy = ty + 0.5 - y;
      const at = Math.abs(dx * along.x + dy * along.y) - width / 2;
      if (at < 0 || at >= BEYOND) continue;
      if (Math.abs(dx * across.x + dy * across.y) <= BAND) water++;
    }
  }
  const length = water / (2 * BEYOND);
  if (length < 2) return null;
  for (const t of [1, 1.5, 2, 2.5]) {
    for (const sign of [-1, 1]) {
      const reach = t + length / 2;
      const sx = Math.floor(x + across.x * sign * reach);
      const sy = Math.floor(y + across.y * sign * reach);
      if (fresh(map, sx, sy)) return null;
    }
  }

  // The tiles the river would run over: the land of its width between.
  const tiles: number[] = [];
  const room = Math.ceil((width + length) / 2) + 1;
  for (let ty = Math.floor(y - room); ty <= Math.ceil(y + room); ty++) {
    for (let tx = Math.floor(x - room); tx <= Math.ceil(x + room); tx++) {
      if (!inBounds(tx, ty, size)) continue;
      const i = tileIdx(tx, ty, size);
      if (!open(map.terrain[i]!)) continue;
      const dx = tx + 0.5 - x;
      const dy = ty + 0.5 - y;
      if (
        Math.abs(dx * along.x + dy * along.y) <= width / 2 &&
        Math.abs(dx * across.x + dy * across.y) <= length / 2
      ) {
        tiles.push(i);
      }
    }
  }
  if (tiles.length === 0) return null;
  return {x, y, across, along, length, width, tiles};
}

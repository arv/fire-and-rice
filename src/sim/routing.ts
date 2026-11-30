/**
 * Travel time: how long a walk takes over the ground as it is paved, which is
 * what logistics matches on and what carriers follow.
 *
 * A *field* holds the walking cost from every tile to one target tile, found
 * by a Dijkstra run backwards from the target. One field answers every
 * question about its target: how far any carrier or building is from it, and
 * which way to step from anywhere to get there. Fields live in derived(), so
 * they obey its rule: what is read must equal what a fresh build from saved
 * state would give. A field is a pure function of the walking costs, so
 * dropping or keeping one changes speed, never behaviour.
 *
 * Roads count in the cost, trails do not: a trail speeds a walker up
 * (path.ts) but moves nobody's route, so trails wear in along the routes
 * already walked, and the grass changing under foot throws no field away.
 */
import {tileCount} from '../shared/grid.ts';
import {
  PATH_SPEED,
  STEP_COST_DIAGONAL,
  STEP_COST_ORTHOGONAL,
} from './defs/roads.ts';
import {TICKS_PER_SECOND} from './defs/time.ts';
import {WALK_SPEED} from './defs/units.ts';
import * as PathLevel from './ids/pathLevelEnum.ts';
import type {GameMap} from './map.ts';
import {tileSpeed} from './path.ts';
import {derived, type World} from './world.ts';

/** "Cannot get there" in a field. */
export const UNREACHABLE = 0xffff;

/** A walking cost from every tile to the field's target. */
export type Field = Uint16Array;

/** Neighbour offsets, in the order findPath looks, so ties break alike. */
const DX = [-1, 0, 1, -1, 1, -1, 0, 1];
const DY = [-1, -1, -1, 0, 0, 1, 1, 1];

interface Routing {
  /** The map revision `ortho` was built at. */
  revision: number;
  /** Cost of stepping onto each tile, straight and diagonally; 0 = blocked. */
  ortho: Uint8Array;
  diag: Uint8Array;
  fields: Map<number, Field>;
  /** Which connected region each walkable tile is in (0 = blocked), filled
   * in when first asked. */
  regions: Int32Array | null;
}

function costsOf(map: GameMap): {ortho: Uint8Array; diag: Uint8Array} {
  const tiles = tileCount(map.size);
  const ortho = new Uint8Array(tiles);
  const diag = new Uint8Array(tiles);
  for (let i = 0; i < tiles; i++) {
    if (map.blocked[i]) continue;
    let speed = tileSpeed(map, i);
    if (map.pathLevel[i] === PathLevel.trail) {
      speed /= PATH_SPEED[PathLevel.trail]!;
    }
    ortho[i] = Math.min(
      255,
      Math.max(1, Math.round(STEP_COST_ORTHOGONAL / speed)),
    );
    diag[i] = Math.min(
      255,
      Math.max(1, Math.round(STEP_COST_DIAGONAL / speed)),
    );
  }
  return {ortho, diag};
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The cache, brought up to date with the map: a change that moves no walking
 * cost (a felled sapling, a repainted node) keeps every field. */
function routing(world: World): Routing {
  const cache = derived<Routing>(world, 'routing', () => ({
    revision: world.mapRevision,
    ...costsOf(world.map),
    fields: new Map(),
    regions: null,
  }));
  if (cache.revision !== world.mapRevision) {
    const next = costsOf(world.map);
    if (!sameBytes(next.ortho, cache.ortho)) {
      cache.ortho = next.ortho;
      cache.diag = next.diag;
      cache.fields.clear();
      cache.regions = null;
    }
    cache.revision = world.mapRevision;
  }
  return cache;
}

/** Dijkstra's buckets: a ring wider than the dearest single step. */
const BUCKETS = 256;
const buckets: number[][] = Array.from({length: BUCKETS}, () => []);

/**
 * Search backwards from `target`: the cost at a tile is what walking from it
 * to the target takes, where a step costs what the tile stepped onto costs.
 * Corners are not cut, as in findPath. A blocked tile is never walked onto,
 * so it stays unreachable, but for a target itself.
 */
export function buildField(
  size: number,
  ortho: Uint8Array,
  diag: Uint8Array,
  target: number,
): Field {
  const field = new Uint16Array(size * size).fill(UNREACHABLE);
  if (ortho[target] === 0) return field;
  field[target] = 0;
  buckets[0]!.push(target);
  let queued = 1;
  for (let cost = 0; queued > 0; cost++) {
    const bucket = buckets[cost % BUCKETS]!;
    while (bucket.length > 0) {
      const at = bucket.pop()!;
      queued--;
      if (field[at] !== cost) continue; // a stale entry
      const x = at % size;
      const y = (at / size) | 0;
      for (let n = 0; n < 8; n++) {
        const dx = DX[n]!;
        const dy = DY[n]!;
        const fx = x + dx;
        const fy = y + dy;
        if (fx < 0 || fy < 0 || fx >= size || fy >= size) continue;
        const from = fy * size + fx;
        if (ortho[from] === 0) continue;
        let step: number;
        if (dx !== 0 && dy !== 0) {
          // The walk from `from` to `at` passes these two.
          if (ortho[y * size + fx] === 0 || ortho[fy * size + x] === 0) {
            continue;
          }
          step = diag[at]!;
        } else {
          step = ortho[at]!;
        }
        const total = cost + step;
        if (total >= UNREACHABLE || total >= field[from]!) continue;
        field[from] = total;
        buckets[total % BUCKETS]!.push(from);
        queued++;
      }
    }
  }
  return field;
}

/** The field to `target`, built on first use. */
export function fieldTo(world: World, target: number): Field {
  const cache = routing(world);
  let field = cache.fields.get(target);
  if (!field) {
    field = buildField(world.map.size, cache.ortho, cache.diag, target);
    cache.fields.set(target, field);
  }
  return field;
}

/**
 * The cheapest first step from `at` toward the field's target, or -1 where
 * there is none. Also works from a tile that is itself blocked (a tree grown
 * up under a walker).
 */
function stepDown(
  size: number,
  ortho: Uint8Array,
  diag: Uint8Array,
  field: Field,
  at: number,
): number {
  const x = at % size;
  const y = (at / size) | 0;
  let best = -1;
  let bestTotal = Infinity;
  for (let n = 0; n < 8; n++) {
    const dx = DX[n]!;
    const dy = DY[n]!;
    const tx = x + dx;
    const ty = y + dy;
    if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
    const to = ty * size + tx;
    if (field[to] === UNREACHABLE) continue;
    const slant = dx !== 0 && dy !== 0;
    if (slant && (ortho[y * size + tx] === 0 || ortho[ty * size + x] === 0)) {
      continue;
    }
    const total = field[to]! + (slant ? diag[to]! : ortho[to]!);
    if (total < bestTotal) {
      bestTotal = total;
      best = to;
    }
  }
  return best;
}

/**
 * The walk from tile `from` to tile `target` as tile indices without the
 * start, or null if there is no way. The same walk findPath would price, read
 * off the target's field without searching again.
 */
export function routeTo(
  world: World,
  from: number,
  target: number,
): number[] | null {
  if (from === target) return [];
  const field = fieldTo(world, target);
  const {ortho, diag} = routing(world);
  const {size} = world.map;
  const out: number[] = [];
  let at = from;
  while (at !== target) {
    const next = stepDown(size, ortho, diag, field, at);
    // From a blocked start the first step may climb; after that every step
    // goes down.
    if (next < 0 || (out.length > 0 && field[next]! >= field[at]!)) return null;
    out.push(next);
    at = next;
  }
  return out;
}

/** The walking cost from `from` to `target`, or UNREACHABLE. A walker on a
 * blocked tile is measured from its best way off it. */
export function travelCost(world: World, from: number, target: number): number {
  const field = fieldTo(world, target);
  if (field[from] !== UNREACHABLE) return field[from]!;
  const {ortho, diag} = routing(world);
  if (ortho[from] !== 0) return UNREACHABLE;
  const next = stepDown(world.map.size, ortho, diag, field, from);
  return next < 0
    ? UNREACHABLE
    : Math.min(UNREACHABLE - 1, field[next]! + ortho[next]!);
}

/** Label each walkable tile with its region, by the steps a walker can
 * take (no corner cutting, so straight neighbours decide it). */
function labelRegions(size: number, ortho: Uint8Array): Int32Array {
  const regions = new Int32Array(size * size);
  const open: number[] = [];
  let label = 0;
  for (let start = 0; start < regions.length; start++) {
    if (ortho[start] === 0 || regions[start] !== 0) continue;
    regions[start] = ++label;
    open.push(start);
    while (open.length > 0) {
      const at = open.pop()!;
      const x = at % size;
      for (const to of [
        x > 0 ? at - 1 : -1,
        x < size - 1 ? at + 1 : -1,
        at - size,
        at + size,
      ]) {
        if (to < 0 || to >= regions.length) continue;
        if (ortho[to] === 0 || regions[to] !== 0) continue;
        regions[to] = label;
        open.push(to);
      }
    }
  }
  return regions;
}

/** Whether there is any way between two walkable tiles. Far cheaper than a
 * field, for questions that do not ask how far. */
export function connected(world: World, a: number, b: number): boolean {
  const cache = routing(world);
  cache.regions ??= labelRegions(world.map.size, cache.ortho);
  return cache.regions[a] !== 0 && cache.regions[a] === cache.regions[b];
}

/** Roughly how long a settler takes to walk a cost, in ticks. */
export function costToTicks(cost: number): number {
  return Math.round(
    (cost / STEP_COST_ORTHOGONAL / WALK_SPEED) * TICKS_PER_SECOND,
  );
}

/**
 * The sea as boats use it: which side of a harbour faces it, where its boat
 * lies, and the way over salt water from one berth to another. Boats sail
 * salt water only (map.sea), never rivers or lakes.
 *
 * A *field* holds the sailing cost from every sea tile to one berth. Neither
 * the terrain nor the sea changes during a match, so a field stays good for
 * the life of the world and is still what a fresh build would give
 * (world.ts, derived()). The costs are those of walking flat ground
 * (defs/trails.ts), so that the two can be compared.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import {STEP_COST_DIAGONAL, STEP_COST_ORTHOGONAL} from './defs/trails.ts';
import {
  FACE_EAST,
  FACE_NORTH,
  FACE_SOUTH,
  FACE_WEST,
  type Facing,
  type Footprint,
} from './footprint.ts';
import {isCoast, type MapView} from './map.ts';
import {derived, type World} from './world.ts';

/** "No way by sea" in a field. */
export const NO_WAY = 0xffffffff;

/** The tiles just outside one side of a footprint, from the middle out. */
function sideTiles(f: Footprint, side: Facing): [number, number][] {
  const out: [number, number][] = [];
  const mid = Math.floor(f.side / 2);
  for (let off = 0; off <= f.side; off++) {
    for (const i of off === 0 ? [mid] : [mid - off, mid + off]) {
      // One past each end takes in the corners.
      if (i < -1 || i > f.side) continue;
      if (side === FACE_SOUTH) out.push([f.x + i, f.y + f.side]);
      else if (side === FACE_NORTH) out.push([f.x + i, f.y - 1]);
      else if (side === FACE_WEST) out.push([f.x - 1, f.y + i]);
      else out.push([f.x + f.side, f.y + i]);
    }
  }
  return out;
}

function seaTilesOn(map: MapView, f: Footprint, side: Facing): number[] {
  const out: number[] = [];
  for (const [x, y] of sideTiles(f, side)) {
    if (!inBounds(x, y, map.size)) continue;
    const idx = tileIdx(x, y, map.size);
    if (isCoast(map, idx)) out.push(idx);
  }
  return out;
}

/** The side of a footprint with the most sea along it, or null with none. */
export function seaSide(map: MapView, f: Footprint): Facing | null {
  let best: Facing | null = null;
  let most = 0;
  for (const side of [FACE_SOUTH, FACE_WEST, FACE_NORTH, FACE_EAST] as const) {
    const n = seaTilesOn(map, f, side).length;
    if (n > most) {
      best = side;
      most = n;
    }
  }
  return best;
}

/** Where a boat lies at a harbour: the sea tile beside it nearest the middle
 * of its sea side, or -1 on a map that has taken the sea away. */
export function berthOf(map: MapView, f: Footprint): number {
  const side = seaSide(map, f);
  return side === null ? -1 : seaTilesOn(map, f, side)[0]!;
}

const DX = [0, -1, 1, 0, -1, 1, -1, 1];
const DY = [-1, 0, 0, 1, -1, -1, 1, 1];

/** The sea tiles one step from `idx`, with what the step costs. No corner
 * is cut: a diagonal needs both tiles beside it to be sea. */
function forEachSeaStep(
  map: MapView,
  idx: number,
  visit: (next: number, cost: number) => void,
): void {
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  for (let d = 0; d < 8; d++) {
    const nx = x + DX[d]!;
    const ny = y + DY[d]!;
    if (!inBounds(nx, ny, map.size)) continue;
    const next = tileIdx(nx, ny, map.size);
    if (!isCoast(map, next)) continue;
    const aslant = d >= 4;
    if (
      aslant &&
      !(
        isCoast(map, tileIdx(nx, y, map.size)) &&
        isCoast(map, tileIdx(x, ny, map.size))
      )
    ) {
      continue;
    }
    visit(next, aslant ? STEP_COST_DIAGONAL : STEP_COST_ORTHOGONAL);
  }
}

function buildField(map: MapView, target: number): Uint32Array {
  const field = new Uint32Array(map.size * map.size).fill(NO_WAY);
  field[target] = 0;
  // A bucket per cost: the steps are small whole numbers.
  const buckets: number[][] = [[target]];
  for (let cost = 0; cost < buckets.length; cost++) {
    for (const idx of buckets[cost] ?? []) {
      if (field[idx] !== cost) continue;
      forEachSeaStep(map, idx, (next, step) => {
        if (cost + step >= field[next]!) return;
        field[next] = cost + step;
        (buckets[cost + step] ??= []).push(next);
      });
    }
  }
  return field;
}

function fieldTo(world: World, berth: number): Uint32Array {
  const fields = derived(world, 'sea', () => new Map<number, Uint32Array>());
  let field = fields.get(berth);
  if (!field) fields.set(berth, (field = buildField(world.map, berth)));
  return field;
}

/** The sailing cost from one sea tile to a berth, or NO_WAY. */
export function sailCost(world: World, from: number, berth: number): number {
  return fieldTo(world, berth)[from]!;
}

/** The tiles to sail over from a sea tile to a berth, ending on it, or null
 * if the two are not joined. */
export function seaRoute(
  world: World,
  from: number,
  berth: number,
): number[] | null {
  const field = fieldTo(world, berth);
  if (field[from] === NO_WAY) return null;
  const route: number[] = [];
  let at = from;
  while (at !== berth) {
    let best = at;
    forEachSeaStep(world.map, at, (next, step) => {
      if (best === at && field[next]! + step === field[at]) best = next;
    });
    if (best === at) return null;
    at = best;
    route.push(at);
  }
  return route;
}

/**
 * The way a boat goes to fetch something from over the sea: the tiles from a
 * berth as far out as `range` of sailing allows, and of the ends that far the
 * one nearest the edge of the map. Empty with nowhere to go.
 */
export function offingRoute(
  world: World,
  berth: number,
  range: number,
): readonly number[] {
  const routes = derived(
    world,
    `offing:${range}`,
    () => new Map<number, number[]>(),
  );
  const known = routes.get(berth);
  if (known) return known;
  const {size} = world.map;
  const field = fieldTo(world, berth);
  let far = 0;
  for (const cost of field) if (cost <= range && cost > far) far = cost;
  let end = berth;
  let nearest = Infinity;
  for (let idx = 0; idx < field.length; idx++) {
    const cost = field[idx]!;
    // Ends within one step of the furthest are all as far.
    if (cost > far || cost <= far - STEP_COST_DIAGONAL) continue;
    const x = idx % size;
    const y = (idx / size) | 0;
    const toEdge = Math.min(x, y, size - 1 - x, size - 1 - y);
    if (toEdge < nearest) {
      end = idx;
      nearest = toEdge;
    }
  }
  // Found from the far end, and turned about: sea steps go both ways.
  const back = seaRoute(world, end, berth) ?? [];
  const route = back.length ? [...back.slice(0, -1).reverse(), end] : [];
  routes.set(berth, route);
  return route;
}

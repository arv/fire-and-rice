/**
 * Travel time: how long a walk takes over the ground and its trails, which is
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
 * Worn ground counts for more than it speeds a walker up (ROUTE_PULL), so
 * that routes between neighbouring places join one track instead of wearing
 * their own beside it. Where the ground leaves a choice of equally short
 * ways, a route makes for where it goes (routeTo) and not along the grid
 * first, and routes to one door from the same side of it fall into one
 * line.
 *
 * A trail worn in or grown over moves some walker's cost in nearly every
 * field, and bringing a big town's fields up to date at once would cost most
 * of a tick or more. So a change only replaces the walking costs. Each field
 * remembers the costs it was made for, and is brought up to date when it is
 * next read, which spreads the work over the ticks that read them.
 */
import {tileCount} from '../shared/grid.ts';
import {TICKS_PER_SECOND} from './defs/time.ts';
import {
  PATH_SPEED,
  ROUTE_PULL,
  STEP_COST_DIAGONAL,
  STEP_COST_ORTHOGONAL,
} from './defs/trails.ts';
import {WALK_SPEED} from './defs/units.ts';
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

/** Cost of stepping onto each tile, straight and diagonally; 0 = blocked.
 * Never written to once made: a change makes new ones. */
interface Costs {
  ortho: Uint8Array;
  diag: Uint8Array;
}

/** A field and the costs it is right for. */
interface Held {
  field: Field;
  costs: Costs;
  /** Routing.version at those costs. */
  version: number;
}

interface Routing {
  /** The map revision `costs` was worked out at. */
  revision: number;
  costs: Costs;
  /** How many times a cost has changed. */
  version: number;
  /** What differs between older costs and the ones now, as worked out. */
  changes: Map<Costs, Changes>;
  fields: Map<number, Held>;
  /** Fields built since this cache was: for measuring, not for behaviour. */
  built: number;
  /** Which connected region each walkable tile is in (0 = blocked), filled
   * in when first asked. */
  regions: Int32Array | null;
}

export function costsOf(map: GameMap): Costs {
  const tiles = tileCount(map.size);
  const ortho = new Uint8Array(tiles);
  const diag = new Uint8Array(tiles);
  for (let i = 0; i < tiles; i++) {
    if (map.blocked[i]) continue;
    const level = map.pathLevel[i]!;
    const speed = (tileSpeed(map, i) * ROUTE_PULL[level]!) / PATH_SPEED[level]!;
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

/** Past this many changed tiles at once, starting over is taken to be the
 * cheaper way. A field that has not been read for a pass or two has this
 * many to catch up on, and repairing it still beats building it. */
const MOST_TO_REPAIR = 64;

/** A field this many changes behind has not been read in a long while: it
 * is let go, and so are the old costs it holds on to. */
const MOST_BEHIND = 64;

/** The cache, with the walking costs brought up to date with the map. A
 * change that moves no cost (a repainted node) changes nothing. */
function routing(world: World): Routing {
  const cache = derived<Routing>(world, 'routing', () => ({
    revision: world.mapRevision,
    costs: costsOf(world.map),
    version: 0,
    changes: new Map(),
    fields: new Map(),
    built: 0,
    regions: null,
  }));
  if (cache.revision !== world.mapRevision) {
    cache.revision = world.mapRevision;
    const next = costsOf(world.map);
    if (!sameCosts(cache.costs, next)) {
      cache.costs = next;
      cache.version++;
      cache.changes.clear();
      cache.regions = null;
      for (const [target, held] of cache.fields) {
        if (cache.version - held.version > MOST_BEHIND) {
          cache.fields.delete(target);
        }
      }
    }
  }
  return cache;
}

function sameCosts(a: Costs, b: Costs): boolean {
  for (let i = 0; i < a.ortho.length; i++) {
    // Two grounds can cost the same straight and not aslant.
    if (a.ortho[i] !== b.ortho[i] || a.diag[i] !== b.diag[i]) return false;
  }
  return true;
}

/** What differs between two sets of costs, in the two steps in which a
 * field can be repaired exactly: first the tiles that got dearer (or shut),
 * then those that got cheaper (or opened). */
interface Changes {
  count: number;
  dearer: number[];
  cheaper: number[];
  /** The costs between the two steps. */
  between: Costs;
}

function changesBetween(from: Costs, to: Costs): Changes {
  const dearer: number[] = [];
  const cheaper: number[] = [];
  for (let i = 0; i < to.ortho.length; i++) {
    const ortho = to.ortho[i]!;
    const diag = to.diag[i]!;
    if (ortho === from.ortho[i] && diag === from.diag[i]) continue;
    const up =
      ortho === 0 ||
      (from.ortho[i] !== 0 && (ortho > from.ortho[i]! || diag > from.diag[i]!));
    (up ? dearer : cheaper).push(i);
  }
  const between = {ortho: from.ortho.slice(), diag: from.diag.slice()};
  for (const i of dearer) {
    between.ortho[i] = to.ortho[i]!;
    between.diag[i] = to.diag[i]!;
  }
  return {count: dearer.length + cheaper.length, dearer, cheaper, between};
}

/** Bring a held field up to the costs now. False if it has to be built
 * again. */
function catchUp(
  size: number,
  cache: Routing,
  held: Held,
  target: number,
): boolean {
  if (held.version === cache.version) return true;
  let changes = cache.changes.get(held.costs);
  if (!changes) {
    changes = changesBetween(held.costs, cache.costs);
    cache.changes.set(held.costs, changes);
  }
  if (changes.count > MOST_TO_REPAIR) return false;
  const {field} = held;
  if (!stillHolds(size, changes.between, field, target, changes.dearer)) {
    return false;
  }
  // A field to a tile that was shut holds nothing to grow from.
  if (field[target] !== 0) return false;
  lower(size, cache.costs, field, target, changes.cheaper);
  held.costs = cache.costs;
  held.version = cache.version;
  return true;
}

/** What walking from tile `at` costs by way of its neighbours, at their
 * costs in the field: the least over every step it can take. */
function bySteps(
  size: number,
  {ortho, diag}: Costs,
  field: Field,
  at: number,
): number {
  const next = stepDown(size, ortho, diag, field, at);
  if (next < 0) return UNREACHABLE;
  const slant =
    next % size !== at % size &&
    Math.floor(next / size) !== Math.floor(at / size);
  return Math.min(
    UNREACHABLE,
    field[next]! + (slant ? diag[next]! : ortho[next]!),
  );
}

/** Each tile and the eight around it, once. */
function around(size: number, tiles: readonly number[]): Set<number> {
  const out = new Set<number>();
  for (const at of tiles) {
    out.add(at);
    const x = at % size;
    const y = (at / size) | 0;
    for (let n = 0; n < 8; n++) {
      const tx = x + DX[n]!;
      const ty = y + DY[n]!;
      if (tx >= 0 && ty >= 0 && tx < size && ty < size) {
        out.add(ty * size + tx);
      }
    }
  }
  return out;
}

/**
 * Whether a field is still right after tiles got dearer or shut. Only steps
 * onto those tiles, or past their corners, changed, and only their
 * neighbours take such steps. If every one of them still has a way that
 * costs what the field says, then so, step by step down to the target, has
 * every other tile: nothing could have got cheaper. A shut tile's own entry
 * is struck out.
 */
function stillHolds(
  size: number,
  costs: Costs,
  field: Field,
  target: number,
  dearer: readonly number[],
): boolean {
  for (const at of dearer) {
    if (costs.ortho[at] !== 0) continue;
    if (at === target) return false;
    field[at] = UNREACHABLE;
  }
  for (const at of around(size, dearer)) {
    if (at === target || field[at] === UNREACHABLE) continue;
    if (bySteps(size, costs, field, at) !== field[at]) return false;
  }
  return true;
}

/**
 * Repair a field after tiles got cheaper or opened: costs can only have
 * fallen. Start with the tiles whose steps changed, then follow every fall
 * outwards until nothing improves.
 */
function lower(
  size: number,
  costs: Costs,
  field: Field,
  target: number,
  cheaper: readonly number[],
): void {
  if (cheaper.length === 0) return;
  const {ortho} = costs;
  const open: number[] = [];
  const relax = (at: number): void => {
    if (at === target || ortho[at] === 0) return;
    const best = bySteps(size, costs, field, at);
    if (best < field[at]!) {
      field[at] = best;
      open.push(at);
    }
  };
  const seeds = [...around(size, cheaper)];
  // The changed tiles first, so their neighbours may go through them.
  for (const at of cheaper) relax(at);
  for (const at of seeds) relax(at);
  // First in, first out, so a fall spreads outward roughly in cost order.
  for (let head = 0; head < open.length; head++) {
    // Whoever can step onto this tile may now do better by doing so.
    offer(size, costs, field, open[head]!, open);
  }
}

/** Let every tile that can step onto `onto` take that step if it is cheaper
 * than what it has, queueing those that do. */
function offer(
  size: number,
  {ortho, diag}: Costs,
  field: Field,
  onto: number,
  open: number[],
): void {
  const x = onto % size;
  const y = (onto / size) | 0;
  for (let n = 0; n < 8; n++) {
    const dx = DX[n]!;
    const dy = DY[n]!;
    const fx = x + dx;
    const fy = y + dy;
    if (fx < 0 || fy < 0 || fx >= size || fy >= size) continue;
    const from = fy * size + fx;
    if (ortho[from] === 0) continue;
    const slant = dx !== 0 && dy !== 0;
    if (slant && (ortho[y * size + fx] === 0 || ortho[fy * size + x] === 0)) {
      continue;
    }
    const total = field[onto]! + (slant ? diag[onto]! : ortho[onto]!);
    if (total >= field[from]!) continue;
    field[from] = total;
    open.push(from);
  }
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
  const {size} = world.map;
  let held = cache.fields.get(target);
  if (!held || !catchUp(size, cache, held, target)) {
    const {costs, version} = cache;
    const field = buildField(size, costs.ortho, costs.diag, target);
    held = {field, costs, version};
    cache.fields.set(target, held);
    cache.built++;
  }
  return held.field;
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
 *
 * On open ground many walks cost the same: any order of the same straight
 * and slanting steps. Of those this takes, at each tile, the step that keeps
 * nearest the straight line from that tile to the target, and where two are
 * as near, the lower tile. The choice hangs on the tile and the target
 * alone, so everybody bound for one door falls into the same lines however
 * they started, and wears one track. A walk is then straight along the grid
 * while the target lies nearly ahead, and comes in to it on a slope of one
 * in two: it bends by 27 degrees where taking the slanting steps first
 * bends by 45. (The straight line from the start itself would bend less
 * still, but every start would then have a line of its own, and the wear
 * spread out between them: tried, and it gave a web of faint tracks.)
 */
export function routeTo(
  world: World,
  from: number,
  target: number,
): number[] | null {
  if (from === target) return [];
  const field = fieldTo(world, target);
  const {ortho, diag} = routing(world).costs;
  const {size} = world.map;
  const targetX = target % size;
  const targetY = (target / size) | 0;
  const out: number[] = [];
  let at = from;
  while (at !== target) {
    const x = at % size;
    const y = (at / size) | 0;
    let next = -1;
    let least = Infinity;
    let nearest = Infinity;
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
      if (total > least) continue;
      // Twice the area of the triangle the tile makes with the line: how
      // far off the line it is, in whole numbers.
      const off = Math.abs(dx * (targetY - y) - dy * (targetX - x));
      if (total < least || off < nearest) {
        least = total;
        nearest = off;
        next = to;
      }
    }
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
  const {ortho, diag} = routing(world).costs;
  if (ortho[from] !== 0) return UNREACHABLE;
  const next = stepDown(world.map.size, ortho, diag, field, from);
  return next < 0
    ? UNREACHABLE
    : Math.min(UNREACHABLE - 1, field[next]! + ortho[next]!);
}

/** The tiles a straight step from `at` leads to, or -1 past the grid's
 * edge. Walkers cut no corners, so these steps alone decide what is joined
 * to what. */
function straight(size: number, at: number): number[] {
  const x = at % size;
  return [
    x > 0 ? at - 1 : -1,
    x < size - 1 ? at + 1 : -1,
    at >= size ? at - size : -1,
    at < size * (size - 1) ? at + size : -1,
  ];
}

/** Label each walkable tile with its region, by the steps a walker can
 * take. */
function labelRegions(size: number, ortho: Uint8Array): Int32Array {
  const regions = new Int32Array(size * size);
  const open: number[] = [];
  let label = 0;
  for (let start = 0; start < regions.length; start++) {
    if (ortho[start] === 0 || regions[start] !== 0) continue;
    regions[start] = ++label;
    open.push(start);
    while (open.length > 0) {
      for (const to of straight(size, open.pop()!)) {
        if (to < 0 || ortho[to] === 0 || regions[to] !== 0) continue;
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
  cache.regions ??= labelRegions(world.map.size, cache.costs.ortho);
  return cache.regions[a] !== 0 && cache.regions[a] === cache.regions[b];
}

/**
 * Where a walker could get to from any of `starts` with the tiles of `shut`
 * closed, as they will be once a building stands on them: 1 for each tile
 * that can be walked to. `connected` knows the ground only as it is, and a
 * building may stand on the one way to its own door.
 */
export function reachWithout(
  world: World,
  starts: readonly number[],
  shut: readonly number[],
): Uint8Array {
  const {ortho} = routing(world).costs;
  const {size} = world.map;
  const reached = new Uint8Array(ortho.length);
  // Marked as walked already, so that nothing steps onto them.
  for (const at of shut) reached[at] = 1;
  const open: number[] = [];
  const walk = (to: number): void => {
    if (to < 0 || ortho[to] === 0 || reached[to] !== 0) return;
    reached[to] = 1;
    open.push(to);
  };
  for (const at of starts) walk(at);
  while (open.length > 0) straight(size, open.pop()!).forEach(walk);
  for (const at of shut) reached[at] = 0;
  return reached;
}

/** How many fields are held, and how many have been built: to measure by. */
export function fieldCounts(world: World): {held: number; built: number} {
  const {fields, built} = routing(world);
  return {held: fields.size, built};
}

/** Roughly how long a settler takes to walk a cost, in ticks. */
export function costToTicks(cost: number): number {
  return Math.round(
    (cost / STEP_COST_ORTHOGONAL / WALK_SPEED) * TICKS_PER_SECOND,
  );
}

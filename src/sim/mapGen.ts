/**
 * The map generator: an island with a massif in the middle, a river between
 * each pair of neighbouring seats, and the same home for everyone. Task 1A
 * owns it; its numbers are in defs/mapGen.ts.
 *
 * Fairness comes from drawing one sector and turning it. The map is cut into
 * one sector a seat, and a tile's ground depends only on where it lies
 * within its sector: (a, b), `a` out from the middle towards the sector's
 * headquarters and `b` across. With 2 or 4 seats the turns are quarter
 * turns, which the square grid takes exactly, so the sectors are identical
 * tile for tile. With 3 they are as close as the grid allows. Resources are
 * handed out by count, so those are equal for any number of seats.
 */
import {marginFor, tileIdx} from '../shared/grid.ts';
import {clamp, exactDist, hash2, lerp} from '../shared/math.ts';
import type {Rng} from '../shared/rng.ts';
import * as Gen from './defs/mapGen.ts';
import {
  LAND_HEIGHT,
  MAX_HEIGHT,
  MOUNTAIN_HEIGHT,
  nodeDef,
  nodeFits,
} from './defs/terrain.ts';
import {HOME_LAYOUTS, type HomeLayout} from './defs/variety.ts';
import * as Node from './ids/nodeIdEnum.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import type {NodeId} from './ids/types.ts';
import {
  blankMap,
  inPlayArea,
  recomputeBlocked,
  type GameMap,
  type StartSpot,
} from './map.ts';

/** The most seats a map is made for. */
export const MAX_SEATS = 4;

interface Vec {
  x: number;
  y: number;
}

const ROOT_HALF = Math.SQRT1_2;
const SIN60 = Math.sqrt(3) / 2;

/** The way from the middle to each seat's headquarters, in seat order. Two
 * and four seats sit in the corners, facing each other across the middle. */
function seatAxes(folds: number): Vec[] {
  const nw = {x: -ROOT_HALF, y: -ROOT_HALF};
  const se = {x: ROOT_HALF, y: ROOT_HALF};
  const ne = {x: ROOT_HALF, y: -ROOT_HALF};
  const sw = {x: -ROOT_HALF, y: ROOT_HALF};
  if (folds === 2) return [nw, se];
  if (folds === 4) return [nw, se, ne, sw];
  return [
    {x: 0, y: -1},
    {x: SIN60, y: 0.5},
    {x: -SIN60, y: 0.5},
  ];
}

/** Half a sector's angle, as (cos, sin): the direction of its two edges. */
const SECTOR_EDGE: Readonly<Record<number, Vec>> = {
  2: {x: 0, y: 1},
  3: {x: 0.5, y: SIN60},
  4: {x: ROOT_HALF, y: ROOT_HALF},
};

/** Where a tile lies within its sector. */
interface Local {
  seat: number;
  a: number;
  b: number;
}

function localOf(axes: readonly Vec[], dx: number, dy: number): Local {
  let best: Local = {seat: 0, a: -Infinity, b: 0};
  axes.forEach((axis, seat) => {
    const a = dx * axis.x + dy * axis.y;
    const b = dy * axis.x - dx * axis.y;
    // On a line between two sectors the one it lies clockwise of has it,
    // which is the same rule after any turn.
    const tied = Math.abs(a - best.a) < 1e-9;
    if (tied ? b > best.b : a > best.a) best = {seat, a, b};
  });
  return best;
}

/** Smooth noise in [0, 1) over the plane, a lattice every `scale` tiles. */
function noise(x: number, y: number, scale: number, salt: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const at = (i: number, j: number): number => hash2(i + salt, j - salt * 7);
  return lerp(
    lerp(at(x0, y0), at(x0 + 1, y0), sx),
    lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), sx),
    sy,
  );
}

/**
 * What a rise is multiplied by at a spot, about 1 either way: smooth noise in
 * octaves, each half as wide and half as strong as the one before. It is
 * summed over the spot's turns into every sector, so it runs on across the
 * lines between sectors, which cut through the massif, and still comes out
 * the same in each: every sum starts from the spot's own sector. The root
 * keeps the hills as uneven however many seats there are.
 */
function relief(plan: Plan, axes: readonly Vec[], at: Local): number {
  const first = axes[0]!;
  let sum = 0;
  for (const axis of axes) {
    // The turn from the first seat to this one.
    const cos = first.x * axis.x + first.y * axis.y;
    const sin = first.x * axis.y - first.y * axis.x;
    const a = at.a * cos - at.b * sin;
    const b = at.a * sin + at.b * cos;
    let scale = Gen.RELIEF_SCALE;
    let weight = 1;
    for (let octave = 0; octave < Gen.RELIEF_OCTAVES; octave++) {
      sum += (noise(a, b, scale, plan.salt + 37 + octave) - 0.5) * weight;
      scale /= 2;
      weight /= 2;
    }
  }
  return 1 + (sum * Gen.RELIEF) / Math.sqrt(axes.length);
}

/** A scatter value for one spot of a sector, the same in every sector. */
function scatter(at: Local, salt: number): number {
  return hash2(Math.round(at.a * 4) + salt, Math.round(at.b * 4) - salt);
}

function seatDistance(play: number, folds: number): number {
  return play * Gen.START_DISTANCE[folds]!;
}

/**
 * Where the seats' headquarters go on a generated map. Public knowledge — a
 * client can compute it too.
 */
export function startLayout(play: number, seats: number): StartSpot[] {
  if (seats < 1 || seats > MAX_SEATS) {
    throw new Error(`no start layout for ${seats} seats`);
  }
  const folds = Math.max(2, seats);
  const mid = play / 2 + marginFor(play);
  const reach = seatDistance(play, folds);
  const axes = seatAxes(folds);
  // The first headquarters' middle is a tile's middle; the others are its
  // turns, rounded where a turn does not land on one (three seats).
  const first = {
    x: Math.floor(axes[0]!.x * reach) + 0.5,
    y: Math.floor(axes[0]!.y * reach) + 0.5,
  };
  const a = first.x * axes[0]!.x + first.y * axes[0]!.y;
  const b = first.y * axes[0]!.x - first.x * axes[0]!.y;
  return axes.slice(0, seats).map(axis => ({
    x: Math.floor(mid + a * axis.x - b * axis.y) - 1,
    y: Math.floor(mid + a * axis.y + b * axis.x) - 1,
  }));
}

/** A round feature of a sector, with a ragged edge. */
interface Blob {
  a: number;
  b: number;
  r: number;
}

/** How far inside a blob's edge a spot is (negative outside). */
function inside(at: Local, blob: Blob, salt: number): number {
  const ragged = (noise(at.a, at.b, 4, salt) - 0.5) * blob.r * 0.5;
  return blob.r + ragged - exactDist(at.a - blob.a, at.b - blob.b);
}

/** One seat's sector, as it will be drawn for all of them. */
interface Plan {
  play: number;
  folds: number;
  salt: number;
  /** The headquarters' middle, in sector coordinates. */
  home: {a: number; b: number};
  /** A seed may mirror every home left to right. */
  hand: 1 | -1;
  woods: (Blob & {trees: number})[];
  pond: Blob & {meadow: number};
  pondFish: number;
  rocks: Blob & {nodes: number};
  iron: number;
  sulfur: number;
  hill: Blob;
  massif: number;
}

function makePlan(
  rng: Rng,
  play: number,
  folds: number,
  layout: HomeLayout,
  extraIron: number,
): Plan {
  const reach = seatDistance(play, folds);
  const home = {a: reach, b: 0};
  const hand = rng.next() < 0.5 ? 1 : -1;
  const salt = rng.int(1 << 20);
  const shrink = Math.min(1, play / Gen.HOME_FULL_SIZE);
  const place = <T extends Gen.HomeSpot>(spot: T) => {
    const jitter = (): number =>
      rng.range(-Gen.HOME_JITTER, Gen.HOME_JITTER) * shrink;
    return {
      ...spot,
      a: home.a - spot.forward * shrink + jitter(),
      b: home.b + spot.side * hand * shrink + jitter(),
      r: spot.radius * shrink,
    };
  };
  const pond = place(layout.pond);
  return {
    play,
    folds,
    salt,
    home,
    hand,
    woods: layout.woods.map(place),
    pond: {...pond, meadow: layout.pond.meadow * shrink},
    pondFish: layout.pondFish,
    rocks: place(layout.rocks),
    iron: layout.iron + extraIron,
    sulfur: layout.sulfur,
    hill: place(layout.hill),
    massif: play * Gen.MASSIF_SHARE,
  };
}

/** How far a point is from the middle as the coast measures it: a rounded
 * square, which quarter turns leave alone, or a circle for three seats. */
function coastRadius(plan: Plan, dx: number, dy: number): number {
  if (plan.folds === 3) return exactDist(dx, dy) * 0.93;
  const x2 = dx * dx;
  const y2 = dy * dy;
  const x8 = x2 * x2 * x2 * x2;
  const y8 = y2 * y2 * y2 * y2;
  return Math.sqrt(Math.sqrt(Math.sqrt(x8 + y8)));
}

/** The land's edge, as that radius, for the spot of a sector. */
function shore(plan: Plan, at: Local): number {
  const wander = (noise(at.a, at.b, 9, plan.salt + 3) - 0.5) * 2;
  return plan.play / 2 - Gen.COAST_INSET + wander * Gen.COAST_WANDER;
}

/** A river's course along the edge between two sectors. */
interface River {
  /** Tiles out from the middle along the edge. */
  along: number;
  /** Tiles from the middle of the water. */
  off: number;
}

/** How far a river's middle lies off its sector edge, `along` it. */
function meander(plan: Plan, along: number): number {
  // Straight where it leaves the massif, then winding.
  const winding = clamp((along - plan.massif) / 8, 0, 1);
  return (
    (noise(along, 0, 11, plan.salt + 5) - 0.5) * 2 * Gen.RIVER_MEANDER * winding
  );
}

function riverAt(plan: Plan, at: Local): River {
  const edge = SECTOR_EDGE[plan.folds]!;
  const along = at.a * edge.x + Math.abs(at.b) * edge.y;
  // Signed the same way round from either side of the edge, so the two
  // halves of a river meet.
  const past = (Math.abs(at.b) * edge.x - at.a * edge.y) * (at.b < 0 ? -1 : 1);
  return {along, off: Math.abs(past - meander(plan, along))};
}

/**
 * The fords: a causeway of land straight across each river, one tile wide,
 * which the view draws as a bridge (render/bridge.ts). It runs along the
 * grid's axis nearer square to the river there, so that whoever crosses
 * walks one straight line of tiles, down the middle of the bridge. Returns
 * the tiles to keep clear of trees and the like: the causeway and the
 * ground at its ends.
 */
function layFords(map: GameMap, plan: Plan, axes: readonly Vec[]): Uint8Array {
  const {size, terrain, sea} = map;
  const keep = new Uint8Array(size * size);
  const mid = size / 2;
  const edge = SECTOR_EDGE[plan.folds]!;
  const inside = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < size && y < size;
  const river = (x: number, y: number): boolean =>
    inside(x, y) &&
    terrain[tileIdx(x, y, size)] === Terrain.water &&
    sea[tileIdx(x, y, size)] === 0;
  // Ground to step off onto, as the view finds a ford (render/fords.ts).
  const open = (x: number, y: number): boolean =>
    inside(x, y) &&
    (terrain[tileIdx(x, y, size)] === Terrain.flat ||
      terrain[tileIdx(x, y, size)] === Terrain.wetFlat);
  // A river a seat: the one on its sector's edge on the b > 0 side.
  for (const axis of axes) {
    const middleAt = (along: number): Vec => {
      const off = meander(plan, along);
      const a = along * edge.x - off * edge.y;
      const b = along * edge.y + off * edge.x;
      return {x: a * axis.x - b * axis.y, y: a * axis.y + b * axis.x};
    };
    /** The causeway across the river at a spot along it: its middle tile,
     * the way it runs and how far it goes each way; or null where it would
     * not reach land at both ends. */
    const crossing = (along: number) => {
      const at = middleAt(along);
      const ahead = middleAt(along + 0.5);
      const behind = middleAt(along - 0.5);
      const step =
        Math.abs(ahead.x - behind.x) >= Math.abs(ahead.y - behind.y)
          ? {x: 0, y: 1}
          : {x: 1, y: 0};
      const x = Math.floor(mid + at.x);
      const y = Math.floor(mid + at.y);
      if (!river(x, y)) return null;
      let back = 0;
      let on = 0;
      while (river(x - step.x * (back + 1), y - step.y * (back + 1))) back++;
      while (river(x + step.x * (on + 1), y + step.y * (on + 1))) on++;
      // How many of a tile's two sides along the way are the river's.
      const beside = (k: number): number =>
        Number(river(x + step.x * k + step.y, y + step.y * k + step.x)) +
        Number(river(x + step.x * k - step.y, y + step.y * k - step.x));
      // The river beside every tile of the way, and on both sides of one
      // at least: not along the sea's shore, as the view finds a ford.
      let flanked = false;
      for (let k = -back; k <= on; k++) {
        const n = beside(k);
        if (n === 0) return null;
        flanked ||= n === 2;
      }
      if (!flanked) return null;
      // How far the bridge goes: on over the bank while the river is
      // beside the way still, then open ground to step off onto.
      let from = -back;
      let to = on;
      while (open(x + step.x * (from - 1), y + step.y * (from - 1))) {
        if (beside(from - 1) === 0) break;
        from--;
      }
      while (open(x + step.x * (to + 1), y + step.y * (to + 1))) {
        if (beside(to + 1) === 0) break;
        to++;
      }
      if (
        !open(x + step.x * (from - 1), y + step.y * (from - 1)) ||
        !open(x + step.x * (to + 1), y + step.y * (to + 1))
      ) {
        return null;
      }
      const length = to - from + 1;
      if (length < Gen.FORD_SHORTEST || length > Gen.FORD_LONGEST) return null;
      return {x, y, step, back, on, from, to, length};
    };
    for (const share of Gen.FORDS) {
      const along = lerp(plan.massif, plan.play / 2, share);
      // The shortest crossing near the spot, the nearest of equals.
      let best: ReturnType<typeof crossing> = null;
      for (const shift of Gen.FORD_SHIFTS) {
        const c = crossing(along + shift);
        if (c && (!best || c.length < best.length)) best = c;
      }
      if (!best) continue;
      const {x, y, step, back, on, from, to} = best;
      for (let k = -back; k <= on; k++) {
        terrain[tileIdx(x + step.x * k, y + step.y * k, size)] = Terrain.flat;
      }
      // The way, as far as the bridge goes; on from either end, two
      // tiles, and beside those.
      for (let k = from - 2; k <= to + 2; k++) {
        const sides = k < from || k > to ? [-1, 0, 1] : [0];
        for (const side of sides) {
          const tx = x + step.x * k + step.y * side;
          const ty = y + step.y * k + step.x * side;
          if (inside(tx, ty)) keep[tileIdx(tx, ty, size)] = 1;
        }
      }
    }
  }
  return keep;
}

interface Ground {
  terrain: number;
  sea: boolean;
}

/** What the ground is at one spot of a sector. */
function groundAt(plan: Plan, at: Local, dx: number, dy: number): Ground {
  const land = (terrain: number): Ground => ({terrain, sea: false});
  const clearing = exactDist(at.a - plan.home.a, at.b - plan.home.b);
  if (clearing <= Gen.CLEARING_RADIUS) return land(Terrain.flat);
  if (coastRadius(plan, dx, dy) > shore(plan, at)) {
    return {terrain: Terrain.water, sea: true};
  }
  if (inside(at, plan.pond, plan.salt + 11) >= 0) return land(Terrain.water);

  const fromMiddle = exactDist(at.a, at.b);
  const rough = (noise(at.a, at.b, 5, plan.salt + 13) - 0.5) * 5;
  const massif = fromMiddle + rough;
  const river = riverAt(plan, at);
  if (river.along > plan.massif && massif > plan.massif) {
    if (river.off <= Gen.RIVER_HALF_WIDTH) {
      return land(Terrain.water);
    }
    if (river.off <= Gen.RIVER_HALF_WIDTH + Gen.RIVER_BANK) {
      return land(Terrain.wetFlat);
    }
  }
  if (massif <= plan.massif) return land(Terrain.mountain);
  if (inside(at, {...plan.pond, r: plan.pond.meadow}, plan.salt + 17) >= 0) {
    return land(Terrain.wetFlat);
  }
  if (massif <= plan.massif + Gen.MASSIF_APRON) return land(Terrain.hillside);
  if (plan.woods.some(w => inside(at, w, plan.salt + 19) >= 0)) {
    return land(Terrain.forest);
  }
  if (inside(at, plan.hill, plan.salt + 23) >= 0) return land(Terrain.hillside);
  // The open country between: some woods and some low hills.
  if (clearing > Gen.CLEARING_RADIUS + 5) {
    if (noise(at.a, at.b, 8, plan.salt + 29) > Gen.WILD_WOOD_THRESHOLD) {
      return land(Terrain.forest);
    }
    if (noise(at.a, at.b, 11, plan.salt + 31) > 0.72) {
      return land(Terrain.hillside);
    }
  }
  return land(Terrain.flat);
}

/** Tiles from each tile where `within` holds to the nearest one where it does
 * not, stepping the four ways; 0 elsewhere. */
function depthInside(
  size: number,
  within: (idx: number) => boolean,
): Int32Array {
  const depth = new Int32Array(size * size).fill(-1);
  const queue: number[] = [];
  for (let i = 0; i < depth.length; i++) {
    if (!within(i)) {
      depth[i] = 0;
      queue.push(i);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % size;
    const y = (i / size) | 0;
    const visit = (nx: number, ny: number): void => {
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) return;
      const n = tileIdx(nx, ny, size);
      if (depth[n] !== -1) return;
      depth[n] = depth[i]! + 1;
      queue.push(n);
    };
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y - 1);
    visit(x, y + 1);
  }
  return depth;
}

/** Whether ground rises above the lowlands: a hillside or a mountain. */
function isHigh(terrain: number): boolean {
  return terrain === Terrain.hillside || terrain === Terrain.mountain;
}

/** Level lowlands, gentle shores that slide into shallow water, hills that
 * rise gently and mountains that rise steeply. `relief` is what a high tile's
 * rise is multiplied by: the generator roughens it, and the editor, which
 * shapes painted ground with this too, leaves it even. */
export function shapeHeights(
  map: GameMap,
  relief: (idx: number) => number = () => 1,
): void {
  const {size, terrain, height} = map;
  const high = (i: number): boolean => isHigh(terrain[i]!);
  const hill = depthInside(size, high);
  const peak = depthInside(size, i => terrain[i] === Terrain.mountain);
  const bed = depthInside(size, i => terrain[i] === Terrain.water);
  const shore = depthInside(size, i => terrain[i] !== Terrain.water);
  for (let i = 0; i < height.length; i++) {
    if (terrain[i] === Terrain.water) {
      height[i] = Gen.SHORE_BEDS[Math.min(bed[i]!, Gen.SHORE_BEDS.length) - 1]!;
      continue;
    }
    let h = LAND_HEIGHT;
    if (high(i)) h += Math.min(Gen.HILL_TOP, hill[i]! * Gen.HILL_SLOPE);
    else h -= Gen.SHORE_DIP[shore[i]! - 1] ?? 0;
    if (terrain[i] === Terrain.mountain) {
      h = Math.min(
        MAX_HEIGHT,
        Math.max(h, MOUNTAIN_HEIGHT * 0.5) + peak[i]! * Gen.MOUNTAIN_SLOPE,
      );
    }
    if (high(i)) {
      h = Math.min(MAX_HEIGHT, LAND_HEIGHT + (h - LAND_HEIGHT) * relief(i));
    }
    height[i] = h;
  }
}

/** The tiles of one seat's sector, with where each lies in it. */
interface Spot extends Local {
  idx: number;
}

function sectorSpots(map: GameMap, axes: readonly Vec[]): Spot[][] {
  const mid = map.size / 2;
  const sectors: Spot[][] = axes.map(() => []);
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      if (!inPlayArea(map, x, y)) continue;
      const at = localOf(axes, x + 0.5 - mid, y + 0.5 - mid);
      sectors[at.seat]!.push({...at, idx: tileIdx(x, y, map.size)});
    }
  }
  return sectors;
}

/**
 * Put up to `count` of `node` in each sector, on the free tiles that
 * `allowed` takes, best `score` (lowest) first. Every sector gets the same
 * number: the fewest any of them has room for.
 */
function handOut(
  map: GameMap,
  sectors: readonly Spot[][],
  node: NodeId,
  count: number,
  allowed: (spot: Spot) => boolean,
  score: (spot: Spot) => number,
  keep: Uint8Array,
): void {
  const picks = sectors.map(spots =>
    spots
      .filter(
        s =>
          map.node[s.idx] === Node.none &&
          keep[s.idx] === 0 &&
          nodeFits(node, map.terrain[s.idx]!) &&
          allowed(s),
      )
      .map(s => ({s, score: score(s)}))
      // Ties go by sector coordinates, which every sector shares.
      .sort((p, q) => p.score - q.score || p.s.a - q.s.a || p.s.b - q.s.b),
  );
  const each = Math.min(count, ...picks.map(p => p.length));
  for (const list of picks) {
    for (const {s} of list.slice(0, each)) {
      map.node[s.idx] = node;
      map.nodeAmt[s.idx] = nodeDef(node).amount;
    }
  }
}

/** Trees, rocks, fish and the rest, none on `keep`'s tiles. */
function placeNodes(
  map: GameMap,
  plan: Plan,
  axes: readonly Vec[],
  keep: Uint8Array,
): void {
  const sectors = sectorSpots(map, axes);
  const {terrain, sea, size} = map;
  const nearTo = (spot: Local, blob: {a: number; b: number}): number =>
    exactDist(spot.a - blob.a, spot.b - blob.b);
  const wet = (idx: number): boolean => terrain[idx] === Terrain.water;
  const beside = (idx: number): number[] => [
    idx - 1,
    idx + 1,
    idx - size,
    idx + size,
  ];
  const waterBeside = (idx: number): boolean => beside(idx).some(wet);
  const fromHome = (s: Spot): number => nearTo(s, plan.home);
  const clear = (s: Spot): boolean => fromHome(s) > Gen.CLEARING_RADIUS;
  const give = (
    node: NodeId,
    count: number,
    allowed: (s: Spot) => boolean,
    score: (s: Spot) => number,
  ): void => handOut(map, sectors, node, count, allowed, score, keep);
  // Fish keep to open water under low banks: one of four water tiles in a
  // square, some one of them with water on all four sides, and no hill or
  // mountain beside the ground or cornerwise to it. Narrower or steeper, the
  // banks are drawn closed over the water (render/heights.ts), and a school
  // there would circle on sand.
  const open = (idx: number): boolean =>
    [-1, 1].some(dx =>
      [-size, size].some(dy => {
        const square = [idx, idx + dx, idx + dy, idx + dx + dy];
        return square.every(wet) && square.some(i => beside(i).every(wet));
      }),
    ) &&
    [-size, 0, size].every(dy =>
      [-1, 0, 1].every(dx => !isHigh(terrain[idx + dy + dx]!)),
    );
  const giveFish = (
    count: number,
    allowed: (s: Spot) => boolean,
    score: (s: Spot) => number,
  ): void => give(Node.fish, count, s => open(s.idx) && allowed(s), score);

  // The home first, so that nothing else takes its places.
  giveFish(
    plan.pondFish,
    s => !sea[s.idx] && nearTo(s, plan.pond) <= plan.pond.r + 1,
    s => scatter(s, 1),
  );
  give(
    Node.rock,
    plan.rocks.nodes,
    s => clear(s) && terrain[s.idx] !== Terrain.mountain,
    s => nearTo(s, plan.rocks) + scatter(s, 2) * plan.rocks.r,
  );
  for (const wood of plan.woods) {
    give(
      Node.tree,
      wood.trees,
      s => clear(s) && terrain[s.idx] === Terrain.forest,
      s => nearTo(s, wood) + scatter(s, 3) * wood.r * 0.7,
    );
  }

  // Iron sand by the pond and a vent by the rocks, near home.
  give(
    Node.ironSand,
    plan.iron,
    s =>
      clear(s) &&
      !sea[s.idx] &&
      terrain[s.idx] !== Terrain.mountain &&
      nearTo(s, plan.pond) <= plan.pond.meadow,
    s => nearTo(s, plan.pond) + scatter(s, 11) * 3,
  );
  give(
    Node.sulfurVent,
    plan.sulfur,
    s => clear(s) && terrain[s.idx] !== Terrain.mountain,
    s => nearTo(s, plan.rocks) + scatter(s, 12) * 3,
  );

  // The massif: the contested ground.
  const massifRing = (s: Spot): number =>
    Math.abs(exactDist(s.a, s.b) - plan.massif);
  const nearMassif = (s: Spot): boolean => massifRing(s) < Gen.MASSIF_APRON;
  give(Node.sulfurVent, Gen.MASSIF_SULFUR, nearMassif, s => scatter(s, 4));
  give(Node.rock, Gen.MASSIF_ROCKS, nearMassif, s => scatter(s, 5));
  give(
    Node.ironSand,
    Gen.MASSIF_IRON,
    s => terrain[s.idx] === Terrain.mountain,
    s => scatter(s, 6),
  );

  // The rivers: iron sand on the banks, fish in the water.
  const riverside = (s: Spot): boolean => {
    const river = riverAt(plan, s);
    return (
      river.along > plan.massif &&
      river.off <= Gen.RIVER_HALF_WIDTH + Gen.RIVER_BANK
    );
  };
  give(
    Node.ironSand,
    Gen.RIVER_IRON,
    s => clear(s) && riverside(s) && waterBeside(s.idx),
    s => scatter(s, 7),
  );
  giveFish(
    Gen.RIVER_FISH,
    s => !sea[s.idx] && riverside(s),
    s => scatter(s, 8),
  );
  giveFish(
    Gen.SEA_FISH,
    s =>
      sea[s.idx] === 1 &&
      [-2, 2, -2 * size, 2 * size].some(
        d => terrain[s.idx + d] !== Terrain.water,
      ),
    s => fromHome(s) + scatter(s, 9) * 8,
  );

  // Thin out what is left of the woods.
  for (const spots of sectors) {
    for (const s of spots) {
      if (terrain[s.idx] !== Terrain.forest || keep[s.idx]) continue;
      if (map.node[s.idx] !== Node.none || !clear(s)) continue;
      if (plan.woods.some(w => nearTo(s, w) <= w.r + 2)) continue;
      if (scatter(s, 10) >= Gen.WILD_WOOD_DENSITY) continue;
      map.node[s.idx] = Node.tree;
      map.nodeAmt[s.idx] = nodeDef(Node.tree).amount;
    }
  }

  // Lone trees and small groves out on the meadow, close to home too: they
  // give way to a building (footprint.ts givesWayToBuilding).
  for (const spots of sectors) {
    for (const s of spots) {
      if (
        terrain[s.idx] !== Terrain.flat ||
        map.node[s.idx] !== Node.none ||
        keep[s.idx]
      ) {
        continue;
      }
      if (fromHome(s) <= Gen.MEADOW_HOME_ROOM) continue;
      const grove =
        noise(s.a, s.b, 9, plan.salt + 41) > Gen.MEADOW_GROVE_THRESHOLD &&
        scatter(s, 13) < Gen.MEADOW_GROVE_DENSITY;
      if (!grove && scatter(s, 14) >= Gen.MEADOW_LONE_TREE) continue;
      map.node[s.idx] = Node.tree;
      map.nodeAmt[s.idx] = nodeDef(Node.tree).amount;
    }
  }
}

/** A map for `seats` players, fair between them, and their starts: every
 * home is laid out alike, the classic valley unless `home` names another,
 * with `extraIron` more iron sand by each. */
export function generateMap(
  rng: Rng,
  play: number,
  seats: number,
  {
    home = HOME_LAYOUTS[0]!,
    extraIron = 0,
  }: {
    home?: HomeLayout;
    extraIron?: number;
  } = {},
): {map: GameMap; starts: StartSpot[]} {
  const starts = startLayout(play, seats);
  // A lone player gets half of a two-player map to itself.
  const folds = Math.max(2, seats);
  const axes = seatAxes(folds);
  const plan = makePlan(rng, play, folds, home, extraIron);
  const map = blankMap(play);
  const mid = map.size / 2;
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      const dx = x + 0.5 - mid;
      const dy = y + 0.5 - mid;
      const i = tileIdx(x, y, map.size);
      const ground = groundAt(plan, localOf(axes, dx, dy), dx, dy);
      map.terrain[i] = ground.terrain;
      map.sea[i] = ground.sea ? 1 : 0;
    }
  }
  const fords = layFords(map, plan, axes);
  shapeHeights(map, i =>
    relief(
      plan,
      axes,
      localOf(
        axes,
        (i % map.size) + 0.5 - mid,
        Math.floor(i / map.size) + 0.5 - mid,
      ),
    ),
  );
  placeNodes(map, plan, axes, fords);
  recomputeBlocked(map);
  return {map, starts};
}

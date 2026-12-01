/**
 * Paths as ribbons rather than painted squares, as the `main` branch drew
 * them. Each path tile reaches from its center out toward the neighboring
 * path tiles (8-way, the steps a walker takes), so that two neighbors meet at
 * the edge they share and a run of tiles is one band: forks fan out and dead
 * ends round off. A tile that a path only passes through draws a curve from
 * the one edge to the other instead, or in a stair of square steps a straight
 * line, so that bends and slanting routes run smooth. Where four paved tiles
 * make a square, the paths go round it and its middle is only faintly worn.
 * Noise then lets the band wander and its width breathe, so that no edge is
 * ruled. The cover fades out slowly: groundTexture.ts breaks that fade up
 * into the grass.
 *
 * Distances are in tiles, measured on the flat grid.
 */
import {hash2} from '../shared/math.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import type {MapView} from '../sim/map.ts';

export type PathMap = Pick<MapView, 'size' | 'pathLevel'>;

/** Neighbor offsets, 8-way. */
const DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
const DY = [0, 1, 1, 1, 0, -1, -1, -1] as const;

/** Half-width of a worn trail, in tiles, before its width varies. Erik asked
 * for tracks narrower and rougher than the first ones. */
export const TRAIL_HALF = 0.15;
/** Roads are laid, not worn: wider than the trails they replace. */
export const ROAD_HALF = 0.23;
/** The width of the fade at the shoulder, and how much of it lies outside the
 * half-width. Wide, for the ground's paint to break up. */
const RIBBON_EDGE = 0.2;
const RIBBON_SPILL = 0.1;
/** How worn the middle of a square of four paved tiles gets, at most. */
const PATCH_WEAR = 0.68;

/** How far a point is from the middle of the nearest path of each kind, or,
 * once through `ribbonCover`, how much of each covers it. */
export interface PerPath {
  trail: number;
  road: number;
}

export const newPerPath = (): PerPath => ({trail: 0, road: 0});

function paved({size, pathLevel}: PathMap, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= size || y >= size) return false;
  return pathLevel[y * size + x] !== PathLevel.none;
}

/**
 * Whether the paved tile at (x, y) reaches toward its neighbor (dx, dy) away.
 * Not across a corner that a tile beside it turns: that is a bend, or a
 * square the paths go round, and joining its ends too would fill it into a
 * blob.
 */
function joined(
  map: PathMap,
  x: number,
  y: number,
  dx: number,
  dy: number,
): boolean {
  if (!paved(map, x + dx, y + dy)) return false;
  if (dx === 0 || dy === 0) return true;
  return !paved(map, x + dx, y) && !paved(map, x, y + dy);
}

/** The ways a paved tile reaches, numbered round from east. */
function waysFrom(map: PathMap, x: number, y: number): number[] {
  const ways: number[] = [];
  for (let k = 0; k < 8; k++) {
    if (joined(map, x, y, DX[k]!, DY[k]!)) ways.push(k);
  }
  return ways;
}

/** Whether (x, y) only passes a path through, between ways `a` and `b`. */
function passes(
  map: PathMap,
  x: number,
  y: number,
  a: number,
  b: number,
): boolean {
  if (!paved(map, x, y)) return false;
  const ways = waysFrom(map, x, y);
  return ways.length === 2 && ways.includes(a) && ways.includes(b);
}

/**
 * Whether a tile turning a square corner, between ways `a` and `b`, is one of
 * a stair: a tile it leads to turns straight back again.
 */
function onStair(
  map: PathMap,
  x: number,
  y: number,
  a: number,
  b: number,
): boolean {
  // The square ways are the even ones; four apart is straight across.
  if (a % 2 || b % 2 || (a + 4) % 8 === b) return false;
  const back = (k: number): number => (k + 4) % 8;
  return (
    passes(map, x + DX[a]!, y + DY[a]!, back(a), back(b)) ||
    passes(map, x + DX[b]!, y + DY[b]!, back(b), back(a))
  );
}

/** The straight pieces a bend is drawn with. */
const BEND_PIECES = 4;

/**
 * The line a paved tile draws, as straight pieces measured from its center:
 * four numbers to a piece, ax, az, bx, bz. A path passing through runs from
 * the one edge to the other, bent round the center (a quadratic Bézier, which
 * leaves each edge the way the next tile's line comes to it), or in a stair
 * straight across. Anywhere else a spoke runs to each way out, over a round
 * cap at the center: a dead end, a fork, a trodden patch or a lone tile.
 */
function tileLine(map: PathMap, x: number, y: number): number[] {
  const ways = waysFrom(map, x, y);
  if (ways.length !== 2) {
    const line = [0, 0, 0, 0];
    for (const k of ways) line.push(0, 0, DX[k]! / 2, DY[k]! / 2);
    return line;
  }
  const [a, b] = ways as [number, number];
  const steps = onStair(map, x, y, a, b) ? 1 : BEND_PIECES;
  const at = (t: number): [number, number] => {
    // Straight across, the two ways weigh evenly; bent, by the square.
    const from = steps === 1 ? 1 - t : (1 - t) * (1 - t);
    const to = steps === 1 ? t : t * t;
    return [
      (from * DX[a]! + to * DX[b]!) / 2,
      (from * DY[a]! + to * DY[b]!) / 2,
    ];
  };
  const line: number[] = [];
  for (let i = 1; i <= steps; i++) {
    line.push(...at((i - 1) / steps), ...at(i / steps));
  }
  return line;
}

/** Tiles' lines already worked out, by tile. Good only while the paving
 * stays as it was. */
export type TileLines = Map<number, readonly number[]>;

/**
 * Distance from the point (px, pz) to the nearest trail and road centerlines,
 * written into `out`; Infinity when far off. A tile's line stays inside the
 * tile, so only the 3×3 tiles round the point can hold the nearest.
 */
export function ribbonDistances(
  map: PathMap,
  px: number,
  pz: number,
  out: PerPath,
  lines: TileLines = new Map(),
): void {
  const {size, pathLevel} = map;
  let trail = Infinity;
  let road = Infinity;
  const bx = Math.floor(px);
  const bz = Math.floor(pz);
  for (let ty = bz - 1; ty <= bz + 1; ty++) {
    if (ty < 0 || ty >= size) continue;
    for (let tx = bx - 1; tx <= bx + 1; tx++) {
      if (tx < 0 || tx >= size) continue;
      const tile = ty * size + tx;
      const level = pathLevel[tile]!;
      if (level === PathLevel.none) continue;
      let line = lines.get(tile);
      if (!line) lines.set(tile, (line = tileLine(map, tx, ty)));
      const wx = px - (tx + 0.5);
      const wz = pz - (ty + 0.5);
      // The squares of the distances, rooted once at the end.
      let nearest = level === PathLevel.road ? road : trail;
      for (let i = 0; i < line.length; i += 4) {
        const ax = line[i]!;
        const az = line[i + 1]!;
        const vx = line[i + 2]! - ax;
        const vz = line[i + 3]! - az;
        const long = vx * vx + vz * vz;
        let t = long === 0 ? 0 : ((wx - ax) * vx + (wz - az) * vz) / long;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = wx - ax - vx * t;
        const ez = wz - az - vz * t;
        const d = ex * ex + ez * ez;
        if (d < nearest) nearest = d;
      }
      if (level === PathLevel.road) road = nearest;
      else trail = nearest;
    }
  }
  out.trail = Math.sqrt(trail);
  out.road = Math.sqrt(road);
}

/** Ribbon coverage at a distance: 1 down the middle, fading to 0 a little
 * past `half`. */
function ribbonStrength(d: number, half: number): number {
  const t = (half + RIBBON_SPILL - d) / RIBBON_EDGE;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

/**
 * How far into a square of four tiles paved with `level` a point lies: 1 at
 * the corner they share, 0 from their centers out, and 0 where there is no
 * such square.
 */
function inPatch(
  map: PathMap,
  x: number,
  z: number,
  level: PathLevel.trail | PathLevel.road,
): number {
  const cx = Math.round(x);
  const cz = Math.round(z);
  for (let ty = cz - 1; ty <= cz; ty++) {
    for (let tx = cx - 1; tx <= cx; tx++) {
      if (tx < 0 || ty < 0 || tx >= map.size || ty >= map.size) return 0;
      if (map.pathLevel[ty * map.size + tx] !== level) return 0;
    }
  }
  const far = Math.max(Math.abs(x - cx), Math.abs(z - cz));
  return Math.min(1, (0.5 - far) * 3);
}

/** Smooth value noise in 0..1, `scale` tiles from one value to the next. */
function noise(seed: number, x: number, y: number, scale: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const at = (cx: number, cy: number): number =>
    hash2(seed + cx * 149, seed * 11 + cy * 331);
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const distance = newPerPath();

/** How much of each kind of path covers a point: 0 clear, 1 bare. */
export function ribbonCover(
  map: PathMap,
  x: number,
  z: number,
  out: PerPath,
  lines?: TileLines,
): void {
  // The point drifts, so the track meanders, though never so far that those
  // walking it are left on the grass...
  const driftX =
    (noise(61, x, z, 2.7) - 0.5) * 0.28 + (noise(71, x, z, 0.8) - 0.5) * 0.12;
  const driftZ =
    (noise(63, x, z, 2.7) - 0.5) * 0.28 + (noise(73, x, z, 0.8) - 0.5) * 0.12;
  const px = x + driftX;
  const pz = z + driftZ;
  ribbonDistances(map, px, pz, distance, lines);
  // ...and the width squeezes and spreads, by the stretch and by the step.
  const width = 0.78 + noise(67, x, z, 2.1) * 0.4 + noise(79, x, z, 0.6) * 0.18;
  // Trodden ground between the paths of a square, here more and there less.
  const wear = PATCH_WEAR * (0.45 + noise(83, x, z, 0.9) * 0.55);
  out.trail = Math.max(
    ribbonStrength(distance.trail, TRAIL_HALF * width),
    wear * inPatch(map, px, pz, PathLevel.trail),
  );
  out.road = Math.max(
    ribbonStrength(distance.road, ROAD_HALF * width),
    wear * inPatch(map, px, pz, PathLevel.road),
  );
}

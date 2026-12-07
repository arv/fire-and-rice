/**
 * Paths as ribbons rather than painted squares, as the `main` branch drew
 * them. Each worn tile reaches from its center out toward the neighboring
 * worn tiles (8-way, the steps a walker takes), so that two neighbors meet at
 * the edge they share and a run of tiles is one band. Through a tile a path
 * runs in a curve from the one edge to the other, or in a stair of square
 * steps a straight line, so that bends and slanting routes run smooth. Where
 * more than two ways meet, each pair of them is joined by its own curve, so
 * that a fork parts as two paths do and no knot of spokes marks the tile's
 * middle; a dead end rounds off. Where four worn tiles make a square, the
 * paths go round it and its middle is only faintly worn.
 *
 * How worn a tile is sets how wide its band is and how bare (LOOK): a faint
 * track is a thin line of trodden grass, a beaten trail wider than a trail.
 * The width eases from a tile to the next. Noise then lets the band wander
 * and its width breathe, so that no edge is ruled. The cover fades out
 * slowly: groundTexture.ts breaks that fade up into the grass.
 *
 * The line down the middle of the band is also where those walking it are
 * drawn (trailSpot), so that a walker keeps to the track as painted, bends,
 * wanderings and all.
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
/** By PathLevel: the half-width of the band, and how bare its middle is. */
const HALF = [0, 0.085, TRAIL_HALF, 0.2] as const;
const COVER = [0, 0.35, 1, 1] as const;
/** The width of the fade at the shoulder, and how much of it lies outside the
 * half-width. Wide, for the ground's paint to break up. */
const RIBBON_EDGE = 0.2;
const RIBBON_SPILL = 0.1;
/** How worn the middle of a square of four trail tiles gets, at most. */
const PATCH_WEAR = 0.68;

function levelAt({size, pathLevel}: PathMap, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= size || y >= size) return PathLevel.none;
  return Math.min(pathLevel[y * size + x]!, PathLevel.beaten);
}

function worn(map: PathMap, x: number, y: number): boolean {
  return levelAt(map, x, y) !== PathLevel.none;
}

/** A table's value at a level between two whole ones. */
function between(table: readonly number[], level: number): number {
  const low = Math.floor(level);
  if (low >= table.length - 1) return table[table.length - 1]!;
  return table[low]! + (table[low + 1]! - table[low]!) * (level - low);
}

/**
 * Whether the worn tile at (x, y) reaches toward its neighbor (dx, dy) away.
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
  if (!worn(map, x + dx, y + dy)) return false;
  if (dx === 0 || dy === 0) return true;
  return !worn(map, x + dx, y) && !worn(map, x, y + dy);
}

/** The ways a worn tile reaches, numbered round from east. */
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
  if (!worn(map, x, y)) return false;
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

/** The straight pieces a bend is drawn with, and a straight run: two, for
 * the tile's own wear in the middle. */
const BEND_PIECES = 4;
const STRAIGHT_PIECES = 2;
/** Numbers to a piece of a tile's line: ax, az, bx, bz measured from the
 * tile's center, and how worn the ground is at each end, as a PathLevel that
 * may lie between two. */
const PIECE = 6;

/**
 * The line a worn tile draws, as straight pieces. A path between two ways
 * runs from the one edge to the other, bent round the center (a quadratic
 * Bézier, which leaves each edge the way the next tile's line comes to it),
 * or straight across; where more ways meet, so runs a path between each two
 * of them. A dead end is a spoke with a round cap, and a lone tile a dot. At
 * an edge the wear is midway between the two tiles'.
 */
function tileLine(map: PathMap, x: number, y: number): number[] {
  const ways = waysFrom(map, x, y);
  const own = levelAt(map, x, y);
  const edge = (k: number): number =>
    (own + levelAt(map, x + DX[k]!, y + DY[k]!)) / 2;
  const line: number[] = [];
  if (ways.length < 2) {
    line.push(0, 0, 0, 0, own, own);
    for (const k of ways) line.push(0, 0, DX[k]! / 2, DY[k]! / 2, own, edge(k));
    return line;
  }
  const stair = ways.length === 2 && onStair(map, x, y, ways[0]!, ways[1]!);
  for (let i = 0; i < ways.length; i++) {
    for (let j = i + 1; j < ways.length; j++) {
      const a = ways[i]!;
      const b = ways[j]!;
      const straight = stair || b - a === 4;
      const steps = straight ? STRAIGHT_PIECES : BEND_PIECES;
      const at = (t: number): [number, number, number] => {
        // Straight across, the two ways weigh evenly; bent, by the square.
        const from = straight ? 1 - t : (1 - t) * (1 - t);
        const to = straight ? t : t * t;
        const level =
          t < 0.5
            ? edge(a) + (own - edge(a)) * t * 2
            : own + (edge(b) - own) * (t * 2 - 1);
        return [
          (from * DX[a]! + to * DX[b]!) / 2,
          (from * DY[a]! + to * DY[b]!) / 2,
          level,
        ];
      };
      let [ax, az, al] = at(0);
      for (let step = 1; step <= steps; step++) {
        const [bx, bz, bl] = at(step / steps);
        line.push(ax, az, bx, bz, al, bl);
        [ax, az, al] = [bx, bz, bl];
      }
    }
  }
  return line;
}

/** Tiles' lines already worked out, by tile. Good only while the trails
 * stay as they were. */
export type TileLines = Map<number, readonly number[]>;

/** What the last scan found: the nearest point of any line, the square of
 * its distance and the way the line runs there (not to scale), and the most
 * any band covers the point scanned. A lone tile's dot is worn ground, but
 * no line to be near. */
let nearX = 0;
let nearZ = 0;
let nearSq = Infinity;
let runX = 0;
let runZ = 0;
let most = 0;

/**
 * Look over the lines round the point (px, pz), for the nearest and for the
 * band that covers the point most, the bands `width` times as wide as they
 * are of themselves. A tile's line stays inside the tile, so only the 3×3
 * tiles round the point can hold either.
 */
function scan(
  map: PathMap,
  px: number,
  pz: number,
  lines: TileLines,
  width: number,
): void {
  const {size, pathLevel} = map;
  nearSq = Infinity;
  most = 0;
  const bx = Math.floor(px);
  const bz = Math.floor(pz);
  for (let ty = bz - 1; ty <= bz + 1; ty++) {
    if (ty < 0 || ty >= size) continue;
    for (let tx = bx - 1; tx <= bx + 1; tx++) {
      if (tx < 0 || tx >= size) continue;
      const tile = ty * size + tx;
      if (pathLevel[tile] === PathLevel.none) continue;
      let line = lines.get(tile);
      if (!line) lines.set(tile, (line = tileLine(map, tx, ty)));
      const wx = px - (tx + 0.5);
      const wz = pz - (ty + 0.5);
      for (let i = 0; i < line.length; i += PIECE) {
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
        if (long > 0 && d < nearSq) {
          nearSq = d;
          nearX = px - ex;
          nearZ = pz - ez;
          runX = vx;
          runZ = vz;
        }
        // Past the widest band's fade nothing covers.
        if (d > 0.36) continue;
        const level = line[i + 4]! + (line[i + 5]! - line[i + 4]!) * t;
        const reach = between(HALF, level) * width + RIBBON_SPILL;
        const fade = (reach - Math.sqrt(d)) / RIBBON_EDGE;
        if (fade <= 0) continue;
        const cover = between(COVER, level) * (fade >= 1 ? 1 : fade);
        if (cover > most) most = cover;
      }
    }
  }
}

/** Distance from the point (px, pz) to the nearest trail's centerline;
 * Infinity when far off, or with only a lone worn tile near. */
export function ribbonDistance(
  map: PathMap,
  px: number,
  pz: number,
  lines: TileLines = new Map(),
): number {
  scan(map, px, pz, lines, 1);
  return Math.sqrt(nearSq);
}

/**
 * How far into a square of four worn tiles a point lies, times how bare the
 * least worn of them is: 1 at the corner four trail tiles share, 0 from their
 * centers out, and 0 where there is no such square.
 */
function inPatch(map: PathMap, x: number, z: number): number {
  const cx = Math.round(x);
  const cz = Math.round(z);
  let least: number = PathLevel.beaten;
  for (let ty = cz - 1; ty <= cz; ty++) {
    for (let tx = cx - 1; tx <= cx; tx++) {
      least = Math.min(least, levelAt(map, tx, ty));
    }
  }
  if (least === PathLevel.none) return 0;
  const far = Math.max(Math.abs(x - cx), Math.abs(z - cz));
  return COVER[least]! * Math.min(1, (0.5 - far) * 3);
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

/** How far the painted track wanders off the tiles' own line at a point,
 * as an offset to look the cover up by. Never so far that the line is left
 * off the band. */
function drift(x: number, z: number): [number, number] {
  return [
    (noise(61, x, z, 2.7) - 0.5) * 0.16 + (noise(71, x, z, 0.8) - 0.5) * 0.08,
    (noise(63, x, z, 2.7) - 0.5) * 0.16 + (noise(73, x, z, 0.8) - 0.5) * 0.08,
  ];
}

/** How much a trail covers a point: 0 clear, 1 bare. */
export function ribbonCover(
  map: PathMap,
  x: number,
  z: number,
  lines: TileLines = new Map(),
): number {
  // The point drifts, so the track meanders...
  const [driftX, driftZ] = drift(x, z);
  const px = x + driftX;
  const pz = z + driftZ;
  // ...and the width squeezes and spreads, by the stretch and by the step.
  const width = 0.78 + noise(67, x, z, 2.1) * 0.4 + noise(79, x, z, 0.6) * 0.18;
  scan(map, px, pz, lines, width);
  // Trodden ground between the paths of a square, here more and there less.
  const wear = PATCH_WEAR * (0.45 + noise(83, x, z, 0.9) * 0.55);
  return Math.max(most, wear * inPatch(map, px, pz));
}

/** How far from the middle of a track somebody on it is still drawn onto it:
 * the sim walks the middles of the tiles, which a slanting track's line
 * passes a third of a tile from. Past it they are crossing, or beside it. */
const KEEPS_TO = 0.45;
/** Of the way to the nearest of a track, the most that may lie along the
 * walker's own way, for the track to be beside it: the sim walks eight ways,
 * and this is half the turn between two of them. A track that goes its way
 * lies at 45 degrees to it at the most (down a stair), and one that it
 * crosses, or the end of one, straight before it or behind. */
const BESIDE = Math.cos(Math.PI / 8);

/**
 * Where somebody at (x, z) and going (wayX, wayZ) walks, if a track goes
 * that way beside it: the nearest place down the middle of it as it is
 * painted. Null on open ground, and where the nearest of a track is before
 * it or behind it: one that it crosses, or that ends there, would hold it
 * back until it is past and then let it go. With no way to go, any track
 * near it is its own.
 */
export function trailSpot(
  map: PathMap,
  x: number,
  z: number,
  wayX: number,
  wayZ: number,
  lines: TileLines,
): {x: number; y: number} | null {
  scan(map, x, z, lines, 1);
  if (nearSq > KEEPS_TO * KEEPS_TO) return null;
  const along = (nearX - x) * wayX + (nearZ - z) * wayZ;
  const beside = BESIDE * BESIDE * nearSq * (wayX * wayX + wayZ * wayZ);
  if (along * along > beside) return null;
  // The paint looks its cover up at a drifted point, so the track lies as
  // far the other way: to its side, that is, for along it the track is the
  // same track, and nobody is moved down it.
  const [driftX, driftZ] = drift(nearX, nearZ);
  const down = (driftX * runX + driftZ * runZ) / (runX * runX + runZ * runZ);
  return {
    x: nearX - driftX + down * runX,
    y: nearZ - driftZ + down * runZ,
  };
}

/**
 * What the landscape puts on each tile, from what the sim says is there: which
 * design a resource takes, how big a sapling has grown, and the small growth
 * scattered over open ground. Presentation only, the same every time for the
 * same tile, and it needs neither the art nor a graphics chip.
 */
import type {MapSnapshot} from '../../protocol/messages.ts';
import {hash2} from '../../shared/math.ts';
import {GROWTH_STEP_TICKS, GROWTH_STEPS} from '../../sim/defs/terrain.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {inPlayArea} from '../../sim/map.ts';

/** Something to draw: a design and where on the map, in tiles. */
export interface Placed {
  /** A recipe's key. */
  key: string;
  x: number;
  z: number;
  /** Radians about the up axis. */
  turn: number;
  scale: number;
}

/** A repeatable number in 0..1 for a tile, one for each `salt`. */
function roll(x: number, y: number, salt: number): number {
  return hash2(x * 7 + salt * 131, y * 13 - salt * 57);
}

/** A smooth patchwork across the map, 0..1, `span` tiles to a patch. */
export function patchNoise(
  x: number,
  y: number,
  span: number,
  salt: number,
): number {
  const gx = x / span;
  const gy = y / span;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number): number => roll(i, j, salt);
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
  const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
  return top + (low - top) * sy;
}

const CEDAR_KEYS = ['cedar1', 'cedar2', 'cedar3'];
const BROAD_KEYS = ['broad1', 'broad2', 'broad3'];
const ROCK_KEYS = ['rock1', 'rock2'];

function any<T>(of: readonly T[], r: number): T {
  return of[Math.min(of.length - 1, Math.floor(r * of.length))]!;
}

/** Whether this tile's tree is a cedar: woods grow in groves of one kind,
 * with a few of the other among them. */
function isCedar(x: number, y: number): boolean {
  const grove = patchNoise(x, y, 8, 5) > 0.45;
  return roll(x, y, 6) < 0.14 ? !grove : grove;
}

/**
 * How big a sapling is drawn, as a share of its full sapling size, in four
 * steps, from its growth (a sapling's nodeAmt, 0 to GROWTH_STEPS).
 */
export function saplingStage(growth: number): number {
  const share = Math.max(0, Math.min(1, growth / GROWTH_STEPS));
  return Math.min(3, Math.floor(share * 4));
}

const SAPLING_SIZES = [0.34, 0.52, 0.74, 1];

/** The stage of a sapling the view did not see planted. The view is not
 * told how far a sapling has grown (the sim keeps that in `nodeAmt`, which it
 * does not mirror), so one that was there already is drawn well along. */
export const FOUND_STAGE = 2;

/** The stage of a sapling planted at `planted`, by the sim's clock: it grows
 * by the sim's own rule, though a blocked one waits at the last stage. */
export function stageSince(planted: number, now: number): number {
  return saplingStage(Math.max(0, now - planted) / GROWTH_STEP_TICKS);
}

/** How far about its tile a tree may stand, in tiles. */
const TREE_LOOSE = 0.36;

/** Where on its tile something stands, up to `loose` from the middle. */
function spot(
  x: number,
  y: number,
  loose: number,
): Pick<Placed, 'x' | 'z' | 'turn'> {
  return {
    x: x + 0.5 + (roll(x, y, 1) - 0.5) * loose,
    z: y + 0.5 + (roll(x, y, 2) - 0.5) * loose,
    turn: roll(x, y, 3) * Math.PI * 2,
  };
}

/** What stands for the node on a tile, or null for none. `stage` is a
 * sapling's. Fish are placed by fishAt instead. */
export function nodeAt(
  map: MapSnapshot,
  idx: number,
  stage = 3,
): Placed | null {
  const node = map.node[idx]!;
  if (node === Node.none || node === Node.fish) return null;
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  // Trees lean about their tile; what lies flat stays near its middle,
  // where a pit would be built on it.
  const growing = node === Node.tree || node === Node.sapling;
  const placed = spot(x, y, growing ? TREE_LOOSE : 0.12);
  const spread = (low: number, high: number): number =>
    low + roll(x, y, 4) * (high - low);
  switch (node) {
    case Node.tree: {
      const keys = isCedar(x, y) ? CEDAR_KEYS : BROAD_KEYS;
      return {
        ...placed,
        key: any(keys, roll(x, y, 7)),
        scale: spread(0.85, 1.15),
      };
    }
    case Node.sapling:
      return {
        ...placed,
        key: 'sapling',
        scale: SAPLING_SIZES[stage]! * spread(0.92, 1.08),
      };
    case Node.rock:
      return {
        ...placed,
        key: any(ROCK_KEYS, roll(x, y, 7)),
        scale: spread(0.9, 1.1),
      };
    case Node.sulfurVent:
      return {...placed, key: 'sulfur', scale: spread(0.95, 1.05)};
    case Node.ironSand:
      return {...placed, key: 'ironSand', scale: spread(0.95, 1.05)};
    default:
      return null;
  }
}

/** How far a school keeps from its tile's middle, away from the bank. */
const OFF_BANK = 0.24;

/** Where on its tile a fishing ground's school circles: the middle, or in a
 * tile on the bank a little out toward the open water. */
export function schoolAt(
  map: MapSnapshot,
  idx: number,
): {x: number; z: number} {
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  let dx = 0;
  let dy = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= map.size || ny >= map.size) continue;
      if (map.terrain[ny * map.size + nx] === Terrain.water) continue;
      dx -= ox;
      dy -= oy;
    }
  }
  const long = Math.hypot(dx, dy);
  const out = long === 0 ? 0 : OFF_BANK / long;
  return {x: x + 0.5 + dx * out, z: y + 0.5 + dy * out};
}

/** Where a felled tree stood. */
export function stumpAt(size: number, idx: number): Placed {
  const x = idx % size;
  const y = (idx / size) | 0;
  return {...spot(x, y, TREE_LOOSE), key: 'stump', scale: 1};
}

/** Whether open ground is left on a tile for small things to lie on. */
export function isOpen(
  map: MapSnapshot,
  idx: number,
  doors: ReadonlySet<number>,
): boolean {
  return (
    map.node[idx] === Node.none &&
    map.buildingAt[idx] === -1 &&
    map.pathLevel[idx] === PathLevel.none &&
    !doors.has(idx) &&
    inPlayArea(map, idx % map.size, (idx / map.size) | 0)
  );
}

function besideWater(map: MapSnapshot, x: number, y: number): boolean {
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.size || ny >= map.size) continue;
    if (map.terrain[ny * map.size + nx] === Terrain.water) return true;
  }
  return false;
}

function besideLand(map: MapSnapshot, x: number, y: number): boolean {
  for (let ny = y - 1; ny <= y + 1; ny++) {
    for (let nx = x - 1; nx <= x + 1; nx++) {
      if (nx < 0 || ny < 0 || nx >= map.size || ny >= map.size) continue;
      if (map.terrain[ny * map.size + nx] !== Terrain.water) return true;
    }
  }
  return false;
}

/** A choice of small thing and its share of the picks. */
type Mix = readonly (readonly [key: string, share: number])[];

function pickFrom(mix: Mix, r: number): string {
  const total = mix.reduce((sum, [, share]) => sum + share, 0);
  let left = r * total;
  for (const [key, share] of mix) {
    left -= share;
    if (left <= 0) return key;
  }
  return mix[mix.length - 1]![0];
}

interface Growth {
  /** The chance a tile has any, in the barest and the lushest places. */
  chance: readonly [number, number];
  /** How many, at most, on a tile that has some. */
  most: number;
  mix: Mix;
}

const GROWTH: Readonly<Record<number, Growth>> = {
  [Terrain.flat]: {
    chance: [0.04, 0.45],
    most: 3,
    mix: [
      ['tuft', 6],
      ['tuftSmall', 6],
      ['tussock', 1.5],
    ],
  },
  [Terrain.wetFlat]: {
    chance: [0.1, 0.45],
    most: 3,
    mix: [
      ['tuft', 4],
      ['tussock', 3],
      ['reed', 2],
    ],
  },
  [Terrain.hillside]: {
    chance: [0.05, 0.3],
    most: 3,
    mix: [
      ['tuftSmall', 5],
      ['tussock', 2],
      ['reed', 1],
      ['pebbles', 2],
    ],
  },
  [Terrain.mountain]: {
    chance: [0.05, 0.18],
    most: 2,
    mix: [
      ['pebbles', 6],
      ['tuftSmall', 2],
    ],
  },
  [Terrain.forest]: {
    chance: [0.25, 0.65],
    most: 3,
    mix: [
      ['fern', 6],
      ['tussock', 2],
      ['tuft', 2],
    ],
  },
};

/** Flowers come in drifts, here and there on the flat. */
const FLOWER_DRIFT = 0.68;
const FLOWERS: Mix = [
  ['flowersOrange', 1],
  ['flowersPurple', 1],
];

/** The small things on a tile: none where anything stands, is paved, is
 * built on or is someone's doorstep. */
export function scatterAt(
  map: MapSnapshot,
  idx: number,
  doors: ReadonlySet<number>,
): Placed[] {
  if (!isOpen(map, idx, doors)) return [];
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  const terrain = map.terrain[idx]!;
  const at = (n: number, key: string, low: number, high: number): Placed => ({
    key,
    x: x + 0.12 + roll(x, y, 20 + n) * 0.76,
    z: y + 0.12 + roll(x, y, 30 + n) * 0.76,
    turn: roll(x, y, 40 + n) * Math.PI * 2,
    scale: low + roll(x, y, 50 + n) * (high - low),
  });
  if (terrain === Terrain.water) {
    // Lily pads on rivers and lakes, near the bank.
    const pads =
      map.sea[idx] !== 1 &&
      patchNoise(x, y, 5, 61) > 0.62 &&
      roll(x, y, 62) < 0.35 &&
      besideLand(map, x, y);
    return pads ? [at(0, 'lilypads', 0.7, 1.15)] : [];
  }
  if (besideWater(map, x, y) && roll(x, y, 63) < 0.4) {
    return [at(0, 'reed', 0.8, 1.2), at(1, 'reedWide', 0.7, 1.1)];
  }
  if (
    terrain === Terrain.flat &&
    patchNoise(x, y, 6, 64) > FLOWER_DRIFT &&
    roll(x, y, 65) < 0.3
  ) {
    return [at(0, pickFrom(FLOWERS, patchNoise(x, y, 11, 66)), 0.7, 1.1)];
  }
  const growth = GROWTH[terrain];
  if (!growth) return [];
  const [barest, lushest] = growth.chance;
  const lush = patchNoise(x, y, 7, 67) ** 2;
  if (roll(x, y, 68) > barest + (lushest - barest) * lush) return [];
  const count = 1 + Math.floor(roll(x, y, 69) * growth.most);
  const out: Placed[] = [];
  for (let n = 0; n < count; n++) {
    out.push(at(n, pickFrom(growth.mix, roll(x, y, 70 + n)), 0.75, 1.25));
  }
  return out;
}

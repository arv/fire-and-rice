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
  /** For a painted design, its height (a tree) or span (a shrub, a fern) in
   * tiles; for the pack's, how much its size is scaled by. */
  scale: number;
  /** How much wider than its scale, east and south. */
  wide?: number;
  /** A colour a painted one leans toward, and how far, 0..1. */
  tint?: readonly [colour: number, share: number];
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

const ROCK_KEYS = ['rock1', 'rock2'];
const SHRUB_KEYS = ['shrub0', 'shrub1', 'shrub2'];

function any<T>(of: readonly T[], r: number): T {
  return of[Math.min(of.length - 1, Math.floor(r * of.length))]!;
}

/** The painted species (paintedTrees.ts, in this order): three broad-leaved,
 * a black pine, a cedar and bamboo. */
const BROAD = ['wood0', 'wood1', 'wood2'];
const CONIFERS = ['wood3', 'wood4', 'wood4'];
const BAMBOO = 'wood5';

/** The species of the `k`th tree on a tile: woods grow in groves, of leaves,
 * of conifers or of bamboo, with a few strangers among them. */
function species(x: number, y: number, k: number): string {
  const r = roll(x, y, 5 + k * 100);
  const pick = roll(x, y, 7 + k * 100);
  if (patchNoise(x, y, 6, 8) > 0.74 && r < 0.8) return BAMBOO;
  const conifers = patchNoise(x, y, 8, 5) > 0.52;
  return any((r < 0.16 ? !conifers : conifers) ? CONIFERS : BROAD, pick);
}

/** How a painted leaf's colour varies: mostly shifts of green, the odd one
 * turning ochre. */
function leafTint(r: number): readonly [number, number] {
  return r > 0.87 ? [0xecd08c, 0.4] : [0xb4c8a8, r * 0.35];
}

/** What a tall crown must not cover. */
function wantsSeeing(map: MapSnapshot, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.size || y >= map.size) return false;
  const idx = y * map.size + x;
  const node = map.node[idx]!;
  return (
    map.buildingAt[idx] !== -1 ||
    node === Node.rock ||
    node === Node.sulfurVent ||
    node === Node.ironSand
  );
}

/**
 * How much of its height a tree keeps. The camera looks north from above, so
 * a crown covers the ground behind it: trees just south of a building or a
 * resource stay low, those beside one or south of a path a little lower.
 */
export function treeRoom(map: MapSnapshot, x: number, y: number): number {
  let room = 1;
  for (let dy = -2; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!wantsSeeing(map, x + dx, y + dy)) continue;
      const behind = dy < 0;
      room = Math.min(room, behind ? (dy === -1 ? 0.52 : 0.72) : 0.82);
    }
  }
  const north = (y - 1) * map.size + x;
  if (y > 0 && map.pathLevel[north] !== PathLevel.none) {
    room = Math.min(room, 0.72);
  }
  return room;
}

/**
 * The trees drawn for a tile with one on it: a tall one and a shorter one
 * beside it, so that the crowns close over a wood. The sim has the one tree,
 * and felling it takes both.
 */
function treesOn(x: number, y: number): Placed[] {
  const first = {
    dx: 0.22 + roll(x, y, 1) * 0.56,
    dz: 0.22 + roll(x, y, 2) * 0.56,
  };
  // The second across the tile from the first.
  const second = {
    dx: 0.18 + ((first.dx + 0.4 + roll(x, y, 9) * 0.2) % 0.64),
    dz: 0.18 + ((first.dz + 0.4 + roll(x, y, 10) * 0.2) % 0.64),
  };
  return [first, second].map(({dx, dz}, k) => ({
    key: species(x, y, k),
    x: x + dx,
    z: y + dz,
    turn: roll(x, y, 3 + k * 100) * Math.PI * 2,
    scale: (k === 0 ? 1.45 : 1) + roll(x, y, 4 + k * 100) * 0.65,
    wide: 0.85 + roll(x, y, 11 + k * 100) * 0.35,
    tint: leafTint(roll(x, y, 12 + k * 100)),
  }));
}

/**
 * How big a sapling is drawn, as a share of its full sapling size, in four
 * steps, from its growth (a sapling's nodeAmt, 0 to GROWTH_STEPS).
 */
export function saplingStage(growth: number): number {
  const share = Math.max(0, Math.min(1, growth / GROWTH_STEPS));
  return Math.min(3, Math.floor(share * 4));
}

/** A sapling's height in tiles, by stage. Every sapling is a young cedar,
 * pointed and alone, whatever it grows into, so that none is taken for one of
 * the round shrubs, which stand on ground free to build on. */
const SAPLING_HEIGHTS = [0.46, 0.64, 0.84, 1.06];
const SAPLING = 'wood4';

/** The stage of a sapling the view did not see planted. The view is not
 * told how far a sapling has grown (the sim keeps that in `nodeAmt`, which it
 * does not mirror), so one that was there already is drawn well along. */
export const FOUND_STAGE = 2;

/** The stage of a sapling planted at `planted`, by the sim's clock: it grows
 * by the sim's own rule, though a blocked one waits at the last stage. */
export function stageSince(planted: number, now: number): number {
  return saplingStage(Math.max(0, now - planted) / GROWTH_STEP_TICKS);
}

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

/** What stands for the node on a tile. `stage` is a sapling's. Fish are
 * placed by schoolAt instead. */
export function nodesAt(map: MapSnapshot, idx: number, stage = 3): Placed[] {
  const node = map.node[idx]!;
  if (node === Node.none || node === Node.fish) return [];
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  if (node === Node.tree) {
    const room = treeRoom(map, x, y);
    return treesOn(x, y).map(t => ({...t, scale: t.scale * room}));
  }
  if (node === Node.sapling) {
    return [
      {
        ...spot(x, y, 0.3),
        key: SAPLING,
        scale: SAPLING_HEIGHTS[stage]! * (0.92 + roll(x, y, 4) * 0.16),
        wide: 0.9,
        tint: [0xfff0a0, 0.25],
      },
    ];
  }
  // What lies flat stays near its tile's middle, where a pit would be built
  // on it.
  const placed = spot(x, y, 0.12);
  const spread = (low: number, high: number): number =>
    low + roll(x, y, 4) * (high - low);
  switch (node) {
    case Node.rock:
      return [
        {
          ...placed,
          key: any(ROCK_KEYS, roll(x, y, 7)),
          scale: spread(0.9, 1.1),
        },
      ];
    case Node.sulfurVent:
      return [
        {...placed, key: 'sulfurBed', scale: 1},
        {...placed, key: 'sulfur', scale: spread(0.95, 1.05)},
      ];
    case Node.ironSand:
      return [{...placed, key: 'ironSand', scale: spread(0.95, 1.05)}];
    default:
      return [];
  }
}

/** How far a school keeps from its tile's middle, away from the bank. */
const OFF_BANK = 0.42;

/** Where on its tile a fishing ground's school circles: the middle, or in a
 * tile on the bank a little out toward the open water. */
export function schoolAt(
  map: Pick<MapSnapshot, 'size' | 'terrain'>,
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

/** Where a felled tree stood: the stump of the taller one. */
export function stumpAt(size: number, idx: number): Placed {
  const [tree] = treesOn(idx % size, (idx / size) | 0);
  const {x, z, turn} = tree!;
  return {key: 'stump', x, z, turn, scale: 1};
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
      ['fern', 5],
      ['tussock', 2],
      ['tuft', 2],
    ],
  },
};

/** Whether a tree stands on a tile beside this one, corners too. */
function besideWood(map: MapSnapshot, x: number, y: number): boolean {
  for (let ny = y - 1; ny <= y + 1; ny++) {
    for (let nx = x - 1; nx <= x + 1; nx++) {
      if (nx < 0 || ny < 0 || nx >= map.size || ny >= map.size) continue;
      if (map.node[ny * map.size + nx] === Node.tree) return true;
    }
  }
  return false;
}

/** The chance of shrubs: along the edge of a wood, and on forest ground. */
const SCRUB_BY_WOOD = 0.18;
const SCRUB_ON_FOREST = 0.36;
/** And the odd one strayed out on the open meadow. */
const SCRUB_IN_MEADOW = 0.02;

/** One or two low shrubs, as gather where woods thin out. */
function scrub(x: number, y: number): Placed[] {
  const count = roll(x, y, 80) < 0.45 ? 2 : 1;
  return Array.from({length: count}, (_, n) => ({
    key: any(SHRUB_KEYS, roll(x, y, 81 + n)),
    x: x + 0.2 + roll(x, y, 83 + n) * 0.6,
    z: y + 0.2 + roll(x, y, 85 + n) * 0.6,
    turn: roll(x, y, 87 + n) * Math.PI * 2,
    scale: 0.26 + roll(x, y, 89 + n) * 0.22,
    tint: leafTint(roll(x, y, 91 + n)),
  }));
}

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
  if (besideWater(map, x, y)) {
    const r = roll(x, y, 63);
    if (r < 0.4) return [at(0, 'reed', 0.8, 1.2), at(1, 'reedWide', 0.7, 1.1)];
    // Stones along the bank.
    if (r < 0.58) return [at(0, 'bankStones', 0.8, 1.2)];
  }
  if (terrain === Terrain.mountain && roll(x, y, 96) < 0.1) {
    return [at(0, 'boulder', 0.8, 1.2)];
  }
  if (terrain === Terrain.forest) {
    const r = roll(x, y, 97);
    if (r < 0.03) return [at(0, 'log', 0.8, 1.2)];
    if (r < 0.07) return [at(0, 'mushrooms', 0.7, 1.2)];
  }
  if (
    terrain === Terrain.flat &&
    patchNoise(x, y, 6, 64) > FLOWER_DRIFT &&
    roll(x, y, 65) < 0.3
  ) {
    return [at(0, pickFrom(FLOWERS, patchNoise(x, y, 11, 66)), 0.7, 1.1)];
  }
  const scrubby =
    terrain === Terrain.forest
      ? SCRUB_ON_FOREST
      : (terrain === Terrain.flat || terrain === Terrain.hillside) &&
          besideWood(map, x, y)
        ? SCRUB_BY_WOOD
        : terrain === Terrain.flat
          ? SCRUB_IN_MEADOW
          : 0;
  if (roll(x, y, 79) < scrubby) return scrub(x, y);
  const growth = GROWTH[terrain];
  if (!growth) return [];
  const [barest, lushest] = growth.chance;
  const lush = patchNoise(x, y, 7, 67) ** 2;
  if (roll(x, y, 68) > barest + (lushest - barest) * lush) return [];
  const count = 1 + Math.floor(roll(x, y, 69) * growth.most);
  const out: Placed[] = [];
  for (let n = 0; n < count; n++) {
    const key = pickFrom(growth.mix, roll(x, y, 70 + n));
    // A painted fern is sized in tiles; the pack's growth by its own size.
    out.push(key === 'fern' ? at(n, key, 0.3, 0.55) : at(n, key, 0.75, 1.25));
  }
  return out;
}

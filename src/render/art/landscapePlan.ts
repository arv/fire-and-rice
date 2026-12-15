import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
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
import {
  fordWater,
  heightAt,
  WATER_SURFACE,
  type HeightMap,
} from '../heights.ts';
import {Kind} from '../seasonLook.ts';
import {stemsAt, type StemCut} from './trunks.ts';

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
  /** What the seasons make of it (seasonShader.ts): its kind, the moment of
   * the year it turns at (0..1, from where it stands) and a shade. */
  season?: Seed;
}

/** A thing's look through the year: from its place, so that the same place
 * keeps its character from one year to the next. */
export interface Seed {
  /** A Kind (seasonShader). */
  kind: number;
  /** 0..1: its moment in the year, ±half of the spread either side. */
  turn: number;
  /** 0..1: the summer's own variety. */
  shade: number;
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
const PINE = 'wood3';
const CEDAR = 'wood4';
const BAMBOO = 'wood5';

/** The species of the `k`th tree on a tile. A Japanese wood is groves of
 * leaves (cherry, maple, ginkgo; about half of it), tall cedar groves and
 * stands of black pine, with patches of bamboo between them. */
function species(x: number, y: number, k: number): string {
  const r = roll(x, y, 5 + k * 100);
  if (patchNoise(x, y, 6, 8) > 0.7 && r < 0.85) return BAMBOO;
  const leaves = patchNoise(x, y, 8, 5);
  if (leaves > 0.4) return any(BROAD, roll(x, y, 7 + k * 100));
  // Cedar groves and pine stands, each mostly its own.
  const cedar = patchNoise(x, y, 7, 6) > 0.45;
  return (r < 0.15 ? !cedar : cedar) ? CEDAR : PINE;
}

/** The kinds of a painted tree. The conifers and bamboo are evergreens; the
 * broadleaves are cherries, maples and ginkgos in groves of their own, so
 * that spring and autumn show in every wood, and the rest plain green
 * leaves, which are olive and russet in autumn. A few strays stand away from
 * their groves. */
export function broadKind(x: number, y: number, k: number): Kind {
  const grove = patchNoise(x, y, 9, 201);
  const maples = patchNoise(x, y, 8, 202);
  const r = roll(x, y, 203 + k * 100);
  if (grove > 0.62 && r < 0.88) return Kind.cherry;
  if (maples > 0.6 && r < 0.9) return Kind.maple;
  if (grove < 0.2 && r < 0.8) return Kind.ginkgo;
  if (r > 0.985) return Kind.cherry;
  if (r > 0.965) return Kind.maple;
  if (r < 0.015) return Kind.ginkgo;
  return Kind.other;
}

/** A tree's own moment in the year, smooth over the land so that a grove
 * turns together, with a little of its own. */
function turnAt(x: number, y: number, salt: number): number {
  return patchNoise(x, y, 7, 204) * 0.6 + roll(x, y, salt) * 0.4;
}

function seedOf(kind: Kind, x: number, y: number, k: number): Seed {
  return {
    kind,
    turn: turnAt(x, y, 205 + k * 100),
    shade: roll(x, y, 12 + k * 100),
  };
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
  if (y > 0 && map.pathLevel[north]! >= PathLevel.trail) {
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
  return [first, second].map(({dx, dz}, k) => {
    const key = species(x, y, k);
    return {
      key,
      x: x + dx,
      z: y + dz,
      turn: roll(x, y, 3 + k * 100) * Math.PI * 2,
      // Cedars stand tall and slim over the rest of the wood.
      scale:
        ((k === 0 ? 1.45 : 1) + roll(x, y, 4 + k * 100) * 0.65) *
        (key === CEDAR ? 1.35 : 1),
      wide:
        (0.85 + roll(x, y, 11 + k * 100) * 0.35) * (key === CEDAR ? 0.8 : 1),
      season: seedOf(
        BROAD.includes(key) ? broadKind(x, y, k) : Kind.evergreen,
        x,
        y,
        k,
      ),
    };
  });
}

/** The pack's piles of petals and leaves: two of each, laid under the
 * trees that shed them. */
const LITTER: Partial<Record<Kind, readonly string[]>> = {
  [Kind.cherry]: ['litterCherry0', 'litterCherry1'],
  [Kind.maple]: ['litterMaple0', 'litterMaple1'],
  [Kind.ginkgo]: ['litterGinkgo0', 'litterGinkgo1'],
};

/** What lies under the trees of a tile: a pile from each that sheds a
 * colour (a cherry's petals, a maple's or a ginkgo's leaves). It is there only
 * in the season that tree sheds, and then it is the only thing lying there. */
function litterOn(x: number, y: number, trees: readonly Placed[]): Placed[] {
  const out: Placed[] = [];
  for (const [k, tree] of trees.entries()) {
    const kind = tree.season!.kind;
    const keys = LITTER[kind as Kind];
    if (!keys) continue;
    const around = roll(x, y, 220 + k) * Math.PI * 2;
    const reach = 0.12 + roll(x, y, 222 + k) * 0.22;
    out.push({
      key: any(keys, roll(x, y, 224 + k)),
      // Within its own tile, as everything the plan places is.
      x: Math.min(
        x + 0.97,
        Math.max(x + 0.03, tree.x + Math.cos(around) * reach),
      ),
      z: Math.min(
        y + 0.97,
        Math.max(y + 0.03, tree.z + Math.sin(around) * reach),
      ),
      turn: roll(x, y, 226 + k) * Math.PI * 2,
      scale: 0.9 + roll(x, y, 228 + k) * 0.5,
      season: tree.season!,
    });
  }
  return out;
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

/** How far from its tile's middle a sapling may stand, and what lies
 * flat. */
const SAPLING_LOOSE = 0.3;
const BED_LOOSE = 0.12;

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

/** Where on its tile a sapling stands, from the day it is planted. */
export function saplingSpot(x: number, y: number): {x: number; z: number} {
  return spot(x, y, SAPLING_LOOSE);
}

/** The middle of what lies on a tile: a rock outcrop, a bed of sand. */
export function bedSpot(x: number, y: number): {x: number; z: number} {
  return spot(x, y, BED_LOOSE);
}

/**
 * The stems of each tree on a tile, the tree a woodcutter fells first, as
 * they stand `up` metres from the ground: where the bark of each is there,
 * in tiles and as the map lies (`edge` takes radians from due south). A tree
 * has the one trunk; bamboo is a clump of canes.
 */
export function trunksOn(
  map: MapSnapshot,
  idx: number,
  up: number,
): StemCut[][] {
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  const room = treeRoom(map, x, y);
  return treesOn(x, y).map(tree => {
    // As the layer stands it (landscapeLayer.ts): `scale` tiles high, wider
    // by `wide`, and turned about its foot.
    const tall = tree.scale * room;
    const wide = tall * (tree.wide ?? 1);
    const cos = Math.cos(tree.turn);
    const sin = Math.sin(tree.turn);
    const y = up / METRES_PER_TILE / tall;
    return stemsAt(Number(tree.key.slice(4)), y).map(at => {
      return {
        x: tree.x + (at.x * cos + at.z * sin) * wide,
        z: tree.z + (at.z * cos - at.x * sin) * wide,
        radius: at.radius * wide,
        edge: from => at.edge(from - tree.turn) * wide,
      };
    });
  });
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
    const trees = treesOn(x, y);
    return [
      ...trees.map(t => ({...t, scale: t.scale * room})),
      ...litterOn(x, y, trees),
    ];
  }
  if (node === Node.sapling) {
    return [
      {
        ...spot(x, y, SAPLING_LOOSE),
        key: SAPLING,
        scale: SAPLING_HEIGHTS[stage]! * (0.92 + roll(x, y, 4) * 0.16),
        wide: 0.9,
        season: {kind: Kind.evergreen, turn: 0.5, shade: 0.5},
      },
    ];
  }
  // What lies flat stays near its tile's middle, where a pit would be built
  // on it.
  const placed = spot(x, y, BED_LOOSE);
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

/** The furthest a school swims from its tile's middle, along each of the
 * map's axes: just short of the tile's edge. */
export const SCHOOL_REACH = 0.42;
/** How deep the middle of its tile is where a school keeps to it: its whole
 * circle is then in water that shows. */
const SCHOOL_DEEP = 0.3;
/** The places round a tile a school may make for: its sides, then its
 * corners. */
const SCHOOL_PLACES = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

/**
 * Where on its tile a fishing ground's school circles: the middle where the
 * water is deep, else the deepest of the places round it. The ground is drawn
 * from its corners (heights.ts), so the first water tile off a bank shelves
 * from nothing, and water hemmed in by land may show in one corner only. Of
 * places as deep as each other, the nearest the middle.
 */
export function schoolAt(map: HeightMap, idx: number): {x: number; z: number} {
  const x = (idx % map.size) + 0.5;
  const z = ((idx / map.size) | 0) + 0.5;
  let school = {x, z};
  let bed = heightAt(map, x, z);
  if (bed <= WATER_SURFACE - SCHOOL_DEEP) return school;
  for (const [dx, dz] of SCHOOL_PLACES) {
    const place = {x: x + dx * SCHOOL_REACH, z: z + dz * SCHOOL_REACH};
    const there = heightAt(map, place.x, place.z);
    // Deeper by more than the sums' rounding: a straight bank's far side is
    // as deep at its ends as in its middle.
    if (there < bed - 1e-6) {
      school = place;
      bed = there;
    }
  }
  return school;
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
    map.pathLevel[idx]! < PathLevel.trail &&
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
    const at = ny * map.size + nx;
    if (map.terrain[at] === Terrain.water || fordWater(map, at)) return true;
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

/** Whether a key is one of the pack's grass clumps. */
export function isGrass(key: string): boolean {
  return key === 'tuft' || key === 'tuftSmall' || key === 'tussock';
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
const SCRUB_IN_MEADOW = 0.08;

/** Most shrubs are plain green; some are azaleas, which flower in spring, and
 * some are small maples. They too grow in patches. */
function shrubKind(x: number, y: number, n: number): Kind {
  const patch = patchNoise(x, y, 7, 206);
  const r = roll(x, y, 207 + n);
  if (patch > 0.62 && r < 0.35) return Kind.cherry;
  if (patch < 0.28 && r < 0.6) return Kind.maple;
  return Kind.other;
}

/** One or two low shrubs, as gather where woods thin out. */
function scrub(x: number, y: number): Placed[] {
  const count = roll(x, y, 80) < 0.45 ? 2 : 1;
  return Array.from({length: count}, (_, n) => ({
    key: any(SHRUB_KEYS, roll(x, y, 81 + n)),
    x: x + 0.2 + roll(x, y, 83 + n) * 0.6,
    z: y + 0.2 + roll(x, y, 85 + n) * 0.6,
    turn: roll(x, y, 87 + n) * Math.PI * 2,
    scale: 0.26 + roll(x, y, 89 + n) * 0.22,
    season: seedOf(shrubKind(x, y, n), x, y, 3 + n),
  }));
}

/** Flowers come in drifts, here and there on the flat. */
const FLOWER_DRIFT = 0.68;
/** The meadow's flowers (grassField.ts paints them): spring's nanohana, the
 * tall yellow rapeseed, and renge, the low pink milk vetch; and kikyo, the
 * violet bellflower of the warm half of the year. */
export const NANOHANA = 0;
export const RENGE = 1;
export const KIKYO = 2;
export const BLOOM_KINDS = 3;

/** A tuft of painted flowers standing in the grass. */
export interface Bloom {
  x: number;
  z: number;
  /** Which flower: NANOHANA, RENGE or KIKYO. */
  kind: number;
  /** One of spring's own, open only then (seasonLook.ts, `springBloom`);
   * the others are open through the warm half of the year. */
  spring: boolean;
  /** 0..1, the smallest to the largest. */
  size: number;
  /** 0..1: which way it faces. */
  turn: number;
}

/**
 * The flowers on a tile of open meadow: a few that stand through the warm
 * half of the year, in their drifts, and spring's own in more drifts, one
 * kind to a drift with a few of the other, so that the meadow is bright for
 * the match's opening. None beside water or where nothing may lie.
 */
export function bloomsAt(
  map: MapSnapshot,
  idx: number,
  doors: ReadonlySet<number>,
): Bloom[] {
  if (!isOpen(map, idx, doors) || map.terrain[idx] !== Terrain.flat) return [];
  if (fordWater(map, idx)) return [];
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  if (besideWater(map, x, y)) return [];
  const out: Bloom[] = [];
  // Where the tile's flowers gather: they stand bunched, not spread over it.
  const cx = x + 0.25 + roll(x, y, 90) * 0.5;
  const cz = y + 0.25 + roll(x, y, 91) * 0.5;
  const add = (n: number, kind: number): void => {
    // No further than the tile's own edge: the next tile was not asked.
    const far = roll(x, y, 100 + n * 4) ** 2 * 0.25;
    const round = roll(x, y, 101 + n * 4) * Math.PI * 2;
    out.push({
      x: cx + Math.cos(round) * far,
      z: cz + Math.sin(round) * far,
      kind,
      spring: kind !== KIKYO,
      // Most are small, a few large.
      size: roll(x, y, 102 + n * 4) ** 2,
      turn: roll(x, y, 103 + n * 4),
    });
  };
  if (patchNoise(x, y, 6, 64) > FLOWER_DRIFT && roll(x, y, 65) < 0.25) {
    add(8, KIKYO);
  }
  // Uneven on purpose: thick in the heart of a drift, broken up by a finer
  // grain, a stray here and there outside it, and long stretches of none.
  const drift = patchNoise(x, y, 7, 74);
  const heart = Math.min(1, Math.max(0, (drift - 0.5) / 0.22));
  const grain = patchNoise(x, y, 2.2, 79);
  const chance = 0.012 + heart * heart * (grain > 0.42 ? 0.75 : 0.08);
  if (roll(x, y, 75) < chance) {
    const drifts = patchNoise(x, y, 9, 76) < 0.5 ? NANOHANA : RENGE;
    const count = 1 + Math.floor(roll(x, y, 77) * (1 + heart * 4));
    for (let n = 0; n < count; n++) {
      add(n, roll(x, y, 78 + n) < 0.12 ? NANOHANA + RENGE - drifts : drifts);
    }
  }
  return out;
}

/** The small things on a tile: none where anything stands, a trail runs, is
 * built on or is someone's doorstep. */
export function scatterAt(
  map: MapSnapshot,
  idx: number,
  doors: ReadonlySet<number>,
): Placed[] {
  // Nothing lies in the river over a ford.
  if (fordWater(map, idx)) return [];
  return scatterBase(map, idx, doors);
}

function scatterBase(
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
  const meadow = meadowAt(x, y, terrain, at);
  if (meadow) return meadow;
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
    out.push(
      key === 'fern'
        ? {
            ...at(n, key, 0.3, 0.55),
            season: seedOf(Kind.fern, x, y, 6 + n),
          }
        : at(n, key, 0.75, 1.25),
    );
  }
  return out;
}

/** Where small stones lie over open meadow (Erik: Northgard "has a lot of
 * trees and rocks and things everywhere"; the trees are the sim's own, from
 * mapGen.ts). */
const MEADOW_STONES = 0.62;

/**
 * Stones over open meadow. Scenery only: the sim knows none of them, so they
 * are never quarried and never stand in a building's way. They lie only where
 * scatter may (isOpen: no node, building, path or doorstep), so building on a
 * tile clears it. Null leaves the tile to the usual growth.
 */
function meadowAt(
  x: number,
  y: number,
  terrain: number,
  at: (n: number, key: string, low: number, high: number) => Placed,
): Placed[] | null {
  if (terrain !== Terrain.flat) return null;
  if (patchNoise(x, y, 11, 304) > MEADOW_STONES && roll(x, y, 305) < 0.4) {
    return [at(0, 'fieldStones', 0.8, 1.2), at(1, 'pebbles', 0.8, 1.2)];
  }
  return null;
}

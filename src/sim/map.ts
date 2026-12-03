/**
 * The map: a square grid of tiles as structure-of-arrays. Task 1A owns this
 * file, mapFile.ts and defs/terrain.ts; what other tasks lean on is the
 * `GameMap` shape, the play-area helpers and `tileBlocks`.
 *
 * Coordinates: tile (x, y) covers [x, x+1) × [y, y+1) in world units, its
 * index is y * size + x, and unit positions are continuous in the same
 * units (a tile's centre is x + 0.5). In three.js, tile x is world x and
 * tile y is world z.
 *
 * The grid is larger than the playable square centred in it; the ring
 * around is scenery nothing may walk or build on (shared/grid.ts).
 */
import {gridFor, tileCount} from '../shared/grid.ts';
import {nodeDef, terrainDef} from './defs/terrain.ts';
import * as Terrain from './ids/terrainIdEnum.ts';
import {
  f32Array,
  i32Array,
  int,
  record,
  refine,
  u8Array,
  type Infer,
  type Type,
} from './schema.ts';

/** The water plane's height: terrain under water dips below this. */
export const WATER_LEVEL = -0.3;

export const MAP_SHAPE = record({
  /** Full grid side in tiles. */
  size: int(1),
  /** Playable side, centred in the grid. */
  play: int(1),
  /** TerrainId per tile. */
  terrain: u8Array(),
  /** 1 = salt water, where harbours may stand; 0 for rivers, lakes and
   * land. Meaningless where the terrain is not water. */
  sea: u8Array(),
  /** NodeId per tile: what stands there. */
  node: u8Array(),
  /** What is left in the node (loads, or 1 for a tree); how far a sapling
   * has grown, in GROWTH_STEPS. */
  nodeAmt: u8Array(),
  /** 1 = not walkable. Derived from the three above and buildingAt, and
   * kept up to date tile by tile (recomputeTileBlocked). */
  blocked: u8Array(),
  /** Id of the building covering the tile, -1 if none. */
  buildingAt: i32Array(),
  /** PathLevel per tile: trails. */
  pathLevel: u8Array(),
  /** Foot traffic, for trails. */
  wear: f32Array(),
  /** Elevation per tile in world units. */
  height: f32Array(),
});

export type GameMap = Infer<typeof MAP_SHAPE>;

export const MAP_TYPE: Type<GameMap> = refine(MAP_SHAPE, map => {
  const tiles = tileCount(map.size);
  const grids = [
    map.terrain,
    map.sea,
    map.node,
    map.nodeAmt,
    map.blocked,
    map.buildingAt,
    map.pathLevel,
    map.wear,
    map.height,
  ];
  return grids.every(g => g.length === tiles)
    ? null
    : 'map grids do not match its size';
});

/**
 * The grids a client is sent, in wire order. Everything that mirrors the
 * map — snapshots, tile deltas, the binary init frame, the shell's mirror —
 * is derived from this list, so a new mirrored grid is added here and
 * nowhere else. Grids the client does not need stay out of it.
 */
export const MIRRORED_GRIDS = [
  'terrain',
  'sea',
  'node',
  'blocked',
  'pathLevel',
  'buildingAt',
  'height',
] as const;
export type MirroredGrid = (typeof MIRRORED_GRIDS)[number];

/** A zeroed array of the type a mirrored grid has, for whoever rebuilds the
 * grids from bytes. */
export function emptyGrid(
  grid: MirroredGrid,
  tiles: number,
): Uint8Array | Int32Array | Float32Array {
  if (grid === 'buildingAt') return new Int32Array(tiles);
  if (grid === 'height') return new Float32Array(tiles);
  return new Uint8Array(tiles);
}

/** What the renderer and UI mirror of the map (protocol MapSnapshot), and
 * all that placement rules and pathfinding need. */
export type MapView = Pick<GameMap, 'size' | 'play' | MirroredGrid>;

/** Whether water at this tile is sea, where a harbour may stand. */
export function isCoast(map: MapView, idx: number): boolean {
  return map.terrain[idx] === Terrain.water && map.sea[idx] === 1;
}

export interface PlayArea {
  size: number;
  play: number;
}

/** First playable row and column (the margin's width). */
export function playMin(map: PlayArea): number {
  return (map.size - map.play) / 2;
}

/** One past the last playable row and column. */
export function playMax(map: PlayArea): number {
  return playMin(map) + map.play;
}

export function inPlayArea(map: PlayArea, x: number, y: number): boolean {
  const p0 = playMin(map);
  const p1 = p0 + map.play;
  return x >= p0 && y >= p0 && x < p1 && y < p1;
}

/** Whether the landscape alone keeps walkers off a tile. */
export function tileBlocks(terrain: number, node: number): boolean {
  return !terrainDef(terrain).walkable || nodeDef(node).blocks;
}

export function recomputeTileBlocked(map: GameMap, idx: number): void {
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  map.blocked[idx] =
    !inPlayArea(map, x, y) ||
    map.buildingAt[idx] !== -1 ||
    tileBlocks(map.terrain[idx]!, map.node[idx]!)
      ? 1
      : 0;
}

export function recomputeBlocked(map: GameMap): void {
  for (let i = 0; i < map.blocked.length; i++) recomputeTileBlocked(map, i);
}

/** A flat, empty map with a playable side of `play` tiles. */
export function blankMap(play: number): GameMap {
  const size = gridFor(play);
  const tiles = tileCount(size);
  const map: GameMap = {
    size,
    play,
    terrain: new Uint8Array(tiles),
    sea: new Uint8Array(tiles),
    node: new Uint8Array(tiles),
    nodeAmt: new Uint8Array(tiles),
    blocked: new Uint8Array(tiles),
    buildingAt: new Int32Array(tiles).fill(-1),
    pathLevel: new Uint8Array(tiles),
    wear: new Float32Array(tiles),
    height: new Float32Array(tiles),
  };
  recomputeBlocked(map);
  return map;
}

/** A seat's headquarters: the top-left tile of its 3×3 footprint. */
export interface StartSpot {
  x: number;
  y: number;
}

/**
 * Terrain and tile nodes (hand-off section 2). The hand-off gives no
 * speeds: those are first guesses.
 */
import * as NodeIdNs from '../ids/nodeIdEnum.ts';
import * as TerrainIdNs from '../ids/terrainIdEnum.ts';
import type {NodeId, TerrainId} from '../ids/types.ts';
import {minutes, seconds} from './time.ts';

export interface TerrainDef {
  id: TerrainId;
  key: string;
  name: string;
  walkable: boolean;
  /** Walking speed multiplier on this ground. */
  speed: number;
  /** Ordinary buildings may stand here. */
  buildable: boolean;
}

function ground(
  id: TerrainId,
  key: string,
  name: string,
  walkable: boolean,
  speed: number,
  buildable: boolean,
): TerrainDef {
  return {id, key, name, walkable, speed, buildable};
}

/** In id order. */
export const TERRAIN_DEFS: readonly TerrainDef[] = [
  ground(TerrainIdNs.flat, 'flat', 'Flat land', true, 1, true),
  ground(TerrainIdNs.wetFlat, 'wetFlat', 'Wet flat land', true, 1, true),
  ground(TerrainIdNs.hillside, 'hillside', 'Hillside', true, 0.75, true),
  // Steep: walked slowly, at full speed by pack horses, and not built on
  // (but for a pit on its iron sand).
  ground(TerrainIdNs.mountain, 'mountain', 'Mountain', true, 0.5, false),
  ground(TerrainIdNs.forest, 'forest', 'Forest', true, 0.8, false),
  ground(TerrainIdNs.water, 'water', 'Water', false, 0, false),
];

export const TERRAIN_IDS: readonly TerrainId[] = TERRAIN_DEFS.map(d => d.id);

export function terrainDef(id: number): TerrainDef {
  return TERRAIN_DEFS[id]!;
}

export interface NodeDef {
  id: NodeId;
  key: string;
  name: string;
  /** Standing in the way of walkers. */
  blocks: boolean;
  /** Loads a fresh node holds, and the ticks for one to come back (0 =
   * never). The hand-off gives neither: guesses. */
  amount: number;
  regrowTicks: number;
}

function node(
  id: NodeId,
  key: string,
  name: string,
  blocks: boolean,
  amount: number,
  regrowTicks = 0,
): NodeDef {
  return {id, key, name, blocks, amount, regrowTicks};
}

/** In id order. */
export const NODE_DEFS: readonly NodeDef[] = [
  node(NodeIdNs.none, 'none', 'Nothing', false, 0),
  node(NodeIdNs.tree, 'tree', 'Mature tree', true, 1),
  // A sapling holds no loads: its nodeAmt counts its growth instead.
  node(NodeIdNs.sapling, 'sapling', 'Sapling', false, 0),
  node(NodeIdNs.rock, 'rock', 'Rock', true, 40),
  node(NodeIdNs.sulfurVent, 'sulfurVent', 'Sulfur vent', false, 40),
  node(NodeIdNs.ironSand, 'ironSand', 'Iron sand', false, 60),
  node(NodeIdNs.fish, 'fish', 'Fish stock', false, 20, seconds(60)),
];

export const NODE_IDS: readonly NodeId[] = NODE_DEFS.map(d => d.id);

export function nodeDef(id: number): NodeDef {
  return NODE_DEFS[id]!;
}

/** The grounds each node may lie on. */
const NODE_GROUND: Readonly<Record<number, readonly TerrainId[]>> = {
  [NodeIdNs.tree]: [
    TerrainIdNs.forest,
    TerrainIdNs.flat,
    TerrainIdNs.hillside,
  ],
  [NodeIdNs.sapling]: [
    TerrainIdNs.forest,
    TerrainIdNs.flat,
    TerrainIdNs.hillside,
  ],
  [NodeIdNs.rock]: [
    TerrainIdNs.flat,
    TerrainIdNs.hillside,
    TerrainIdNs.mountain,
  ],
  [NodeIdNs.sulfurVent]: [
    TerrainIdNs.flat,
    TerrainIdNs.hillside,
    TerrainIdNs.mountain,
  ],
  // River banks and some mountains.
  [NodeIdNs.ironSand]: [
    TerrainIdNs.flat,
    TerrainIdNs.wetFlat,
    TerrainIdNs.mountain,
  ],
  [NodeIdNs.fish]: [TerrainIdNs.water],
};

/** Whether `node` may lie on `terrain`. "Nothing" fits anywhere. */
export function nodeFits(node: number, terrain: number): boolean {
  return (
    node === NodeIdNs.none ||
    (NODE_GROUND[node]?.includes(terrain as TerrainId) ?? false)
  );
}

/** A planted tree matures in this long (hand-off section 6). Growth is
 * counted in GROWTH_STEPS steps, which must fit a byte of `nodeAmt`. */
export const TREE_GROW_TICKS = minutes(6);
export const GROWTH_STEPS = 180;
export const GROWTH_STEP_TICKS = TREE_GROW_TICKS / GROWTH_STEPS;

/**
 * The heights the generator and the editor's brushes build with, in world
 * units (all guesses). A footprint may span only MAX_SPREAD of them.
 */
export const LAND_HEIGHT = 0.1;
export const MIN_LAND_HEIGHT = 0;
export const MAX_HEIGHT = 4;
export const MOUNTAIN_HEIGHT = 1.8;
/** Water's surface is WATER_LEVEL (map.ts); beds lie between these. */
export const WATER_BED_HEIGHT = -0.7;
export const WATER_BED_MIN = -1.6;
export const WATER_BED_MAX = -0.4;

/** The largest height difference a footprint may span, by its side: larger
 * buildings need flatter ground (guess). */
export const MAX_SPREAD: Readonly<Record<number, number>> = {
  1: 0.8,
  2: 0.45,
  3: 0.35,
};
/** How far outside its walls a quarry looks for rock or a vent (guess). */
export const ROCK_REACH = 4;

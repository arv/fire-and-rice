/**
 * Terrain and tile nodes (hand-off section 2). The hand-off gives no
 * speeds: those are first guesses.
 */
import * as NodeIdNs from '../ids/nodeIdEnum.ts';
import * as TerrainIdNs from '../ids/terrainIdEnum.ts';
import type {NodeId, TerrainId} from '../ids/types.ts';
import {seconds} from './time.ts';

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
  node(NodeIdNs.sapling, 'sapling', 'Sapling', false, 1),
  node(NodeIdNs.rock, 'rock', 'Rock', true, 40),
  node(NodeIdNs.sulfurVent, 'sulfurVent', 'Sulfur vent', false, 40),
  node(NodeIdNs.ironSand, 'ironSand', 'Iron sand', false, 60),
  node(NodeIdNs.fish, 'fish', 'Fish stock', false, 20, seconds(60)),
];

export const NODE_IDS: readonly NodeId[] = NODE_DEFS.map(d => d.id);

export function nodeDef(id: number): NodeDef {
  return NODE_DEFS[id]!;
}

/** The largest height difference a footprint may span, by its side: larger
 * buildings need flatter ground (guess). */
export const MAX_SPREAD: Readonly<Record<number, number>> = {
  1: 0.8,
  2: 0.45,
  3: 0.35,
};
/** How far outside its walls a quarry looks for rock or a vent (guess). */
export const ROCK_REACH = 4;

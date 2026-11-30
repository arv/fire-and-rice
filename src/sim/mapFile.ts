/**
 * The map file: authored ground only. Match state (buildings, paving, wear)
 * and derived state (`blocked`) are rebuilt on load. Born in the editor,
 * owned by the sim so that every host — the worker, the server, a mission —
 * reads it the same way. Task 1A owns it.
 */
import {gridFor, MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid.ts';
import {NODE_IDS, TERRAIN_IDS} from './defs/terrain.ts';
import {
  blankMap,
  recomputeBlocked,
  type GameMap,
  type StartSpot,
} from './map.ts';
import {
  f32Array,
  int,
  list,
  record,
  str,
  u8Array,
  type Infer,
} from './schema.ts';

export const MAP_FILE_FORMAT = 'sengoku-map';
export const MAP_FILE_VERSION = 1;

const MAP_FILE = record({
  format: str(),
  version: int(),
  name: str(64),
  play: int(MIN_MAP_SIZE, MAX_MAP_SIZE),
  /** Seats the map is made for; `starts` has this many. */
  players: int(1, 4),
  starts: list(record({x: int(0), y: int(0)}), 4),
  terrain: u8Array(),
  sea: u8Array(),
  node: u8Array(),
  nodeAmt: u8Array(),
  height: f32Array(),
});

/** The document as JSON: byte grids as base64. */
export type MapFile = {[K in keyof Infer<typeof MAP_FILE>]: unknown} & {
  format: string;
};

export interface AuthoredMap {
  map: GameMap;
  players: number;
  starts: StartSpot[];
  name: string;
}

export function serializeMapFile(state: AuthoredMap): string {
  const {map} = state;
  return JSON.stringify(
    MAP_FILE.encode({
      format: MAP_FILE_FORMAT,
      version: MAP_FILE_VERSION,
      name: state.name,
      play: map.play,
      players: state.players,
      starts: state.starts,
      terrain: map.terrain,
      sea: map.sea,
      node: map.node,
      nodeAmt: map.nodeAmt,
      height: map.height,
    }),
  );
}

function bad(reason: string): never {
  throw new Error(`not a valid map file: ${reason}`);
}

/** From a parsed JSON document. Every call returns fresh arrays. */
export function parseMapData(raw: unknown): AuthoredMap {
  let file: Infer<typeof MAP_FILE>;
  try {
    file = MAP_FILE.decode(raw);
  } catch (err) {
    bad(err instanceof Error ? err.message : String(err));
  }
  if (file.format !== MAP_FILE_FORMAT) bad('wrong format tag');
  if (file.version !== MAP_FILE_VERSION) bad(`version ${file.version}`);
  if (file.play % 2 !== 0) bad('the playable side must be even');
  if (file.starts.length !== file.players) bad('one start per player');
  const map = blankMap(file.play);
  const tiles = map.terrain.length;
  const grids = [file.terrain, file.sea, file.node, file.nodeAmt, file.height];
  if (grids.some(g => g.length !== tiles)) {
    bad(`grids must be ${gridFor(file.play)} tiles square`);
  }
  const terrains = new Set<number>(TERRAIN_IDS);
  const nodes = new Set<number>(NODE_IDS);
  if (!file.terrain.every(t => terrains.has(t))) bad('unknown terrain');
  if (!file.sea.every(s => s <= 1)) bad('sea is 0 or 1');
  if (!file.node.every(n => nodes.has(n))) bad('unknown node');
  if (!file.height.every(h => Number.isFinite(h))) bad('bad height');
  if (file.starts.some(s => s.x + 3 > map.size || s.y + 3 > map.size)) {
    bad('a start is off the map');
  }
  map.terrain.set(file.terrain);
  map.sea.set(file.sea);
  map.node.set(file.node);
  map.nodeAmt.set(file.nodeAmt);
  map.height.set(file.height);
  recomputeBlocked(map);
  return {map, players: file.players, starts: file.starts, name: file.name};
}

export function parseMapFile(json: string): AuthoredMap {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    bad('not JSON');
  }
  return parseMapData(raw);
}

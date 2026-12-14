/**
 * What grows and runs out by itself: saplings maturing into trees and fish
 * stocks coming back. It is also how everyone else takes from a node and
 * plants a tree, so the bookkeeping of `node` and `nodeAmt` lives here. Task
 * 1A owns it. (The forester choosing where to plant is a production job.)
 *
 * No slice: a sapling's growth is counted in its `nodeAmt`, so saplings
 * painted in the editor, planted in play and loaded from a save all grow
 * alike.
 */
import {inBounds, tileIdx} from '../../shared/grid.ts';
import {
  GROWTH_STEP_TICKS,
  GROWTH_STEPS,
  NODE_DEFS,
  nodeDef,
  nodeFits,
} from '../defs/terrain.ts';
import {forEachKeptTile, type Facing} from '../footprint.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as PathLevel from '../ids/pathLevelEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import {inPlayArea, type MapView} from '../map.ts';
import {isDead, tileChanged, type World} from '../world.ts';
import type {System} from './system.ts';

/**
 * Take one load from the node on a tile: false if it has none to give. A
 * spent node leaves the map (a felled tree, a worked-out rock), except one
 * that regrows (a fished-out stock stays, empty, until it recovers).
 */
export function takeLoad(world: World, idx: number): boolean {
  const {map} = world;
  const node = map.node[idx]!;
  if (node === Node.none || node === Node.sapling) return false;
  if (map.nodeAmt[idx]! === 0) return false;
  map.nodeAmt[idx]!--;
  if (map.nodeAmt[idx] === 0 && nodeDef(node).regrowTicks === 0) {
    map.node[idx] = Node.none;
    tileChanged(world, idx);
  }
  return true;
}

/** The tiles nothing may grow over: in front of buildings' doors, and along
 * the sides of the turned ones, whose corners reach there. Asked of the world,
 * and of the client's mirror of it. */
export function keptTiles(
  size: number,
  buildings: Iterable<{
    type: BuildingTypeId;
    x: number;
    y: number;
    facing: Facing;
    angle: number;
  }>,
): Set<number> {
  const out = new Set<number>();
  for (const b of buildings) {
    forEachKeptTile(b, (x, y) => {
      if (inBounds(x, y, size)) out.add(tileIdx(x, y, size));
    });
  }
  return out;
}

/** How near a ford's causeway no tree is planted: its ends and the bank
 * they step off onto, so that the crossing and its bridge stay open. */
const FORD_ROOM = 3;

/** Whether a tile lies near a ford's causeway: within FORD_ROOM of a tile
 * of land with a river's water on two opposite sides (mapGen.ts layFords);
 * the sea's is no river. */
function byFord(map: MapView, idx: number): boolean {
  const {size, terrain, sea} = map;
  const wet = (x: number, y: number): boolean =>
    inBounds(x, y, size) &&
    terrain[tileIdx(x, y, size)] === Terrain.water &&
    sea[tileIdx(x, y, size)] === 0;
  const x0 = idx % size;
  const y0 = (idx / size) | 0;
  for (let y = y0 - FORD_ROOM; y <= y0 + FORD_ROOM; y++) {
    for (let x = x0 - FORD_ROOM; x <= x0 + FORD_ROOM; x++) {
      if (!inBounds(x, y, size) || wet(x, y)) continue;
      if (
        (wet(x - 1, y) && wet(x + 1, y)) ||
        (wet(x, y - 1) && wet(x, y + 1))
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Whether the ground of a tile takes a tree: open, with no trail, of a
 * kind trees grow on, and clear of a ford. Asked of the world, and of the
 * client's mirror of it. */
export function treeGround(map: MapView, idx: number): boolean {
  return (
    inPlayArea(map, idx % map.size, (idx / map.size) | 0) &&
    !map.blocked[idx] &&
    map.node[idx] === Node.none &&
    map.pathLevel[idx]! < PathLevel.trail &&
    nodeFits(Node.sapling, map.terrain[idx]!) &&
    !byFord(map, idx)
  );
}

/** Whether a tree could be planted on this tile: ground that takes one, and
 * nobody's doorstep or beside a turned wall. */
export function canPlantTree(world: World, idx: number): boolean {
  return (
    treeGround(world.map, idx) &&
    !keptTiles(world.map.size, world.buildings.values()).has(idx)
  );
}

/** Plant a sapling, which matures in TREE_GROW_TICKS. */
export function plantTree(world: World, idx: number): boolean {
  if (!canPlantTree(world, idx)) return false;
  world.map.node[idx] = Node.sapling;
  world.map.nodeAmt[idx] = 0;
  tileChanged(world, idx);
  return true;
}

/**
 * One growth step for every sapling. A grown one waits to become a tree,
 * which walkers cannot pass, while somebody stands on it or it has been
 * trodden or turned into a doorstep since it was planted.
 */
function growSaplings(world: World): void {
  const {map} = world;
  let inTheWay: Set<number> | null = null;
  for (let i = 0; i < map.node.length; i++) {
    if (map.node[i] !== Node.sapling) continue;
    if (map.nodeAmt[i]! < GROWTH_STEPS) map.nodeAmt[i]!++;
    if (map.nodeAmt[i]! < GROWTH_STEPS) continue;
    if (!inTheWay) {
      inTheWay = keptTiles(world.map.size, world.buildings.values());
      for (const u of world.units.values()) {
        if (isDead(u) || u.inside) continue;
        inTheWay.add(tileIdx(Math.floor(u.x), Math.floor(u.y), map.size));
      }
    }
    if (inTheWay.has(i) || map.pathLevel[i]! >= PathLevel.trail) continue;
    map.node[i] = Node.tree;
    map.nodeAmt[i] = nodeDef(Node.tree).amount;
    tileChanged(world, i);
  }
}

const REGROWING = NODE_DEFS.filter(d => d.regrowTicks > 0);

/** One load back to every node of a regrowing kind, on its beat. */
function regrow(world: World): void {
  const {map, tick} = world;
  for (const def of REGROWING) {
    if (tick % def.regrowTicks !== 0) continue;
    for (let i = 0; i < map.node.length; i++) {
      if (map.node[i] === def.id && map.nodeAmt[i]! < def.amount) {
        map.nodeAmt[i]!++;
      }
    }
  }
}

export function natureSystem(): System {
  return {
    name: 'nature',
    tick(world) {
      if (world.tick === 0) return;
      if (world.tick % GROWTH_STEP_TICKS === 0) growSaplings(world);
      regrow(world);
    },
  };
}

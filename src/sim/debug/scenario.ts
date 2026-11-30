/**
 * Ready-made situations for tests, the fuzz run and the speed measurement:
 * a headquarters with its opening stock, settlers before its door, and a
 * grove to cut.
 */
import {tileIdx} from '../../shared/grid.ts';
import type {SimCommand} from '../commands.ts';
import {START_STOCK} from '../defs/economy.ts';
import {nodeDef} from '../defs/terrain.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {playMin} from '../map.ts';
import {bareWorld} from '../testUtils.ts';
import {
  placeBuilding,
  spawnUnit,
  tileChanged,
  walkableTilesNear,
  type Building,
  type World,
} from '../world.ts';

/** Mature trees on every `gap`th tile of a square (or, with `depth`, a
 * strip) from its corner, where nobody stands and nothing is built. */
export function plantGrove(
  world: World,
  x0: number,
  y0: number,
  side: number,
  gap = 2,
  depth = side,
): void {
  const {map} = world;
  const stoodOn = new Set<number>();
  for (const u of world.units.values()) {
    stoodOn.add(tileIdx(Math.floor(u.x), Math.floor(u.y), map.size));
  }
  for (let y = y0; y < y0 + depth; y += gap) {
    for (let x = x0; x < x0 + side; x += gap) {
      const idx = tileIdx(x, y, map.size);
      if (map.blocked[idx] || stoodOn.has(idx)) continue;
      map.node[idx] = Node.tree;
      map.nodeAmt[idx] = nodeDef(Node.tree).amount;
      tileChanged(world, idx);
    }
  }
}

export function spawnSettlers(
  world: World,
  owner: number,
  x: number,
  y: number,
  count: number,
): void {
  const {size} = world.map;
  for (const idx of walkableTilesNear(world.map, x, y, count, 40)) {
    spawnUnit(
      world,
      UnitTypeId.settler,
      owner,
      (idx % size) + 0.5,
      ((idx / size) | 0) + 0.5,
    );
  }
}

export interface Village {
  world: World;
  hq: Building;
  /** Tile coordinates of the headquarters' corner. */
  at: {x: number; y: number};
}

/** A flat map with a headquarters in the middle, settlers, and a grove to
 * its west. */
export function village(settlers = 20, play = 64, seed = 1): Village {
  const world = bareWorld(1, play, seed);
  const middle = playMin(world.map) + play / 2;
  const at = {x: middle, y: middle};
  const hq = placeBuilding(world, BuildingTypeId.headquarters, 0, at.x, at.y, {
    built: true,
  });
  hq.stock = {...START_STOCK};
  spawnSettlers(world, 0, at.x + 1, at.y + 5, settlers);
  plantGrove(world, at.x - 18, at.y - 6, 10);
  world.pendingDeltas.length = 0;
  return {world, hq, at};
}

export function buildCommand(
  building: BuildingType,
  x: number,
  y: number,
): SimCommand {
  return {kind: K.build, building, x, y, facing: 0};
}

/** The milestone's chain as orders: two woodcutters at the grove and a
 * charcoal kiln between them and the headquarters. */
export function firstChain({at}: Village): SimCommand[] {
  return [
    buildCommand(BuildingTypeId.woodcutter, at.x - 8, at.y - 4),
    buildCommand(BuildingTypeId.woodcutter, at.x - 8, at.y + 1),
    buildCommand(BuildingTypeId.charcoalKiln, at.x - 4, at.y - 1),
  ];
}

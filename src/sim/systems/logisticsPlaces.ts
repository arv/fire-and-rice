/** Where hauling begins and ends: doors, and the stores among them. */
import {tileIdx} from '../../shared/grid.ts';
import {buildingDef} from '../defs/buildings.ts';
import {goodDef, totalGoods} from '../defs/goods.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import {connected, travelCost, UNREACHABLE} from '../routing.ts';
import type {Building, World} from '../world.ts';
import {isHeap, type Place} from './logisticsHeaps.ts';
import {isStore} from './logisticsJobs.ts';

/** The tile outside a building's door, where carriers arrive; a heap's own
 * tile. */
export function doorIdx(world: World, b: Place): number {
  if (isHeap(b)) return b.tile;
  const door = doorTile(footprintOf(b), b.facing);
  return tileIdx(door.x, door.y, world.map.size);
}

/** A seat's working storehouses. */
export function storesOf(world: World, owner: Owner): Building[] {
  const out: Building[] = [];
  for (const b of world.buildings.values()) {
    if (b.owner === owner && !b.dead && b.state === State.built && isStore(b)) {
      out.push(b);
    }
  }
  return out;
}

/** Whether a storehouse takes this good: the granary takes food only. */
export function accepts(store: Building, good: GoodId): boolean {
  const kind = buildingDef(store.type).store;
  return kind === 'all' || (kind === 'food' && goodDef(good).food);
}

/** Where a good that is sent straight to a seat's shelves goes: the
 * headquarters, or failing that another of its stores that takes it. */
export function homeStore(
  world: World,
  owner: Owner,
  good: GoodId,
): Building | undefined {
  const stores = storesOf(world, owner).filter(s => accepts(s, good));
  return stores.find(s => s.type === BuildingTypeId.headquarters) ?? stores[0];
}

/** The store that takes `good` nearest on foot from a tile, or undefined. */
export function nearestStore(
  world: World,
  stores: readonly Building[],
  fromTile: number,
  good: GoodId | 0,
): Building | undefined {
  let best: Building | undefined;
  let bestCost = UNREACHABLE;
  for (const store of stores) {
    if (good !== 0 && !accepts(store, good)) continue;
    const cost = travelCost(world, fromTile, doorIdx(world, store));
    if (cost < bestCost) {
      best = store;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Whether carriers can get from any of the seat's stores to this building's
 * door. A site they cannot reach never starts, and says so.
 */
export function reachableFromStore(world: World, b: Building): boolean {
  const door = doorIdx(world, b);
  return storesOf(world, b.owner).some(store =>
    connected(world, doorIdx(world, store), door),
  );
}

/** How many materials have reached a site. */
export function deliveredTo(site: Building): number {
  return totalGoods(buildingDef(site.type).cost) - totalGoods(site.needs);
}

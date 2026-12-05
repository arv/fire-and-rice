/**
 * Goods that lie in the open: what a building gave back when its owner
 * pulled it down. They are left on the tile outside the door where it stood,
 * and carriers take them to a store like any other load (a heap is a source
 * the matcher knows, and never a destination). A heap is gone when its last
 * good has been taken up; until then it waits, however long no store takes
 * it. Where a building is later put up over its tile the heap moves to the
 * nearest tile that can be walked.
 */
import {goodEntries, totalGoods, type GoodAmounts} from '../defs/goods.ts';
import type {EntityId, GoodId, Owner} from '../ids/types.ts';
import {counts, dict, int, record, type Infer} from '../schema.ts';
import {
  findBuilding,
  walkableTilesNear,
  type Building,
  type World,
} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

const HEAP = record({
  id: int(),
  owner: int(),
  /** The tile the goods lie on, and where carriers come for them. */
  tile: int(),
  goods: counts<GoodId>(),
});
export type Heap = Infer<typeof HEAP>;

/** A door that goods are taken from or brought to. */
export type Place = Building | Heap;

/** Added after saves were in players' hands: one without it has no heaps. */
export const heapsSlice = defineSlice(
  'logistics.heaps',
  dict(HEAP),
  () => new Map<EntityId, Heap>(),
  {addedLater: true},
);

export function isHeap(place: Place): place is Heap {
  return 'goods' in place;
}

/** The building or heap with this id. */
export function placeOf(world: World, id: EntityId): Place | undefined {
  return findBuilding(world, id) ?? getSlice(world, heapsSlice).get(id);
}

/** A seat's heaps. */
export function heapsOf(world: World, owner: Owner): Heap[] {
  const out: Heap[] = [];
  for (const heap of getSlice(world, heapsSlice).values()) {
    if (heap.owner === owner) out.push(heap);
  }
  return out;
}

/** Leave goods lying on a tile. They are in the ledger already (the caller
 * recovered them), and in no pile but the heap's. */
export function leaveGoods(
  world: World,
  owner: Owner,
  tile: number,
  goods: Readonly<GoodAmounts>,
): void {
  if (totalGoods(goods) === 0) return;
  const id = world.nextId++;
  const heap: Heap = {id, owner, tile, goods: {...goods}};
  getSlice(world, heapsSlice).set(id, heap);
}

/** Take away the heaps that have been carried off, and move those that a
 * building now stands on. */
export function tickHeaps(world: World): void {
  const heaps = getSlice(world, heapsSlice);
  const {size} = world.map;
  for (const [id, heap] of heaps) {
    if (goodEntries(heap.goods).length === 0) {
      heaps.delete(id);
    } else if (world.map.blocked[heap.tile]) {
      const [near] = walkableTilesNear(
        world.map,
        heap.tile % size,
        (heap.tile / size) | 0,
        1,
        size,
      );
      if (near !== undefined) heap.tile = near;
    }
  }
}

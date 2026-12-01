/**
 * Food waiting outside a storehouse spoils (hand-off section 3): rice and
 * fish in a door stack go bad after SPOIL_TICKS. In a store, among a
 * building's inputs or in a carrier's hands they keep.
 *
 * The stacks are plain counts, so this keeps each one's ages beside it, in
 * batches, oldest first, and squares them with the count as goods come and
 * go: what has gone is taken to be the oldest. A load a carrier is on the
 * way to fetch is not spoiled under its hands.
 */
import {SPOIL_TICKS} from '../defs/economy.ts';
import {addGoods, GOOD_DEFS, goodCount} from '../defs/goods.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import type {GoodId} from '../ids/types.ts';
import {dict, int, list, oneOf, record, type Infer} from '../schema.ts';
import type {Building, World} from '../world.ts';
import {bookings, isStore, reserved, type Bookings} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {defineSlice, getSlice, type System} from './system.ts';

const FOOD: readonly GoodId[] = GOOD_DEFS.filter(d => d.food).map(d => d.id);

const BATCH = record({
  good: oneOf(FOOD),
  n: int(1),
  /** The tick it was put out. */
  since: int(0),
});
type Batch = Infer<typeof BATCH>;

/** By building: the food at its door, oldest first. */
export const spoilageSlice = defineSlice(
  'spoilage',
  dict(list(BATCH)),
  () => new Map<number, Batch[]>(),
);

/** Add what has been put out since last looked, and take what has gone off
 * the oldest. */
function square(batches: Batch[], b: Building, now: number): void {
  for (const good of FOOD) {
    let known = 0;
    for (const batch of batches) if (batch.good === good) known += batch.n;
    const there = goodCount(b.outputs, good);
    if (there > known) {
      batches.push({good, n: there - known, since: now});
      continue;
    }
    let gone = known - there;
    for (const batch of batches) {
      if (gone === 0) break;
      if (batch.good !== good) continue;
      const take = Math.min(batch.n, gone);
      batch.n -= take;
      gone -= take;
    }
  }
  for (let i = batches.length - 1; i >= 0; i--) {
    if (batches[i]!.n === 0) batches.splice(i, 1);
  }
}

/** Throw out what has stood too long and nobody is coming for. */
function spoil(
  world: World,
  b: Building,
  batches: Batch[],
  booked: Bookings,
): void {
  for (const batch of batches) {
    if (world.tick - batch.since < SPOIL_TICKS) continue;
    const free =
      goodCount(b.outputs, batch.good) - reserved(booked, b.id, batch.good);
    const lost = Math.min(batch.n, Math.max(0, free));
    if (lost === 0) continue;
    batch.n -= lost;
    addGoods(b.outputs, batch.good, -lost);
    consume(world, b.owner, batch.good, lost);
  }
  for (let i = batches.length - 1; i >= 0; i--) {
    if (batches[i]!.n === 0) batches.splice(i, 1);
  }
}

function tickSpoilage(world: World): void {
  const ages = getSlice(world, spoilageSlice);
  const second = world.tick % TICKS_PER_SECOND === 0;
  const booked = second ? bookings(world) : null;
  for (const b of world.buildings.values()) {
    if (b.dead || isStore(b)) continue;
    let batches = ages.get(b.id);
    if (!batches && !FOOD.some(good => goodCount(b.outputs, good) > 0)) {
      if (b.spoilTick !== -1) b.spoilTick = -1;
      continue;
    }
    batches ??= [];
    // Every tick, so that goods leaving and arriving are told apart.
    square(batches, b, world.tick);
    if (booked) spoil(world, b, batches, booked);
    if (batches.length > 0) ages.set(b.id, batches);
    else ages.delete(b.id);
    b.spoilTick = batches.length > 0 ? batches[0]!.since + SPOIL_TICKS : -1;
  }
}

export function spoilageSystem(): System {
  return {
    name: 'spoilage',
    slices: [spoilageSlice],
    tick: tickSpoilage,
    buildingRemoved(world, building) {
      getSlice(world, spoilageSlice).delete(building.id);
    },
  };
}

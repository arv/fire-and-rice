/**
 * Food waiting outside a storehouse spoils (hand-off section 3): rice and
 * fish in a door stack go bad after SPOIL_TICKS. In a store, among a
 * building's inputs or in a carrier's hands they keep.
 *
 * The stacks are plain counts, so this keeps each one's ages beside it, in
 * batches, oldest first, and squares them with the count as goods come and
 * go: what has gone is taken to be the oldest. A load a carrier is on the
 * way to fetch is not spoiled under its hands.
 *
 * The owner is told what went bad: at once, and what spoils soon after in
 * one piece when SPOIL_NEWS_GAP_TICKS have passed, never a grain at a time.
 * Rice is also counted toward the year's harvest tally (harvestTally.ts).
 */
import {SPOIL_NEWS_GAP_TICKS, SPOIL_TICKS} from '../defs/economy.ts';
import {addGoods, GOOD_DEFS, goodCount} from '../defs/goods.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import {dict, int, list, num, oneOf, record, type Infer} from '../schema.ts';
import {emit, type Building, type World} from '../world.ts';
import {noteRotted} from './harvestTally.ts';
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

const LOSS = record({
  good: oneOf(FOOD),
  n: int(1),
  /** Where the last of it went bad. */
  buildingId: int(),
  x: num(),
  y: num(),
});

const NEWS = record({
  /** The tick from which what is pending may be told. */
  due: int(0),
  /** One for each food gone bad since the seat was last told. */
  pending: list(LOSS),
});
type News = Infer<typeof NEWS>;

/** By seat: food gone bad that it has not yet been told of. */
export const spoilNewsSlice = defineSlice(
  'spoilage.news',
  dict(NEWS),
  () => new Map<Owner, News>(),
  {addedLater: true},
);

function noteSpoiled(world: World, b: Building, good: GoodId, n: number) {
  const all = getSlice(world, spoilNewsSlice);
  let news = all.get(b.owner);
  if (!news) all.set(b.owner, (news = {due: 0, pending: []}));
  const {x, y} = footprintCentre(footprintOf(b));
  const loss = news.pending.find(l => l.good === good);
  if (loss) Object.assign(loss, {n: loss.n + n, buildingId: b.id, x, y});
  else news.pending.push({good, n, buildingId: b.id, x, y});
  if (good === Good.rice) noteRotted(world, b.owner, n);
}

/** Tell each seat what has gone bad, if it is time. */
function tellSpoiled(world: World): void {
  for (const [owner, news] of getSlice(world, spoilNewsSlice)) {
    if (!world.players[owner]?.alive) news.pending = [];
    if (news.pending.length === 0 || world.tick < news.due) continue;
    for (const loss of news.pending) {
      emit(world, {kind: Event.foodSpoiled, playerId: owner, ...loss});
    }
    news.pending = [];
    news.due = world.tick + SPOIL_NEWS_GAP_TICKS;
  }
}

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
    noteSpoiled(world, b, batch.good, lost);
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
  if (second) tellSpoiled(world);
}

export function spoilageSystem(): System {
  return {
    name: 'spoilage',
    slices: [spoilageSlice, spoilNewsSlice],
    tick: tickSpoilage,
    buildingRemoved(world, building) {
      getSlice(world, spoilageSlice).delete(building.id);
    },
  };
}

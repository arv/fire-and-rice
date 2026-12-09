/**
 * The year's rice, told to each seat as spring comes: what its paddies
 * reaped, what rotted at doors, and what is on its store shelves. Rice
 * reaped in autumn can rot only in winter (SPOIL_TICKS is a season), so the
 * tally waits for the turn of the year (Erik, 2026-12-09). Each tally counts
 * from the last, so a rice is in exactly one.
 */
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {Owner} from '../ids/types.ts';
import {dict, int, record, type Infer} from '../schema.ts';
import {emit, type World} from '../world.ts';
import {storesOf} from './logisticsPlaces.ts';
import {defineSlice, getSlice} from './system.ts';

const TALLY = record({reaped: int(0), rotted: int(0)});

/** By seat: the rice reaped and rotted since its last tally. */
export const harvestTallySlice = defineSlice(
  'harvestTally',
  dict(TALLY),
  () => new Map<Owner, Infer<typeof TALLY>>(),
  {addedLater: true},
);

function tallyOf(world: World, owner: Owner): Infer<typeof TALLY> {
  const all = getSlice(world, harvestTallySlice);
  let mine = all.get(owner);
  if (!mine) all.set(owner, (mine = {reaped: 0, rotted: 0}));
  return mine;
}

export function noteReaped(world: World, owner: Owner, n: number): void {
  tallyOf(world, owner).reaped += n;
}

export function noteRotted(world: World, owner: Owner, n: number): void {
  tallyOf(world, owner).rotted += n;
}

/** Tell every seat that reaped or lost rice since its last tally, and start
 * the count again. */
export function tellHarvest(world: World): void {
  const all = getSlice(world, harvestTallySlice);
  for (const [owner, {reaped, rotted}] of all) {
    if (!world.players[owner]?.alive) continue;
    let stored = 0;
    for (const store of storesOf(world, owner)) {
      stored += store.stock[Good.rice] ?? 0;
    }
    emit(world, {
      kind: Event.harvestTally,
      playerId: owner,
      reaped,
      rotted,
      stored,
    });
  }
  all.clear();
}

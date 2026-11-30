/**
 * Doors. Goods change hands only at a building's door, which serves one
 * carrier at a time (a storehouse a few) and takes a moment over each, so a
 * busy door grows a queue you can see. First come, first served.
 */
import {
  DOOR_SLOTS,
  HANDOVER_TICKS,
  QUEUE_SPACING,
  STORE_DOOR_SLOTS,
} from '../defs/logistics.ts';
import {doorTile, footprintOf, type Facing} from '../footprint.ts';
import type {EntityId} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {findBuilding, type Building, type Unit, type World} from '../world.ts';
import {
  isStore,
  jobsSlice,
  LOADING,
  UNLOADING,
  type Job,
} from './logisticsJobs.ts';
import {shuffleToward} from './movement.ts';
import {getSlice} from './system.ts';

export function doorSlots(b: Building): number {
  return isStore(b) ? STORE_DOOR_SLOTS : DOOR_SLOTS;
}

export interface Caller {
  unit: Unit;
  job: Job;
}

/** Those at each building's door, waiting or being served, in the order
 * they came. */
export function queues(world: World): Map<EntityId, Caller[]> {
  const out = new Map<EntityId, Caller[]>();
  for (const [unitId, job] of getSlice(world, jobsSlice)) {
    if (job.phase !== LOADING && job.phase !== UNLOADING) continue;
    const at = job.phase === LOADING ? job.from : job.to;
    let queue = out.get(at);
    if (!queue) out.set(at, (queue = []));
    queue.push({unit: world.units.get(unitId)!, job});
  }
  for (const queue of out.values()) {
    queue.sort(
      (a, b) => a.job.queuedAt - b.job.queuedAt || a.unit.id - b.unit.id,
    );
  }
  return out;
}

/** Which way a door faces out, as a step in tiles. */
const OUT: Record<Facing, readonly [number, number]> = {
  0: [0, 1],
  1: [-1, 0],
  2: [0, -1],
  3: [1, 0],
};

/**
 * Where a caller stands: those being served side by side on the doorstep,
 * those waiting in a line leading straight out from it.
 */
function stand(
  b: Building,
  slot: number,
  place: number,
  slots: number,
): {x: number; y: number} {
  const door = doorTile(footprintOf(b), b.facing);
  const [dx, dy] = OUT[b.facing];
  const aside = slot < 0 ? 0 : (slot - (slots - 1) / 2) * 0.32;
  const out = slot < 0 ? place * QUEUE_SPACING : 0;
  return {
    x: door.x + 0.5 + dx * out - dy * aside,
    y: door.y + 0.5 + dy * out + dx * aside,
  };
}

/**
 * One tick at every busy door: free turns go to those waiting longest, and
 * each handover in progress runs on. `done` is called for each that ends;
 * it must remove or move on the caller's job.
 */
export function serveDoors(
  world: World,
  done: (caller: Caller, building: Building) => void,
): void {
  for (const [id, queue] of queues(world)) {
    const b = findBuilding(world, id);
    if (!b) continue; // the job check drops these
    const slots = doorSlots(b);
    let busy = 0;
    for (const {job} of queue) if (job.timer >= 0) busy++;
    for (const {job} of queue) {
      if (busy >= slots) break;
      if (job.timer < 0) {
        job.timer = HANDOVER_TICKS;
        busy++;
      }
    }
    let slot = 0;
    let place = 0;
    for (const caller of queue) {
      const served = caller.job.timer >= 0;
      const spot = served
        ? stand(b, slot++, 0, slots)
        : stand(b, -1, ++place, slots);
      caller.unit.action = Action.idle;
      shuffleToward(world, caller.unit, spot.x, spot.y);
      caller.unit.lookX = b.x + 0.5;
      caller.unit.lookY = b.y + 0.5;
      if (!served) continue;
      if (caller.job.timer > 0) caller.job.timer--;
      if (caller.job.timer === 0) done(caller, b);
    }
  }
}

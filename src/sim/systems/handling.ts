/**
 * What a unit's hands are doing with a load, worked out from its job or its
 * gathering trip: for whoever draws it (protocol/snapshot.ts). Nothing here
 * changes the world.
 */
import {NO_GOOD} from '../defs/goods.ts';
import {handlingOf} from '../defs/handling.ts';
import * as Pile from '../ids/pileIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {GoodId, PileId} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {findBuilding, type Unit, type World} from '../world.ts';
import {placeOf} from './logisticsHeaps.ts';
import {
  deliveryPile,
  HAUL,
  isStore,
  jobsSlice,
  LOADING,
  TO_DEST,
  TO_SOURCE,
  UNLOADING,
} from './logisticsJobs.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {RETURNING, SETTING, TAKING, tripsSlice} from './productionGather.ts';
import {getSlice} from './system.ts';

export interface Handled {
  /** `pickUp` or `putDown` while it stands with its hands on the load;
   * undefined while it only walks to the pile. */
  action: Action.pickUp | Action.putDown | undefined;
  /** What it handles: in hand already, or the good it is there to take;
   * and how many of it its hands have. */
  good: GoodId;
  count: number;
  /** Which pile, and the middle of the tile it is at: the building's door,
   * or the tree, rock, sand or water for `ground`. */
  pile: PileId;
  x: number;
  y: number;
}

/** The pile a unit is at, or on its way to, and what its hands are doing
 * there; undefined for anyone else. */
export function handled(world: World, unit: Unit): Handled | undefined {
  const found = find(world, unit);
  if (!found) return undefined;
  const {size} = world.map;
  const {action, good, pile, at} = found;
  return {
    action,
    good,
    // What a gatherer has won is its own while it still bends to it.
    count: found.reaching ? 0 : unit.carryCount,
    pile,
    x: (at % size) + 0.5,
    y: ((at / size) | 0) + 0.5,
  };
}

type Found = Omit<Handled, 'x' | 'y' | 'count'> & {
  at: number;
  reaching?: boolean;
};

function find(world: World, unit: Unit): Found | undefined {
  const job = getSlice(world, jobsSlice).get(unit.id);
  if (job) {
    if (job.good === NO_GOOD) return undefined;
    const {good} = job;
    if (job.phase === TO_SOURCE || job.phase === LOADING) {
      const from = placeOf(world, job.from);
      if (!from) return undefined;
      return {
        action: job.phase === LOADING ? Action.pickUp : undefined,
        good,
        pile: isStore(from) ? Pile.stock : Pile.outputs,
        at: doorIdx(world, from),
      };
    }
    // Still lifting what it took, where it took it: it walks from the tick
    // after `until`, and this is asked between ticks.
    if (job.phase === TO_DEST && world.tick <= job.until) {
      const from = placeOf(world, job.from);
      if (!from) return undefined;
      return {
        action: Action.pickUp,
        good,
        pile: isStore(from) ? Pile.stock : Pile.outputs,
        at: doorIdx(world, from),
      };
    }
    // Somebody with a tool for a post keeps it in hand there.
    if (job.kind !== HAUL) return undefined;
    const to = findBuilding(world, job.to);
    if (!to) return undefined;
    const pile = deliveryPile(to, job, good, job.count);
    if (pile === Pile.none) return undefined;
    return {
      action: job.phase === UNLOADING ? Action.putDown : undefined,
      good,
      pile,
      at: doorIdx(world, to),
    };
  }
  if (unit.homeId === NO_ID) return undefined;
  const trip = getSlice(world, tripsSlice).get(unit.homeId);
  if (!trip) return undefined;
  const home = findBuilding(world, unit.homeId);
  if (!home || home.workerId !== unit.id) return undefined;
  if (unit.carryGood === NO_GOOD) return undefined;
  const good = unit.carryGood;
  if (trip.phase === TAKING) {
    return {
      action: Action.pickUp,
      good,
      pile: Pile.ground,
      at: trip.node,
      reaching: true,
    };
  }
  if (trip.phase === RETURNING) {
    return world.tick <= trip.until
      ? {action: Action.pickUp, good, pile: Pile.ground, at: trip.node}
      : {action: undefined, good, pile: Pile.outputs, at: doorIdx(world, home)};
  }
  if (trip.phase === SETTING) {
    // Not before it has carried the load to the stack.
    const lowering = trip.until - world.tick < handlingOf(good, true).lower;
    return {
      action: lowering ? Action.putDown : undefined,
      good,
      pile: Pile.outputs,
      at: doorIdx(world, home),
    };
  }
  return undefined;
}

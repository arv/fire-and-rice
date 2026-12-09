/**
 * Gathering: a worker walks out to a tree, rock or fish stock, works there,
 * and carries what it took back to the stack at the door. The hand-off's
 * cycle time covers the whole trip, within the building's own reach; a work
 * area moved farther adds the walk beyond it (sim/workArea.ts).
 */
import {inBounds, tileIdx} from '../../shared/grid.ts';
import type {RecipeDef} from '../defs/buildings.ts';
import {addGoods, goodEntries, NO_GOOD, totalGoods} from '../defs/goods.ts';
import {handlingOf, HOME_CARRY_TICKS} from '../defs/handling.ts';
import {
  GATHER_RETRY_TICKS,
  GATHER_TRIES,
  MIN_GATHER_WORK_TICKS,
} from '../defs/production.ts';
import {LOADED_SPEED} from '../defs/units.ts';
import {footprintOf} from '../footprint.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import type {GoodId} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {findPathToAdjacent} from '../path.ts';
import {connected} from '../routing.ts';
import {added, dict, int, oneOf, record, type Infer} from '../schema.ts';
import {forEachReachTile, walkExtraTicks, workCentre} from '../workArea.ts';
import type {Building, Unit, World} from '../world.ts';
import {produce} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, stopWalking, tileOf, walkRoute} from './movement.ts';
import {takeLoad} from './nature.ts';
import {advances} from './pace.ts';
import {leaveTrade} from './staffing.ts';
import {defineSlice, getSlice} from './system.ts';

const GOING = 0;
const WORKING = 1;
/** With the load in hand: lifting it (until `until`), then walking home. */
export const RETURNING = 2;
/** The work done, bending to what it won. That is its own already, as on
 * the way home: lost with it, and brought home first if its post is closed
 * (production.ts). Only its hands are not on it yet. */
export const TAKING = 3;
/** Home, lowering the load onto the stack at the door: over the last
 * `lower` ticks, having first carried it there if it worked under its own
 * walls. */
export const SETTING = 4;

const TRIP = record({
  phase: oneOf([GOING, WORKING, RETURNING, TAKING, SETTING]),
  /** The tile it went to work on. */
  node: int(0),
  /** Ticks the walk out took, which the walk home is expected to. */
  walked: int(0),
  /** Ticks worked at the node. */
  worked: int(0),
  /** The tick its hands are busy until, taking the load up or setting it
   * down (defs/handling.ts). */
  until: added(int(0), 0),
});
type Trip = Infer<typeof TRIP>;

/** By building: its worker's trip out. */
export const tripsSlice = defineSlice(
  'production.trips',
  dict(TRIP),
  () => new Map<number, Trip>(),
);

/** Whether a walker from `from` can get to any tile beside a node. Asked
 * before searching for the way: a search for a node walled in by others
 * would cover the whole map to find nothing. */
function canGetBeside(world: World, from: number, node: number): boolean {
  const {size} = world.map;
  const x = node % size;
  const y = (node / size) | 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!inBounds(x + dx, y + dy, size)) continue;
      if (connected(world, from, tileIdx(x + dx, y + dy, size))) return true;
    }
  }
  return false;
}

/** The nodes of a kind in a building's work area that nobody is working,
 * nearest the building first. */
export function nodesInReach(
  world: World,
  b: Building,
  node: number,
  radius: number,
): number[] {
  const {map} = world;
  const f = footprintOf(b);
  const door = doorIdx(world, b);
  const taken = new Set<number>();
  for (const trip of getSlice(world, tripsSlice).values()) taken.add(trip.node);
  const found: {idx: number; near: number}[] = [];
  forEachReachTile(map.size, workCentre(b), radius, (x, y, idx) => {
    if (map.node[idx] !== node || map.nodeAmt[idx] === 0) return;
    // A node under a building is that building's own (the iron-sand pit).
    if (radius > 0 && (map.buildingAt[idx] !== -1 || taken.has(idx))) return;
    if (radius > 0 && !canGetBeside(world, door, idx)) return;
    const dx = x - (f.x + (f.side - 1) / 2);
    const dy = y - (f.y + (f.side - 1) / 2);
    found.push({idx, near: dx * dx + dy * dy});
  });
  return found.sort((a, z) => a.near - z.near || a.idx - z.idx).map(n => n.idx);
}

/** Walk to a tile beside a node. False if there is no way. */
function walkBeside(world: World, unit: Unit, node: number): boolean {
  const {map} = world;
  const path = findPathToAdjacent(
    map,
    Math.floor(unit.x),
    Math.floor(unit.y),
    node % map.size,
    (node / map.size) | 0,
    1,
    1,
  );
  if (path === null) return false;
  unit.path = path;
  unit.pathIdx = 0;
  return true;
}

function isBeside(world: World, unit: Unit, node: number): boolean {
  const {size} = world.map;
  const dx = Math.abs(Math.floor(unit.x) - (node % size));
  const dy = Math.abs(Math.floor(unit.y) - ((node / size) | 0));
  return Math.max(dx, dy) <= 1;
}

export type GatherResult = 'working' | 'idle' | 'noResource' | 'outputFull';

/** Send the worker out, if there is room for what it will bring and
 * something to bring. */
function setOut(
  world: World,
  b: Building,
  worker: Unit,
  recipe: RecipeDef,
  cap: number,
  recipeIndex: number,
  ticks: number,
): GatherResult {
  let brings = 0;
  for (const [, n] of goodEntries(recipe.outputs)) brings += n;
  if (totalGoods(b.outputs) + brings > cap) return 'outputFull';
  const {node, radius} = recipe.gather!;
  // Having found nothing, look again only now and then: buildings take turns.
  if (
    b.status === Status.noResource &&
    (world.tick + b.id) % GATHER_RETRY_TICKS !== 0
  ) {
    return 'noResource';
  }
  const nodes = nodesInReach(world, b, node, radius);
  for (const idx of nodes.slice(0, GATHER_TRIES)) {
    // A node under the walls is worked from inside.
    const atHome = radius === 0;
    if (!atHome && !walkBeside(world, worker, idx)) continue;
    getSlice(world, tripsSlice).set(b.id, {
      phase: GOING,
      node: idx,
      walked: 0,
      worked: 0,
      until: 0,
    });
    b.recipe = recipeIndex;
    b.progress = 0;
    b.cycleTicks = ticks + walkTicks(world, b, idx);
    return 'working';
  }
  return 'noResource';
}

/** What the walk to a node adds to the cycle. */
function walkTicks(world: World, b: Building, node: number): number {
  const {size} = world.map;
  return walkExtraTicks(b, node % size, (node / size) | 0);
}

/** Abandon a trip: the worker goes home empty-handed. */
function giveUp(world: World, b: Building, worker: Unit): void {
  getSlice(world, tripsSlice).delete(b.id);
  b.progress = 0;
  b.cycleTicks = 0;
  stopWalking(worker);
}

/** One tick of a gatherer with its worker. */
export function gather(
  world: World,
  b: Building,
  worker: Unit,
  recipe: RecipeDef,
  cap: number,
  recipeIndex: number,
  ticks: number,
): GatherResult {
  const trip = getSlice(world, tripsSlice).get(b.id);
  const home = doorIdx(world, b);
  const {node, radius} = recipe.gather!;
  if (!trip) {
    // Home first, if something took it elsewhere.
    if (tileOf(world, worker) !== home) {
      if (!isWalking(worker) && !walkRoute(world, worker, home)) {
        leaveTrade(world, worker);
      }
      return 'idle';
    }
    return setOut(world, b, worker, recipe, cap, recipeIndex, ticks);
  }
  // By the node it set out for, so that moving the area changes no trip
  // under way.
  const length = ticks + walkTicks(world, b, trip.node);
  b.cycleTicks = length;
  const step = advances(world, b) ? 1 : 0;
  b.progress = Math.min(b.progress + step, length);
  // Once the work is done the load is the worker's, whatever is left there.
  const nodeThere =
    (trip.phase !== GOING && trip.phase !== WORKING) ||
    (world.map.node[trip.node] === node && world.map.nodeAmt[trip.node]! > 0);
  if (!nodeThere) {
    giveUp(world, b, worker);
    return 'idle';
  }

  if (trip.phase === GOING) {
    trip.walked++;
    if (isWalking(worker)) return 'working';
    if (radius > 0 && !isBeside(world, worker, trip.node)) {
      if (!walkBeside(world, worker, trip.node)) giveUp(world, b, worker);
      return 'working';
    }
    trip.phase = WORKING;
    return 'working';
  }

  if (trip.phase === WORKING) {
    const {size} = world.map;
    worker.action = Action.work;
    worker.lookX = (trip.node % size) + 0.5;
    worker.lookY = ((trip.node / size) | 0) + 0.5;
    trip.worked++;
    // The way back takes longer than the way out: it is walked loaded, and
    // the load is taken up there and set down at the door.
    const [good] = goodEntries(recipe.outputs)[0]!;
    const hands = handlingOf(good, true);
    const home =
      (radius > 0 ? Math.ceil(trip.walked / LOADED_SPEED) : HOME_CARRY_TICKS) +
      hands.reach +
      hands.lift +
      hands.lower;
    const work = recipe.gather!.work ?? MIN_GATHER_WORK_TICKS;
    if (trip.worked < work || b.progress < length - home) {
      return 'working';
    }
    if (!takeLoad(world, trip.node)) {
      giveUp(world, b, worker);
      return 'idle';
    }
    // One load, one good, the worker's own: what the node gave up is
    // never nobody's.
    produce(world, b.owner, good, 1);
    worker.carryGood = good;
    worker.carryCount = 1;
    worker.action = Action.idle;
    trip.phase = TAKING;
    trip.until = world.tick + hands.reach;
    return 'working';
  }

  // Its hands are busy with the load.
  if (world.tick < trip.until) return 'working';
  const [good] = goodEntries(recipe.outputs)[0]!;

  if (trip.phase === TAKING) {
    trip.phase = RETURNING;
    trip.until = world.tick + handlingOf(good, true).lift;
    return 'working';
  }

  if (trip.phase === RETURNING) {
    if (isWalking(worker)) return 'working';
    if (tileOf(world, worker) !== home) {
      if (!walkRoute(world, worker, home)) {
        // Cut off for good: it gives up the post, and what it carries is lost.
        giveUp(world, b, worker);
        leaveTrade(world, worker);
        return 'idle';
      }
      return 'working';
    }
    if (worker.carryGood !== NO_GOOD) {
      trip.phase = SETTING;
      trip.until =
        world.tick +
        (radius > 0 ? 0 : HOME_CARRY_TICKS) +
        handlingOf(good, true).lower;
      return 'working';
    }
  }
  if (worker.carryGood !== NO_GOOD) {
    addGoods(b.outputs, worker.carryGood as GoodId, worker.carryCount);
    worker.carryGood = NO_GOOD;
    worker.carryCount = 0;
  }
  getSlice(world, tripsSlice).delete(b.id);
  b.progress = 0;
  b.cycleTicks = 0;
  return 'working';
}

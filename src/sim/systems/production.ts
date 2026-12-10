/**
 * Production: what a staffed building does each tick, and why one that does
 * nothing does nothing (the idle icon). Converting happens at the building;
 * gathering (productionGather.ts) sends the worker out.
 */
import type {CommandOf} from '../commands.ts';
import {buildingDef, type RecipeDef} from '../defs/buildings.ts';
import {IDLE_ALERT_TICKS, PRODUCTIVITY_WINDOW_TICKS} from '../defs/economy.ts';
import {addGoods, goodEntries, NO_GOOD, totalGoods} from '../defs/goods.ts';
import {professionDef} from '../defs/professions.ts';
import {isWinter} from '../defs/seasons.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {BuildingStatus, GoodId, Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {bool, dict, int, record, type Infer} from '../schema.ts';
import {workAreaProblem} from '../workArea.ts';
import {
  emit,
  ownBuilding,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {holdCeremony} from './ceremony.ts';
import {lookAgain} from './fieldwork.ts';
import {canStartCycle, startCycle} from './heavyFood.ts';
import {bookings, unreserved, type Bookings} from './logisticsJobs.ts';
import {consume, produce} from './logisticsLedger.ts';
import {doorIdx, reachableFromStore, storesOf} from './logisticsPlaces.ts';
import {isWalking, stopWalking, tileOf, walkRoute} from './movement.ts';
import {advances, auraSources, pacedTicks} from './pace.ts';
import {gather, tripsSlice} from './productionGather.ts';
import {farm} from './productionPaddy.ts';
import {raisePackHorse, stableSlice} from './productionStable.ts';
import {flushSlice, pickTea} from './productionTea.ts';
import {applySetQuarryMix, noteTrip, quarryOrder} from './quarryMix.ts';
import {nextToForge} from './smithing.ts';
import {leaveTrade, postOf, workerOf} from './staffing.ts';
import {defineSlice, getSlice, type System} from './system.ts';

const STUCK = record({since: int(0), told: bool()});

/** By building that is not working: since when, and whether the player has
 * been told. */
const stuckSlice = defineSlice(
  'production.stuck',
  dict(STUCK),
  () => new Map<number, Infer<typeof STUCK>>(),
);

interface Work {
  status: BuildingStatus;
  missing: GoodId | typeof NO_GOOD;
  /** Spent this tick on its work. */
  worked: boolean;
}

function standing(
  status: BuildingStatus,
  missing: GoodId | typeof NO_GOOD = NO_GOOD,
): Work {
  return {status, missing, worked: false};
}

const WORKING: Work = {status: Status.ok, missing: NO_GOOD, worked: true};

/** What the whole pass over the buildings reads, gathered once. */
interface Pass {
  booked: Bookings;
  stores: Building[][];
  auras: ReturnType<typeof auraSources>;
}

/** Why a post stands empty: no tool to be had, or nobody sent yet. */
function vacancy(world: World, b: Building, pass: Pass): Work {
  if (!reachableFromStore(world, b)) return standing(Status.unreachable);
  const {tool} = professionDef(postOf(b));
  if (tool === NO_GOOD || pass.booked.enlisting.has(b.id)) {
    return standing(Status.noWorker);
  }
  const has = pass.stores[b.owner]!.some(
    store => unreserved(pass.booked, store, tool) > 0,
  );
  return has ? standing(Status.noWorker) : standing(Status.noTool, tool);
}

/** Keep a worker at its building, a step to the side of the door. */
function atPost(world: World, b: Building, worker: Unit): boolean {
  const door = doorIdx(world, b);
  if (tileOf(world, worker) !== door) {
    // With no way back it gives up the post (staffing.ts).
    if (!isWalking(worker) && !walkRoute(world, worker, door)) {
      leaveTrade(world, worker);
    }
    return false;
  }
  return !isWalking(worker);
}

/** Work a recipe that turns inputs into outputs. */
function convert(
  world: World,
  b: Building,
  worker: Unit,
  recipe: RecipeDef,
  recipeIndex: number,
  pass: Pass,
): Work {
  if (!atPost(world, b, worker)) return standing(Status.ok);
  const centre = footprintCentre(footprintOf(b));
  worker.lookX = centre.x;
  worker.lookY = centre.y;
  if (b.progress === 0) {
    worker.action = Action.idle;
    let made = 0;
    for (const [, n] of goodEntries(recipe.outputs)) made += n;
    if (totalGoods(b.outputs) + made > buildingDef(b.type).outputCap) {
      return standing(Status.outputFull);
    }
    for (const [good, n] of goodEntries(recipe.inputs)) {
      if ((b.inputs[good] ?? 0) < n) return standing(Status.noInput, good);
    }
    if (!canStartCycle(world, b)) return standing(Status.noFood);
    startCycle(world, b);
    // Into the kiln: from here they are no longer goods.
    for (const [good, n] of goodEntries(recipe.inputs)) {
      addGoods(b.inputs, good, -n);
      consume(world, b.owner, good, n);
    }
    b.recipe = recipeIndex;
    b.cycleTicks = pacedTicks(world, b, pass.auras, recipe.ticks);
  }
  worker.action = Action.work;
  if (advances(world, b)) b.progress++;
  if (b.progress >= b.cycleTicks) {
    for (const [good, n] of goodEntries(recipe.outputs)) {
      if (good === Good.horse && raisePackHorse(world, b)) continue;
      addGoods(b.outputs, good, n);
      produce(world, b.owner, good, n);
    }
    if (b.type === BuildingTypeId.teaHouse) holdCeremony(world, b);
    b.progress = 0;
    b.cycleTicks = 0;
  }
  return WORKING;
}

/** A smithy works whichever recipe is wanted most (smithing.ts), and rests
 * when nothing is. */
function forge(world: World, b: Building, worker: Unit, pass: Pass): Work {
  const i = b.progress > 0 ? b.recipe : nextToForge(world, b);
  const recipe = buildingDef(b.type).recipes[i];
  if (recipe) return convert(world, b, worker, recipe, i, pass);
  if (atPost(world, b, worker)) worker.action = Action.idle;
  return standing(Status.ok);
}

/**
 * A paused building keeps nobody: its worker is a settler again and takes the
 * tool back to a store, free for another post. One on the way home with what
 * it gathered puts that down at the door first.
 */
function standDown(world: World, b: Building): void {
  const worker = workerOf(world, b);
  if (!worker) return;
  const recipe = buildingDef(b.type).recipes[b.recipe];
  if (
    worker.carryGood !== NO_GOOD &&
    recipe?.gather &&
    getSlice(world, tripsSlice).has(b.id)
  ) {
    const {outputCap} = buildingDef(b.type);
    gather(world, b, worker, recipe, outputCap, b.recipe, b.cycleTicks);
    return;
  }
  stopWalking(worker);
  leaveTrade(world, worker);
}

function work(world: World, b: Building, pass: Pass): Work | null {
  if (b.paused) {
    standDown(world, b);
    return standing(Status.paused);
  }
  if (postOf(b) === 0) {
    // With no worker, there is nobody else to take the pause back.
    return b.status === Status.paused ? standing(Status.ok) : null;
  }
  const worker = workerOf(world, b);
  if (!worker) return vacancy(world, b, pass);
  const def = buildingDef(b.type);
  // A paddy and a tea plantation have no cycle of their own: they work to
  // the year.
  const crop =
    b.type === BuildingTypeId.ricePaddy
      ? farm
      : b.type === BuildingTypeId.teaPlantation
        ? pickTea
        : undefined;
  if (crop) {
    if (!atPost(world, b, worker)) return standing(Status.ok);
    return crop(world, b, worker) ? WORKING : standing(Status.ok);
  }
  if (b.type === BuildingTypeId.smithy) return forge(world, b, worker, pass);
  // The first recipe it can work: in the order of its def, or a quarry's own.
  let blocked: Work | null = null;
  const trip = getSlice(world, tripsSlice).get(b.id);
  const quarry = b.type === BuildingTypeId.quarry;
  const order = quarry ? quarryOrder(b, trip !== undefined) : null;
  for (let n = 0; n < (order ? order.length : def.recipes.length); n++) {
    const i = order ? order[n]! : n;
    if (!quarry && trip && b.recipe !== i) continue;
    const recipe = def.recipes[i]!;
    if (!recipe.gather) return convert(world, b, worker, recipe, i, pass);
    const ticks = pacedTicks(
      world,
      b,
      pass.auras,
      recipe.winterTicks && isWinter(world.tick)
        ? recipe.winterTicks
        : recipe.ticks,
    );
    if (!trip && !canStartCycle(world, b)) {
      if (atPost(world, b, worker)) worker.action = Action.idle;
      return standing(Status.noFood);
    }
    const result = gather(world, b, worker, recipe, def.outputCap, i, ticks);
    if (result === 'working') {
      // It has just set out: that is the start of a cycle.
      if (!trip) {
        startCycle(world, b);
        if (quarry) noteTrip(b, i);
      }
      return WORKING;
    }
    if (result === 'idle') return standing(Status.ok);
    blocked = standing(
      result === 'outputFull' ? Status.outputFull : Status.noResource,
    );
  }
  return blocked ?? standing(Status.ok);
}

/** Tell the owner, once, of a building that has been stuck a while. */
function watch(world: World, b: Building, status: BuildingStatus): void {
  const stuck = getSlice(world, stuckSlice);
  if (status === Status.ok || status === Status.paused) {
    stuck.delete(b.id);
    return;
  }
  let entry = stuck.get(b.id);
  if (!entry) stuck.set(b.id, (entry = {since: world.tick, told: false}));
  if (entry.told || world.tick - entry.since < IDLE_ALERT_TICKS) return;
  entry.told = true;
  const at = footprintCentre(footprintOf(b));
  const news = {playerId: b.owner, buildingId: b.id, x: at.x, y: at.y};
  emit(
    world,
    status === Status.outputFull
      ? {kind: Event.goodsNotCollected, ...news}
      : {kind: Event.buildingIdle, ...news, missing: b.missing},
  );
}

function tickProduction(world: World): void {
  const trips = getSlice(world, tripsSlice);
  const pass: Pass = {
    booked: bookings(world),
    stores: world.players.map(p => storesOf(world, p.id)),
    auras: auraSources(world),
  };
  for (const b of world.buildings.values()) {
    if (b.dead || b.state !== State.built) continue;
    if (trips.has(b.id) && !workerOf(world, b)) {
      trips.delete(b.id);
      b.progress = 0;
      b.cycleTicks = 0;
    }
    const now = work(world, b, pass);
    if (!now) continue;
    b.status = now.status;
    b.missing = now.missing;
    // A running average that forgets over the window the panel reports.
    b.productivity +=
      ((now.worked ? 1 : 0) - b.productivity) / PRODUCTIVITY_WINDOW_TICKS;
    watch(world, b, now.status);
  }
}

/** Centre a building's work area somewhere else. A trip under way finishes
 * as it set out; the next is chosen in the new area. */
function applySetWorkArea(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setWorkArea>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || !buildingDef(b.type).movableArea) return;
  if (workAreaProblem(world.map, b, cmd.x, cmd.y) !== null) return;
  const home = cmd.x === b.x && cmd.y === b.y;
  const x = home ? -1 : cmd.x;
  const y = home ? -1 : cmd.y;
  if (b.workX === x && b.workY === y) return;
  b.workX = x;
  b.workY = y;
  // What it found nothing in is not what it works now: look at once.
  if (b.status === Status.noResource) b.status = Status.ok;
  lookAgain(world, b.id);
}

export function productionSystem(): System {
  return {
    name: 'production',
    commands: {
      [K.setWorkArea]: applySetWorkArea,
      [K.setQuarryMix]: applySetQuarryMix,
    },
    slices: [tripsSlice, stuckSlice, stableSlice, flushSlice],
    tick: tickProduction,
    buildingRemoved(world, building) {
      getSlice(world, tripsSlice).delete(building.id);
      getSlice(world, stuckSlice).delete(building.id);
      getSlice(world, stableSlice).delete(building.id);
      getSlice(world, flushSlice).delete(building.id);
    },
  };
}

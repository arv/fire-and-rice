/**
 * Work done away from home that makes no goods: the forester plants trees,
 * and the scribe surveys paddies. Either walks out, works a while and walks
 * back. (Gathering, which brings something home, is productionGather.ts.)
 */
import {inBounds, tileIdx} from '../../shared/grid.ts';
import {inReach} from '../auras.ts';
import {
  buildingDef,
  FIELD_MIN_WORK_TICKS,
  FIELD_RETRY_TICKS,
  FOREST_LANE_EVERY,
  FORESTER_PLANT_TICKS,
  SURVEY_TICKS,
} from '../defs/buildings.ts';
import {PRODUCTIVITY_WINDOW_TICKS} from '../defs/economy.ts';
import {
  footprintCentre,
  footprintContains,
  footprintDistance,
  footprintOf,
  reservedFootprint,
  type Footprint,
} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {findPathToAdjacent} from '../path.ts';
import {connected} from '../routing.ts';
import {dict, int, oneOf, record, type Infer} from '../schema.ts';
import {findBuilding, type Building, type Unit, type World} from '../world.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, tileOf, walkRoute} from './movement.ts';
import {canPlantTree, plantTree} from './nature.ts';
import {advances, auraSources, pacedTicks} from './pace.ts';
import {leaveTrade, workerOf} from './staffing.ts';
import {defineSlice, getSlice, type System} from './system.ts';

const GOING = 0;
const WORKING = 1;
const RETURNING = 2;

const ERRAND = record({
  phase: oneOf([GOING, WORKING, RETURNING]),
  /** The tile to plant, or the id of the paddy to survey. */
  target: int(0),
  /** Ticks the walk out took. */
  walked: int(0),
  /** Ticks worked there. */
  worked: int(0),
});
type Errand = Infer<typeof ERRAND>;

/** By building: its worker's errand. */
const errandSlice = defineSlice(
  'fieldwork.errands',
  dict(ERRAND),
  () => new Map<number, Errand>(),
);

/** By forester with nowhere to plant: when it last looked. */
const barrenSlice = defineSlice(
  'fieldwork.barren',
  dict(int(0)),
  () => new Map<number, number>(),
);

/** One kind of errand. */
interface Job {
  /** Pick somewhere to go and set the worker walking, or null for nowhere. */
  choose(world: World, b: Building, worker: Unit): number | null;
  /** The tile the target is on, or -1 if there is nothing to do there any
   * more. */
  tileAt(world: World, target: number): number;
  /** Set the worker walking to the target. False if there is no way. */
  walk(world: World, worker: Unit, target: number): boolean;
  /** Whether the worker has got there. */
  arrived(world: World, worker: Unit, target: number): boolean;
  finish(world: World, target: number): void;
  /** A whole cycle, walking included, takes at least this long. */
  cycleTicks: number;
  /** And at least this long is spent working there. */
  workTicks: number;
  /** What the building says when there is nowhere to go. */
  nowhere: Building['status'];
}

function walkBeside(world: World, worker: Unit, tile: number): boolean {
  const {map} = world;
  const path = findPathToAdjacent(
    map,
    Math.floor(worker.x),
    Math.floor(worker.y),
    tile % map.size,
    (tile / map.size) | 0,
    1,
    1,
  );
  if (path === null) return false;
  worker.path = path;
  worker.pathIdx = 0;
  return true;
}

function isBeside(world: World, unit: Unit, tile: number): boolean {
  const {size} = world.map;
  const dx = Math.abs(Math.floor(unit.x) - (tile % size));
  const dy = Math.abs(Math.floor(unit.y) - ((tile / size) | 0));
  return Math.max(dx, dy) <= 1;
}

/** Every tile within `radius` of a footprint, nearest its middle first. */
function tilesInReach(world: World, f: Footprint, radius: number): number[] {
  const {size} = world.map;
  const centre = footprintCentre(f);
  const found: {idx: number; near: number}[] = [];
  for (let y = f.y - radius; y < f.y + f.side + radius; y++) {
    for (let x = f.x - radius; x < f.x + f.side + radius; x++) {
      if (!inBounds(x, y, size) || footprintDistance(f, x, y) > radius) {
        continue;
      }
      const dx = x + 0.5 - centre.x;
      const dy = y + 0.5 - centre.y;
      found.push({idx: tileIdx(x, y, size), near: dx * dx + dy * dy});
    }
  }
  return found.sort((a, z) => a.near - z.near || a.idx - z.idx).map(t => t.idx);
}

/** Whether a planted tree here would crowd nobody: off the lanes that keep
 * a wood passable, clear of every wall, and off ground an upgrade is to
 * grow onto. */
function roomForTree(
  world: World,
  idx: number,
  reserved: readonly Footprint[],
): boolean {
  const {map} = world;
  const x = idx % map.size;
  const y = (idx / map.size) | 0;
  if (x % FOREST_LANE_EVERY === 0 || y % FOREST_LANE_EVERY === 0) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!inBounds(x + dx, y + dy, map.size)) continue;
      if (map.buildingAt[tileIdx(x + dx, y + dy, map.size)] !== -1) {
        return false;
      }
    }
  }
  return !reserved.some(f => footprintContains(f, x, y));
}

const FORESTER: Job = {
  choose(world, b, worker) {
    const def = buildingDef(b.type);
    const home = doorIdx(world, b);
    const reserved: Footprint[] = [];
    for (const other of world.buildings.values()) {
      const f = other.dead ? null : reservedFootprint(other);
      if (f) reserved.push(f);
    }
    const taken = new Set<number>();
    for (const errand of getSlice(world, errandSlice).values()) {
      taken.add(errand.target);
    }
    for (const idx of tilesInReach(world, footprintOf(b), def.radius)) {
      if (
        !taken.has(idx) &&
        roomForTree(world, idx, reserved) &&
        canPlantTree(world, idx) &&
        connected(world, home, idx) &&
        walkBeside(world, worker, idx)
      ) {
        return idx;
      }
    }
    return null;
  },
  tileAt: (world, target) => (canPlantTree(world, target) ? target : -1),
  walk: walkBeside,
  arrived: isBeside,
  finish: (world, target) => void plantTree(world, target),
  cycleTicks: FORESTER_PLANT_TICKS,
  workTicks: FIELD_MIN_WORK_TICKS,
  nowhere: Status.noResource,
};

function unsurveyed(world: World, id: number): Building | undefined {
  const paddy = findBuilding(world, id);
  return paddy && paddy.state === State.built && !paddy.surveyed
    ? paddy
    : undefined;
}

const SCRIBE: Job = {
  choose(world, b, worker) {
    const taken = new Set<number>();
    for (const errand of getSlice(world, errandSlice).values()) {
      taken.add(errand.target);
    }
    const here = footprintCentre(footprintOf(b));
    const near = (p: Building): number => {
      const at = footprintCentre(footprintOf(p));
      return (at.x - here.x) ** 2 + (at.y - here.y) ** 2;
    };
    const paddies = [...world.buildings.values()]
      .filter(
        p =>
          p.owner === b.owner &&
          p.type === BuildingTypeId.ricePaddy &&
          !taken.has(p.id) &&
          unsurveyed(world, p.id) &&
          inReach(b, p),
      )
      .sort((a, z) => near(a) - near(z) || a.id - z.id);
    for (const paddy of paddies) {
      if (walkRoute(world, worker, doorIdx(world, paddy))) return paddy.id;
    }
    return null;
  },
  tileAt(world, target) {
    const paddy = unsurveyed(world, target);
    return paddy ? doorIdx(world, paddy) : -1;
  },
  walk(world, worker, target) {
    const paddy = unsurveyed(world, target);
    return !!paddy && walkRoute(world, worker, doorIdx(world, paddy));
  },
  arrived(world, worker, target) {
    const paddy = unsurveyed(world, target);
    return !!paddy && tileOf(world, worker) === doorIdx(world, paddy);
  },
  finish(world, target) {
    const paddy = unsurveyed(world, target);
    if (paddy) paddy.surveyed = true;
  },
  // The survey itself is the cycle: the walk is on top.
  cycleTicks: 0,
  workTicks: SURVEY_TICKS,
  // Nothing left to survey is no fault: the paddies stay surveyed.
  nowhere: Status.ok,
};

function jobFor(b: Building): Job | undefined {
  if (b.type === BuildingTypeId.forester) return FORESTER;
  if (b.type === BuildingTypeId.scribeHouse) return SCRIBE;
  return undefined;
}

function drop(world: World, b: Building): void {
  getSlice(world, errandSlice).delete(b.id);
  b.progress = 0;
  b.cycleTicks = 0;
}

/** The worker cannot get where it must: it gives up the post. */
function strand(world: World, b: Building, worker: Unit): void {
  drop(world, b);
  leaveTrade(world, worker);
}

/** One tick of an errand's worker. Returns whether it spent it working. */
function work(
  world: World,
  b: Building,
  worker: Unit,
  job: Job,
  paced: (ticks: number) => number,
): boolean {
  const home = doorIdx(world, b);
  const barren = getSlice(world, barrenSlice);
  const errands = getSlice(world, errandSlice);
  let errand = errands.get(b.id);

  if (!errand) {
    if (tileOf(world, worker) !== home) {
      if (!isWalking(worker) && !walkRoute(world, worker, home)) {
        strand(world, b, worker);
      }
      return false;
    }
    if (isWalking(worker)) return false;
    worker.action = Action.idle;
    const looked = barren.get(b.id);
    if (looked !== undefined && world.tick - looked < FIELD_RETRY_TICKS) {
      b.status = job.nowhere;
      return false;
    }
    const target = job.choose(world, b, worker);
    if (target === null) {
      barren.set(b.id, world.tick);
      b.status = job.nowhere;
      return false;
    }
    barren.delete(b.id);
    errand = {phase: GOING, target, walked: 0, worked: 0};
    errands.set(b.id, errand);
    b.progress = 0;
    b.cycleTicks = paced(Math.max(job.cycleTicks, job.workTicks));
    return true;
  }

  if (errand.phase !== RETURNING && job.tileAt(world, errand.target) < 0) {
    // Built over, demolished or done by somebody else.
    drop(world, b);
    return false;
  }

  if (errand.phase === GOING) {
    errand.walked++;
    if (isWalking(worker)) return true;
    if (job.arrived(world, worker, errand.target)) errand.phase = WORKING;
    else if (!job.walk(world, worker, errand.target)) drop(world, b);
    return true;
  }

  if (errand.phase === WORKING) {
    const tile = job.tileAt(world, errand.target);
    const {size} = world.map;
    worker.action = Action.work;
    worker.lookX = (tile % size) + 0.5;
    worker.lookY = ((tile / size) | 0) + 0.5;
    if (!advances(world, b)) return true;
    errand.worked++;
    // The bar shows the work: all of it for a scribe, and for a forester
    // what the walk there and back leaves of the cycle.
    const need = Math.max(
      Math.min(job.workTicks, b.cycleTicks),
      b.cycleTicks - (job.cycleTicks > 0 ? errand.walked * 2 : 0),
    );
    b.progress = Math.round((b.cycleTicks * errand.worked) / need);
    if (errand.worked < need) return true;
    job.finish(world, errand.target);
    b.progress = b.cycleTicks;
    worker.action = Action.idle;
    errand.phase = RETURNING;
    walkRoute(world, worker, home);
    return true;
  }

  if (isWalking(worker)) return true;
  if (tileOf(world, worker) !== home) {
    if (!walkRoute(world, worker, home)) strand(world, b, worker);
    return true;
  }
  drop(world, b);
  return true;
}

function tickFieldwork(world: World): void {
  const errands = getSlice(world, errandSlice);
  const auras = auraSources(world);
  for (const b of world.buildings.values()) {
    if (b.dead || b.state !== State.built) continue;
    const job = jobFor(b);
    if (!job) continue;
    const worker = workerOf(world, b);
    if (!worker) {
      if (errands.has(b.id)) drop(world, b);
      continue;
    }
    if (b.paused) continue;
    const worked = work(world, b, worker, job, ticks =>
      pacedTicks(world, b, auras, ticks),
    );
    // Production has already let the average fall for this tick.
    if (worked) b.productivity += 1 / PRODUCTIVITY_WINDOW_TICKS;
  }
}

export function fieldworkSystem(): System {
  return {
    name: 'fieldwork',
    slices: [errandSlice, barrenSlice],
    tick: tickFieldwork,
    buildingRemoved(world, building) {
      getSlice(world, errandSlice).delete(building.id);
      getSlice(world, barrenSlice).delete(building.id);
    },
  };
}

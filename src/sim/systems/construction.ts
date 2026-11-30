/**
 * Placing, building and demolishing (task 1B; upgrades are 2C's).
 *
 * A builder (a settler with a hammer) walks to a site and levels the ground
 * if it needs it. Carriers bring the materials, which pile up at the site.
 * Once the last one is in, the builder works a few seconds for each unit of material.
 * A site carriers cannot reach never starts, and says so.
 *
 * A builder with no site keeps the hammer a while, then returns it.
 */
import {tileIdx} from '../../shared/grid.ts';
import type {CommandOf} from '../commands.ts';
import {BUILDING_TYPE_IDS, buildingDef} from '../defs/buildings.ts';
import {BUILD_TICKS_PER_MATERIAL} from '../defs/economy.ts';
import {goodEntries, NO_GOOD, totalGoods} from '../defs/goods.ts';
import {
  BUILDER_LINGER_TICKS,
  FLATTEN_TICKS_PER_TILE,
  LEVEL_WITHIN,
} from '../defs/logistics.ts';
import {worksThisTick} from '../defs/seasons.ts';
import {
  footprintCentre,
  footprintOf,
  forEachFootprintTile,
  placementProblem,
} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {travelCost, UNREACHABLE} from '../routing.ts';
import {dict, int} from '../schema.ts';
import {
  destroyBuilding,
  emit,
  findBuilding,
  isDead,
  ownBuilding,
  placeBuilding,
  tileChanged,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {bookings, inbound, unreserved, type Bookings} from './logisticsJobs.ts';
import {doorIdx, reachableFromStore, storesOf} from './logisticsPlaces.ts';
import {isWalking, tileOf, walkRoute} from './movement.ts';
import {leaveTrade, workerOf} from './staffing.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** By site: ticks of levelling done. */
const levellingSlice = defineSlice(
  'construction.levelling',
  dict(int(0)),
  () => new Map<number, number>(),
);

/** By builder without a site: the tick it ran out of work. */
const spareSlice = defineSlice(
  'construction.spare',
  dict(int(0)),
  () => new Map<number, number>(),
);

/** The footprint tiles that must be levelled, and the height to bring them
 * to (their average). */
function unevenness(world: World, b: Building): {tiles: number[]; to: number} {
  const {map} = world;
  const tiles: number[] = [];
  forEachFootprintTile(footprintOf(b), (x, y) =>
    tiles.push(tileIdx(x, y, map.size)),
  );
  let sum = 0;
  for (const i of tiles) sum += map.height[i]!;
  const to = Math.fround(sum / tiles.length);
  return {
    tiles: tiles.filter(i => Math.abs(map.height[i]! - to) > LEVEL_WITHIN),
    to,
  };
}

/** The materials a building costs in all. */
function materials(b: Building): number {
  return totalGoods(buildingDef(b.type).cost);
}

function applyBuild(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.build>,
): void {
  if (!BUILDING_TYPE_IDS.includes(cmd.building)) return;
  if (!buildingDef(cmd.building).buildable) return;
  // Without what was demolished earlier this tick: its door is nobody's.
  const standing = [...world.buildings.values()].filter(b => !b.dead);
  const view = {map: world.map, buildings: standing};
  const {x, y, facing} = cmd;
  if (placementProblem(view, playerId, cmd.building, x, y, facing) !== null) {
    return;
  }
  placeBuilding(world, cmd.building, playerId, x, y, {
    facing,
    built: world.admin.instantBuild,
  });
}

function applyDemolish(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.demolish>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (b && b.type !== BuildingTypeId.headquarters) destroyBuilding(world, b);
}

function applySetPaused(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setPaused>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b) return;
  b.paused = cmd.paused;
  if (b.state === State.site && cmd.paused) releaseBuilder(world, b);
}

function applySetSitePriority(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setSitePriority>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (b && b.state === State.site) b.priority = cmd.priority;
}

/** Take a site's builder off it; it keeps the hammer. */
function releaseBuilder(world: World, b: Building): void {
  const builder = workerOf(world, b);
  b.workerId = NO_ID;
  if (builder) {
    builder.homeId = NO_ID;
    builder.action = Action.idle;
  }
}

/** Whether a builder at this site would have something to do now. */
function hasWork(world: World, b: Building, booked: Bookings): boolean {
  if (totalGoods(b.needs) === 0) return true;
  if (unevenness(world, b).tiles.length > 0) return true;
  return goodEntries(b.needs).some(([good]) => inbound(booked, b.id, good) > 0);
}

/** Builders without a site: each takes the best waiting one; those left over
 * go back to being carriers after a while. */
function placeBuilders(
  world: World,
  sites: readonly Building[],
  booked: Bookings,
): void {
  const spare: Unit[] = [];
  for (const u of world.units.values()) {
    if (isDead(u) || u.profession !== Profession.builder) continue;
    const home = findBuilding(world, u.homeId);
    if (home && home.state === State.site && home.workerId === u.id) continue;
    if (home && home.workerId === u.id) home.workerId = NO_ID;
    u.homeId = NO_ID;
    if (u.order === Order.none) spare.push(u);
  }
  const since = getSlice(world, spareSlice);
  const waiting = sites
    .filter(
      b =>
        !b.paused &&
        b.workerId === NO_ID &&
        b.status !== Status.unreachable &&
        // Somebody is on the way there with a hammer already.
        !booked.enlisting.has(b.id),
    )
    // Ready sites first, "this one first" before the rest, oldest first.
    .sort(
      (a, z) =>
        Number(totalGoods(a.needs) > 0) - Number(totalGoods(z.needs) > 0) ||
        Number(z.priority) - Number(a.priority) ||
        a.id - z.id,
    );
  for (const site of waiting) {
    const door = doorIdx(world, site);
    let best = -1;
    let bestCost = UNREACHABLE;
    spare.forEach((u, i) => {
      if (u.owner !== site.owner) return;
      const cost = travelCost(world, tileOf(world, u), door);
      if (cost < bestCost) {
        best = i;
        bestCost = cost;
      }
    });
    if (best < 0) continue;
    const [builder] = spare.splice(best, 1);
    builder!.homeId = site.id;
    site.workerId = builder!.id;
    since.delete(builder!.id);
    walkRoute(world, builder!, door);
  }
  const kept = new Set<number>();
  for (const u of spare) {
    const from = since.get(u.id);
    if (from === undefined) {
      since.set(u.id, world.tick);
      kept.add(u.id);
    } else if (world.tick - from >= BUILDER_LINGER_TICKS) {
      // The hammer goes home in its hands: logistics takes it to a store.
      leaveTrade(world, u);
    } else {
      kept.add(u.id);
    }
  }
  for (const id of since.keys()) if (!kept.has(id)) since.delete(id);
}

/** A builder waiting at a stalled site leaves it for one that is ready and
 * has nobody. */
function moveStalledBuilders(
  world: World,
  sites: readonly Building[],
  booked: Bookings,
): void {
  const ready = new Map<Owner, number>();
  for (const b of sites) {
    if (b.paused || b.workerId !== NO_ID || b.status === Status.unreachable) {
      continue;
    }
    if (totalGoods(b.needs) === 0 && !booked.enlisting.has(b.id)) {
      ready.set(b.owner, (ready.get(b.owner) ?? 0) + 1);
    }
  }
  for (const b of sites) {
    const left = ready.get(b.owner) ?? 0;
    if (left === 0 || b.workerId === NO_ID) continue;
    if (hasWork(world, b, booked)) continue;
    releaseBuilder(world, b);
    ready.set(b.owner, left - 1);
  }
}

function complete(world: World, b: Building): void {
  b.state = State.built;
  b.status = Status.ok;
  b.missing = NO_GOOD;
  b.buildTicks = b.buildTotal;
  releaseBuilder(world, b);
  getSlice(world, levellingSlice).delete(b.id);
  const at = footprintCentre(footprintOf(b));
  emit(world, {
    kind: Event.buildingCompleted,
    playerId: b.owner,
    buildingId: b.id,
    x: at.x,
    y: at.y,
  });
}

/** Level the ground a tick further. True once it is level. */
function level(world: World, b: Building): boolean {
  const {tiles, to} = unevenness(world, b);
  if (tiles.length === 0) return true;
  if (!worksThisTick(world.tick)) return false;
  const done = getSlice(world, levellingSlice);
  const ticks = (done.get(b.id) ?? 0) + 1;
  if (ticks < tiles.length * FLATTEN_TICKS_PER_TILE) {
    done.set(b.id, ticks);
    return false;
  }
  for (const i of tiles) {
    world.map.height[i] = to;
    tileChanged(world, i);
  }
  done.delete(b.id);
  return true;
}

/** Put one tick of building into a site whose materials are all in. */
function raise(world: World, b: Building): void {
  if (!worksThisTick(world.tick)) return;
  b.buildTicks++;
  if (b.buildTicks >= b.buildTotal) complete(world, b);
}

/** One tick at one site: why it waits, and the builder's work. */
function tickSite(
  world: World,
  b: Building,
  booked: Bookings,
  hammerToBeHad: boolean,
): void {
  const say = (
    status: Building['status'],
    missing: GoodId | typeof NO_GOOD = NO_GOOD,
  ): void => {
    b.status = status;
    b.missing = missing;
  };
  if (b.buildTotal === 0) {
    b.buildTotal = Math.max(1, materials(b)) * BUILD_TICKS_PER_MATERIAL;
  }
  if (b.paused) return say(Status.paused);
  if (!reachableFromStore(world, b)) {
    releaseBuilder(world, b);
    return say(Status.unreachable);
  }
  // The first material nothing is on the way with.
  const lacking = goodEntries(b.needs).find(
    ([good, n]) => inbound(booked, b.id, good) < n,
  )?.[0];
  const waitingOn = goodEntries(b.needs).every(
    ([good]) => inbound(booked, b.id, good) === 0,
  )
    ? lacking
    : undefined;

  const builder = workerOf(world, b);
  if (!builder) {
    if (waitingOn) return say(Status.noMaterials, waitingOn);
    return hammerToBeHad || booked.enlisting.has(b.id)
      ? say(Status.noWorker)
      : say(Status.noTool, Good.hammer);
  }
  const door = doorIdx(world, b);
  if (tileOf(world, builder) !== door) {
    if (!isWalking(builder) && !walkRoute(world, builder, door)) {
      // Cut off from it: free the post for somebody who can get there.
      releaseBuilder(world, b);
    }
    return say(Status.ok);
  }
  if (isWalking(builder)) return say(Status.ok);
  const centre = footprintCentre(footprintOf(b));
  builder.lookX = centre.x;
  builder.lookY = centre.y;
  if (!level(world, b)) {
    builder.action = Action.work;
    return say(Status.ok);
  }
  if (totalGoods(b.needs) > 0) {
    builder.action = Action.idle;
    return waitingOn ? say(Status.noMaterials, waitingOn) : say(Status.ok);
  }
  builder.action = Action.work;
  say(Status.ok);
  raise(world, b);
}

/** The seats that could put a builder on a site: one stands spare, or a
 * store has a hammer nobody has booked. */
function ownersWithAHammer(world: World, booked: Bookings): Set<Owner> {
  const out = new Set<Owner>();
  for (const player of world.players) {
    if (
      storesOf(world, player.id).some(
        store => unreserved(booked, store, Good.hammer) > 0,
      )
    ) {
      out.add(player.id);
    }
  }
  for (const u of world.units.values()) {
    if (
      !isDead(u) &&
      u.profession === Profession.builder &&
      u.homeId === NO_ID
    ) {
      out.add(u.owner);
    }
  }
  return out;
}

function tickConstruction(world: World): void {
  const sites: Building[] = [];
  for (const b of world.buildings.values()) {
    if (!b.dead && b.state === State.site) sites.push(b);
  }
  const booked = bookings(world);
  const hammers = ownersWithAHammer(world, booked);
  for (const b of sites) tickSite(world, b, booked, hammers.has(b.owner));
  moveStalledBuilders(
    world,
    sites.filter(b => b.state === State.site),
    booked,
  );
  placeBuilders(
    world,
    sites.filter(b => b.state === State.site),
    booked,
  );
}

export function constructionSystem(): System {
  return {
    name: 'construction',
    slices: [levellingSlice, spareSlice],
    commands: {
      [K.build]: applyBuild,
      [K.demolish]: applyDemolish,
      [K.setPaused]: applySetPaused,
      [K.setSitePriority]: applySetSitePriority,
    },
    tick: tickConstruction,
    buildingRemoved(world, building) {
      getSlice(world, levellingSlice).delete(building.id);
    },
    unitRemoved(world, unit) {
      getSlice(world, spareSlice).delete(unit.id);
    },
  };
}

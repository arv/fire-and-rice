/**
 * Placing, building, upgrading and demolishing.
 *
 * A builder (a settler with a hammer) walks to a site and levels the ground
 * if it needs it. Carriers bring the materials, which pile up at the site.
 * Once the last one is in, the builder works a few seconds for each unit of material.
 * A site carriers cannot reach never starts, and says so.
 *
 * An upgrade is built the same way into a standing building: materials come
 * to it, a builder installs them, and meanwhile its worker works at half
 * speed. One that makes it a bigger type grows into the ground behind it,
 * which is reserved from the moment it is ordered.
 *
 * A builder with no job keeps the hammer a while, then returns it.
 */
import {tileIdx} from '../../shared/grid.ts';
import type {CommandOf} from '../commands.ts';
import {BUILDING_TYPE_IDS, buildingDef} from '../defs/buildings.ts';
import {BUILD_TICKS_PER_MATERIAL} from '../defs/economy.ts';
import {
  goodEntries,
  NO_GOOD,
  totalGoods,
  type GoodAmounts,
} from '../defs/goods.ts';
import {
  BUILDER_LINGER_TICKS,
  FLATTEN_TICKS_PER_TILE,
  LEVEL_WITHIN,
} from '../defs/logistics.ts';
import {upgradeDef} from '../defs/upgrades.ts';
import {
  doorTile,
  footprintCentre,
  footprintOf,
  forEachFootprintTile,
  growthProblem,
  grownFootprint,
  placementProblem,
  reservedFootprint,
  type Footprint,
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
import {mayPlace, tierHeld} from '../tiers.ts';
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
import {
  builderOf,
  crewSlice,
  isUpgrading,
  isWorks,
  releaseBuilder,
  setBuilder,
} from './constructionCrew.ts';
import {bookings, inbound, unreserved, type Bookings} from './logisticsJobs.ts';
import {doorIdx, reachableFromStore, storesOf} from './logisticsPlaces.ts';
import {isWalking, tileOf, walkRoute} from './movement.ts';
import {leaveTrade, postOf} from './staffing.ts';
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

/** The ground a job covers: an upgrade into a bigger type covers what that
 * type will. */
function groundOf(b: Building): Footprint {
  return reservedFootprint(b) ?? footprintOf(b);
}

/** The tiles of a job's ground that must be levelled, and the height to
 * bring them to (their average). */
function unevenness(world: World, b: Building): {tiles: number[]; to: number} {
  const {map} = world;
  const tiles: number[] = [];
  forEachFootprintTile(groundOf(b), (x, y) =>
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

/** How long building takes once a cost's materials are in. */
function buildTicksFor(cost: GoodAmounts): number {
  return Math.max(1, totalGoods(cost)) * BUILD_TICKS_PER_MATERIAL;
}

/** The buildings that are not being torn down. What was demolished earlier
 * this tick keeps no ground and no door. */
function standingBuildings(world: World): Building[] {
  return [...world.buildings.values()].filter(b => !b.dead);
}

function applyBuild(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.build>,
): void {
  if (!BUILDING_TYPE_IDS.includes(cmd.building)) return;
  const def = buildingDef(cmd.building);
  if (!def.buildable) return;
  const standing = standingBuildings(world);
  const held = tierHeld(standing, playerId);
  const player = world.players[playerId]!;
  if (!mayPlace(def, held, player.warriorPolicy)) return;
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
  if (isWorks(b) && cmd.paused) releaseBuilder(world, b);
}

function applySetSitePriority(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setSitePriority>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (b && isWorks(b)) b.priority = cmd.priority;
}

/** Whether the seat already has, or is installing, an upgrade it may have
 * only one of. */
function hasAnywhere(world: World, owner: Owner, upgrade: number): boolean {
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    if (b.upgrade === upgrade || b.upgrades.some(u => u === upgrade)) {
      return true;
    }
  }
  return false;
}

function applyUpgrade(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.upgrade>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || b.state !== State.built || b.upgrade !== 0) return;
  const def = upgradeDef(cmd.upgrade);
  if (def.on !== b.type || b.upgrades.includes(def.id)) return;
  if (def.oncePerPlayer && hasAnywhere(world, playerId, def.id)) return;
  const standing = standingBuildings(world);
  if (def.tier > tierHeld(standing, playerId)) return;
  if (def.becomes !== undefined) {
    const view = {map: world.map, buildings: standing};
    if (growthProblem(view, b, def.becomes) !== null) return;
  }
  b.upgrade = def.id;
  b.needs = {...def.cost};
  b.buildTicks = 0;
  b.buildTotal = buildTicksFor(def.cost);
  b.priority = false;
  if (world.admin.instantBuild) {
    b.needs = {};
    finishUpgrade(world, b);
  }
}

/** Whether a builder at this job would have something to do now. */
function hasWork(world: World, b: Building, booked: Bookings): boolean {
  if (totalGoods(b.needs) === 0) return true;
  if (unevenness(world, b).tiles.length > 0) return true;
  return goodEntries(b.needs).some(([good]) => inbound(booked, b.id, good) > 0);
}

/** Whether somebody is on the way to this job with a hammer already. */
function isBeingJoined(b: Building, booked: Bookings): boolean {
  return b.state === State.site
    ? booked.enlisting.has(b.id)
    : booked.crewing.has(b.id);
}

/** Whether a job has nobody, and a builder could be sent to it. */
function needsBuilder(world: World, b: Building, booked: Bookings): boolean {
  if (b.paused || builderOf(world, b) || isBeingJoined(b, booked)) {
    return false;
  }
  // A site says whether it can be reached; an upgrade's status may be its
  // worker's to say.
  return b.state === State.site
    ? b.status !== Status.unreachable
    : reachableFromStore(world, b);
}

/** Builders without a job: each takes the best waiting one; those left over
 * go back to being carriers after a while. */
function placeBuilders(
  world: World,
  works: readonly Building[],
  booked: Bookings,
): void {
  const spare: Unit[] = [];
  for (const u of world.units.values()) {
    if (isDead(u) || u.profession !== Profession.builder) continue;
    const home = findBuilding(world, u.homeId);
    if (home && isWorks(home) && builderOf(world, home) === u) continue;
    if (home && home.workerId === u.id) home.workerId = NO_ID;
    u.homeId = NO_ID;
    if (u.order === Order.none) spare.push(u);
  }
  const since = getSlice(world, spareSlice);
  const waiting = works
    .filter(b => needsBuilder(world, b, booked))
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
    setBuilder(world, site, builder!);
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

/** A builder waiting at a stalled job leaves it for one that is ready and
 * has nobody. */
function moveStalledBuilders(
  world: World,
  works: readonly Building[],
  booked: Bookings,
): void {
  const ready = new Map<Owner, number>();
  for (const b of works) {
    if (totalGoods(b.needs) === 0 && needsBuilder(world, b, booked)) {
      ready.set(b.owner, (ready.get(b.owner) ?? 0) + 1);
    }
  }
  for (const b of works) {
    const left = ready.get(b.owner) ?? 0;
    if (left === 0 || !builderOf(world, b)) continue;
    if (hasWork(world, b, booked)) continue;
    releaseBuilder(world, b);
    ready.set(b.owner, left - 1);
  }
}

function announceCompleted(world: World, b: Building): void {
  const at = footprintCentre(footprintOf(b));
  emit(world, {
    kind: Event.buildingCompleted,
    playerId: b.owner,
    buildingId: b.id,
    x: at.x,
    y: at.y,
  });
}

function complete(world: World, b: Building): void {
  releaseBuilder(world, b);
  b.state = State.built;
  b.status = Status.ok;
  b.missing = NO_GOOD;
  b.buildTicks = b.buildTotal;
  b.priority = false;
  getSlice(world, levellingSlice).delete(b.id);
  announceCompleted(world, b);
}

/** Make a building the bigger type, taking the ground it grows onto. Its
 * door, and so every way to it, stays where it was. */
function grow(world: World, b: Building, type: Building['type']): void {
  const f = grownFootprint(b, type);
  const {hp} = buildingDef(type);
  b.hp = (hp * b.hp) / b.maxHp;
  b.maxHp = hp;
  b.type = type;
  b.x = f.x;
  b.y = f.y;
  const {map} = world;
  forEachFootprintTile(f, (x, y) => {
    const idx = tileIdx(x, y, map.size);
    if (map.buildingAt[idx] === b.id) return;
    map.buildingAt[idx] = b.id;
    tileChanged(world, idx);
  });
  const door = doorTile(f, b.facing);
  for (const unit of world.units.values()) {
    const idx = tileIdx(Math.floor(unit.x), Math.floor(unit.y), map.size);
    if (!unit.inside && map.buildingAt[idx] === b.id) {
      unit.x = door.x + 0.5;
      unit.y = door.y + 0.5;
      unit.path = [];
      unit.pathIdx = 0;
    }
  }
}

/** Install the upgrade whose work is done. One that grows the building waits
 * if its ground has been taken since it was ordered. */
function finishUpgrade(world: World, b: Building): void {
  if (b.upgrade === 0) return;
  const def = upgradeDef(b.upgrade);
  const view = {map: world.map, buildings: standingBuildings(world)};
  if (
    def.becomes !== undefined &&
    growthProblem(view, b, def.becomes) !== null
  ) {
    return;
  }
  releaseBuilder(world, b);
  b.upgrade = 0;
  b.buildTicks = 0;
  b.buildTotal = 0;
  b.priority = false;
  if (def.becomes === undefined) b.upgrades.push(def.id);
  else grow(world, b, def.becomes);
  if (postOf(b) === Profession.none) {
    b.status = Status.ok;
    b.missing = NO_GOOD;
  }
  getSlice(world, levellingSlice).delete(b.id);
  announceCompleted(world, b);
}

/** Level the ground a tick further. True once it is level. */
function level(world: World, b: Building): boolean {
  const {tiles, to} = unevenness(world, b);
  if (tiles.length === 0) return true;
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

/** Put one tick of building into a job whose materials are all in. */
function raise(world: World, b: Building): void {
  b.buildTicks = Math.min(b.buildTicks + 1, b.buildTotal);
  if (b.buildTicks < b.buildTotal) return;
  if (b.state === State.site) complete(world, b);
  else finishUpgrade(world, b);
}

/** One tick at one job: why it waits, and the builder's work. */
function tickWorks(
  world: World,
  b: Building,
  booked: Bookings,
  hammerToBeHad: boolean,
): void {
  // A building with a worker of its own says why that one waits
  // (production.ts); an upgrade speaks only for a building without.
  const speaks = b.state === State.site || postOf(b) === Profession.none;
  const say = (
    status: Building['status'],
    missing: GoodId | typeof NO_GOOD = NO_GOOD,
  ): void => {
    if (!speaks) return;
    b.status = status;
    b.missing = missing;
  };
  if (b.buildTotal === 0)
    b.buildTotal = buildTicksFor(buildingDef(b.type).cost);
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

  const builder = builderOf(world, b);
  if (!builder) {
    if (waitingOn) return say(Status.noMaterials, waitingOn);
    return hammerToBeHad || isBeingJoined(b, booked)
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
  const centre = footprintCentre(groundOf(b));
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
  const works: Building[] = [];
  for (const b of world.buildings.values()) {
    if (isWorks(b)) works.push(b);
  }
  const booked = bookings(world);
  const hammers = ownersWithAHammer(world, booked);
  for (const b of works) tickWorks(world, b, booked, hammers.has(b.owner));
  const left = works.filter(b => b.state === State.site || isUpgrading(b));
  moveStalledBuilders(world, left, booked);
  placeBuilders(world, left, booked);
}

export function constructionSystem(): System {
  return {
    name: 'construction',
    slices: [levellingSlice, spareSlice, crewSlice],
    commands: {
      [K.build]: applyBuild,
      [K.demolish]: applyDemolish,
      [K.setPaused]: applySetPaused,
      [K.setSitePriority]: applySetSitePriority,
      [K.upgrade]: applyUpgrade,
    },
    tick: tickConstruction,
    buildingRemoved(world, building) {
      getSlice(world, levellingSlice).delete(building.id);
      getSlice(world, crewSlice).delete(building.id);
    },
    unitRemoved(world, unit) {
      getSlice(world, spareSlice).delete(unit.id);
      const crews = getSlice(world, crewSlice);
      for (const [buildingId, unitId] of crews) {
        if (unitId === unit.id) crews.delete(buildingId);
      }
    },
  };
}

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
 * speed. A watchtower or fort that becomes the next type stays on its own
 * tiles, which are the same size.
 *
 * A builder with no job keeps the hammer a while, then returns it.
 */
import {tileIdx} from '../../shared/grid.ts';
import type {CommandOf} from '../commands.ts';
import {BUILDING_TYPE_IDS, buildingDef} from '../defs/buildings.ts';
import {BUILD_TICKS_PER_MATERIAL, refundOf} from '../defs/economy.ts';
import {
  addGoods,
  goodEntries,
  NO_GOOD,
  totalGoods,
  type GoodAmounts,
} from '../defs/goods.ts';
import {
  BUILDER_LINGER_TICKS,
  EASE_FROM,
  EASE_MOST,
  EASE_SHARES,
  FLATTEN_TICKS_PER_TILE,
  LEVEL_WITHIN,
} from '../defs/logistics.ts';
import {missionAllows} from '../defs/missions.ts';
import {worksThisTick} from '../defs/seasons.ts';
import {upgradeDef} from '../defs/upgrades.ts';
import {
  footprintCentre,
  footprintDistance,
  type Footprint,
  footprintOf,
  forEachFootprintTile,
  placementProblem,
  resolveAngle,
  type PlacementView,
} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PathLevel from '../ids/pathLevelEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {GoodId, Owner, UpgradeId} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {inPlayArea, type GameMap} from '../map.ts';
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
import {recover} from './logisticsLedger.ts';
import {
  accepts,
  doorIdx,
  nearestStore,
  reachableFromStore,
  storesOf,
} from './logisticsPlaces.ts';
import {isWalking, tileOf, walkRoute} from './movement.ts';
import {seesBuilding, seesSite} from './sight.ts';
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
  if (!def.buildable || !missionAllows(world.missionId, def.id)) return;
  const standing = standingBuildings(world);
  const held = tierHeld(standing, playerId);
  const player = world.players[playerId]!;
  if (!mayPlace(def, held, player.warriorPolicy)) return;
  const view: PlacementView = {map: world.map, buildings: standing};
  // A turned neighbour the person cannot see does not refuse the order: the
  // refusal would tell of it.
  if (player.kind === PlayerKind.human) {
    view.knows = b => b.owner === playerId || seesBuilding(world, playerId, b);
  }
  const {x, y, facing} = cmd;
  const angle = resolveAngle(def.id, facing, cmd.angle);
  if (angle === null) return;
  // A seat that is a person builds where it is looking: see seesSite.
  if (
    player.kind === PlayerKind.human &&
    !seesSite(world, playerId, cmd.building, x, y, facing, angle)
  ) {
    return;
  }
  const problem = placementProblem(
    view,
    playerId,
    cmd.building,
    x,
    y,
    facing,
    angle,
  );
  if (problem !== null) return;
  const placed = placeBuilding(world, cmd.building, playerId, x, y, {
    facing,
    angle,
    built: world.admin.instantBuild,
  });
  // Built at once, it never passes through complete().
  if (placed.state === State.built) takeShared(world, placed);
}

function applyDemolish(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.demolish>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || b.type === BuildingTypeId.headquarters) return;
  salvage(world, b);
  destroyBuilding(world, b, true);
}

/**
 * Give back part of what went into a building its owner pulls down (one lost
 * in a fight gives nothing). It goes straight onto the shelves of the nearest
 * store that takes it: goods lie only at buildings, and this one is going.
 */
function salvage(world: World, b: Building): void {
  const stores = storesOf(world, b.owner);
  const from = doorIdx(world, b);
  for (const [good, back] of goodEntries(refundOf(b.spent))) {
    // A site that can no longer be walked from still gives its share back.
    const store =
      nearestStore(world, stores, from, good) ??
      stores.find(s => accepts(s, good));
    if (!store) continue;
    addGoods(store.stock, good, back);
    recover(world, good, back);
  }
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
  if (def.tier > tierHeld(standingBuildings(world), playerId)) return;
  if (def.becomes && !missionAllows(world.missionId, def.becomes)) return;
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

/** A new building takes on the shared upgrades the others of its type have. */
function takeShared(world: World, b: Building): void {
  for (const other of world.buildings.values()) {
    if (other.owner !== b.owner || other.dead || other.type !== b.type) {
      continue;
    }
    for (const id of other.upgrades) {
      if (upgradeDef(id).shared && !b.upgrades.includes(id)) {
        b.upgrades.push(id);
      }
    }
  }
}

/** A shared upgrade, just installed, goes into the others of its type. Those
 * still going up take it when they are finished. */
function shareUpgrade(world: World, from: Building, id: UpgradeId): void {
  for (const b of world.buildings.values()) {
    if (b.owner !== from.owner || b.dead || b.type !== from.type) continue;
    if (b.state === State.built && !b.upgrades.includes(id)) {
      b.upgrades.push(id);
    }
  }
}

function complete(world: World, b: Building): void {
  releaseBuilder(world, b);
  b.state = State.built;
  b.status = Status.ok;
  b.missing = NO_GOOD;
  b.buildTicks = b.buildTotal;
  b.priority = false;
  takeShared(world, b);
  getSlice(world, levellingSlice).delete(b.id);
  announceCompleted(world, b);
}

/** Make a building another type on the same tiles, with the same share of
 * its hit points. */
function becomeType(b: Building, type: Building['type']): void {
  const {hp} = buildingDef(type);
  b.hp = (hp * b.hp) / b.maxHp;
  b.maxHp = hp;
  b.type = type;
}

/** Install the upgrade whose work is done. */
function finishUpgrade(world: World, b: Building): void {
  if (b.upgrade === 0) return;
  const def = upgradeDef(b.upgrade);
  releaseBuilder(world, b);
  b.upgrade = 0;
  b.buildTicks = 0;
  b.buildTotal = 0;
  b.priority = false;
  if (def.becomes === undefined) b.upgrades.push(def.id);
  else becomeType(b, def.becomes);
  if (def.shared) shareUpgrade(world, b, def.id);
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
  easeSurroundings(world, b, to);
  done.delete(b.id);
  return true;
}

/** Ease the hill round a levelled footprint toward its height, ring by ring
 * (EASE_SHARES), so that the ground ramps into the site. Tiles that are
 * someone's are left alone: water, other buildings and their sites, roads.
 * Trees and stones stand on whatever height the ground comes to. Returns the tiles that moved. */
export function easeHeights(map: GameMap, f: Footprint, to: number): number[] {
  const moved: number[] = [];
  const reach = EASE_SHARES.length;
  for (let y = f.y - reach; y < f.y + f.side + reach; y++) {
    for (let x = f.x - reach; x < f.x + f.side + reach; x++) {
      const ring = footprintDistance(f, x, y);
      if (ring < 1 || ring > reach || !inPlayArea(map, x, y)) continue;
      const i = tileIdx(x, y, map.size);
      if (
        map.terrain[i] === Terrain.water ||
        map.buildingAt[i] !== -1 ||
        map.pathLevel[i]! >= PathLevel.road
      ) {
        continue;
      }
      const at = map.height[i]!;
      if (Math.abs(to - at) < EASE_FROM) continue;
      const move = (to - at) * EASE_SHARES[ring - 1]!;
      const eased = Math.fround(
        at + Math.max(-EASE_MOST, Math.min(EASE_MOST, move)),
      );
      if (eased === at) continue;
      map.height[i] = eased;
      moved.push(i);
    }
  }
  return moved;
}

function easeSurroundings(world: World, b: Building, to: number): void {
  for (const i of easeHeights(world.map, footprintOf(b), to)) {
    tileChanged(world, i);
  }
}

/** Put one tick of building into a job whose materials are all in. */
function raise(world: World, b: Building): void {
  if (!worksThisTick(world.tick)) return;
  b.buildTicks++;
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

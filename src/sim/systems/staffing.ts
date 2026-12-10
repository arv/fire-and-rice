/**
 * Workers and the tools they take up (task 1B, then 2B). A building's worker
 * is a settler who fetched the trade's tool from a store and walked to the
 * building; a site's builder is the same with a hammer. The record of it is
 * `unit.profession` and `unit.homeId` on one side and `building.workerId` on
 * the other. While somebody holds a trade, its tool is theirs: it is on no
 * shelf, and it goes back to a store in their hands when they leave. A tool
 * outlives its holder: when somebody dies it goes back to a store too.
 *
 * Logistics sends the carriers (an ENLIST job); this file says which posts
 * stand empty and what happens on arrival and departure.
 */
import {buildingDef} from '../defs/buildings.ts';
import {addGoods, goodDef, NO_GOOD} from '../defs/goods.ts';
import {professionDef} from '../defs/professions.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {GoodId, Owner, ProfessionId} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {
  findBuilding,
  isDead,
  isLaden,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {isAtTheBows} from './bowmen.ts';
import {mealsSlice} from './heavyFood.ts';
import {TO_DEST, trainsSlice, type Bookings} from './logisticsJobs.ts';
import {consume, loseUnitGoods} from './logisticsLedger.ts';
import {homeStore} from './logisticsPlaces.ts';
import {getSlice, type System} from './system.ts';

/** The trade a building's post asks for, or `none` if it has no post. A
 * site's post is its builder's. */
export function postOf(b: Building): ProfessionId {
  if (b.state === State.site) return Profession.builder;
  const def = buildingDef(b.type);
  return def.workers > 0 ? def.worker : Profession.none;
}

/** Whether a built building waits for a worker nobody is on the way to be.
 * (A site's wait for a builder is construction's to say.) */
export function isVacant(b: Building, booked: Bookings): boolean {
  return (
    !b.dead &&
    !b.paused &&
    b.workerId === NO_ID &&
    postOf(b) !== Profession.none &&
    !booked.enlisting.has(b.id)
  );
}

/** Who holds this building's post, wherever it is. */
function holderOf(world: World, b: Building): Unit | undefined {
  if (b.workerId === NO_ID) return undefined;
  const u = world.units.get(b.workerId);
  return u && !isDead(u) ? u : undefined;
}

/** Whether somebody holds this building's post and has arrived. One who
 * ran to a watchtower's bows keeps the post, but is not at work. */
export function workerOf(world: World, b: Building): Unit | undefined {
  const u = holderOf(world, b);
  return u && !isAtTheBows(world, u.id) ? u : undefined;
}

/**
 * A settler arrives to take up a post. The tool in its hands, if the trade
 * has one, becomes the tool it works with.
 */
export function takeUpPost(world: World, unit: Unit, b: Building): void {
  const trade = postOf(b);
  const {tool} = professionDef(trade);
  if (tool !== NO_GOOD && unit.carryGood === tool) {
    unit.carryGood = NO_GOOD;
    unit.carryCount = 0;
  }
  unit.profession = trade;
  unit.kind = UnitTypeId.worker;
  unit.homeId = b.id;
  b.workerId = unit.id;
}

/**
 * Give up a trade: a settler again, with the tool back in its hands to be
 * carried to a store.
 */
export function leaveTrade(world: World, unit: Unit): void {
  const {tool} = professionDef(unit.profession);
  const home = findBuilding(world, unit.homeId);
  if (home && home.workerId === unit.id) home.workerId = NO_ID;
  // The tool needs the hands: a load still in them is dropped and lost.
  if (tool !== NO_GOOD && unit.carryGood !== NO_GOOD) {
    consume(world, unit.owner, unit.carryGood, unit.carryCount);
  }
  unit.profession = Profession.none;
  unit.kind = UnitTypeId.settler;
  unit.homeId = NO_ID;
  unit.inside = false;
  if (tool !== NO_GOOD) {
    unit.carryGood = tool;
    unit.carryCount = 1;
  }
}

/** The tools a seat's empty posts want and no store has, one for each post
 * (the smithy's most urgent work, smithing.ts). Building sites take turns
 * with a builder and its hammer, so however many wait, they ask for one. */
export function wantedTools(world: World, owner: Owner): GoodId[] {
  const out: GoodId[] = [];
  let forSites = false;
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead || b.paused) continue;
    if (b.status !== Status.noTool || b.missing === NO_GOOD) continue;
    if (b.state === State.site) {
      if (forSites) continue;
      forSites = true;
    }
    out.push(b.missing);
  }
  return out;
}

/** Put a tool back on the owner's shelves. False if no store takes it. */
function shelve(
  world: World,
  owner: Owner,
  tool: GoodId,
  count: number,
): boolean {
  const store = homeStore(world, owner, tool);
  if (store) addGoods(store.stock, tool, count);
  return store !== undefined;
}

/**
 * What the dead had with them is lost, but for tools: the one in use and any
 * in their hands go straight back to a store (goods lie only at buildings),
 * and are lost only if their owner has none. This runs before production, so
 * a smithy never sees the post empty with the tool still on the body.
 */
function settleTheDead(world: World): void {
  for (const u of world.units.values()) {
    if (!isDead(u)) continue;
    // A pack horse's load: the tools on its back are saved like any others.
    const train = getSlice(world, trainsSlice).get(u.id);
    if (train) {
      for (const leg of train.legs) {
        if (
          leg.phase === TO_DEST &&
          goodDef(leg.good as GoodId).tool &&
          shelve(world, u.owner, leg.good as GoodId, leg.count)
        ) {
          leg.count = 0;
        }
      }
      loseUnitGoods(world, u);
    }
    if (!isLaden(u) && u.profession === Profession.none) continue;
    const {tool} = professionDef(u.profession);
    if (tool !== NO_GOOD && shelve(world, u.owner, tool, 1)) {
      u.profession = Profession.none;
    }
    // Tools in either hand are saved too, the other errand's as well.
    if (
      isTool(u.carryGood) &&
      shelve(world, u.owner, u.carryGood, u.carryCount)
    ) {
      u.carryGood = NO_GOOD;
      u.carryCount = 0;
    }
    if (
      isTool(u.secondGood) &&
      shelve(world, u.owner, u.secondGood, u.secondCount)
    ) {
      u.secondGood = NO_GOOD;
      u.secondCount = 0;
    }
    loseUnitGoods(world, u);
    u.profession = Profession.none;
  }
}

const isTool = (good: GoodId | typeof NO_GOOD): good is GoodId =>
  good !== NO_GOOD && goodDef(good).tool;

/** Posts whose holder is gone stand empty again. */
function dropMissing(world: World): void {
  for (const b of world.buildings.values()) {
    if (b.workerId === NO_ID) continue;
    const u = holderOf(world, b);
    if (!u || u.homeId !== b.id) b.workerId = NO_ID;
  }
}

export function staffingSystem(): System {
  return {
    name: 'staffing',
    slices: [mealsSlice],
    tick(world) {
      settleTheDead(world);
      dropMissing(world);
    },
    buildingRemoved(world, building) {
      getSlice(world, mealsSlice).delete(building.id);
      for (const u of world.units.values()) {
        // The dead keep what they had until settleTheDead.
        if (isDead(u)) continue;
        if (u.homeId !== building.id || u.profession === Profession.none) {
          continue;
        }
        // A builder keeps the hammer and looks for the next site
        // (construction.ts); a worker takes the tool back to a store.
        if (u.profession === Profession.builder) {
          u.homeId = NO_ID;
          continue;
        }
        // One at a tower's bows keeps its place there, and gives up the
        // trade when it comes down (watchtower.ts).
        if (isAtTheBows(world, u.id)) continue;
        leaveTrade(world, u);
      }
    },
  };
}

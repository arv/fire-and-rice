/**
 * Harbours (hand-off sections 6, 7 and 8): a manned harbour imports
 * saltpetre for coin, cheaper under free markets. It buys only while the
 * seat's powder mills are short of it, so there is nothing to set.
 *
 * Its boat fetches what it buys (Erik, 2026-12-08): it sails out as the
 * coin is paid and lands the saltpetre when it is back, so nothing is bought
 * while the boat is elsewhere. A voyage once begun is finished, whether or
 * not the master stays or the harbour is paused. (A harbour with no boat, as
 * on a map that has taken the sea away, buys at its door.)
 *
 * Carriers bring it the coin (logisticsMatch.ts asks harbourNeed here). Like
 * a market's sale, a price rarely comes to whole coins: each harbour keeps
 * what it has paid in and not yet spent, in tenths of a coin.
 */
import {buildingDef} from '../defs/buildings.ts';
import {PRODUCTIVITY_WINDOW_TICKS} from '../defs/economy.ts';
import {addGoods, goodCount, NO_GOOD} from '../defs/goods.ts';
import {
  HARBOUR_COIN_ON_HAND,
  IMPORT_TICKS,
  SALTPETRE_PER_POWDER_MILL,
  SALTPETRE_PRICE,
} from '../defs/market.ts';
import {FREE_MARKET_SALTPETRE_DISCOUNT} from '../defs/policies.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {STEP_COST_ORTHOGONAL} from '../defs/trails.ts';
import {unitDef, WALK_SPEED} from '../defs/units.ts';
import {footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {Owner, PolicyId as Policy} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {dict, int} from '../schema.ts';
import {berthOf, offingRoute} from '../sea.ts';
import {isDead, type Building, type Unit, type World} from '../world.ts';
import {inbound, type Bookings} from './logisticsJobs.ts';
import {consume, produce} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, tileOf} from './movement.ts';
import {advances, auraSources, pacedTicks} from './pace.ts';
import type {Need} from './peopleNeeds.ts';
import {aboard, boatsByHome, lyingAtHome} from './shippingState.ts';
import {workerOf} from './staffing.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** By harbour: coin paid in and not yet spent, in tenths. */
const creditSlice = defineSlice(
  'harbour.credit',
  dict(int(0)),
  () => new Map<number, number>(),
);

export function isHarbour(b: Building): boolean {
  return b.type === BuildingTypeId.harbour && b.state === State.built;
}

/** What one saltpetre costs, in tenths of a coin. */
export function saltpetreTenths(economyPolicy: Policy | 0): number {
  const discount =
    economyPolicy === PolicyId.freeMarkets ? FREE_MARKET_SALTPETRE_DISCOUNT : 0;
  return Math.round(SALTPETRE_PRICE * 10 * (1 - discount));
}

/** How many more saltpetre a seat wants bought: enough for each powder mill
 * at work to have a few, less all it has anywhere and all being bought. */
export function saltpetreShort(world: World, owner: Owner): number {
  let wanted = 0;
  let have = 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    if (
      b.type === BuildingTypeId.powderMill &&
      b.state === State.built &&
      !b.paused
    ) {
      wanted += SALTPETRE_PER_POWDER_MILL;
    }
    for (const pile of [b.stock, b.inputs, b.outputs, b.quay]) {
      have += goodCount(pile, Good.saltpetre);
    }
    if (isHarbour(b) && b.cycleTicks > 0) have++;
  }
  for (const u of world.units.values()) {
    if (u.owner === owner && !isDead(u) && u.carryGood === Good.saltpetre) {
      have += u.carryCount;
    }
  }
  have += aboard(world, owner, Good.saltpetre);
  return Math.max(0, wanted - have);
}

/** The coin a harbour asks carriers for: up to a few purchases' worth while
 * saltpetre is wanted, and none while it is not. */
export function harbourNeed(world: World, booked: Bookings, b: Building): Need {
  const short = saltpetreShort(world, b.owner);
  const price = saltpetreTenths(world.players[b.owner]!.economyPolicy);
  const credit = getSlice(world, creditSlice).get(b.id) ?? 0;
  const coins = Math.min(
    HARBOUR_COIN_ON_HAND,
    Math.ceil(Math.max(0, short * price - credit) / 10),
  );
  const have =
    goodCount(b.inputs, Good.coin) + inbound(booked, b.id, Good.coin);
  return {
    goods: [Good.coin],
    consumer: Consumer.imports,
    want: coins - have,
    urgent: short > 0 ? Math.ceil(Math.max(0, price - credit) / 10) - have : 0,
  };
}

/** Coins to be handed over for one more saltpetre, beyond what is credited. */
function coinsDue(world: World, b: Building): number {
  const price = saltpetreTenths(world.players[b.owner]!.economyPolicy);
  const credit = getSlice(world, creditSlice).get(b.id) ?? 0;
  return Math.ceil(Math.max(0, price - credit) / 10);
}

function doorFull(b: Building): boolean {
  return goodCount(b.outputs, Good.saltpetre) >= buildingDef(b.type).outputCap;
}

function masterAtDoor(world: World, b: Building): Unit | undefined {
  const master = workerOf(world, b);
  return master &&
    !isWalking(master) &&
    tileOf(world, master) === doorIdx(world, b)
    ? master
    : undefined;
}

/** Whether a harbour would buy this tick if its boat were there. */
export function aboutToBuy(world: World, b: Building): boolean {
  return (
    !b.paused &&
    b.cycleTicks === 0 &&
    goodCount(b.inputs, Good.coin) >= coinsDue(world, b) &&
    !doorFull(b) &&
    masterAtDoor(world, b) !== undefined &&
    saltpetreShort(world, b.owner) > 0
  );
}

/**
 * Put the boat where its voyage has got to: out for the first half of the
 * harbour's cycle and back for the second, waiting at the far end if the sea
 * gives out first. With no cycle it lies at its berth.
 */
function voyage(world: World, b: Building, boat: Unit): void {
  const {size} = world.map;
  const berth = berthOf(world.map, footprintOf(b));
  if (berth < 0) return;
  const speed = WALK_SPEED * unitDef(UnitTypeId.boat).speed;
  const range = (speed * IMPORT_TICKS) / TICKS_PER_SECOND / 2;
  const route = offingRoute(
    world,
    berth,
    Math.round(range * STEP_COST_ORTHOGONAL),
  );
  let left =
    (speed * Math.min(b.progress, b.cycleTicks - b.progress)) /
    TICKS_PER_SECOND;
  let x = (berth % size) + 0.5;
  let y = ((berth / size) | 0) + 0.5;
  for (let i = 0; i < route.length && left > 0; i++) {
    const dx = (route[i]! % size) + 0.5 - x;
    const dy = ((route[i]! / size) | 0) + 0.5 - y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const part = Math.min(1, left / dist);
    x += dx * part;
    y += dy * part;
    left -= dist;
  }
  boat.x = x;
  boat.y = y;
  boat.action = b.cycleTicks > 0 ? Action.walk : Action.idle;
}

/** Pay for one saltpetre out of the credit and as many coins more as it
 * takes. False, spending nothing, if there are not enough. */
function pay(world: World, b: Building): boolean {
  const credits = getSlice(world, creditSlice);
  const price = saltpetreTenths(world.players[b.owner]!.economyPolicy);
  const credit = credits.get(b.id) ?? 0;
  const coins = coinsDue(world, b);
  if (goodCount(b.inputs, Good.coin) < coins) return false;
  addGoods(b.inputs, Good.coin, -coins);
  consume(world, b.owner, Good.coin, coins);
  credits.set(b.id, credit + coins * 10 - price);
  return true;
}

interface Trade {
  status: Building['status'];
  missing: Building['missing'];
  worked: boolean;
}

function standing(
  status: Building['status'],
  missing: Building['missing'] = NO_GOOD,
): Trade {
  return {status, missing, worked: false};
}

function trade(
  world: World,
  b: Building,
  master: Unit | undefined,
  ticks: () => number,
  boatAway: boolean,
): Trade {
  if (b.cycleTicks === 0) {
    if (master) master.action = Action.idle;
    if (saltpetreShort(world, b.owner) === 0) return standing(Status.ok);
    // Goods landed from a boat share the door, and do not stop the buying.
    if (doorFull(b)) return standing(Status.outputFull);
    // Its boat is away with goods.
    if (boatAway) return standing(Status.ok);
    if (!pay(world, b)) return standing(Status.noInput, Good.coin);
    b.progress = 0;
    b.cycleTicks = ticks();
  }
  if (master) master.action = Action.work;
  if (advances(world, b)) b.progress++;
  if (b.progress >= b.cycleTicks) {
    addGoods(b.outputs, Good.saltpetre, 1);
    produce(world, b.owner, Good.saltpetre, 1);
    b.progress = 0;
    b.cycleTicks = 0;
  }
  return {status: Status.ok, missing: NO_GOOD, worked: true};
}

function tickHarbours(world: World): void {
  const auras = auraSources(world);
  const boats = boatsByHome(world);
  for (const b of world.buildings.values()) {
    if (b.dead || !isHarbour(b)) continue;
    const master = b.paused ? undefined : masterAtDoor(world, b);
    const own = boats.get(b.id);
    // Its boat, if it is there to be sent or already out for it.
    const boat =
      own && lyingAtHome(world, own.unit.id, own.state) ? own : undefined;
    // An empty post is production's to report. A boat that is out comes home
    // whatever happens here.
    if (!master && !(boat && b.cycleTicks > 0)) continue;
    const now = trade(
      world,
      b,
      master,
      () => pacedTicks(world, b, auras, IMPORT_TICKS),
      own !== undefined && boat === undefined,
    );
    if (boat) voyage(world, b, boat.unit);
    if (!master) continue;
    b.status = now.status;
    b.missing = now.missing;
    // Production has already let the average fall for this tick.
    if (now.worked) b.productivity += 1 / PRODUCTIVITY_WINDOW_TICKS;
  }
}

export function harbourSystem(): System {
  return {
    name: 'harbour',
    slices: [creditSlice],
    tick: tickHarbours,
    buildingRemoved(world, building) {
      getSlice(world, creditSlice).delete(building.id);
    },
  };
}

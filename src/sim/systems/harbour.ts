/**
 * Harbours (hand-off sections 6, 7 and 8): a manned harbour imports
 * saltpetre for coin, cheaper under free markets. It buys only while the
 * seat's powder mills are short of it, so there is nothing to set.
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
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {Owner, PolicyId as Policy} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {dict, int} from '../schema.ts';
import {isDead, type Building, type Unit, type World} from '../world.ts';
import {inbound, type Bookings} from './logisticsJobs.ts';
import {consume, produce} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, tileOf} from './movement.ts';
import {advances, auraSources, pacedTicks} from './pace.ts';
import type {Need} from './peopleNeeds.ts';
import {aboard} from './shippingState.ts';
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

/** Pay for one saltpetre out of the credit and as many coins more as it
 * takes. False, spending nothing, if there are not enough. */
function pay(world: World, b: Building): boolean {
  const credits = getSlice(world, creditSlice);
  const price = saltpetreTenths(world.players[b.owner]!.economyPolicy);
  const credit = credits.get(b.id) ?? 0;
  const coins = Math.ceil(Math.max(0, price - credit) / 10);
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
  master: Unit,
  ticks: () => number,
): Trade {
  if (b.cycleTicks === 0) {
    master.action = Action.idle;
    if (saltpetreShort(world, b.owner) === 0) return standing(Status.ok);
    // Goods landed from a boat share the door, and do not stop the buying.
    if (goodCount(b.outputs, Good.saltpetre) >= buildingDef(b.type).outputCap) {
      return standing(Status.outputFull);
    }
    if (!pay(world, b)) return standing(Status.noInput, Good.coin);
    b.progress = 0;
    b.cycleTicks = ticks();
  }
  master.action = Action.work;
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
  for (const b of world.buildings.values()) {
    if (b.dead || !isHarbour(b) || b.paused) continue;
    const master = workerOf(world, b);
    // An empty post is production's to report.
    if (!master) continue;
    if (isWalking(master) || tileOf(world, master) !== doorIdx(world, b)) {
      continue;
    }
    const now = trade(world, b, master, () =>
      pacedTicks(world, b, auras, IMPORT_TICKS),
    );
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

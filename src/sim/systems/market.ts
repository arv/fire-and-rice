/**
 * Markets: the merchant sells what the player ticked, one good every half
 * minute, for coin. Coin is a good like any other: it is stacked at the
 * door and carried to a store.
 *
 * A market also buys, for coin, what the player set a target for, while the
 * seat's stores and what is coming to them fall short of it. One good is one
 * trade, as slow as a sale, and with both to do the merchant takes turns.
 * What is bought stacks at the door like any product. No good is bought and
 * sold by one seat at a time: the later order wins, at all its markets. A
 * seat buys no more than it could make: before its fort, a tool only when it
 * has none of that kind left, so that losing the last one strands nobody.
 *
 * A castle town earns coin the same way, without selling anything, and
 * raises what its owner's markets nearby are paid.
 *
 * Carriers bring the goods and the coin (logisticsMatch.ts asks marketWants
 * and marketCoinNeed here); the trades and the prices are this file's. A
 * price rarely comes to whole coins, so each market keeps the fraction of a
 * sale until it makes one, and what is left of a coin it paid with.
 */
import type {CommandOf} from '../commands.ts';
import {buildingDef} from '../defs/buildings.ts';
import {PRODUCTIVITY_WINDOW_TICKS} from '../defs/economy.ts';
import {
  addGoods,
  goodCount,
  goodEntries,
  NO_GOOD,
  totalGoods,
  type GoodAmounts,
} from '../defs/goods.ts';
import {
  BUYABLE_GOODS,
  CASTLE_TOWN_COIN_PER_MINUTE,
  MARKET_COIN_ON_HAND,
  MARKET_PURCHASES_AHEAD,
  MARKET_STOCK_PER_GOOD,
  MAX_BUY_TARGET,
  PRICE_DROP_PER_SALE,
  PRICE_RECOVERY,
  PRICE_RECOVERY_TICKS,
  PRICE_RISE_PER_PURCHASE,
  PURCHASE_TICKS,
  SALE_TICKS,
} from '../defs/market.ts';
import {professionDef} from '../defs/professions.ts';
import {minutes, TICKS_PER_SECOND} from '../defs/time.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {
  buyHundredths,
  needsFortToBuy,
  salePrice,
  SELLABLE_GOODS,
} from '../market.ts';
import {townSaleBonus} from '../policies.ts';
import {
  bool,
  counts,
  dict,
  int,
  list,
  num,
  oneOf,
  record,
  type Infer,
} from '../schema.ts';
import {
  isDead,
  ownBuilding,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {inbound, type Bookings} from './logisticsJobs.ts';
import {consume, produce, recover} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, tileOf} from './movement.ts';
import {advances, auraSources, pacedTicks} from './pace.ts';
import type {Need} from './peopleNeeds.ts';
import {cargoSlice} from './shippingState.ts';
import {workerOf} from './staffing.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** By market: the good being sold. It is out of the building's inputs. */
const sellingSlice = defineSlice(
  'market.selling',
  dict(oneOf(SELLABLE_GOODS)),
  () => new Map<number, GoodId>(),
);

/** By market: coin earned that does not yet make a whole one. */
const purseSlice = defineSlice(
  'market.purse',
  dict(num()),
  () => new Map<number, number>(),
);

const BUY_ORDER = record({
  good: oneOf(BUYABLE_GOODS),
  /** Buy until the seat's stores, and what is coming to them, hold this. */
  target: int(1, MAX_BUY_TARGET),
});
export type BuyOrder = Infer<typeof BUY_ORDER>;

const BUYER = record({
  /** In the order of BUYABLE_GOODS. */
  orders: list(BUY_ORDER, BUYABLE_GOODS.length),
  /** Coin paid with and not yet spent, in hundredths. */
  credit: int(0),
  /** The good being bought, or NO_GOOD. */
  deal: oneOf<GoodId | typeof NO_GOOD>([NO_GOOD, ...BUYABLE_GOODS]),
  /** Its last trade was a purchase: a sale goes next. */
  boughtLast: bool(),
});
type Buyer = Infer<typeof BUYER>;

/** By market, for those that have been told to buy. */
export const buyersSlice = defineSlice(
  'market.buyers',
  dict(BUYER),
  () => new Map<number, Buyer>(),
  {addedLater: true},
);

/** By seat: the share its purchases have added to each good's price. */
export const priceRiseSlice = defineSlice(
  'market.priceRise',
  dict(counts<GoodId>()),
  () => new Map<number, GoodAmounts>(),
  {addedLater: true},
);

export function priceRiseOf(world: World, owner: Owner): Readonly<GoodAmounts> {
  return getSlice(world, priceRiseSlice).get(owner) ?? {};
}

/** What a seat pays now, in hundredths of coin, for each good its purchases
 * have made dearer. The rest cost what they always do. */
export function raisedPrices(world: World, owner: Owner): GoodAmounts {
  const rise = priceRiseOf(world, owner);
  return Object.fromEntries(
    goodEntries(rise).map(([good]) => [good, buyHundredths(good, rise)]),
  );
}

export function isMarket(b: Building): boolean {
  return b.type === BuildingTypeId.market && b.state === State.built;
}

const CASTLE_TOWN_COIN_TICKS = minutes(1) / CASTLE_TOWN_COIN_PER_MINUTE;

/** Whoever is at the door of a building's post, ready to work. */
function atDoor(world: World, b: Building): Unit | undefined {
  const worker = workerOf(world, b);
  if (!worker || isWalking(worker)) return undefined;
  return tileOf(world, worker) === doorIdx(world, b) ? worker : undefined;
}

/** The castle towns with a merchant at work, which raise nearby sales. */
function townsAtWork(world: World): Building[] {
  return [...world.buildings.values()].filter(
    b =>
      !b.dead &&
      !b.paused &&
      b.type === BuildingTypeId.castleTown &&
      b.state === State.built &&
      workerOf(world, b) !== undefined,
  );
}

/** How many more of each good a market sells it wants brought, and how many
 * more goods it has room for in all. */
export function marketWants(
  b: Building,
  inbound: (good: GoodId) => number,
): {room: number; goods: [GoodId, number][]} {
  // The coin it buys with is not stock, and takes none of the room.
  let room =
    buildingDef(b.type).inputCap -
    totalGoods(b.inputs) +
    goodCount(b.inputs, Good.coin);
  for (const good of b.sales) room -= inbound(good);
  const goods: [GoodId, number][] = b.sales.map(good => [
    good,
    MARKET_STOCK_PER_GOOD - goodCount(b.inputs, good) - inbound(good),
  ]);
  return {room, goods};
}

/** What a market has been told to buy. */
export function buyOrdersOf(world: World, id: number): readonly BuyOrder[] {
  return getSlice(world, buyersSlice).get(id)?.orders ?? [];
}

/** Drop a buyer with nothing left to do or to remember. */
function forgetIdle(world: World, id: number): void {
  const buyers = getSlice(world, buyersSlice);
  const buyer = buyers.get(id);
  if (!buyer) return;
  if (buyer.orders.length === 0 && buyer.deal === NO_GOOD && !buyer.credit) {
    buyers.delete(id);
  }
}

/** What a market no longer sells, and its coin once it buys nothing, go out
 * of the door, to be carried off. */
function putOut(world: World, b: Building): void {
  const buying = buyOrdersOf(world, b.id).length > 0;
  // It is not waiting for coin it no longer wants, whether or not the
  // merchant is there to say so.
  if (!buying && b.missing === Good.coin) b.missing = NO_GOOD;
  for (const [good, n] of goodEntries(b.inputs)) {
    if (good === Good.coin ? buying : b.sales.includes(good)) continue;
    addGoods(b.inputs, good, -n);
    addGoods(b.outputs, good, n);
  }
}

function marketsOf(world: World, owner: Owner): Building[] {
  return [...world.buildings.values()].filter(
    b => !b.dead && b.owner === owner && b.type === BuildingTypeId.market,
  );
}

function applySetMarketSales(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setMarketSales>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || b.type !== BuildingTypeId.market) return;
  b.sales = SELLABLE_GOODS.filter(good => cmd.goods.includes(good));
  // What it now sells, none of the seat's markets goes on buying.
  for (const market of marketsOf(world, playerId)) {
    const buyer = getSlice(world, buyersSlice).get(market.id);
    if (buyer) {
      buyer.orders = buyer.orders.filter(o => !b.sales.includes(o.good));
    }
    putOut(world, market);
    forgetIdle(world, market.id);
  }
}

function applySetMarketBuys(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setMarketBuys>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || b.type !== BuildingTypeId.market) return;
  const buyers = getSlice(world, buyersSlice);
  const standing = buyOrdersOf(world, b.id);
  const have = holdings(world, playerId);
  const orders: BuyOrder[] = [];
  for (const good of BUYABLE_GOODS) {
    const order = cmd.orders.find(o => o.good === good);
    if (!order) continue;
    if (!needsFortToBuy(good, world.players[playerId]!.tier)) {
      orders.push({good, target: order.target});
      continue;
    }
    // Before the fort: one, ordered while there is none. An order already
    // standing stays, to serve again if the new one is lost too.
    const held = standing.some(o => o.good === good);
    if (held || !barred(world, playerId, good, have)) {
      orders.push({good, target: 1});
    }
  }
  const buyer = buyers.get(b.id);
  if (buyer) buyer.orders = orders;
  else if (orders.length > 0) {
    buyers.set(b.id, {orders, credit: 0, deal: NO_GOOD, boughtLast: false});
  }
  // What it now buys, none of the seat's markets goes on selling.
  for (const market of marketsOf(world, playerId)) {
    market.sales = market.sales.filter(g => !orders.some(o => o.good === g));
    putOut(world, market);
  }
  forgetIdle(world, b.id);
}

/**
 * What a seat has in its stores and on the way to them: shelves, doorsteps
 * and quays, what is in hand or aboard a boat, and what a merchant is buying.
 * A purchase target is measured against this. What a workplace or a site has
 * already taken in is as good as used.
 */
function holdings(world: World, owner: Owner): GoodAmounts {
  const have: GoodAmounts = {};
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    for (const pile of [b.stock, b.outputs, b.quay]) {
      for (const [good, n] of goodEntries(pile)) addGoods(have, good, n);
    }
    const deal = getSlice(world, buyersSlice).get(b.id)?.deal;
    if (deal) addGoods(have, deal, 1);
  }
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u)) continue;
    if (u.carryGood !== NO_GOOD) addGoods(have, u.carryGood, u.carryCount);
  }
  for (const [id, lines] of getSlice(world, cargoSlice)) {
    if (world.units.get(id)?.owner !== owner) continue;
    for (const line of lines) addGoods(have, line.good, line.count);
  }
  return have;
}

/** Whether anybody of the seat's is at work with this tool in hand. */
function inUse(world: World, owner: Owner, tool: GoodId): boolean {
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u)) continue;
    if (professionDef(u.profession).tool === tool) return true;
  }
  return false;
}

/** Whether a seat may not buy this now: a tool before its fort, while it has
 * one in store, on the way or in a worker's hands. */
function barred(
  world: World,
  owner: Owner,
  good: GoodId,
  have: Readonly<GoodAmounts>,
): boolean {
  return (
    needsFortToBuy(good, world.players[owner]!.tier) &&
    (goodCount(have, good) > 0 || inUse(world, owner, good))
  );
}

/** The tools a seat may not buy now, for its panel. */
export function barredPurchases(world: World, owner: Owner): GoodId[] {
  const tier = world.players[owner]!.tier;
  const locked = BUYABLE_GOODS.filter(good => needsFortToBuy(good, tier));
  if (locked.length === 0) return [];
  const have = holdings(world, owner);
  return locked.filter(good => barred(world, owner, good, have));
}

/** The orders to be filled now, the one furthest from its target first. */
function shortOf(
  world: World,
  owner: Owner,
  orders: readonly BuyOrder[],
  have: Readonly<GoodAmounts>,
): BuyOrder[] {
  const gap = (o: BuyOrder): number => o.target - goodCount(have, o.good);
  return orders
    .filter(o => gap(o) > 0 && !barred(world, owner, o.good, have))
    .sort((a, b) => gap(b) * a.target - gap(a) * b.target || a.good - b.good);
}

/** The whole coins a price takes on top of what has been paid in. */
function coinsFor(price: number, credit: number): number {
  return Math.ceil(Math.max(0, price - credit) / 100);
}

type Purchase = {good: GoodId; price: number} | 'reached' | 'locked' | 'noCoin';

/**
 * What a market would buy now. It saves up for what is furthest from its
 * target; only when the seat has no coin left to bring it does it spend what
 * it has on something cheaper.
 */
function nextPurchase(
  world: World,
  b: Building,
  buyer: Buyer,
  have = holdings(world, b.owner),
): Purchase {
  const short = shortOf(world, b.owner, buyer.orders, have);
  if (short.length === 0) {
    const waiting = buyer.orders.some(o => o.target > goodCount(have, o.good));
    return waiting ? 'locked' : 'reached';
  }
  const rise = priceRiseOf(world, b.owner);
  const choices = goodCount(have, Good.coin) > 0 ? short.slice(0, 1) : short;
  for (const {good} of choices) {
    const price = buyHundredths(good, rise);
    if (coinsFor(price, buyer.credit) <= goodCount(b.inputs, Good.coin)) {
      return {good, price};
    }
  }
  return 'noCoin';
}

/** The coin a market asks carriers for: enough for the next purchases, and
 * none while there is nothing to buy. */
export function marketCoinNeed(
  world: World,
  booked: Bookings,
  b: Building,
): Need {
  const buyer = getSlice(world, buyersSlice).get(b.id);
  let want = 0;
  let urgent = 0;
  if (buyer && buyer.orders.length > 0) {
    const have = holdings(world, b.owner);
    const rise = priceRiseOf(world, b.owner);
    let ahead = MARKET_PURCHASES_AHEAD;
    let cost = 0;
    for (const o of shortOf(world, b.owner, buyer.orders, have)) {
      const price = buyHundredths(o.good, rise);
      if (cost === 0) urgent = coinsFor(price, buyer.credit);
      // Of a tool bought for want of any, one is all it will take.
      const most = needsFortToBuy(o.good, world.players[b.owner]!.tier)
        ? 1
        : o.target - goodCount(have, o.good);
      const n = Math.min(ahead, most);
      cost += n * price;
      ahead -= n;
      if (ahead === 0) break;
    }
    // Never less than the next one takes, however dear it has become.
    want = Math.max(
      urgent,
      Math.min(MARKET_COIN_ON_HAND, coinsFor(cost, buyer.credit)),
    );
  }
  const coming =
    goodCount(b.inputs, Good.coin) + inbound(booked, b.id, Good.coin);
  return {
    goods: [Good.coin],
    consumer: Consumer.market,
    want: want - coming,
    urgent: urgent - coming,
  };
}

/** Why a market with something to buy is not buying, or ''. */
export type BuyHeld =
  | ''
  | 'noMerchant'
  | 'doorFull'
  | 'noCoin'
  | 'reached'
  | 'locked';

export interface BuyView {
  orders: (BuyOrder & {have: number})[];
  /** The good being bought, or 0. */
  deal: GoodId | 0;
  held: BuyHeld;
}

export const NOT_BUYING: BuyView = {orders: [], deal: 0, held: ''};

/** A market's buying, as its panel says it. */
export function buyView(world: World, b: Building): BuyView {
  const buyer = getSlice(world, buyersSlice).get(b.id);
  if (!buyer) return NOT_BUYING;
  const have = holdings(world, b.owner);
  const orders = buyer.orders.map(o => ({
    ...o,
    have: goodCount(have, o.good),
  }));
  let held: BuyHeld = '';
  // A purchase begun waits, paid for, until somebody is there to finish it.
  if (buyer.deal !== NO_GOOD && !atDoor(world, b)) held = 'noMerchant';
  else if (orders.length > 0 && buyer.deal === NO_GOOD) {
    const next = nextPurchase(world, b, buyer, have);
    if (next === 'reached' || next === 'locked') held = next;
    else if (!atDoor(world, b)) held = 'noMerchant';
    else if (isDoorFull(b)) held = 'doorFull';
    else if (next === 'noCoin') held = 'noCoin';
  }
  return {orders, deal: buyer.deal, held};
}

function isDoorFull(b: Building): boolean {
  return totalGoods(b.outputs) >= buildingDef(b.type).outputCap;
}

/** Pay for one good, which is the merchant's work from now. The next one of
 * it costs more. */
function pay(
  world: World,
  b: Building,
  buyer: Buyer,
  {good, price}: {good: GoodId; price: number},
): void {
  const coins = coinsFor(price, buyer.credit);
  addGoods(b.inputs, Good.coin, -coins);
  consume(world, b.owner, Good.coin, coins);
  buyer.credit += coins * 100 - price;
  buyer.deal = good;
  buyer.boughtLast = true;
  const rises = getSlice(world, priceRiseSlice);
  let mine = rises.get(b.owner);
  if (!mine) rises.set(b.owner, (mine = {}));
  mine[good] = (1 + goodCount(mine, good)) * (1 + PRICE_RISE_PER_PURCHASE) - 1;
}

/** The purchase is made: the good stacks at the door. */
function deliver(world: World, b: Building, buyer: Buyer): void {
  const good = buyer.deal as GoodId;
  addGoods(b.outputs, good, 1);
  // Not made: a mission that asks for a harvest is not met at a stall.
  recover(world, good, 1);
  buyer.deal = NO_GOOD;
  forgetIdle(world, b.id);
}

/** The good on hand that fetches most. */
function bestOnHand(world: World, b: Building): GoodId | undefined {
  const player = world.players[b.owner]!;
  let best: GoodId | undefined;
  let bestPrice = 0;
  for (const good of b.sales) {
    if (goodCount(b.inputs, good) === 0) continue;
    const price = salePrice(good, player.priceCut, player.economyPolicy);
    if (price > bestPrice) {
      best = good;
      bestPrice = price;
    }
  }
  return best;
}

/** The sale is made: the good is gone, the coin stacks up, and the next one
 * fetches less. */
function sell(
  world: World,
  b: Building,
  good: GoodId,
  townBonus: number,
): void {
  const player = world.players[b.owner]!;
  const purses = getSlice(world, purseSlice);
  const owed =
    (purses.get(b.id) ?? 0) +
    salePrice(good, player.priceCut, player.economyPolicy, townBonus);
  const coins = Math.floor(owed);
  purses.set(b.id, owed - coins);
  if (coins > 0) {
    addGoods(b.outputs, Good.coin, coins);
    produce(world, b.owner, Good.coin, coins);
  }
  // Guilds hold the price up.
  if (player.economyPolicy === PolicyId.guilds) return;
  const cut = goodCount(player.priceCut, good);
  player.priceCut[good] = 1 - (1 - cut) * (1 - PRICE_DROP_PER_SALE);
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

const WORKING: Trade = {status: Status.ok, missing: NO_GOOD, worked: true};

/** Take up the next trade, if there is one, and start its clock. Otherwise
 * say what holds the stall. */
function takeUp(world: World, b: Building): Trade | undefined {
  // Coin and purchases wait at the door like any product, and stop the
  // stall.
  if (isDoorFull(b)) return standing(Status.outputFull);
  const buyer = getSlice(world, buyersSlice).get(b.id);
  const buying = buyer && buyer.orders.length > 0;
  const next = buying ? nextPurchase(world, b, buyer) : 'reached';
  const sale = bestOnHand(world, b);
  if (typeof next !== 'string' && (sale === undefined || !buyer!.boughtLast)) {
    pay(world, b, buyer!, next);
    return undefined;
  }
  if (sale !== undefined) {
    addGoods(b.inputs, sale, -1);
    consume(world, b.owner, sale, 1);
    getSlice(world, sellingSlice).set(b.id, sale);
    if (buyer) buyer.boughtLast = false;
    return undefined;
  }
  if (next === 'noCoin') return standing(Status.noInput, Good.coin);
  if (buying && b.sales.length === 0) return standing(Status.ok);
  return standing(Status.noInput);
}

function trade(
  world: World,
  b: Building,
  merchant: Unit,
  ticks: (base: number) => number,
  townBonus: () => number,
): Trade {
  const selling = getSlice(world, sellingSlice);
  const busy = (): boolean =>
    selling.has(b.id) ||
    (getSlice(world, buyersSlice).get(b.id)?.deal ?? NO_GOOD) !== NO_GOOD;
  if (!busy()) {
    merchant.action = Action.idle;
    const held = takeUp(world, b);
    if (held) return held;
    b.progress = 0;
    b.cycleTicks = ticks(selling.has(b.id) ? SALE_TICKS : PURCHASE_TICKS);
  }
  merchant.action = Action.work;
  if (advances(world, b)) b.progress++;
  if (b.progress >= b.cycleTicks) {
    const good = selling.get(b.id);
    if (good === undefined) {
      deliver(world, b, getSlice(world, buyersSlice).get(b.id)!);
    } else {
      sell(world, b, good, townBonus());
      selling.delete(b.id);
    }
    b.progress = 0;
    b.cycleTicks = 0;
  }
  return WORKING;
}

/** A castle town's coin, stacked at its door as a market's is. Shrines and
 * temples do not hurry it: it is a rate, not a cycle of work (guess). */
function earn(world: World, b: Building, merchant: Unit): Trade {
  if (totalGoods(b.outputs) >= buildingDef(b.type).outputCap) {
    merchant.action = Action.idle;
    return standing(Status.outputFull);
  }
  merchant.action = Action.work;
  b.cycleTicks = CASTLE_TOWN_COIN_TICKS;
  b.progress++;
  if (b.progress >= b.cycleTicks) {
    addGoods(b.outputs, Good.coin, 1);
    produce(world, b.owner, Good.coin, 1);
    b.progress = 0;
    b.cycleTicks = 0;
  }
  return WORKING;
}

function recoverPrices(world: World): void {
  if (world.tick % TICKS_PER_SECOND !== 0) return;
  const step = (PRICE_RECOVERY * TICKS_PER_SECOND) / PRICE_RECOVERY_TICKS;
  for (const player of world.players) {
    for (const [good, cut] of goodEntries(player.priceCut)) {
      if (cut <= step) delete player.priceCut[good];
      else player.priceCut[good] = cut - step;
    }
  }
  const rises = getSlice(world, priceRiseSlice);
  for (const [owner, mine] of rises) {
    for (const [good, rise] of goodEntries(mine)) {
      if (rise <= step) delete mine[good];
      else mine[good] = rise - step;
    }
    if (goodEntries(mine).length === 0) rises.delete(owner);
  }
}

function tickMarkets(world: World): void {
  recoverPrices(world);
  const auras = auraSources(world);
  const towns = townsAtWork(world);
  for (const b of world.buildings.values()) {
    if (b.dead || b.state !== State.built) continue;
    // Coin that was on its way when the buying stopped goes out again.
    if (isMarket(b) && goodCount(b.inputs, Good.coin) > 0) {
      if (buyOrdersOf(world, b.id).length === 0) putOut(world, b);
    }
    if (b.paused) continue;
    const town = b.type === BuildingTypeId.castleTown;
    if (!town && !isMarket(b)) continue;
    // An empty post is production's to report.
    const merchant = atDoor(world, b);
    if (!merchant) continue;
    const now = town
      ? earn(world, b, merchant)
      : trade(
          world,
          b,
          merchant,
          base => pacedTicks(world, b, auras, base),
          () => townSaleBonus(b, towns),
        );
    b.status = now.status;
    b.missing = now.missing;
    // Production has already let the average fall for this tick.
    if (now.worked) b.productivity += 1 / PRODUCTIVITY_WINDOW_TICKS;
  }
}

export function marketSystem(): System {
  return {
    name: 'market',
    slices: [sellingSlice, purseSlice, buyersSlice, priceRiseSlice],
    commands: {
      [K.setMarketSales]: applySetMarketSales,
      [K.setMarketBuys]: applySetMarketBuys,
    },
    tick: tickMarkets,
    buildingRemoved(world, building) {
      getSlice(world, sellingSlice).delete(building.id);
      getSlice(world, purseSlice).delete(building.id);
      getSlice(world, buyersSlice).delete(building.id);
    },
  };
}

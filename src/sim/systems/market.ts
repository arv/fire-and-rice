/**
 * Markets: the merchant sells what the player ticked, one good every half
 * minute, for coin. Coin is a good like any other: it is stacked at the
 * door and carried to a store.
 *
 * A castle town earns coin the same way, without selling anything, and
 * raises what its owner's markets nearby are paid.
 *
 * Carriers bring the goods (logisticsMatch.ts asks marketWants here); the
 * sale and the prices are this file's. A sale rarely comes to whole coins,
 * so each market keeps the fraction until it makes one.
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
} from '../defs/goods.ts';
import {
  CASTLE_TOWN_COIN_PER_MINUTE,
  MARKET_STOCK_PER_GOOD,
  PRICE_DROP_PER_SALE,
  PRICE_RECOVERY,
  PRICE_RECOVERY_TICKS,
  SALE_TICKS,
} from '../defs/market.ts';
import {minutes, TICKS_PER_SECOND} from '../defs/time.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {salePrice, SELLABLE_GOODS} from '../market.ts';
import {townSaleBonus} from '../policies.ts';
import {dict, num, oneOf} from '../schema.ts';
import {ownBuilding, type Building, type Unit, type World} from '../world.ts';
import {consume, produce} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, tileOf} from './movement.ts';
import {advances, auraSources, pacedTicks} from './pace.ts';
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
  let room = buildingDef(b.type).inputCap - totalGoods(b.inputs);
  for (const good of b.sales) room -= inbound(good);
  const goods: [GoodId, number][] = b.sales.map(good => [
    good,
    MARKET_STOCK_PER_GOOD - goodCount(b.inputs, good) - inbound(good),
  ]);
  return {room, goods};
}

function applySetMarketSales(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setMarketSales>,
): void {
  const b = ownBuilding(world, playerId, cmd.buildingId);
  if (!b || b.type !== BuildingTypeId.market) return;
  b.sales = SELLABLE_GOODS.filter(good => cmd.goods.includes(good));
  // What it no longer sells goes out of the door, to be carried off.
  for (const [good, n] of goodEntries(b.inputs)) {
    if (b.sales.includes(good)) continue;
    addGoods(b.inputs, good, -n);
    addGoods(b.outputs, good, n);
  }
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
  worked: boolean;
}

function trade(
  world: World,
  b: Building,
  merchant: Unit,
  ticks: () => number,
  townBonus: () => number,
): Trade {
  const selling = getSlice(world, sellingSlice);
  let good = selling.get(b.id);
  if (good === undefined) {
    merchant.action = Action.idle;
    // Coin waits at the door like any product, and stops the stall.
    if (totalGoods(b.outputs) >= buildingDef(b.type).outputCap) {
      return {status: Status.outputFull, worked: false};
    }
    good = bestOnHand(world, b);
    if (good === undefined) return {status: Status.noInput, worked: false};
    addGoods(b.inputs, good, -1);
    consume(world, b.owner, good, 1);
    selling.set(b.id, good);
    b.progress = 0;
    b.cycleTicks = ticks();
  }
  merchant.action = Action.work;
  if (advances(world, b)) b.progress++;
  if (b.progress >= b.cycleTicks) {
    sell(world, b, good, townBonus());
    selling.delete(b.id);
    b.progress = 0;
    b.cycleTicks = 0;
  }
  return {status: Status.ok, worked: true};
}

/** A castle town's coin, stacked at its door as a market's is. Shrines and
 * temples do not hurry it: it is a rate, not a cycle of work (guess). */
function earn(world: World, b: Building, merchant: Unit): Trade {
  if (totalGoods(b.outputs) >= buildingDef(b.type).outputCap) {
    merchant.action = Action.idle;
    return {status: Status.outputFull, worked: false};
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
  return {status: Status.ok, worked: true};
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
}

function tickMarkets(world: World): void {
  recoverPrices(world);
  const auras = auraSources(world);
  const towns = townsAtWork(world);
  for (const b of world.buildings.values()) {
    if (b.dead || b.paused || b.state !== State.built) continue;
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
          () => pacedTicks(world, b, auras, SALE_TICKS),
          () => townSaleBonus(b, towns),
        );
    b.status = now.status;
    b.missing = NO_GOOD;
    // Production has already let the average fall for this tick.
    if (now.worked) b.productivity += 1 / PRODUCTIVITY_WINDOW_TICKS;
  }
}

export function marketSystem(): System {
  return {
    name: 'market',
    slices: [sellingSlice, purseSlice],
    commands: {[K.setMarketSales]: applySetMarketSales},
    tick: tickMarkets,
    buildingRemoved(world, building) {
      getSlice(world, sellingSlice).delete(building.id);
      getSlice(world, purseSlice).delete(building.id);
    },
  };
}

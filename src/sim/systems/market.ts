/**
 * Markets: the merchant sells what the player ticked, one good every half
 * minute, for coin. Coin is a good like any other: it is stacked at the
 * door and carried to a store.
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
  MARKET_STOCK_PER_GOOD,
  PRICE_DROP_PER_SALE,
  PRICE_RECOVERY,
  PRICE_RECOVERY_TICKS,
  SALE_TICKS,
} from '../defs/market.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {GoodId, Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {salePrice, SELLABLE_GOODS} from '../market.ts';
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
function sell(world: World, b: Building, good: GoodId): void {
  const player = world.players[b.owner]!;
  const purses = getSlice(world, purseSlice);
  const owed =
    (purses.get(b.id) ?? 0) +
    salePrice(good, player.priceCut, player.economyPolicy);
  const coins = Math.floor(owed);
  purses.set(b.id, owed - coins);
  if (coins > 0) {
    addGoods(b.outputs, Good.coin, coins);
    produce(world, Good.coin, coins);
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
    consume(world, good, 1);
    selling.set(b.id, good);
    b.progress = 0;
    b.cycleTicks = ticks();
  }
  merchant.action = Action.work;
  if (advances(world, b)) b.progress++;
  if (b.progress >= b.cycleTicks) {
    sell(world, b, good);
    selling.delete(b.id);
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
  for (const b of world.buildings.values()) {
    if (b.dead || !isMarket(b) || b.paused) continue;
    const merchant = workerOf(world, b);
    // An empty post is production's to report.
    if (!merchant) continue;
    if (isWalking(merchant) || tileOf(world, merchant) !== doorIdx(world, b)) {
      continue;
    }
    const now = trade(world, b, merchant, () =>
      pacedTicks(world, b, auras, SALE_TICKS),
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

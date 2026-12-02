/** Buying at the market: prices, pace, coin, and the way out of a town with
 * no logs and no woodcutter. */
import {describe, expect, it} from 'vitest';
import {sanitizeCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {buildCommand, village, type Village} from '../debug/scenario.ts';
import {goodCount, goodDef} from '../defs/goods.ts';
import {
  BUYABLE_GOODS,
  CASTLE_TOWN_SALE_BONUS,
  MARKET_COIN_ON_HAND,
  PRICE_RECOVERY_TICKS,
  PRICE_RISE_PER_PURCHASE,
  PURCHASE_TICKS,
  SALE_TICKS,
} from '../defs/market.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {GoodId, PolicyId as Policy} from '../ids/types.ts';
import {buyHundredths, salePrice} from '../market.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, type Building, type World} from '../world.ts';
import {flowSlice} from './history.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {
  barredPurchases,
  buyOrdersOf,
  buyView,
  priceRiseOf,
  priceRiseSlice,
} from './market.ts';
import {stopWalking} from './movement.ts';
import {leaveTrade} from './staffing.ts';
import {getSlice} from './system.ts';

const MINUTE = 20 * 60;

function market(v: Village, dx = 7, dy = 0, owner = 0): Building {
  return placeBuilding(
    v.world,
    BuildingTypeId.market,
    owner,
    v.at.x + dx,
    v.at.y + dy,
    {built: true},
  );
}

function buys(
  world: World,
  b: Building,
  orders: {good: GoodId; target: number}[],
): void {
  tickWorld(world, [
    {playerId: 0, cmd: {kind: K.setMarketBuys, buildingId: b.id, orders}},
  ]);
}

function sells(world: World, b: Building, goods: GoodId[]): void {
  tickWorld(world, [
    {playerId: 0, cmd: {kind: K.setMarketSales, buildingId: b.id, goods}},
  ]);
}

/** All of a good a seat has anywhere. */
function anywhere(world: World, good: GoodId): number {
  let n = 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== 0) continue;
    for (const pile of [b.stock, b.inputs, b.outputs, b.quay]) {
      n += goodCount(pile, good);
    }
  }
  for (const u of world.units.values()) {
    if (u.owner === 0 && u.carryGood === good) n += u.carryCount;
  }
  return n;
}

/** A village with a fort's tier, this much coin and none of the goods
 * named. */
function trading(coin: number, without: GoodId[] = [Good.log]): Village {
  const v = village();
  v.world.players[0]!.tier = Tier.domain;
  for (const good of without) delete v.hq.stock[good];
  v.hq.stock[Good.coin] = coin;
  return v;
}

describe('purchase prices', () => {
  const policies: (Policy | 0)[] = [0, PolicyId.guilds, PolicyId.freeMarkets];

  it('never let a good be sold for what it cost, whatever the rules', () => {
    for (const good of BUYABLE_GOODS) {
      // The cheapest it is ever bought, against the most it ever sells for:
      // purchases only raise the one and sales only lower the other.
      const cost = buyHundredths(good, {}) / 100;
      for (const policy of policies) {
        for (const town of [0, CASTLE_TOWN_SALE_BONUS]) {
          const best = salePrice(good, {}, policy, town);
          expect(
            best,
            `good ${good} policy ${policy} town ${town}`,
          ).toBeLessThan(cost);
        }
      }
    }
  });

  it('are about twice what the good fetches, for the basic goods and tools', () => {
    expect(BUYABLE_GOODS.map(g => buyHundredths(g, {}) / 100)).toEqual(
      BUYABLE_GOODS.map(g => goodDef(g).marketValue * 2),
    );
    for (const good of [
      Good.spear,
      Good.armour,
      Good.pigIron,
      Good.ironSand,
      Good.steel,
      Good.gunpowder,
      Good.horse,
      Good.sake,
    ]) {
      expect(BUYABLE_GOODS).not.toContain(good);
      expect(
        sanitizeCommand({
          kind: K.setMarketBuys,
          buildingId: 1,
          orders: [{good, target: 1}],
        }),
      ).toBeNull();
    }
    for (const target of [0, -1, 1.5, 1000]) {
      expect(
        sanitizeCommand({
          kind: K.setMarketBuys,
          buildingId: 1,
          orders: [{good: Good.log, target}],
        }),
      ).toBeNull();
    }
  });

  it('rise with each purchase and come back with time', () => {
    const v = trading(40);
    const m = market(v);
    buys(v.world, m, [{good: Good.log, target: 1}]);
    for (let t = 0; t < 4 * MINUTE; t++) {
      tickWorld(v.world, []);
      if (goodCount(priceRiseOf(v.world, 0), Good.log) > 0) break;
    }
    const rise = goodCount(priceRiseOf(v.world, 0), Good.log);
    expect(rise).toBeGreaterThan(PRICE_RISE_PER_PURCHASE - 0.002);
    expect(buyHundredths(Good.log, priceRiseOf(v.world, 0))).toBeGreaterThan(
      200,
    );
    buys(v.world, m, []);
    run(v.world, PURCHASE_TICKS + 1);
    const held = goodCount(priceRiseOf(v.world, 0), Good.log);
    run(v.world, PRICE_RECOVERY_TICKS);
    expect(goodCount(priceRiseOf(v.world, 0), Good.log)).toBeCloseTo(
      held - 0.01,
      3,
    );
  });
});

describe('a market that buys', () => {
  it('buys up to the target and no further, and pays what it said', () => {
    const v = trading(30);
    const m = market(v);
    const mark = markLedger(v.world);
    buys(v.world, m, [{good: Good.log, target: 3}]);
    run(v.world, 8 * MINUTE);
    expect(anywhere(v.world, Good.log)).toBe(3);
    expect(goodCount(v.hq.stock, Good.log)).toBe(3);
    // 2.00 + 2.06 + 2.12 or a little under, the price falling back meanwhile.
    const spent = 30 - anywhere(v.world, Good.coin);
    expect(spent).toBe(7);
    expect(buyView(v.world, m).held).toBe('reached');
    expect(m.status).toBe(Status.ok);
    // Only what is needed soon was ever by it.
    expect(goodCount(m.inputs, Good.coin)).toBeLessThanOrEqual(
      MARKET_COIN_ON_HAND,
    );
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
    // Bought is not made.
    expect(getSlice(v.world, flowSlice).get(0)?.made[Good.log]).toBeUndefined();
  });

  it('brings coin only for the next purchases', () => {
    const v = trading(100, [Good.hammer, Good.log]);
    const m = market(v);
    buys(v.world, m, [{good: Good.rice, target: 50}]);
    v.hq.stock[Good.rice] = 0;
    delete v.hq.stock[Good.rice];
    let most = 0;
    for (let t = 0; t < 4 * MINUTE; t++) {
      tickWorld(v.world, []);
      most = Math.max(most, goodCount(m.inputs, Good.coin));
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(MARKET_COIN_ON_HAND);
    // Two rice ahead is some nine coin.
    expect(most).toBeLessThanOrEqual(10);
  });

  it('brings enough for a good grown dearer than the coin it likes by', () => {
    const v = trading(100);
    const m = market(v);
    const axe = {[Good.axe]: 1.5};
    getSlice(v.world, priceRiseSlice).set(0, {...axe});
    expect(buyHundredths(Good.axe, axe)).toBeGreaterThan(
      MARKET_COIN_ON_HAND * 100,
    );
    const had = anywhere(v.world, Good.axe);
    buys(v.world, m, [{good: Good.axe, target: had + 1}]);
    run(v.world, 3 * MINUTE);
    expect(anywhere(v.world, Good.axe)).toBe(had + 1);
  });

  it('puts out coin that arrives after the buying has stopped', () => {
    const v = trading(10);
    const m = market(v);
    m.inputs = {[Good.coin]: 3};
    run(v.world, 1);
    expect(goodCount(m.inputs, Good.coin)).toBe(0);
    expect(goodCount(m.outputs, Good.coin)).toBe(3);
  });

  it('makes one purchase no quicker than a sale', () => {
    const v = trading(100, [Good.stone]);
    const m = market(v);
    buys(v.world, m, [{good: Good.stone, target: 50}]);
    run(v.world, 6 * MINUTE);
    const got = anywhere(v.world, Good.stone);
    expect(got).toBeGreaterThan(5);
    expect(got).toBeLessThanOrEqual((6 * MINUTE) / SALE_TICKS);
  });

  it('takes turns when it has both to do', () => {
    const v = trading(100);
    const m = market(v);
    sells(v.world, m, [Good.rice]);
    buys(v.world, m, [{good: Good.log, target: 50}]);
    const rice = anywhere(v.world, Good.rice);
    run(v.world, 10 * MINUTE);
    const bought = anywhere(v.world, Good.log);
    const sold = rice - anywhere(v.world, Good.rice);
    expect(bought).toBeGreaterThan(4);
    expect(sold).toBeGreaterThan(4);
  });

  it('says why when it cannot buy', () => {
    const v = trading(0);
    const m = market(v);
    buys(v.world, m, [{good: Good.log, target: 2}]);
    expect(buyView(v.world, m).held).toBe('noMerchant');
    run(v.world, 2 * MINUTE);
    expect(buyView(v.world, m).held).toBe('noCoin');
    expect(m.status).toBe(Status.noInput);
    expect(m.missing).toBe(Good.coin);
    m.outputs = {[Good.stone]: 8};
    m.paused = true;
    expect(buyView(v.world, m).held).toBe('doorFull');
    m.outputs = {};
    v.hq.stock[Good.log] = 5;
    expect(buyView(v.world, m).held).toBe('reached');
  });

  it('never has a good bought and sold by one seat at a time', () => {
    const v = trading(10);
    const a = market(v);
    const b = market(v, 7, 5);
    sells(v.world, a, [Good.log, Good.stone]);
    a.inputs = {[Good.log]: 2};
    buys(v.world, b, [{good: Good.log, target: 4}]);
    expect(a.sales).toEqual([Good.stone]);
    expect(goodCount(a.inputs, Good.log)).toBe(0);
    expect(buyOrdersOf(v.world, b.id)).toHaveLength(1);
    sells(v.world, a, [Good.log, Good.stone]);
    expect(buyOrdersOf(v.world, b.id)).toEqual([]);
    expect(a.sales).toEqual([Good.log, Good.stone]);
    // In one market too.
    buys(v.world, a, [{good: Good.stone, target: 1}]);
    expect(a.sales).toEqual([Good.log]);
  });

  it('sends the coin home once it buys nothing', () => {
    const v = trading(12);
    const m = market(v);
    buys(v.world, m, [{good: Good.axe, target: 20}]);
    run(v.world, 2 * MINUTE);
    buys(v.world, m, []);
    expect(goodCount(m.inputs, Good.coin)).toBe(0);
    run(v.world, 3 * MINUTE);
    expect(goodCount(m.outputs, Good.coin)).toBe(0);
  });

  it('cannot be ordered about by another seat', () => {
    const v = trading(10);
    const m = market(v);
    tickWorld(v.world, [
      {
        playerId: 1,
        cmd: {
          kind: K.setMarketBuys,
          buildingId: m.id,
          orders: [{good: Good.log, target: 2}],
        },
      },
    ]);
    expect(buyOrdersOf(v.world, m.id)).toEqual([]);
  });

  it('earns no coin by buying and selling again, at the best of rules', () => {
    const v = trading(60, BUYABLE_GOODS.slice());
    const player = v.world.players[0]!;
    player.economyPolicy = PolicyId.freeMarkets;
    const m = market(v);
    placeBuilding(
      v.world,
      BuildingTypeId.castleTown,
      0,
      v.at.x + 7,
      v.at.y + 5,
      {built: true},
    );
    let before = anywhere(v.world, Good.coin);
    for (const good of [Good.log, Good.charcoal, Good.axe]) {
      buys(v.world, m, [{good, target: 3}]);
      run(v.world, 4 * MINUTE);
      buys(v.world, m, []);
      sells(v.world, m, [good]);
      run(v.world, 5 * MINUTE);
      sells(v.world, m, []);
      // The castle town mints coin of its own: take that out.
      const minted = getSlice(v.world, flowSlice).get(0)!.made[Good.coin] ?? 0;
      expect(anywhere(v.world, good)).toBe(0);
      expect(anywhere(v.world, Good.coin)).toBeLessThanOrEqual(before + minted);
      before = anywhere(v.world, Good.coin);
      delete getSlice(v.world, flowSlice).get(0)!.made[Good.coin];
    }
  });
});

describe('a market paused in the middle of a purchase', () => {
  it('keeps the coin and the good, and finishes when a merchant is back', () => {
    const v = trading(20);
    const m = market(v);
    const mark = markLedger(v.world);
    buys(v.world, m, [{good: Good.log, target: 1}]);
    for (let i = 0; buyView(v.world, m).deal === 0; i++) {
      expect(i).toBeLessThan(3 * MINUTE);
      run(v.world, 1);
    }
    run(v.world, 100);
    const done = m.progress;
    expect(done).toBeGreaterThan(0);
    const coin = anywhere(v.world, Good.coin);
    run(v.world, 1, [
      {playerId: 0, cmd: {kind: K.setPaused, buildingId: m.id, paused: true}},
    ]);
    // The merchant leaves, as a paused building's worker does.
    const merchant = v.world.units.get(m.workerId);
    if (merchant) {
      stopWalking(merchant);
      leaveTrade(v.world, merchant);
    }
    run(v.world, 2 * MINUTE);
    expect(buyView(v.world, m).deal).toBe(Good.log);
    expect(m.progress).toBe(done);
    expect(anywhere(v.world, Good.coin)).toBe(coin);
    expect(anywhere(v.world, Good.log)).toBe(0);
    run(v.world, 1, [
      {playerId: 0, cmd: {kind: K.setPaused, buildingId: m.id, paused: false}},
    ]);
    expect(buyView(v.world, m).held).toBe('noMerchant');
    run(v.world, 3 * MINUTE);
    expect(buyView(v.world, m).deal).toBe(0);
    // That one and no other: it was the whole target.
    expect(anywhere(v.world, Good.log)).toBe(1);
    expect(anywhere(v.world, Good.coin)).toBe(coin);
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });
});

describe('no logs and no woodcutter', () => {
  it('is got out of by buying two logs, which build a woodcutter', () => {
    const v = trading(10);
    const m = market(v);
    tickWorld(v.world, [
      {
        playerId: 0,
        cmd: buildCommand(BuildingTypeId.woodcutter, v.at.x - 8, v.at.y - 4),
      },
    ]);
    const site = [...v.world.buildings.values()].find(
      b => b.type === BuildingTypeId.woodcutter,
    )!;
    run(v.world, 2 * MINUTE);
    // Stuck: nothing can bring the site a log.
    expect(site.state).toBe(State.site);
    expect(goodCount(site.needs, Good.log)).toBe(2);
    expect(anywhere(v.world, Good.log)).toBe(0);

    const mark = markLedger(v.world);
    buys(v.world, m, [{good: Good.log, target: 2}]);
    let waited = 0;
    while (goodCount(site.needs, Good.log) > 0 && waited < 5 * MINUTE) {
      tickWorld(v.world, []);
      waited++;
    }
    expect(goodCount(site.needs, Good.log)).toBe(0);
    run(v.world, 4 * MINUTE);
    expect(site.state).toBe(State.built);
    expect(
      getSlice(v.world, flowSlice).get(0)!.made[Good.log] ?? 0,
    ).toBeGreaterThan(0);
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });
});

describe('tools before a fort', () => {
  const early = (coin: number, without: GoodId[]): Village => {
    const v = trading(coin, without);
    v.world.players[0]!.tier = Tier.village;
    return v;
  };

  it('cannot be ordered while the seat has one', () => {
    const v = early(40, []);
    const m = market(v);
    sells(v.world, m, [Good.axe]);
    buys(v.world, m, [
      {good: Good.axe, target: 5},
      {good: Good.log, target: 5},
    ]);
    expect(buyOrdersOf(v.world, m.id)).toEqual([{good: Good.log, target: 5}]);
    // And the refused order takes nothing off sale.
    expect(m.sales).toEqual([Good.axe]);
    expect(barredPurchases(v.world, 0)).toContain(Good.axe);
  });

  it('may be bought one at a time by a seat with none', () => {
    const v = early(60, [Good.axe]);
    const m = market(v);
    expect(barredPurchases(v.world, 0)).not.toContain(Good.axe);
    buys(v.world, m, [{good: Good.axe, target: 5}]);
    expect(buyOrdersOf(v.world, m.id)).toEqual([{good: Good.axe, target: 1}]);
    run(v.world, 4 * MINUTE);
    expect(anywhere(v.world, Good.axe)).toBe(1);
    expect(buyView(v.world, m).held).toBe('reached');
    expect(barredPurchases(v.world, 0)).toContain(Good.axe);
  });

  it('count what a worker has in hand', () => {
    const v = early(60, [Good.axe]);
    tickWorld(v.world, [
      {
        playerId: 0,
        cmd: buildCommand(BuildingTypeId.woodcutter, v.at.x - 8, v.at.y - 4),
      },
    ]);
    v.hq.stock[Good.log] = 2;
    const m = market(v);
    buys(v.world, m, [{good: Good.axe, target: 1}]);
    run(v.world, 6 * MINUTE);
    // The one bought went to the woodcutter, and no second follows it.
    const woodcutter = [...v.world.buildings.values()].find(
      b => b.type === BuildingTypeId.woodcutter,
    )!;
    expect(woodcutter.workerId).toBeGreaterThanOrEqual(0);
    expect(anywhere(v.world, Good.axe)).toBe(0);
    expect(barredPurchases(v.world, 0)).toContain(Good.axe);
    expect(buyView(v.world, m).held).toBe('locked');
  });

  it('are all open once there is a fort', () => {
    const v = trading(40, []);
    const m = market(v);
    expect(barredPurchases(v.world, 0)).toEqual([]);
    buys(v.world, m, [{good: Good.axe, target: 5}]);
    expect(buyOrdersOf(v.world, m.id)).toEqual([{good: Good.axe, target: 5}]);
  });
});

describe('saves', () => {
  it('keep what a market buys and what it has added to the price', () => {
    const v = trading(30);
    const m = market(v);
    buys(v.world, m, [{good: Good.log, target: 3}]);
    run(v.world, 2 * MINUTE);
    const back = deserializeWorld(serializeWorld(v.world));
    expect(buyOrdersOf(back, m.id)).toEqual(buyOrdersOf(v.world, m.id));
    expect(priceRiseOf(back, 0)).toEqual(priceRiseOf(v.world, 0));
  });

  it('from before buying still load', () => {
    const v = village();
    market(v);
    const file = JSON.parse(serializeWorld(v.world)) as {
      world: {slices: Record<string, unknown>};
    };
    delete file.world.slices['market.buyers'];
    delete file.world.slices['market.priceRise'];
    const back = deserializeWorld(JSON.stringify(file));
    expect(priceRiseOf(back, 0)).toEqual({});
    run(back, MINUTE);
  });
});

/** Selling, and what repeated sales do to prices. */
import {describe, expect, it} from 'vitest';
import {checkInvariants} from '../debug/invariants.ts';
import {village, type Village} from '../debug/scenario.ts';
import {goodCount, totalGoods} from '../defs/goods.ts';
import {
  PRICE_DROP_PER_SALE,
  PRICE_RECOVERY_TICKS,
  SALE_TICKS,
} from '../defs/market.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {GoodId as Good} from '../ids/types.ts';
import {salePrice} from '../market.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, type Building} from '../world.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';

const MINUTE = 20 * 60;

function market(v: Village): Building {
  return placeBuilding(v.world, BuildingTypeId.market, 0, v.at.x + 7, v.at.y, {
    built: true,
  });
}

function sells(v: Village, b: Building, goods: Good[]): void {
  tickWorld(v.world, [
    {playerId: 0, cmd: {kind: K.setMarketSales, buildingId: b.id, goods}},
  ]);
}

describe('a market', () => {
  it('brings nothing until the player says what to sell', () => {
    const v = village();
    const m = market(v);
    run(v.world, 2 * MINUTE);
    expect(totalGoods(m.inputs)).toBe(0);
    expect(goodCount(v.hq.stock, GoodId.coin)).toBe(0);
  });

  it('sells what it is told to, and the coin is carried home', () => {
    const v = village();
    const m = market(v);
    const mark = markLedger(v.world);
    const rice = goodCount(v.hq.stock, GoodId.rice);
    sells(v, m, [GoodId.rice]);
    run(v.world, 5 * MINUTE);
    expect(goodCount(v.hq.stock, GoodId.rice)).toBeLessThan(rice - 4);
    expect(goodCount(v.hq.stock, GoodId.coin)).toBeGreaterThan(4);
    expect(checkInvariants(v.world).violations).toEqual([]);
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('lets each sale lower the price, and time bring it back', () => {
    const v = village();
    const m = market(v);
    sells(v, m, [GoodId.rice]);
    const player = v.world.players[0]!;
    for (let t = 0; t < 4 * MINUTE; t++) {
      tickWorld(v.world, []);
      if (goodCount(player.priceCut, GoodId.rice) > 0) break;
    }
    const cut = goodCount(player.priceCut, GoodId.rice);
    expect(cut).toBeGreaterThan(0.015);
    expect(cut).toBeLessThan(PRICE_DROP_PER_SALE + 1e-9);
    expect(salePrice(GoodId.rice, player.priceCut, 0)).toBeLessThan(2);
    // Stop selling; one interval takes a hundredth off the cut.
    sells(v, m, []);
    run(v.world, SALE_TICKS + 1);
    const held = goodCount(player.priceCut, GoodId.rice);
    run(v.world, PRICE_RECOVERY_TICKS);
    expect(goodCount(player.priceCut, GoodId.rice)).toBeCloseTo(held - 0.01, 3);
  });

  it('keeps its prices up under the guilds', () => {
    const v = village();
    v.world.players[0]!.economyPolicy = PolicyId.guilds;
    sells(v, market(v), [GoodId.rice]);
    run(v.world, 3 * MINUTE);
    expect(goodCount(v.hq.stock, GoodId.coin)).toBeGreaterThan(0);
    expect(v.world.players[0]!.priceCut).toEqual({});
  });

  it('puts what it no longer sells out of the door', () => {
    const v = village();
    const m = market(v);
    m.inputs = {[GoodId.log]: 3};
    sells(v, m, [GoodId.log]);
    sells(v, m, [GoodId.stone]);
    expect(goodCount(m.inputs, GoodId.log)).toBe(0);
    expect(goodCount(m.outputs, GoodId.log)).toBeGreaterThanOrEqual(2);
  });

  it('ignores what has no price', () => {
    const v = village();
    const m = market(v);
    sells(v, m, [GoodId.ash, GoodId.coin, GoodId.stone, GoodId.log]);
    expect(m.sales).toEqual([GoodId.log, GoodId.stone]);
  });
});

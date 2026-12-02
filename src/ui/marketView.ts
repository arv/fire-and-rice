/**
 * What a market's panel says about buying, worked out from the snapshots:
 * MarketPanel.tsx only draws this.
 */
import type {BuildingSnap} from '../protocol/messages';
import {goodDef, type GoodAmounts} from '../sim/defs/goods';
import {BUYABLE_GOODS, MAX_BUY_TARGET} from '../sim/defs/market';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {GoodId, TierId} from '../sim/ids/types';
import {buyHundredths, needsFortToBuy} from '../sim/market';
import type {BuyOrder} from '../sim/systems/market';

export interface BuyLine {
  good: GoodId;
  /** Coin the next one costs. */
  price: number;
}

/** What a market can buy, at what the seat would pay for it now.
 * `raised` is what its purchases have made dearer, in hundredths. */
export function buyLines(raised: GoodAmounts): BuyLine[] {
  return BUYABLE_GOODS.map(good => ({
    good,
    price: (raised[good] ?? buyHundredths(good, {})) / 100,
  }));
}

/**
 * How a good's row stands. A tool before the fort is `locked` while the seat
 * has one, and otherwise open for one alone.
 */
export function buyLimit(
  good: GoodId,
  tier: TierId,
  barred: readonly GoodId[],
): {most: number; locked: boolean; needsFort: boolean} {
  if (!needsFortToBuy(good, tier)) {
    return {most: MAX_BUY_TARGET, locked: false, needsFort: false};
  }
  const locked = barred.includes(good);
  return {most: locked ? 0 : 1, locked, needsFort: true};
}

/** The orders with one good's target set, or taken off at nothing. */
export function withTarget(
  orders: readonly BuyOrder[],
  good: GoodId,
  target: number,
): BuyOrder[] {
  return BUYABLE_GOODS.flatMap(g => {
    const n = g === good ? target : orders.find(o => o.good === g)?.target;
    return n ? [{good: g, target: n}] : [];
  });
}

/** What the seat's other markets sell and buy. */
export function tradedElsewhere(
  market: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
): {sold: Set<GoodId>; bought: Set<GoodId>} {
  const sold = new Set<GoodId>();
  const bought = new Set<GoodId>();
  for (const b of buildings) {
    if (b.id === market.id || b.owner !== market.owner) continue;
    if (b.type !== BuildingTypeId.market) continue;
    for (const good of b.sales) sold.add(good);
    for (const order of b.buying.orders) bought.add(order.good);
  }
  return {sold, bought};
}

/** What the buying is doing, or why it is not. `coin` is what the seat has
 * in its stores. */
export function buyWords(market: BuildingSnap, coin: number): string {
  const {orders, deal, held} = market.buying;
  if (market.paused) return 'Paused.';
  if (deal) {
    const what = `Buying: ${goodDef(deal).name.toLowerCase()}`;
    return held === 'noMerchant'
      ? `${what}, once a merchant is at the stall.`
      : `${what}.`;
  }
  if (orders.length === 0) return 'Nothing to buy. Set how many to keep.';
  switch (held) {
    case 'reached':
      return 'Target reached: you have as many as you set.';
    case 'locked':
      return 'Not buying: tools need a fort while you have one.';
    case 'noMerchant':
      return 'Not buying: no merchant at the stall.';
    case 'doorFull':
      return 'Not buying: the doorstep is full.';
    case 'noCoin':
      return coin > 0
        ? 'Not buying: carriers are bringing coin.'
        : 'Not buying: no coin. Sell something to earn it.';
    case '':
      return market.progress01 > 0
        ? 'The merchant is selling: they take turns.'
        : 'Buys when the merchant is free.';
  }
}

/** What a market has been brought to sell. */
export function goodsToSell(market: BuildingSnap): GoodAmounts {
  const {[Good.coin]: _, ...goods} = market.inputs;
  return goods;
}

/** The coin it has been brought to buy with. */
export function coinToSpend(market: BuildingSnap): GoodAmounts {
  const n = market.inputs[Good.coin];
  return n ? {[Good.coin]: n} : {};
}

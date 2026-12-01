/**
 * Market prices (hand-off sections 7 and 8). Each sale of a good lowers what
 * the seat's next one fetches, and the price recovers with time. The sim
 * sells by this and the building panel shows it.
 */
import {GOOD_IDS, goodCount, goodDef, type GoodAmounts} from './defs/goods.ts';
import {FREE_MARKET_PRICE_BONUS, GUILD_CRAFTED_BONUS} from './defs/policies.ts';
import * as PolicyId from './ids/policyIdEnum.ts';
import type {GoodId, PolicyId as Policy} from './ids/types.ts';

/** What a market can sell. */
export const SELLABLE_GOODS: readonly GoodId[] = GOOD_IDS.filter(
  id => goodDef(id).marketValue > 0,
);

/** The coin one sale of a good fetches a seat now, at a market whose sales
 * a castle town raises by `townBonus` (policies.ts). */
export function salePrice(
  good: GoodId,
  priceCut: Readonly<GoodAmounts>,
  economyPolicy: Policy | 0,
  townBonus = 0,
): number {
  const {marketValue, crafted} = goodDef(good);
  let price = marketValue * (1 - goodCount(priceCut, good)) * (1 + townBonus);
  if (economyPolicy === PolicyId.freeMarkets) {
    price *= 1 + FREE_MARKET_PRICE_BONUS;
  }
  if (economyPolicy === PolicyId.guilds && crafted) {
    price *= 1 + GUILD_CRAFTED_BONUS;
  }
  return price;
}

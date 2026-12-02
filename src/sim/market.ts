/**
 * Market prices (hand-off sections 7 and 8). Each sale of a good lowers what
 * the seat's next one fetches, each purchase raises what the next one costs,
 * and both come back with time. The sim trades by this and the building
 * panel shows it.
 */
import {buildingDef} from './defs/buildings.ts';
import {GOOD_IDS, goodCount, goodDef, type GoodAmounts} from './defs/goods.ts';
import {BUY_PRICE_FACTOR} from './defs/market.ts';
import {FREE_MARKET_PRICE_BONUS, GUILD_CRAFTED_BONUS} from './defs/policies.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as PolicyId from './ids/policyIdEnum.ts';
import type {GoodId, PolicyId as Policy, TierId} from './ids/types.ts';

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

/** What one purchase of a good costs a seat now, in hundredths of a coin.
 * No policy and no castle town changes it (BUY_PRICE_FACTOR). */
export function buyHundredths(
  good: GoodId,
  priceRise: Readonly<GoodAmounts>,
): number {
  const price =
    goodDef(good).marketValue *
    BUY_PRICE_FACTOR *
    (1 + goodCount(priceRise, good));
  // Rounded up, but not for the dust a float leaves on a whole price.
  return Math.ceil(price * 100 - 1e-6);
}

/**
 * Whether a seat of this tier still lacks the means to make a good it could
 * buy: a tool, before the fort that lets it raise a smithy. Until then it
 * buys one only while it has none of that kind at all (systems/market.ts).
 */
export function needsFortToBuy(good: GoodId, tier: TierId): boolean {
  return goodDef(good).tool && tier < buildingDef(BuildingTypeId.smithy).tier;
}

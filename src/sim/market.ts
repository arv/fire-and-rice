/**
 * Market prices (hand-off sections 7 and 8). Each sale of a good lowers what
 * the seat's next one fetches, each purchase raises what the next one costs,
 * and both come back with time. The sim trades by this and the building
 * panel shows it.
 */
import {BUILDING_DEFS} from './defs/buildings.ts';
import {GOOD_IDS, goodCount, goodDef, type GoodAmounts} from './defs/goods.ts';
import {BUY_PRICE_FACTOR} from './defs/market.ts';
import {missionAllows} from './defs/missions.ts';
import {FREE_MARKET_PRICE_BONUS, GUILD_CRAFTED_BONUS} from './defs/policies.ts';
import * as PolicyId from './ids/policyIdEnum.ts';
import type {
  BuildingTypeId,
  GoodId,
  PolicyId as Policy,
  TierId,
} from './ids/types.ts';

/** What a market trades: it can sell and buy the same goods. */
export const TRADE_GOODS: readonly GoodId[] = GOOD_IDS.filter(
  id => goodDef(id).marketValue > 0,
);

/** Where a good is made, and the tier a seat must hold to set that up. */
interface Maker {
  building: BuildingTypeId;
  tier: TierId;
}

function makersOf(good: GoodId): Maker[] {
  return BUILDING_DEFS.flatMap(def => {
    const tiers = def.recipes
      .filter(recipe => goodCount(recipe.outputs, good) > 0)
      .map(recipe => Math.max(def.tier, recipe.tier ?? def.tier) as TierId);
    if (def.crops?.includes(good)) tiers.push(def.tier);
    return tiers.map(tier => ({building: def.id, tier}));
  });
}

const MAKERS = new Map(TRADE_GOODS.map(good => [good, makersOf(good)]));

/** Whether the mission has any building that would give a seat this tier. */
function inReach(tier: TierId, missionId: number): boolean {
  return BUILDING_DEFS.some(
    def => def.unlocksTier >= tier && missionAllows(missionId, def.id),
  );
}

/** What stands between a seat and a good: nothing (0), the tier it must
 * hold, or a mission that never lets it make the good. */
export type TradeLock = 0 | TierId | 'mission';

/**
 * A seat may trade a good, to sell it or to buy it, once it could make it:
 * the tier it holds and the mission let it raise a building that does. It
 * need not have raised one. The sim and the market's panel both ask here.
 */
export function tradeLock(
  good: GoodId,
  held: TierId,
  missionId: number,
): TradeLock {
  let lock: TradeLock = 'mission';
  for (const maker of MAKERS.get(good) ?? []) {
    if (!missionAllows(missionId, maker.building)) continue;
    if (maker.tier <= held) return 0;
    if (!inReach(maker.tier, missionId)) continue;
    if (lock === 'mission' || maker.tier < lock) lock = maker.tier;
  }
  return lock;
}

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

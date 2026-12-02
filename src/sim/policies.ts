/**
 * What the two policies and the castle town come to (hand-off sections 6 and
 * 8), where both the sim and the building panel have to say it: the paddy
 * bonus from garrisons, the castle town's better sales, and the stipends.
 * The sim acts on these in systems/policies.ts, productionPaddy.ts and
 * market.ts.
 */
import {footprintInReach, inReach} from './auras.ts';
import {CASTLE_TOWN_SALE_BONUS} from './defs/market.ts';
import {
  FARMER_PADDY_BONUS,
  FARMER_PADDY_BONUS_CAP,
  FARMER_PADDY_REACH,
  STIPEND_SHARES,
} from './defs/policies.ts';
import {unitDef} from './defs/units.ts';
import {footprintOf} from './footprint.ts';
import * as B from './ids/buildingTypeIdEnum.ts';
import * as PolicyId from './ids/policyIdEnum.ts';
import type {
  BuildingTypeId,
  Owner,
  PolicyId as Policy,
  UnitTypeId,
} from './ids/types.ts';

interface Placed {
  type: BuildingTypeId;
  owner: Owner;
  x: number;
  y: number;
}

/** A military building and how many ashigaru are inside it. The caller says
 * which buildings are finished. */
export interface Post extends Placed {
  ashigaru: number;
}

/** The share added to a paddy's crop by the warrior-farmer garrisons that
 * reach it: 0.1 = 10% more. */
export function farmerBonus(
  paddy: Placed,
  posts: Iterable<Post>,
  warriorPolicy: Policy | 0,
): number {
  if (warriorPolicy !== PolicyId.warriorFarmers) return 0;
  let ashigaru = 0;
  for (const post of posts) {
    const reach = FARMER_PADDY_REACH[post.type];
    if (reach === undefined || post.owner !== paddy.owner) continue;
    if (!footprintInReach(footprintOf(post), footprintOf(paddy), reach)) {
      continue;
    }
    ashigaru += post.ashigaru;
  }
  return Math.min(FARMER_PADDY_BONUS_CAP, ashigaru * FARMER_PADDY_BONUS);
}

/**
 * The share a castle town adds to what a market's sales fetch. It stands in
 * for the hand-off's "+25% market sales in its territory": there is no
 * territory, so it is the owner's markets within the town's radius. Two
 * towns do not add up. The caller passes only towns at work.
 */
export function townSaleBonus(
  market: Placed,
  buildings: Iterable<Placed>,
): number {
  for (const town of buildings) {
    if (town.type !== B.castleTown || town.owner !== market.owner) continue;
    if (inReach(town, market)) return CASTLE_TOWN_SALE_BONUS;
  }
  return 0;
}

/** The stipend shares (STIPEND_SHARES to a rice) a soldier earns a tick. */
export function stipendRate(
  kind: UnitTypeId,
  warriorPolicy: Policy | 0,
): number {
  const {stipendTicks, stipendOnlyWarriorClass} = unitDef(kind);
  if (stipendTicks === 0) return 0;
  if (stipendOnlyWarriorClass && warriorPolicy !== PolicyId.warriorClass) {
    return 0;
  }
  return Math.round(STIPEND_SHARES / stipendTicks);
}
